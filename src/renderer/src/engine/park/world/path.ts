/** Finding a way through the park (pure): A* on a fine grid, then straightened. */
import { edge, toLine, type ParkMap, type Pt } from './map';

const CELL = 0.3;

export class PathFinder {
  private readonly nx: number;
  private readonly nz: number;
  private readonly free: Uint8Array;
  /** free, and there is a way to it from the gate */
  private readonly open: Uint8Array;

  constructor(private readonly m: ParkMap) {
    this.nx = Math.ceil((m.A * 2) / CELL);
    this.nz = Math.ceil((m.B * 2) / CELL);
    this.free = new Uint8Array(this.nx * this.nz);
    for (let k = 0; k < this.nz; k++) {
      for (let i = 0; i < this.nx; i++) {
        const [x, z] = this.at(i, k);
        const gateway = m.gate !== null && toLine([m.gate.inside, m.gate.outside], x, z) < 0.45;
        const ok = (gateway || edge(m, x, z) < 0.95) && !m.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.2) && !m.rects.some((r) => x > r.x0 - 0.12 && x < r.x1 + 0.12 && z > r.z0 - 0.12 && z < r.z1 + 0.12);
        this.free[k * this.nx + i] = ok ? 1 : 0;
      }
    }
    this.open = m.gate ? this.reach(this.nearest(m.gate.inside[0], m.gate.inside[1])) : this.free;
  }

  private reach(start: number): Uint8Array {
    const seen = new Uint8Array(this.free.length);
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const c = todo.pop()!;
      const x = c % this.nx;
      for (const q of [x > 0 ? c - 1 : c, x < this.nx - 1 ? c + 1 : c, c - this.nx, c + this.nx]) {
        if (!this.free[q] || seen[q]) continue;
        seen[q] = 1;
        todo.push(q);
      }
    }
    return seen;
  }
  /** whether somebody can stand at (x, z) and get there */
  isOpen(x: number, z: number): boolean {
    return Math.abs(x) < this.m.A && Math.abs(z) < this.m.B && this.open[this.cell(x, z)] === 1;
  }
  /** the point itself when it is open ground, else the nearest one that is; `ok` may ask for more */
  nearestOpen(x: number, z: number, ok?: (x: number, z: number) => boolean): Pt | null {
    if (this.isOpen(x, z) && (!ok || ok(x, z))) return [x, z];
    let best: Pt | null = null;
    let bd = Infinity;
    for (let c = 0; c < this.open.length; c++) {
      if (!this.open[c]) continue;
      const px = ((c % this.nx) + 0.5) * CELL - this.m.A;
      const pz = (Math.floor(c / this.nx) + 0.5) * CELL - this.m.B;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d >= bd || (ok && !ok(px, pz))) continue;
      bd = d;
      best = [px, pz];
    }
    return best;
  }

  private at(i: number, k: number): Pt {
    return [(i + 0.5) * CELL - this.m.A, (k + 0.5) * CELL - this.m.B];
  }
  private cell(x: number, z: number): number {
    const i = Math.max(0, Math.min(this.nx - 1, Math.floor((x + this.m.A) / CELL)));
    const k = Math.max(0, Math.min(this.nz - 1, Math.floor((z + this.m.B) / CELL)));
    return k * this.nx + i;
  }
  private nearest(x: number, z: number): number {
    let best = -1;
    let bd = Infinity;
    for (let c = 0; c < this.free.length; c++) {
      if (!this.free[c]) continue;
      const [px, pz] = this.at(c % this.nx, Math.floor(c / this.nx));
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }
  /** nothing stands between a and b */
  clear(a: Pt, b: Pt): boolean {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL * 0.5));
    for (let i = 0; i <= n; i++) if (!this.free[this.cell(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)]) return false;
    return true;
  }

  /** the way from a to b, b included; straight when there is none (never stuck) */
  find(a: Pt, b: Pt): Pt[] {
    const s = this.nearest(a[0], a[1]);
    const g = this.nearest(b[0], b[1]);
    if (s < 0 || g < 0 || s === g) return [b];
    const n = this.free.length;
    const cost = new Float32Array(n).fill(Infinity);
    const from = new Int32Array(n).fill(-1);
    const gx = g % this.nx;
    const gz = Math.floor(g / this.nx);
    const h = (c: number): number => Math.hypot((c % this.nx) - gx, Math.floor(c / this.nx) - gz);
    const open: { c: number; f: number }[] = [{ c: s, f: h(s) }];
    cost[s] = 0;
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i]!.f < open[bi]!.f) bi = i;
      const { c } = open[bi]!;
      open[bi] = open[open.length - 1]!;
      open.pop();
      if (c === g) break;
      const cx = c % this.nx;
      const cz = Math.floor(c / this.nx);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const z = cz + dz;
          if ((!dx && !dz) || x < 0 || z < 0 || x >= this.nx || z >= this.nz) continue;
          const q = z * this.nx + x;
          if (!this.free[q] || (dx && dz && (!this.free[cz * this.nx + x] || !this.free[z * this.nx + cx]))) continue;
          const v = cost[c]! + (dx && dz ? 1.414 : 1);
          if (v < cost[q]! - 1e-4) {
            cost[q] = v;
            from[q] = c;
            open.push({ c: q, f: v + h(q) });
          }
        }
      }
    }
    if (from[g]! < 0) return [b];
    const cells: Pt[] = [];
    for (let c: number = g; c >= 0; c = from[c]!) cells.unshift(this.at(c % this.nx, Math.floor(c / this.nx)));
    const out: Pt[] = [];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.clear(cells[i]!, cells[j]!)) j--;
      out.push(cells[j]!);
      i = j;
    }
    out.push(b);
    return out;
  }
}
