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
  private hold = HOLD;

  /** a movement begins: what was before it does not count */
  begin(): void {
    this.mean = 0;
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
