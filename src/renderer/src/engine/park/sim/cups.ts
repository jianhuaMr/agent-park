/**
 * Cups that go from hand to hand (pure). The figure has a mug of its own in the right hand (P.mug);
 * while the cup is anywhere else it is a prop, and the figure's is out of sight: one cup, never two.
 */
import { P, type Pose } from '../art/person';
import { heldAt, type Held, type Hold } from './hold';
import type { PropList } from './props';
import type { Actor } from './sim';

/** so long from the hand to the table, or into another hand (s) */
export const CUP_S = 0.4;
/** a cup nobody comes back to goes in this time (s) */
const FADE_S = 0.5;
const ease = (u: number): number => u * u * (3 - 2 * u);
/** how a cup sits in a hand: its bottom under the fist (as art/person.ts holds the figure's own) */
const GRIP = { up: -0.03, ahead: 0.06 } as const;

/** in a hand of somebody, or standing on something */
export type Place = { a: Actor; hand: Hold } | { x: number; y: number; z: number };
export interface Cup {
  /** whose it is */
  owner: Actor;
  at: Place;
  /** where it comes from, and since when (sim time); null: it is there */
  from: Place | null;
  since: number;
  /** how it stands where it is put down, and how it stood when it left: its handle never jumps */
  yaw: number;
  was: number;
  tint: number;
  /** nobody has it any more, since then (sim time) */
  left: number | null;
}
const p0: Held = { x: 0, y: 0, z: 0, yaw: 0 };
const p1: Held = { x: 0, y: 0, z: 0, yaw: 0 };
const where = (p: Place, out: Held): Held => {
  if ('a' in p) return heldAt(p.a, p.hand, GRIP.up, GRIP.ahead, out);
  return Object.assign(out, { x: p.x, y: p.y, z: p.z, yaw: 0 });
};
/** how it is turned now: with the hand that has it; put down, it stays as it was */
const turned = (c: Cup, t: number): number => {
  const to = 'a' in c.at ? where(c.at, p1).yaw : c.yaw;
  if (!c.from) return to;
  const by = Math.atan2(Math.sin(to - c.was), Math.cos(to - c.was));
  return c.was + by * ease(Math.min(1, (t - c.since) / CUP_S));
};
/** it is the figure's own mug that shows it */
const own = (c: Cup): boolean => c.from === null && 'a' in c.at && c.at.hand === 'right';

export class Cups {
  private readonly list: Cup[] = [];

  /** `a` has a cup in that hand from now on */
  give(a: Actor, hand: Hold, t: number, tint = 0): Cup {
    const c: Cup = { owner: a, at: { a, hand }, from: null, since: t, yaw: where({ a, hand }, p1).yaw, was: 0, tint, left: null };
    this.list.push(c);
    return c;
  }
  move(c: Cup, to: Place, t: number): void {
    c.was = c.yaw = turned(c, t);
    c.from = c.at;
    c.at = to;
    c.since = t;
    for (const p of [c.from, to]) if ('a' in p && p.hand === 'right') Cups.mug(p.a, 0);
  }
  /** the figure's own mug is there or not from this picture on */
  private static mug(a: Actor, on: 0 | 1): void {
    a.pose[P.mug] = on;
    a.drift[P.mug] = 0;
  }
  step(t: number, ok: (c: Cup) => boolean): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.from && t - c.since >= CUP_S) {
        c.from = null;
        if (own(c) && 'a' in c.at) Cups.mug(c.at.a, 1);
      }
      if (c.left === null && !ok(c)) c.left = t;
      // the figure's own goes with whatever that hand does next
      if (c.left !== null && (own(c) || t - c.left >= FADE_S)) this.list.splice(i, 1);
    }
  }
  /** it is given up */
  leave(c: Cup, t: number): void {
    c.left ??= t;
  }
  clear(): void {
    this.list.length = 0;
  }
  get busy(): boolean {
    return this.list.some((c) => c.from !== null || c.left !== null);
  }
  /** the hands of somebody with cups: steady on the way, and the figure's own mug only while the cup is in it */
  hold(a: Actor, want: Pose, walks: boolean): void {
    for (const c of this.list) {
      const now = 'a' in c.at && c.at.a === a ? c.at.hand : null;
      const was = c.from && 'a' in c.from && c.from.a === a ? c.from.hand : null;
      if (now === 'right' || was === 'right') want[P.mug] = own(c) ? 1 : 0;
      else if (c.owner === a && now === null && !this.list.some((o) => o !== c && 'a' in o.at && o.at.a === a && o.at.hand === 'right')) want[P.mug] = 0;
      if (!walks || !now) continue;
      const [x, y, z] = now === 'right' ? [P.hrx, P.hry, P.hrz] : [P.hlx, P.hly, P.hlz];
      want[x] = now === 'right' ? -0.17 : 0.17;
      want[y] = want[P.hipY]! + 0.24;
      want[z] = 0.27;
    }
  }
  draw(t: number, out: PropList): void {
    for (const c of this.list) {
      if (own(c)) continue;
      const q = where(c.at, p1);
      let [x, y, z] = [q.x, q.y, q.z];
      if (c.from) {
        const f = where(c.from, p0);
        const u = ease(Math.min(1, (t - c.since) / CUP_S));
        [x, y, z] = [f.x + (x - f.x) * u, f.y + (y - f.y) * u + Math.sin(u * Math.PI) * 0.05, f.z + (z - f.z) * u];
      }
      out.put('cup', x, y, z, turned(c, t), 0, 0, 1, c.left === null ? 0 : Math.min(1, (t - c.left) / FADE_S), c.tint);
    }
  }
}
