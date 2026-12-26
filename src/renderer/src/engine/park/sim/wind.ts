/**
 * A breath of wind now and then (pure): it crosses the island from one side to the other, and what
 * stands in its way leans, sways and comes to rest again. Between two of them nothing moves for it,
 * and none begins while nobody watches.
 */
import { hash01 } from '../../core/rng';

/** the way it blows (a unit vector): from the pond over to the birches, as the front view has it to the right */
export const BLOWS = [0.9, -0.436] as const;
/** how fast its front goes (m/s), and how far from the middle it begins (m) */
const FRONT = 8.5;
const REACH = 10.5;
/** how long it holds on in one place (s) */
const LASTS = 2.9;
export const GUST_S = (2 * REACH) / FRONT + LASTS;
/** from one to the next while the pointer was over the picture a moment ago, and else (ms) */
export const OFTEN_MS: readonly [number, number] = [14_000, 26_000];
export const RARE_MS: readonly [number, number] = [50_000, 90_000];
const FIRST_MS = 7000;
const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export class Wind {
  /** the last one began then (sim time); null: it is over */
  private from: number | null = null;
  /** the end of the last one (epoch ms) */
  private last = NaN;
  private force = 1;
  private n = 0;
  constructor(private readonly seed: number) {}

  /** true: one begins now */
  step(t: number, now: number, may: boolean, attended: boolean): boolean {
    const [a, b] = attended ? OFTEN_MS : RARE_MS;
    // the first one comes soon after the park is there
    if (Number.isNaN(this.last)) this.last = now - a + FIRST_MS;
    if (this.from !== null) {
      this.last = now;
      if (t - this.from >= GUST_S) this.from = null;
      return false;
    }
    if (!may || now - this.last < a + (b - a) * hash01(this.seed + 0x317d, this.n)) return false;
    this.n++;
    this.force = 0.75 + 0.4 * hash01(this.seed + 0x317d, this.n * 7 + 3);
    this.from = t;
    return true;
  }
  /** how hard it blows there, 0 … about 1.2 */
  at(x: number, z: number, t: number): number {
    if (this.from === null) return 0;
    const s = t - this.from - (x * BLOWS[0] + z * BLOWS[1] + REACH) / FRONT;
    if (s <= 0 || s >= LASTS) return 0;
    const sway = 1 + 0.3 * Math.sin(s * 7.5 + x * 1.9 + z * 1.3);
    return this.force * ease(s / 0.5) * (1 - ease((s - 0.8) / (LASTS - 0.8))) * sway;
  }
  /** the same for what is large and slow, a crown or the water: it gives way, swings a little and comes back */
  push(x: number, z: number, t: number): number {
    if (this.from === null) return 0;
    const s = t - this.from - (x * BLOWS[0] + z * BLOWS[1] + REACH) / FRONT;
    if (s <= 0 || s >= LASTS) return 0;
    return this.force * ease(s / 0.95) * (1 - ease((s - 0.95) / (LASTS - 0.95))) * (1 + 0.22 * Math.sin(s * 4.2 + x * 0.7));
  }
  get blows(): boolean {
    return this.from !== null;
  }
  still(): void {
    this.from = null;
  }
  shift(ms: number): void {
    this.last -= ms;
  }
}
