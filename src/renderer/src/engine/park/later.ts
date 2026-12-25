/**
 * Work that can wait: the models of new people, their small pictures, tidying up. In small steps,
 * in the free time between two pictures; and what nobody misses in the island (`rest`) not at all
 * while one moves or a hand is on it. One list for the whole page: the lists beside the island draw
 * faces, too.
 */

/** ms a step may take; it stops before a piece as long as the last one would go beyond it */
const STEP = 4;
/** a browser that is a picture behind has no free time at all: a step is due all the same after … ms */
const PATIENCE = 60;
/** a display that has shown no picture for so long is not looked at, ms */
const UNSEEN = 200;
/** time for the graphics card to finish what it was given, ms */
const CARD = 34;

/** does its work piece by piece; `'card'`: the next piece needs what the graphics card is working on */
export type Chore = Generator<'card' | void, void>;

export class Later {
  /** islands that move, or are held */
  private readonly moving = new Set<object>();
  /** for people who are on their way in: also while it moves; and the rest */
  private readonly soon: Chore[] = [];
  private readonly rest: Chore[] = [];
  private planned = false;
  /** the card was found far behind: it is given nothing that nobody has asked for yet */
  slow = false;

  add(chore: Chore, soon = false): void {
    (soon ? this.soon : this.rest).push(chore);
    this.plan();
  }
  /** `who` moves, or has come to rest */
  moves(who: object, on: boolean): void {
    if (on === this.moving.has(who)) return;
    if (on) this.moving.add(who);
    else {
      this.moving.delete(who);
      this.plan();
    }
  }

  /** the one whose turn it is */
  private list(): Chore[] | null {
    if (this.soon.length) return this.soon;
    return this.rest.length && !this.moving.size ? this.rest : null;
  }
  private plan(ms = 0): void {
    if (this.planned || !this.list()) return;
    this.planned = true;
    const go = (): void => {
      this.planned = false;
      this.plan(this.work());
    };
    if (ms) setTimeout(go, ms);
    else whenIdle(go, STEP);
  }
  /** one step; how long the next one has to wait, ms */
  private work(): number {
    const t0 = performance.now();
    let t = t0;
    for (;;) {
      const list = this.list();
      if (!list) return 0;
      let r: IteratorResult<'card' | void, void>;
      try {
        r = list[0]!.next();
      } catch (err) {
        console.error('[park] work between the pictures failed', err);
        r = { done: true, value: undefined };
      }
      if (r.done) list.shift();
      else if (r.value === 'card') return CARD;
      const now = performance.now();
      if (now - t0 + (now - t) > STEP) return 0;
      t = now;
    }
  }
}

export const later = new Later();

/** all pieces at once, for what cannot wait */
export function atOnce<T>(g: Generator<unknown, T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

/** with the next picture of the display; soon as well where there is none, as in a hidden window */
export function nextPicture(fn: () => void): void {
  let due = true;
  const go = (): void => {
    if (!due) return;
    due = false;
    clearTimeout(late);
    fn();
  };
  const late = setTimeout(go, UNSEEN);
  requestAnimationFrame(go);
}

/** in the free time between two pictures, once `ms` of it are left; soon in any case */
export function whenIdle(fn: () => void, ms = 0): void {
  if (typeof requestIdleCallback !== 'function') return void setTimeout(fn, 0);
  const end = performance.now() + PATIENCE;
  const look = (d: IdleDeadline): void => {
    if (d.timeRemaining() >= ms || performance.now() >= end) fn();
    else requestIdleCallback(look, { timeout: PATIENCE });
  };
  requestIdleCallback(look, { timeout: PATIENCE });
}
