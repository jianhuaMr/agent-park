/**
 * Shapes in one piece, as if made of clay (pure, no GPU): a shape is a function that says how far a
 * point is from its surface (below 0: inside). Two of them run into each other softly (`melt`) or are
 * cut out of each other (`carve`); `press` lays a net of about equal triangles over the result.
 */
import type { V3 } from './math';

export type Clay = (x: number, y: number, z: number) => number;

/** `Math.hypot`, many times as quick: a person asks for it some ten million times */
export const len = (x: number, y: number, z = 0): number => Math.sqrt(x * x + y * y + z * z);

/** the nearer of two, running into each other over about `k` metres */
export function melt(a: number, b: number, k: number): number {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
/** what is in both, the edge between them round */
export const meet = (a: number, b: number, k: number): number => -melt(-a, -b, k);
/** what is in `a` and not in `b` */
export const carve = (a: number, b: number, k: number): number => -melt(-a, b, k);

/** about how far it is to an ellipsoid around (0, 0, 0) */
export function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const [a, b, c] = [x / rx, y / ry, z / rz];
  const k0 = Math.sqrt(a * a + b * b + c * c);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  const k1 = Math.sqrt((a * a) / (rx * rx) + (b * b) / (ry * ry) + (c * c) / (rz * rz));
  return (k0 * (k0 - 1)) / k1;
}
/** how far it is to a limb from `a` to `b`, `ra` and `rb` thick at its ends */
export function limbAt(x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number): number {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return len(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
}
/** 0 below `a`, 1 above `b`, softly between them */
export function soft(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface Net {
  /** x, y, z of each corner, and where it looks */
  at: number[];
  to: number[];
  /** three corners a triangle */
  tri: number[];
}

/** so many cells of the net on each side of a block that is looked at, or left out, as a whole */
const BLOCK = 5;

/** a net over the surface of `f` between `lo` and `hi`, its triangles about `h` wide. Piece by piece (later.ts) */
export function* press(f: Clay, lo: V3, hi: V3, h: number): Generator<void, Net> {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / h / BLOCK) * BLOCK) as [number, number, number];
  const [sx, sy] = [n[0] + 1, n[1] + 1];
  const id = (i: number, j: number, k: number): number => i + sx * (j + sy * k);
  const val = new Float32Array(sx * sy * (n[2] + 1)).fill(NaN);
  const cell = new Int32Array(val.length).fill(-1);
  const far = BLOCK * h * 0.87 * 1.35;
  const net: Net = { at: [], to: [], tri: [] };
  const cells: number[] = [];
  const v = new Float32Array(8);
  let work = 0;
  for (let bk = 0; bk < n[2]; bk += BLOCK)
    for (let bj = 0; bj < n[1]; bj += BLOCK)
      for (let bi = 0; bi < n[0]; bi += BLOCK) {
        const half = (BLOCK * h) / 2;
        if (Math.abs(f(lo[0] + bi * h + half, lo[1] + bj * h + half, lo[2] + bk * h + half)) > far) continue;
        for (let k = bk; k <= bk + BLOCK; k++)
          for (let j = bj; j <= bj + BLOCK; j++)
            for (let i = bi; i <= bi + BLOCK; i++) {
              const q = id(i, j, k);
              if (Number.isNaN(val[q]!)) val[q] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
            }
        for (let k = bk; k < bk + BLOCK; k++)
          for (let j = bj; j < bj + BLOCK; j++)
            for (let i = bi; i < bi + BLOCK; i++) {
              let inside = 0;
              for (let c = 0; c < 8; c++) if ((v[c] = val[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!) < 0) inside++;
              if (!inside || inside === 8) continue;
              // the middle of all places where the surface crosses an edge of the cell
              let [x, y, z, m] = [0, 0, 0, 0];
              for (let a = 0; a < 8; a++)
                for (const bit of [1, 2, 4]) {
                  const b = a | bit;
                  if (b === a || v[a]! < 0 === v[b]! < 0) continue;
                  const t = v[a]! / (v[a]! - v[b]!);
                  x += (a & 1) + (bit === 1 ? t : 0);
                  y += ((a >> 1) & 1) + (bit === 2 ? t : 0);
                  z += (a >> 2) + (bit === 4 ? t : 0);
                  m++;
                }
              cell[id(i, j, k)] = net.at.length / 3;
              net.at.push(lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h);
              cells.push(i, j, k);
            }
        if (++work % 6 === 0) yield;
      }
  // onto the surface itself, and where it looks there
  const e = Math.min(0.002, h * 0.3);
  // four looks around a point, at the corners of a pyramid, say as much as six along the axes
  let [gx, gy, gz] = [0, 0, 0];
  const way = (x: number, y: number, z: number): void => {
    const [a, b, c, d] = [f(x + e, y - e, z - e), f(x - e, y - e, z + e), f(x - e, y + e, z - e), f(x + e, y + e, z + e)];
    [gx, gy, gz] = [a - b - c + d, -a - b + c + d, -a + b - c + d];
    const l = len(gx, gy, gz) || 1;
    [gx, gy, gz] = [gx / l, gy / l, gz / l];
  };
  for (let i = 0; i < net.at.length; i += 3) {
    let [x, y, z] = [net.at[i]!, net.at[i + 1]!, net.at[i + 2]!];
    way(x, y, z);
    const d = Math.max(-h * 0.4, Math.min(h * 0.4, f(x, y, z)));
    [x, y, z] = [x - gx * d, y - gy * d, z - gz * d];
    way(x, y, z);
    net.at[i] = x;
    net.at[i + 1] = y;
    net.at[i + 2] = z;
    net.to.push(gx, gy, gz);
    if (i % 450 === 0) yield;
  }
  // four cells around an edge that the surface crosses are the corners of two triangles
  for (let c = 0; c < cells.length; c += 3) {
    const p = [cells[c]!, cells[c + 1]!, cells[c + 2]!] as const;
    const from = val[id(p[0], p[1], p[2])]!;
    for (let axis = 0; axis < 3; axis++) {
      const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
      if (!p[u] || !p[w]) continue;
      const to = val[id(p[0] + (axis === 0 ? 1 : 0), p[1] + (axis === 1 ? 1 : 0), p[2] + (axis === 2 ? 1 : 0))]!;
      if (from < 0 === to < 0) continue;
      const near = (du: number, dw: number): number => {
        const q = [p[0], p[1], p[2]];
        q[u]! -= du;
        q[w]! -= dw;
        return cell[id(q[0]!, q[1]!, q[2]!)]!;
      };
      const [a, b, d, g] = [near(0, 0), near(1, 0), near(1, 1), near(0, 1)];
      if (b < 0 || d < 0 || g < 0) continue;
      if (from < 0) net.tri.push(a, b, d, a, d, g);
      else net.tri.push(a, d, b, a, g, d);
    }
  }
  return net;
}

/** cuts the triangles along the line where `g` is 0: a colour ends there, sharp, and not from corner to corner */
export function slit(net: Net, g: (x: number, y: number, z: number) => number): void {
  const { at, to, tri } = net;
  const val: number[] = [];
  for (let i = 0; i < at.length; i += 3) val.push(g(at[i]!, at[i + 1]!, at[i + 2]!));
  const made = new Map<number, number>();
  const corners = val.length;
  const between = (a: number, b: number): number => {
    const key = Math.min(a, b) * corners + Math.max(a, b);
    let k = made.get(key);
    if (k !== undefined) return k;
    const t = val[a]! / (val[a]! - val[b]!);
    k = at.length / 3;
    const n = [0, 1, 2].map((j) => to[a * 3 + j]! + (to[b * 3 + j]! - to[a * 3 + j]!) * t);
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (let j = 0; j < 3; j++) {
      at.push(at[a * 3 + j]! + (at[b * 3 + j]! - at[a * 3 + j]!) * t);
      to.push(n[j]! / l);
    }
    made.set(key, k);
    return k;
  };
  const out: number[] = [];
  for (let i = 0; i < tri.length; i += 3) {
    const p = [tri[i]!, tri[i + 1]!, tri[i + 2]!];
    const up = p.map((q) => val[q]! >= 0);
    // the corner that is alone on its side
    const k = [0, 1, 2].find((j) => up[j] !== up[(j + 1) % 3] && up[j] !== up[(j + 2) % 3]);
    if (k === undefined) {
      out.push(...p);
      continue;
    }
    const [a, b, c] = [p[k]!, p[(k + 1) % 3]!, p[(k + 2) % 3]!];
    const [ab, ac] = [between(a, b), between(a, c)];
    out.push(a, ab, ac, ab, b, c, ab, c, ac);
  }
  net.tri = out;
}
