/**
 * How fast the display is, and whether we keep up with it (pure). Only when pictures in motion are
 * really late does the engine draw them with fewer pixels, by so little at a time that nobody sees
 * it. What turned out to be too much is not tried again at once: a late picture now and then would
 * be worse than a slightly softer one.
 */

/** no display is faster, and none slower, s */
const QUICKEST = 1 / 520;
const SLOWEST = 1 / 24;
/** so many quick ones in a row are the display; a single one is only a stumble */
const ROW = 4;
/** late: this much longer than the display takes, on average over a dozen pictures. One late picture in eight is too many */
const LATE = 1.16;
const ON_TIME = 1.05;
const MEAN = 0.08;
/** fewer and more pixels again, per picture */
const LESS = 0.985;
const MORE = 1.002;
/** never less than this share of the pixels … */
const LEAST = 0.4;
/** … and, while there are more than sixty pictures a second anyway, not less than this */
const FAST = 1 / 58;
const LEAST_FAST = 0.7;
/**
 * Of the last four, all but the longest took this long on average (s): there is no card, or a very slow one
 * (often a long one and a short one in turn). By little at a time it would take forty such pictures, ten
 * seconds and more, until they come faster; so it is the least at once.
 */
const CRAWLS = 0.06;
/** pictures on time before more is tried; twice as many each time it fails */
const HOLD = 60;
const HOLD_MOST = 600;

export class Pace {
  /** the time between two pictures of the display, s */
  refresh = 1 / 60;
  /** the share of the pixels in each direction that a picture in motion gets */
  share = 1;
  private mean = 0;
  private last = 0;
  private quick = 0;
  private sum = 0;
  private calm = 0;
  /** the last four, s */
  private readonly took = [0, 0, 0, 0];
  /** so slow that whatever the eye follows goes on by the time that passed */
  crawls = false;
  private hold = HOLD;

  /** a movement begins: what was before it does not count */
  begin(): void {
    this.mean = 0;
    this.took.fill(0);
    this.crawls = false;
  }
  /** the time since the last picture, while something moves; `drawn`: what was in it */
  next(gap: number, drawn: 'nothing' | 'people' | 'park'): void {
    if (!(gap > QUICKEST)) return;
    // nothing to be late with: two alike are what the display does
    if (drawn === 'nothing') {
      if (gap < SLOWEST && Math.abs(gap - this.last) < 0.1 * gap) this.refresh = (gap + this.last) / 2;
      this.last = gap;
      return;
    }
    this.last = 0;
    this.learn(gap);
    if (drawn === 'people') return;
    this.took.shift();
    this.took.push(gap);
    this.crawls = (this.took.reduce((sum, t) => sum + t, 0) - Math.max(...this.took)) / 3 > CRAWLS;
    if (this.crawls) {
      this.share = LEAST;
      this.calm = 0;
    }
    const long = Math.min(gap, 0.06);
    this.mean = this.mean ? this.mean + (long - this.mean) * MEAN : Math.min(long, this.refresh);
    if (this.mean > this.refresh * LATE) {
      if (this.calm > 0) this.hold = Math.min(HOLD_MOST, this.hold * 2);
      this.calm = 0;
      const least = this.mean < FAST ? LEAST_FAST : LEAST;
      if (this.share > least) this.share = Math.max(least, this.share * LESS);
    } else if (this.mean < this.refresh * ON_TIME && this.share < 1 && ++this.calm > this.hold) {
      this.share = Math.min(1, this.share * MORE);
    }
  }
  private learn(gap: number): void {
    const { refresh } = this;
    if (gap < refresh * 0.9) {
      this.sum = this.quick ? this.sum + gap : gap;
      if (++this.quick < ROW) return;
      this.refresh = this.sum / ROW;
    } else if (gap < refresh * 1.2) this.refresh += (gap - refresh) * 0.1;
    // longer ones are late, unless there are no others
    else this.refresh += (Math.min(gap, 1 / 30) - refresh) * 0.003;
    this.quick = 0;
  }
}

/** a picture this much later than it was due (s) asks whether the card is behind; and a card that needs less than this for one (ms) is not */
const BEHIND = 0.1;
const QUICK = 50;
/** the longest the card is left alone after a picture, and the longest one is waited for (ms) */
const REST_MOST = 1000;
const GIVE_UP = 4000;

/**
 * Time for everything else. Without a graphics card, or with a very slow one, a picture takes tenths of a
 * second. Somebody who walks across the park then has one picture after the other wait in the line, and
 * whatever the window itself shows, a button that was pressed or a dialog that closes, waits behind them:
 * for seconds. So what moves by itself gets half of such a card's time at most: after each picture it
 * rests for as long as that one took. A card that keeps up never comes in here.
 */
export class Breath {
  /** the card needs far too long: from now on every picture is looked after */
  behind = false;
  private from = 0;
  private there: (() => boolean) | null = null;
  private until = 0;

  /** a picture came this much later than it was due, s */
  late(by: number): void {
    if (by > BEHIND) this.behind = true;
  }
  /** one went to the card, at `now` (ms); `there`: whether the card is done with it */
  painted(now: number, there: () => boolean): void {
    this.from = now;
    this.there = there;
  }
  /** looks at the card; false: it is still at it, and somebody has to look again soon */
  look(now: number): boolean {
    if (!this.there) return true;
    const took = now - this.from;
    if (!this.there() && took < GIVE_UP) return false;
    this.there = null;
    this.behind = took > QUICK;
    this.until = this.behind ? now + Math.min(took, REST_MOST) : 0;
    return true;
  }
  /** the next picture may go to the card now */
  free(now: number): boolean {
    return !this.behind || (this.there === null && now >= this.until);
  }
}
