/** Which tree crowns hide somebody from the viewer, and how thin they are because of it (pure). */
import type { Camera } from '../render/math';
import { VERT, type MeshData } from '../render/mesher';

/** seconds to become thin, or whole again */
const SECONDS = 0.3;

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

/** the line from a point to the viewer passes the egg, `k` times its size */
export function covers(b: Blob, c: Camera, x: number, y: number, z: number, k: number): boolean {
  const [ox, oy, oz] = [(x - b.x) / b.rx, (y - b.y) / b.ry, (z - b.z) / b.rz];
  const [dx, dy, dz] = [-c.f[0] / b.rx, -c.f[1] / b.ry, -c.f[2] / b.rz];
  const t = -(ox * dx + oy * dy + oz * dz) / (dx * dx + dy * dy + dz * dz);
  return t > 0 && Math.hypot(ox + dx * t, oy + dy * t, oz + dz * t) < k;
}

export class Veils {
  /** 0 = whole … 1 = thin, one per crown */
  readonly thin: Float32Array;
  private readonly wanted: Uint8Array;
  private readonly blobs: Blob[];
  constructor(crowns: readonly MeshData[]) {
    this.blobs = crowns.map(blobOf);
    this.thin = new Float32Array(crowns.length);
    this.wanted = new Uint8Array(crowns.length);
  }

  /** `heads`: x, y, z of everybody's face. True while a crown still changes. `now`: at once */
  step(dt: number, c: Camera, heads: readonly number[], now: boolean): boolean {
    let moving = false;
    for (let i = 0; i < this.blobs.length; i++) {
      // a crown that is thin already lets go a little later: no flicker at its edge
      const k = this.wanted[i] ? 1.02 : 0.9;
      let hides = 0;
      for (let j = 0; j < heads.length && !hides; j += 3) if (covers(this.blobs[i]!, c, heads[j]!, heads[j + 1]!, heads[j + 2]!, k)) hides = 1;
      this.wanted[i] = hides;
      const was = this.thin[i]!;
      this.thin[i] = now ? hides : hides ? Math.min(1, was + dt / SECONDS) : Math.max(0, was - dt / SECONDS);
      if (this.thin[i] !== hides) moving = true;
    }
    return moving;
  }
}
