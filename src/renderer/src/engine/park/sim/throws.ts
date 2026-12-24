/**
 * What people throw into the pond (pure): a flat stone that skips, and crumbs for the ducks. Each
 * leaves the hand at the moment the pose `toss` opens it (art/person.ts).
 */
import { HAND_AT, MOMENT } from '../art/person';
import { POND, type Pt } from '../world/map';
import type { Nature, PropList } from './props';

/** m/s over the water, and how high and how far each hop is: ever less */
const FAST = 3.4;
const HOPS: readonly { far: number; high: number }[] = [{ far: 0.62, high: 0.16 }, { far: 0.46, high: 0.1 }, { far: 0.3, high: 0.05 }];
/** a hop is slower than the throw */
const SLOWS = 0.72;
/** no stone comes down this near to a duck (m): from a little further away they only get out of the way (ducks.ts, shy) */
const DUCK = 0.42;
const CRUMBS_S = 0.55;
const CRUMBS_LIFE = 5;
const G = 9.8;

export interface Thrower {
  x: number;
  z: number;
  yaw: number;
  scale: number;
}
interface Leg {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  z1: number;
  /** sim time */
  from: number;
  till: number;
  high: number;
}
interface Stone {
  legs: Leg[];
  /** legs whose end was marked on the water already */
  done: number;
}
interface Crumbs extends Leg {
  wet: boolean;
}

const inPond = (x: number, z: number, k: number): boolean => Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) < k;

export class Throws {
  private readonly stones: Stone[] = [];
  private readonly crumbs: Crumbs[] = [];

  private static hand(a: Thrower): readonly [number, number, number] {
    const [x, y, z] = HAND_AT.toss;
    const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
    return [a.x + (x * c + z * s) * a.scale, y * a.scale, a.z + (z * c - x * s) * a.scale];
  }

  /** a stone, thrown with the pose that began at `t`; `n`: how often it touches the water, at most, and at least twice. False: a duck is in the way, or there is too little water */
  stone(a: Thrower, t: number, aim: number, n: number, ducks: readonly { x: number; z: number }[]): boolean {
    const [hx, hy, hz] = Throws.hand(a);
    const dir = a.yaw + aim;
    const [s, c] = [Math.sin(dir), Math.cos(dir)];
    // the first touch is a little out from the edge
    let far = 0.6;
    while (far < 2.4 && !inPond(hx + s * far, hz + c * far, 0.8)) far += 0.1;
    const at: Pt[] = [[hx + s * far, hz + c * far]];
    for (const h of HOPS.slice(0, n - 1)) {
      far += h.far;
      const p: Pt = [hx + s * far, hz + c * far];
      if (!inPond(...p, 0.86)) break;
      at.push(p);
    }
    if (!inPond(...at[0]!, 0.86) || at.length < 2 || at.some((p) => ducks.some((d) => Math.hypot(d.x - p[0], d.z - p[1]) < DUCK))) return false;
    const legs: Leg[] = [];
    let from = t + MOMENT.toss;
    let [x0, y0, z0] = [hx, hy, hz];
    let v = FAST;
    at.forEach(([x1, z1], i) => {
      const till = from + Math.hypot(x1 - x0, z1 - z0) / v;
      legs.push({ x0, y0, z0, x1, z1, from, till, high: i ? HOPS[i - 1]!.high : 0 });
      [x0, y0, z0, from] = [x1, 0, z1, till];
      v *= SLOWS;
    });
    this.stones.push({ legs, done: 0 });
    return true;
  }
  /** crumbs, thrown with the pose that began at `t`: where they come down */
  feed(a: Thrower, t: number, aim: number): Pt {
    const [hx, hy, hz] = Throws.hand(a);
    const dir = a.yaw + aim;
    const [s, c] = [Math.sin(dir), Math.cos(dir)];
    let far = 0.4;
    while (far < 2 && !inPond(hx + s * far, hz + c * far, 0.72)) far += 0.1;
    const to: Pt = [hx + s * far, hz + c * far];
    this.crumbs.push({ x0: hx, y0: hy, z0: hz, x1: to[0], z1: to[1], from: t + MOMENT.toss, till: t + MOMENT.toss + CRUMBS_S, high: 0.22, wet: false });
    return to;
  }

  step(t: number, nature: Nature, ducks: { shy(x: number, z: number, t: number): void }): void {
    for (let i = this.stones.length - 1; i >= 0; i--) {
      const s = this.stones[i]!;
      while (s.done < s.legs.length && t >= s.legs[s.done]!.till) {
        const l = s.legs[s.done]!;
        const last = s.done === s.legs.length - 1;
        // where it sinks there are two rings
        nature.wave(l.x1, l.z1, t, last ? 2 : 1, 0.62 - s.done * 0.08);
        ducks.shy(l.x1, l.z1, t);
        s.done++;
      }
      if (s.done >= s.legs.length) this.stones.splice(i, 1);
    }
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i]!;
      if (!c.wet && t >= c.till) {
        c.wet = true;
        nature.wave(c.x1, c.z1, t, 1, 0.45);
      }
      if (t > c.till + CRUMBS_LIFE) this.crumbs.splice(i, 1);
    }
  }
  /** something is in the air; crumbs that float cost no pictures of their own */
  get busy(): boolean {
    return this.stones.length > 0 || this.crumbs.some((c) => !c.wet);
  }
  clear(): void {
    this.stones.length = this.crumbs.length = 0;
  }

  private at(l: Leg, t: number): readonly [number, number, number] {
    const u = Math.min(1, (t - l.from) / (l.till - l.from));
    // a straight throw that drops, or a hop
    const y = l.high ? l.y0 * (1 - u) + l.high * 4 * u * (1 - u) : l.y0 * (1 - u * u);
    return [l.x0 + (l.x1 - l.x0) * u, Math.max(0.02, y), l.z0 + (l.z1 - l.z0) * u];
  }
  draw(t: number, out: PropList): void {
    for (const s of this.stones) {
      const l = s.legs[s.done];
      if (!l || t < l.from) continue;
      const [x, y, z] = this.at(l, t);
      out.put('stone', x, y, z, t * G, 0, 0.12, 0.85);
    }
    for (const c of this.crumbs) {
      if (t < c.from) continue;
      const [x, y, z] = c.wet ? ([c.x1, 0.015, c.z1] as const) : this.at(c, t);
      const wet = t - c.till;
      out.put('crumbs', x, y, z, c.from * 7, 0, 0, c.wet ? 0.9 : 0.6, Math.min(1, Math.max(0, (wet - CRUMBS_LIFE + 1.5) / 1.5)));
    }
  }
}
