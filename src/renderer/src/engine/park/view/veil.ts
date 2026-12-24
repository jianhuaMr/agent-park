/**
 * Where a tree crown hides somebody, it becomes thin around them, like a wash: the rest of the
 * crown stays as it is (pure). Who is hidden is asked every picture; the change itself is a spring.
 */
import type { Camera } from '../render/math';
import { VERT, type MeshData } from '../render/mesher';
import { Spring } from './feel';

/** per second */
const RATE = 11;
/** the most people behind one crown that count: all who stand for the photo may have it before them. Nobody there costs nothing */
export const HOLES = 16;
/** a face this far inside the egg of a crown (1 = its edge) is hidden, and until this far it stays so */
const IN = 0.9;
const OUT = 1.02;
/** the thin place around somebody: below their face, half its size, metres of the picture */
const DOWN = 0.2;
export const HOLE = { x: 0.42, y: 0.6 } as const;

interface Blob {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}
/** the egg that fills a crown */
export function blobOf(d: MeshData): Blob {
  const v = d.verts;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += VERT)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, v[i + k]!);
      hi[k] = Math.max(hi[k]!, v[i + k]!);
    }
  const mid = (k: number): number => (lo[k]! + hi[k]!) / 2;
  const half = (k: number): number => Math.max(1e-3, (hi[k]! - lo[k]!) / 2);
  return { x: mid(0), y: mid(1), z: mid(2), rx: half(0), ry: half(1), rz: half(2) };
}

/** the line from a point to the viewer passes the egg, `k` times its size; `grow`: metres more */
export function covers(b: Blob, c: Camera, x: number, y: number, z: number, k: number, grow = 0): boolean {
  // asked for everybody and every crown in every picture: numbers only, nothing to clear away
  const rx = b.rx + grow;
  const ry = b.ry + grow;
  const rz = b.rz + grow;
  const dx = -c.f[0] / rx;
  const dy = -c.f[1] / ry;
  const dz = -c.f[2] / rz;
  let ox = (x - b.x) / rx;
  let oy = (y - b.y) / ry;
  let oz = (z - b.z) / rz;
  const t = -(ox * dx + oy * dy + oz * dz) / (dx * dx + dy * dy + dz * dz);
  if (!(t > 0)) return false;
  ox += dx * t;
  oy += dy * t;
  oz += dz * t;
  return ox * ox + oy * oy + oz * oz < k * k;
}

/** the thin places of one crown: `n` times (right, up, depth on the picture; 0 … 1 = as thin as it gets) */
export interface Thin {
  n: number;
  readonly holes: Float32Array;
}

export class Veils {
  /** one per crown */
  readonly thin: Thin[];
  private readonly blobs: Blob[];
  /** how much of somebody's crown is gone; by the body, which goes on when their id changes */
  private readonly who = new Map<unknown, { s: Spring; seen: number }>();
  private count = 0;
  constructor(crowns: readonly MeshData[]) {
    this.blobs = crowns.map(blobOf);
    this.thin = crowns.map(() => ({ n: 0, holes: new Float32Array(4 * HOLES) }));
  }

  /** before a picture: nobody yet */
  start(): void {
    this.count++;
    for (const t of this.thin) t.n = 0;
  }
  /** somebody's face. True while the crown over them still changes. `now`: at once */
  add(who: unknown, dt: number, c: Camera, x: number, y: number, z: number, now: boolean): boolean {
    let w = this.who.get(who);
    const k = w && w.s.goal === 1 ? OUT : IN;
    let hidden = false;
    for (let i = 0; i < this.blobs.length && !hidden; i++) hidden = covers(this.blobs[i]!, c, x, y, z, k);
    if (!w) {
      if (!hidden) return false;
      this.who.set(who, (w = { s: new Spring(0, RATE), seen: 0 }));
    }
    w.seen = this.count;
    w.s.go(hidden ? 1 : 0);
    if (now) w.s.set(w.s.goal);
    const on = w.s.step(dt, 0.004);
    if (w.s.at === 0) {
      if (!hidden) this.who.delete(who);
      return on;
    }
    const px = x * c.r[0] + z * c.r[2];
    const py = x * c.u[0] + (y - DOWN) * c.u[1] + z * c.u[2];
    const pz = x * c.f[0] + y * c.f[1] + z * c.f[2];
    for (let i = 0; i < this.blobs.length; i++) {
      const t = this.thin[i]!;
      if (t.n >= HOLES || !covers(this.blobs[i]!, c, x, y, z, 1, 0.9)) continue;
      const o = t.n++ * 4;
      t.holes[o] = px;
      t.holes[o + 1] = py;
      t.holes[o + 2] = pz;
      t.holes[o + 3] = w.s.at;
    }
    return on;
  }
  /** … and after it: whoever left takes their thin place along */
  end(): void {
    for (const [who, w] of this.who) if (w.seen !== this.count) this.who.delete(who);
  }
}
