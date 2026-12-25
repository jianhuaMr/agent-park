/**
 * The picnic blankets that are not always there (pure). One lies on the lawn all day; the others are
 * rolled up in the middle of their place, and roll out by themselves when somebody comes to sit there.
 * All places on them stay places: only what is seen of an empty one is less.
 */
import { BLANKET_W, BLANKETS } from '../world/map';
import type { PropList } from './props';

/** so long it takes to roll out, and up again (s) */
export const ROLL_S = 0.85;
/** nobody was on it, or came to it, for this long: it is rolled up (ms) */
export const EMPTY_MS = 20_000;
/** how thick a rolled one is (radius, m), how long as part of its width, and how much of the time it takes to get as long as that */
const THICK = 0.095;
const SHORT = 0.42;
const WIDER = 0.22;
const ease = (u: number): number => u * u * (3 - 2 * u);

/** `far`: somebody is to sit there, but is not near yet */
export type Use = 'none' | 'far' | 'here';

export class Rugs {
  /** 0 = rolled up … 1 = it lies there; the first one always does */
  private readonly out: number[] = BLANKETS.map((_, k) => (k ? 0 : 1));
  private readonly goal: number[] = BLANKETS.map((_, k) => (k ? 0 : 1));
  /** when somebody last had a use for it (epoch ms) */
  private readonly last: number[] = BLANKETS.map(() => -Infinity);
  private first = true;

  lies(k: number): boolean {
    return this.out[k] === 1;
  }
  /** how large the basket on it is: it comes out from under the roll when that has passed it */
  basket(k: number): number {
    const u = Math.min(1, Math.max(0, (ease(this.out[k]!) - 0.6) / 0.3));
    return u;
  }
  step(dt: number, now: number, use: (k: number) => Use): void {
    for (let k = 1; k < this.out.length; k++) {
      const u = use(k);
      if (u !== 'none') this.last[k] = now;
      // (it was just being rolled up: it stays for whoever is on the way)
      if (u === 'here' || (u === 'far' && this.out[k]! > 0)) this.goal[k] = 1;
      else if (u === 'none' && now - this.last[k]! >= EMPTY_MS) this.goal[k] = 0;
      const d = this.goal[k]! - this.out[k]!;
      if (this.first) this.out[k] = this.goal[k]!;
      else if (d) this.out[k] = d > 0 ? Math.min(1, this.out[k]! + dt / ROLL_S) : Math.max(0, this.out[k]! - dt / ROLL_S);
    }
    this.first = false;
  }
  /** nothing rolls: it is there, or not */
  still(): void {
    for (let k = 0; k < this.out.length; k++) this.out[k] = this.goal[k]!;
  }
  shift(ms: number): void {
    for (let k = 0; k < this.last.length; k++) this.last[k]! -= ms;
  }
  get busy(): boolean {
    return this.out.some((u, k) => u !== this.goal[k]);
  }
  draw(out: PropList): void {
    for (let k = 1; k < BLANKETS.length; k++) {
      const b = BLANKETS[k]!;
      const o = this.out[k]!;
      const u = ease(Math.max(0, (o - WIDER) / (1 - WIDER)));
      const [c, s] = [Math.cos(b.turn), Math.sin(b.turn)];
      // along the blanket's own x: from the middle to both sides, as a scroll opens
      const half = BLANKET_W / 2;
      if (u > 0) {
        out.put('rug', b.x - c * half * u, 0, b.z + s * half * u, b.turn + Math.PI / 2, Math.PI / 2, 0, 1, 0, k, u);
        const size = this.basket(k);
        if (size > 0) out.put('hamper', b.x, 0, b.z, b.turn, 0, 0, size);
      }
      if (u >= 1) continue;
      // folded once, it is half as long; before it rolls it is as long as the blanket is wide
      const long = SHORT + (1 - SHORT) * ease(Math.min(1, o / WIDER));
      const r = THICK * Math.sqrt(1 - u) + 0.012;
      for (const side of u ? [-1, 1] : [0]) {
        const at = side * half * u;
        out.put('rugRoll', b.x + c * at + s * half * long, r + 0.004, b.z - s * at + c * half * long, b.turn - Math.PI / 2, 0, Math.PI / 2, r, 0, o ? k : k + BLANKETS.length, long);
      }
    }
  }
}
