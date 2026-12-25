/**
 * Who walks looks a little ahead (pure): when they would run into somebody they step aside in time, on a
 * way of their own that bends around them, or let the other one go first. It is always a change of
 * the way, never of where somebody is, so the feet know of it beforehand. Whoever finds neither goes on:
 * nobody is ever stuck.
 */
import type { Pt } from '../world/map';

/** two bodies are this far apart (m) */
export const ROOM = 0.5;
/** they look ahead this far (s), every so often (s) */
const AHEAD_S = 2.2;
const TICK_S = 0.08;
/** how far to the side (m), and how sharply they turn off for it at most (cosine): more only when there is nothing else */
const SIDES = [0.3, 0.45, 0.6, 0.8, 1.05] as const;
const SHARPEST = Math.cos((62 * Math.PI) / 180);
const SHARPER = Math.cos((88 * Math.PI) / 180);
const SHARP = 2;
/** back on their way so far behind whoever was in it (m) */
const PAST = [0.55, 0.9, 1.3, 1.7] as const;
/** to the right, when both sides are as good (m) */
const RIGHT = 0.12;
/** this much slower, to let somebody pass */
export const EASY = 0.3;

/** somebody who is there: who stands has no way. `room`: how close one may come to them */
export interface Body {
  x: number;
  z: number;
  way: readonly Pt[];
  v: number;
  room: number;
}
interface Hit {
  /** how far along my way (m) */
  far: number;
  t: number;
  /** they walk as well */
  walks: boolean;
}
const p = { x: 0, z: 0, dx: 0, dz: 1, past: 0 };
const q = { ...p };
/** where somebody is `far` metres on; at its end they stay */
function on(x: number, z: number, way: readonly Pt[], far: number, out: typeof p): void {
  out.past = 0;
  for (const [px, pz] of way) {
    const d = Math.hypot(px - x, pz - z);
    if (d > 1e-6) {
      out.dx = (px - x) / d;
      out.dz = (pz - z) / d;
    }
    if (d > far) {
      out.x = x + out.dx * far;
      out.z = z + out.dz * far;
      return;
    }
    far -= d;
    out.past++;
    [x, z] = [px, pz];
  }
  out.x = x;
  out.z = z;
}

/** the first time I come too close to one of them; null: never. Whoever is close already may only not come closer */
export function runsInto(x: number, z: number, way: readonly Pt[], v: number, others: readonly Body[]): Hit | null {
  let first: Hit | null = null;
  let all = 0;
  on(x, z, way, 0, p);
  let [lx, lz] = [x, z];
  for (const w of way) {
    all += Math.hypot(w[0] - lx, w[1] - lz);
    [lx, lz] = w;
  }
  for (const o of others) {
    let was = Math.hypot(o.x - x, o.z - z);
    // out of reach, however both of them go
    if (was > (v + (o.way.length ? o.v : 0)) * AHEAD_S + o.room) continue;
    for (let t = TICK_S; t <= AHEAD_S && (!first || t < first.t); t += TICK_S) {
      const far = v * t;
      on(x, z, way, far, p);
      on(o.x, o.z, o.way, o.v * t, q);
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < o.room && d < was - 1e-4) {
        first = { far: Math.min(far, all), t, walks: o.way.length > 0 };
        break;
      }
      was = d;
      if (far > all) break;
    }
  }
  return first;
}

/**
 * The way around whoever is in it, or `EASY`: let them go first; null: as it is. `clear`: nothing stands
 * between two points
 */
export function aside(x: number, z: number, way: readonly Pt[], v: number, others: readonly Body[], clear: (a: Pt, b: Pt) => boolean): Pt[] | typeof EASY | null {
  const hit = runsInto(x, z, way, v, others);
  if (!hit) return null;
  on(x, z, way, 0, p);
  const [hx, hz] = [p.dx, p.dz];
  // beside the place where it would happen; when that is close, as soon as there is room to turn off
  on(x, z, way, hit.far, p);
  const [mx, mz, dx, dz] = [p.x, p.z, p.dx, p.dz];
  const at: Pt = [x, z];
  let best: Pt[] | null = null;
  let least = Infinity;
  for (const past of PAST) {
    on(x, z, way, hit.far + past, p);
    const back: Pt = [p.x, p.z];
    const rest = way.slice(p.past);
    // (its end is where they are going)
    const tail: Pt[] = rest.length ? [back, ...rest] : [way[way.length - 1]!];
    for (const side of SIDES)
      for (const s of [1, -1]) {
        // (facing +z, the right hand is at -x)
        const by: Pt = [mx - dz * side * s, mz + dx * side * s];
        const d = Math.hypot(by[0] - x, by[1] - z);
        const ahead = ((by[0] - x) * hx + (by[1] - z) * hz) / d;
        if (d < 0.2 || ahead < SHARPER) continue;
        const cost = side + (s > 0 ? 0 : RIGHT) + past * 0.1 + (ahead < SHARPEST ? SHARP : 0);
        if (cost >= least) continue;
        if (!clear(at, by) || !clear(by, tail[0]!)) continue;
        const next = [by, ...tail];
        if (runsInto(x, z, next, v, others)) continue;
        least = cost;
        best = next;
      }
  }
  if (best) return best;
  // who stands there does not go away for it
  if (!hit.walks) return null;
  return runsInto(x, z, way, v * EASY, others) ? null : EASY;
}
