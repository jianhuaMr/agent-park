/**
 * Where a tree is for the hand (pure). A ball around the crown is not it: a fir is a cone, and below
 * every crown there is a trunk. So a tree is a pile of slices from its foot to its top, each of them
 * reaching as far to every side as what is drawn there; worked out once from the model.
 */
import type { Camera } from '../render/math';
import { VERT, type MeshData } from '../render/mesher';

/** how thick a slice is, m; and into how many directions it is told apart */
const STEP = 0.15;
const SIDES = 24;
const sideOf = (x: number, z: number): number => Math.min(SIDES - 1, Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * SIDES));

interface Slice {
  /** from this height to that one */
  y0: number;
  y1: number;
  /** its middle, and how far it reaches from there, to every side */
  x: number;
  z: number;
  far: Float32Array;
}

export class Shape {
  /** the top one first: it is the nearest to whoever looks down */
  private readonly slices: Slice[];
  /** all of it is within `r` of the upright line at (x, z): most lines of sight go past that */
  private readonly all: { x: number; z: number; r: number };

  constructor(d: MeshData) {
    // fewer corners are as good for a hand
    const v = d.afar ?? d.verts;
    const at = new Map<number, number[]>();
    const edge = (a: number, b: number): void => {
      const [ya, yb] = [v[a + 1]!, v[b + 1]!];
      const [lo, hi] = [Math.min(ya, yb), Math.max(ya, yb)];
      // where it passes from one slice into the next it belongs to both: a trunk has corners at its two ends only
      for (let k = Math.floor(lo / STEP); k <= Math.floor(hi / STEP); k++) {
        let l = at.get(k);
        if (!l) at.set(k, (l = []));
        for (const y of [Math.max(lo, k * STEP), Math.min(hi, (k + 1) * STEP)]) {
          const t = yb === ya ? 0 : (y - ya) / (yb - ya);
          l.push(v[a]! + (v[b]! - v[a]!) * t, v[a + 2]! + (v[b + 2]! - v[a + 2]!) * t);
        }
      }
    };
    for (let i = 0; i + 3 * VERT <= v.length; i += 3 * VERT) {
      edge(i, i + VERT);
      edge(i + VERT, i + 2 * VERT);
      edge(i + 2 * VERT, i);
    }
    this.slices = [...at].sort((a, b) => b[0] - a[0]).map(([k, l]) => slice(k * STEP, l));
    const mid = (k: 'x' | 'z'): number => this.slices.reduce((n, s) => n + s[k], 0) / Math.max(1, this.slices.length);
    const [x, z] = [mid('x'), mid('z')];
    this.all = { x, z, r: Math.max(0, ...this.slices.map((s) => Math.hypot(s.x - x, s.z - z) + Math.max(...s.far))) };
  }

  /** some of the tree is between the point (x, y, z) and the viewer */
  before(c: Camera, x: number, y: number, z: number): boolean {
    const [dx, dz] = [c.f[0] / c.f[1], c.f[2] / c.f[1]];
    const { all } = this;
    // all of it is further away than the point
    if ((all.x - x) * dx + (all.z - z) * dz < -all.r * Math.hypot(dx, dz)) return false;
    return (this.meets(c, x - dx * y, z - dz * y, y) ?? y) > y;
  }

  /** the line of sight that ends at (x, z) on the ground: how high it meets the tree, m; null: it goes past. `from`: only what is above that */
  meets(c: Camera, x: number, z: number, from = -Infinity): number | null {
    // up by one metre it goes this far toward the viewer
    const [dx, dz] = [c.f[0] / c.f[1], c.f[2] / c.f[1]];
    const l2 = dx * dx + dz * dz;
    const { all } = this;
    if (Math.abs((x - all.x) * dz - (z - all.z) * dx) > all.r * Math.sqrt(l2) && l2 > 0) return null;
    for (const s of this.slices) {
      if (s.y1 <= from) break;
      const [px, pz] = [x - s.x, z - s.z];
      // the height at which it is nearest to the middle
      const y = Math.max(s.y0, Math.min(s.y1, l2 > 0 ? -(px * dx + pz * dz) / l2 : s.y1));
      const [qx, qz] = [px + dx * y, pz + dz * y];
      if (Math.hypot(qx, qz) <= s.far[sideOf(qx, qz)]!) return y;
    }
    return null;
  }
}

/** `l`: x and z of what is drawn there, by turns */
function slice(y0: number, l: readonly number[]): Slice {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < l.length; i += 2) {
    x0 = Math.min(x0, l[i]!);
    x1 = Math.max(x1, l[i]!);
    z0 = Math.min(z0, l[i + 1]!);
    z1 = Math.max(z1, l[i + 1]!);
  }
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const far = new Float32Array(SIDES);
  for (let i = 0; i < l.length; i += 2) {
    const [px, pz] = [l[i]! - x, l[i + 1]! - z];
    const k = sideOf(px, pz);
    far[k] = Math.max(far[k]!, Math.hypot(px, pz));
  }
  // a thin trunk has fewer corners than there are sides
  const own = far.slice();
  for (let k = 0; k < SIDES; k++)
    for (let n = 1; !far[k] && n < SIDES; n++) far[k] = Math.max(own[(k + n) % SIDES]!, own[(k + SIDES - n) % SIDES]!);
  // … and one that lies inside of its neighbours is no notch in it
  const all = far.slice();
  for (let k = 0; k < SIDES; k++) far[k] = Math.max(all[k]!, Math.min(all[(k + 1) % SIDES]!, all[(k + SIDES - 1) % SIDES]!));
  return { y0, y1: y0 + STEP, x, z, far };
}
