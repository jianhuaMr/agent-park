/**
 * Whether two ways cross at the same time (pure): whoever is in no hurry waits a moment before they
 * set out, instead of walking through somebody.
 */
import type { Pt } from '../world/map';

/** two who walk come no nearer to each other than this (m) */
export const APART = 0.55;
/** a look at both of them every so often (s), and no further ahead than this (s) */
const TICK_S = 0.1;
const AHEAD_S = 30;
/** who sets out is not at full speed at once (s) */
const START_S = 0.16;

/** somebody who walks: where they are, the points still to come, and how fast (m/s) */
export interface Walk {
  x: number;
  z: number;
  way: readonly Pt[];
  v: number;
}

/** where they are after `far` metres of their way, into `out`; false: they are there already */
function along(w: Walk, far: number, out: { x: number; z: number }): boolean {
  let [x, z] = [w.x, w.z];
  for (const [px, pz] of w.way) {
    const d = Math.hypot(px - x, pz - z);
    if (d > far) {
      out.x = x + ((px - x) * far) / d;
      out.z = z + ((pz - z) * far) / d;
      return true;
    }
    far -= d;
    [x, z] = [px, pz];
  }
  return false;
}

const p = { x: 0, z: 0 };
const q = { x: 0, z: 0 };
/** `me` sets out now while `other` is under way: do they get too close while both of them walk? */
export function meet(me: Walk, other: Walk): boolean {
  for (let t = 0; t < AHEAD_S; t += TICK_S) {
    if (!along(me, me.v * Math.max(0, t - START_S), p) || !along(other, other.v * t, q)) return false;
    if (Math.hypot(p.x - q.x, p.z - q.z) < APART) return true;
  }
  return false;
}
