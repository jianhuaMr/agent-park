/** Finding a way through the park (pure): A* on a fine grid, then straightened. */
import { edge, toLine, type ParkMap, type Pt } from './map';

const CELL = 0.3;
/** ways keep this far from somebody who sits or stands, where there is room */
export const KEEP = 0.55;
/** a step that close to somebody counts as so many more; right through them it counts four times that */
const CROWDED = 5;
const BODY = 0.33;
/** more ways are not looked for in one step; the others wait for the next one */
export const WAYS_A_STEP = 4;

export class PathFinder {
  /** ways that may still be looked for in this step; whoever asks looks here first */
  left = WAYS_A_STEP;
  /** ways looked for so far */
  made = 0;
  private readonly nx: number;
  private readonly nz: number;
  private readonly free: Uint8Array;
  /** free, and there is a way to it from the gate */
  private readonly open: Uint8Array;
  /** how close to somebody who is in the way: 0 not at all, 1 near, 4 in their place (for the search that runs) */
  private readonly crowd: Uint8Array;
  private readonly cost: Float32Array;
  private readonly from: Int32Array;
  /** the open list: a heap of cells by `rank` */
  private readonly heap: number[] = [];
  private readonly rank: number[] = [];

  constructor(private readonly m: ParkMap) {
    this.nx = Math.ceil((m.A * 2) / CELL);
    this.nz = Math.ceil((m.B * 2) / CELL);
    const n = this.nx * this.nz;
    this.free = new Uint8Array(n);
    this.crowd = new Uint8Array(n);
    this.cost = new Float32Array(n);
    this.from = new Int32Array(n);
    for (let k = 0; k < this.nz; k++) {
      for (let i = 0; i < this.nx; i++) {
        const [x, z] = this.at(k * this.nx + i);
        const gateway = [m.gate, m.exit].some((g) => g !== null && toLine([g.inside, g.outside], x, z) < 0.45);
        const ok = (gateway || edge(m, x, z) < 0.95) && !m.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.2) && !m.rects.some((r) => x > r.x0 - 0.12 && x < r.x1 + 0.12 && z > r.z0 - 0.12 && z < r.z1 + 0.12);
        this.free[k * this.nx + i] = ok ? 1 : 0;
      }
    }
    this.open = m.gate ? this.reach(this.nearest(m.gate.inside[0], m.gate.inside[1], this.free)) : this.free;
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
    const c = this.nearest(x, z, this.open, ok);
    return c < 0 ? null : this.at(c);
  }

  private at(c: number): Pt {
    return [((c % this.nx) + 0.5) * CELL - this.m.A, (Math.floor(c / this.nx) + 0.5) * CELL - this.m.B];
  }
  private cell(x: number, z: number): number {
    const i = Math.max(0, Math.min(this.nx - 1, Math.floor((x + this.m.A) / CELL)));
    const k = Math.max(0, Math.min(this.nz - 1, Math.floor((z + this.m.B) / CELL)));
    return k * this.nx + i;
  }
  /** the nearest cell of `list`, looked for in growing squares; -1: none */
  private nearest(x: number, z: number, list: Uint8Array, ok?: (x: number, z: number) => boolean): number {
    const { nx, nz } = this;
    const s = this.cell(x, z);
    const si = s % nx;
    const sk = Math.floor(s / nx);
    let best = -1;
    let bd = Infinity;
    for (let r = 0; r < Math.max(nx, nz); r++) {
      // the whole square is farther away than what was found
      if (r > 0 && ((r - 1) * CELL) ** 2 > bd) break;
      for (let k = Math.max(0, sk - r); k <= Math.min(nz - 1, sk + r); k++) {
        const side = k === sk - r || k === sk + r;
        for (let i = si - r; i <= si + r; i += side || r === 0 ? 1 : 2 * r) {
          if (i < 0 || i >= nx) continue;
          const c = k * nx + i;
          if (!list[c]) continue;
          const px = (i + 0.5) * CELL - this.m.A;
          const pz = (k + 0.5) * CELL - this.m.B;
          const d = (px - x) ** 2 + (pz - z) ** 2;
          if (d >= bd || (ok && !ok(px, pz))) continue;
          bd = d;
          best = c;
        }
      }
    }
    return best;
  }
  /** how much of the straight line from a to b runs close to people (`crowd`, twice per cell); -1: something stands there */
  private line(a: Pt, b: Pt): number {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL * 0.5)));
    let near = 0;
    for (let i = 0; i <= n; i++) {
      const c = this.cell(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
      if (!this.free[c]) return -1;
      near += this.crowd[c]!;
    }
    return near;
  }
  /** nothing stands between a and b */
  clear(a: Pt, b: Pt): boolean {
    return this.line(a, b) >= 0;
  }

  private push(c: number, f: number): void {
    const { heap, rank } = this;
    let i = heap.length;
    heap.push(c);
    rank.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (rank[p]! <= f) break;
      heap[i] = heap[p]!;
      rank[i] = rank[p]!;
      i = p;
    }
    heap[i] = c;
    rank[i] = f;
  }
  private pop(): number {
    const { heap, rank } = this;
    const top = heap[0]!;
    const c = heap.pop()!;
    const f = rank.pop()!;
    const n = heap.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let q = 2 * i + 1;
      if (q >= n) break;
      if (q + 1 < n && rank[q + 1]! < rank[q]!) q++;
      if (rank[q]! >= f) break;
      heap[i] = heap[q]!;
      rank[i] = rank[q]!;
      i = q;
    }
    heap[i] = c;
    rank[i] = f;
    return top;
  }
  private mark(a: Pt, b: Pt, people: readonly { x: number; z: number }[]): void {
    this.crowd.fill(0);
    for (const p of people) {
      // who is right beside the start or the end cannot be gone around
      if (Math.hypot(p.x - a[0], p.z - a[1]) < KEEP || Math.hypot(p.x - b[0], p.z - b[1]) < KEEP) continue;
      const i0 = Math.max(0, Math.floor((p.x - KEEP + this.m.A) / CELL));
      const i1 = Math.min(this.nx - 1, Math.floor((p.x + KEEP + this.m.A) / CELL));
      const k0 = Math.max(0, Math.floor((p.z - KEEP + this.m.B) / CELL));
      const k1 = Math.min(this.nz - 1, Math.floor((p.z + KEEP + this.m.B) / CELL));
      for (let k = k0; k <= k1; k++)
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot((i + 0.5) * CELL - this.m.A - p.x, (k + 0.5) * CELL - this.m.B - p.z);
          if (d < KEEP) this.crowd[k * this.nx + i] = Math.max(this.crowd[k * this.nx + i]!, d < BODY ? 4 : 1);
        }
    }
  }

  /** the way from a to b, b included, around the `people` who sit or stand where there is room; straight when there is none (never stuck) */
  find(a: Pt, b: Pt, people: readonly { x: number; z: number }[] = []): Pt[] {
    const s = this.nearest(a[0], a[1], this.free);
    const g = this.nearest(b[0], b[1], this.free);
    if (s < 0 || g < 0 || s === g) return [b];
    this.left--;
    this.made++;
    this.mark(a, b, people);
    const { nx, nz, free, crowd, cost, from, heap, rank } = this;
    cost.fill(Infinity);
    from.fill(-1);
    heap.length = rank.length = 0;
    const gx = g % nx;
    const gz = Math.floor(g / nx);
    cost[s] = 0;
    this.push(s, 0);
    while (heap.length) {
      const c = this.pop();
      if (c === g) break;
      const cx = c % nx;
      const cz = Math.floor(c / nx);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const z = cz + dz;
          if ((!dx && !dz) || x < 0 || z < 0 || x >= nx || z >= nz) continue;
          const q = z * nx + x;
          if (!free[q] || (dx && dz && (!free[cz * nx + x] || !free[z * nx + cx]))) continue;
          const v = cost[c]! + (dx && dz ? 1.414 : 1) * (1 + crowd[q]! * CROWDED);
          if (v < cost[q]! - 1e-4) {
            cost[q] = v;
            from[q] = c;
            this.push(q, v + Math.hypot(x - gx, z - gz));
          }
        }
      }
    }
    if (from[g]! < 0) return [b];
    const pts: Pt[] = [];
    for (let c: number = g; c >= 0; c = from[c]!) pts.push(this.at(c));
    pts.reverse();
    // a seat stands in the outline of its table: first straight off it, and at the end straight onto it.
    // A line from the seat itself would run along the table, through the neighbours
    if (free[this.cell(a[0], a[1])]) pts[0] = a;
    if (free[this.cell(b[0], b[1])]) pts[pts.length - 1] = b;
    const out: Pt[] = pts[0] === a ? [] : [pts[0]!];
    for (let i = 0; i < pts.length - 1; ) {
      let j = pts.length - 1;
      for (; j > i + 1; j--) {
        const near = this.line(pts[i]!, pts[j]!);
        if (near < 0) continue;
        if (!near) break;
        // no closer to people than the way that was found
        let had = 0;
        for (let k = i; k <= j; k++) had += crowd[this.cell(pts[k]![0], pts[k]![1])]!;
        if (near <= had * 2) break;
      }
      out.push(pts[j]!);
      i = j;
    }
    if (pts[pts.length - 1] !== b) out.push(b);
    return out;
  }
}
