/**
 * Builds the park's models in code (pure, no GPU): painted triangles plus ink lines.
 *
 * - Round shapes (balls, tubes, limbs) get their outline from the renderer, which draws the same
 *   shape once more, grown a little, in ink (`HULL`): each vertex carries the direction to grow in.
 * - Flat shapes (boxes, planks) get explicit ink lines along their edges.
 * - Every vertex belongs to one bone (0 = the model itself); people move by turning bones. What bends
 *   without a seam goes along with the bone before it as well (bones.ts, `JOINT`): the number of the
 *   bone has a part behind the point then, how much of the way.
 */
import { apply, applyDir, cross, ident, mul, norm, rgb, sub, trs, type M4, type V3 } from './math';

/** floats per vertex: position 3, normal 3, hull direction 3, colour 3, (flat, outline, bone, paint) */
export const VERT = 16;
/** floats per line: a 3, b 3, colour 3, (width px at a, at b, bone, seed) */
export const LINE = 13;

/** how a surface takes paint: ordinary things / the lawn (big soft patches) / water / unlit / wood (long grain) / sand (fine specks) */
export const PAINT = { thing: 0, lawn: 1, water: 2, unlit: 3, wood: 4, sand: 5 } as const;

export interface MeshData {
  verts: Float32Array;
  lines: Float32Array;
  /** the same surfaces with fewer corners (`AFAR`), for a look from further away; the lines are the same ones */
  afar?: Float32Array;
  /** from this bone on it is things in the hands: most of the time they are not there, and then nobody draws them */
  held?: number;
}

export interface Ring {
  y: number;
  rx: number;
  rz?: number;
  cx?: number;
  cz?: number;
}
export type Col = string | V3;
const ZERO: V3 = [0, 0, 0];
const C = (c: Col): V3 => (typeof c === 'string' ? rgb(c) : c);

export const INK = '#54473e';
/** a line whose number is larger than this ends the ground; below 0: it is only for a close look */
export const RIM = 5000;

/** how far a round thing may be flattened between two corners, metres: at 0.003 one still saw the corners up close */
const BEND = 0.001;
/** so many corners make something of this radius round, however close one looks */
export const around = (r: number): number => Math.max(8, corners(r, BEND));
const corners = (r: number, bend: number): number => Math.ceil(Math.PI / Math.acos(1 - Math.min(0.4, bend / r)));
/**
 * Up to `NEARBY` CSS px a metre, that is while the whole island is in sight, `AFAR` metres are as many
 * px as 0.003 are from the closest: with corners for that, everything is round enough there.
 * Otherwise the island would be made of triangles smaller than a pixel, and those cost a small
 * graphics chip more than all the paint.
 */
export const NEARBY = 70;
export const AFAR = (0.003 * 260) / NEARBY;

/** a list of numbers that grows */
class Pile {
  data: Float32Array;
  n = 0;
  constructor(size: number) {
    this.data = new Float32Array(size);
  }
  /** where the next `more` numbers go */
  next(more: number): number {
    const at = this.n;
    this.n += more;
    if (this.n > this.data.length) {
      const old = this.data;
      this.data = new Float32Array(Math.max(this.n, old.length * 2));
      this.data.set(old);
    }
    return at;
  }
}
/** `fine` points for each one but the last, on a curve through all of them */
function between(pts: readonly V3[], thick: readonly number[], fine: number): [V3[], number[]] {
  const all = pts.map((p, i) => [...p, thick[i]!]);
  const at = (i: number): number[] => all[Math.max(0, Math.min(all.length - 1, i))]!;
  const out: number[][] = [];
  for (let i = 0; i + 1 < all.length; i++)
    for (let k = 0; k < fine; k++) {
      const t = k / fine;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      out.push(b.map((q, j) => q + 0.5 * t * (c[j]! - a[j]! + t * (2 * a[j]! - 5 * q + 4 * c[j]! - d[j]! + t * (3 * (q - c[j]!) + d[j]! - a[j]!)))));
    }
  out.push(at(all.length - 1));
  return [out.map((q): V3 => [q[0]!, q[1]!, q[2]!]), out.map((q) => Math.max(0.001, q[3]!))];
}
/** the corners of one round surface, each worked out once */
const net = new Pile(64 * VERT);

export class Mesher {
  private readonly v = new Pile(4096 * VERT);
  private readonly l = new Pile(256 * LINE);
  private m: M4 = ident();
  private readonly stack: M4[] = [];
  bone = 0;
  /** outline strength of round shapes, 0 = none */
  outline = 1;
  paint: number = PAINT.thing;
  /** width of edge lines, CSS px */
  ink = 1.1;
  inkColor: Col = INK;
  private seed = 1;

  /** `bend`: how far round things may be flattened (`AFAR`); 0: they get the corners they ask for */
  constructor(
    readonly rnd: () => number = Math.random,
    private readonly bend = 0
  ) {}
  /** so many corners instead of `n` around something of radius `r`; bumps bend more tightly than what they are on */
  private some(n: number, r: number, bumpy = false): number {
    if (!this.bend) return n;
    return Math.min(n, Math.max(8, corners(r * Math.hypot(this.m[0]!, this.m[1]!, this.m[2]!), bumpy ? this.bend / 5 : this.bend / 2)));
  }
  /** the rows a ball gets from top to bottom, when `n` are asked for: that is half of the way around */
  rows(n: number, r: number, bumpy = false): number {
    return Math.ceil(this.some(n * 2, r, bumpy) / 2);
  }

  /** run `fn` with everything it adds placed at (x, y, z), turned and scaled */
  at(x: number, y: number, z: number, fn: () => void, ry = 0, rx = 0, rz = 0, s = 1, sy = s): this {
    this.stack.push(this.m);
    this.m = mul(this.m, trs(x, y, z, ry, rx, rz, s, sy));
    fn();
    this.m = this.stack.pop()!;
    return this;
  }

  private vert(p: V3, n: V3, h: V3, c: V3, flat: number, outline: number, to = this.v): void {
    const a = apply(this.m, p[0], p[1], p[2]);
    const nn = applyDir(this.m, n[0], n[1], n[2]);
    const hh = h[0] || h[1] || h[2] ? applyDir(this.m, h[0], h[1], h[2]) : h;
    const i = to.next(VERT);
    const o = to.data;
    o[i] = a[0];
    o[i + 1] = a[1];
    o[i + 2] = a[2];
    o[i + 3] = nn[0];
    o[i + 4] = nn[1];
    o[i + 5] = nn[2];
    o[i + 6] = hh[0];
    o[i + 7] = hh[1];
    o[i + 8] = hh[2];
    o[i + 9] = c[0];
    o[i + 10] = c[1];
    o[i + 11] = c[2];
    o[i + 12] = flat;
    o[i + 13] = outline;
    o[i + 14] = this.bone;
    o[i + 15] = this.paint;
  }
  /** a corner of the net once more, as part of a triangle; `c`: in another colour */
  private again(k: number, c?: V3): void {
    const i = this.v.next(VERT);
    const o = this.v.data;
    const from = net.data;
    for (let j = 0, at = k * VERT; j < VERT; j++) o[i + j] = from[at + j]!;
    if (!c) return;
    o[i + 9] = c[0];
    o[i + 10] = c[1];
    o[i + 11] = c[2];
  }

  /** a corner of a shape made elsewhere (clay.ts), in the space of its bone; `bone`: see above */
  corner(p: V3, n: V3, c: V3, bone: number): void {
    const own = this.bone;
    this.bone = bone;
    this.vert(p, n, n, c, 0, this.outline);
    this.bone = own;
  }

  tri(a: V3, b: V3, c: V3, col: Col): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const k = C(col);
    const z: V3 = [0, 0, 0];
    this.vert(a, n, z, k, 1, 0);
    this.vert(b, n, z, k, 1, 0);
    this.vert(c, n, z, k, 1, 0);
  }
  /** a triangle that takes the light as if it looked toward `n`: something thin that lies on a round thing */
  leaf(a: V3, b: V3, c: V3, n: V3, col: Col, flat = 0): void {
    const k = C(col);
    for (const p of [a, b, c]) this.vert(p, n, ZERO, k, flat, 0);
  }
  quad(a: V3, b: V3, c: V3, d: V3, col: Col): void {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  /** a smooth surface through rows of points: along a row to the right, from row to row up, seen from its front. No outline */
  skin(rows: readonly (readonly V3[])[], col: Col): void {
    const n = rows[0]!.length;
    const c = C(col);
    const p = (k: number, i: number): V3 => rows[Math.max(0, Math.min(rows.length - 1, k))]![Math.max(0, Math.min(n - 1, i))]!;
    net.n = 0;
    for (let k = 0; k < rows.length; k++)
      for (let i = 0; i < n; i++) this.vert(p(k, i), norm(cross(sub(p(k, i + 1), p(k, i - 1)), sub(p(k + 1, i), p(k - 1, i)))), ZERO, c, 0, 0, net);
    for (let k = 0; k + 1 < rows.length; k++)
      for (let i = 0; i + 1 < n; i++) for (const q of [k * n + i, k * n + i + 1, (k + 1) * n + i + 1, k * n + i, (k + 1) * n + i + 1, (k + 1) * n + i]) this.again(q);
  }

  /**
   * An ink line; `w` in CSS px, thinner toward the ends when `taper`. `rim`: where the ground ends:
   * seen from low down the ground in front of it would hide the lower half of the stroke. `close`: it is
   * there only for who looks from close by (gpu.ts); from further away many such lines are a blur
   */
  line(pts: readonly V3[], w = this.ink, col: Col = this.inkColor, taper = 0, rim = false, close = false): void {
    const k = C(col);
    const n = pts.length - 1;
    // the pen presses as hard at the end of one piece as where the next begins (gpu.ts: a piece is 3 long)
    this.seed = (this.seed * 1.37 + 0.71) % 97;
    const width = (i: number): number => (taper ? w * (1 - taper * Math.abs((2 * i) / n - 1) ** 2) : w);
    for (let i = 0; i < n; i++) {
      const a = apply(this.m, ...pts[i]!);
      const b = apply(this.m, ...pts[i + 1]!);
      const o = this.l.next(LINE);
      this.l.data.set([a[0], a[1], a[2], b[0], b[1], b[2], k[0], k[1], k[2], width(i), width(i + 1), this.bone, this.seed + i * 3 + (rim ? RIM : close ? -RIM : 0)], o);
    }
  }

  /** a box from its centre; every edge inked */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, col: Col, opts: { top?: Col; ink?: number } = {}): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const top = opts.top ?? col;
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], top);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
    const i = opts.ink ?? this.ink;
    if (i <= 0) return;
    this.line([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [x0, y1, z0]], i);
    this.line([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y0, z0]], i);
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const) this.line([[x, y0, z], [x, y1, z]], i);
  }

  /**
   * A board with round corners (`r`, seen from above) and a rounded edge (`soft`). Its outline comes from the
   * renderer, like that of round things: no hard line runs where two of its sides meet
   */
  slab(cx: number, cy: number, cz: number, w: number, h: number, d: number, r: number, col: Col, opts: { soft?: number; top?: Col } = {}): void {
    const e = Math.min(opts.soft ?? h * 0.35, h / 2, r);
    const steps = this.bend ? 2 : 5;
    const [c, top] = [C(col), C(opts.top ?? col)];
    const o = this.outline;
    const rim: [number, number, number, number][] = [];
    for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const)
      for (let i = 0; i <= steps; i++) {
        const a = (from + i / steps) * (Math.PI / 2);
        rim.push([cx + sx * (w / 2 - r), cz + sz * (d / 2 - r), Math.cos(a), Math.sin(a)]);
      }
    const n = rim.length;
    // height, how far in, and how much it looks up
    const rows = [[-h / 2, e, -0.92], [-h / 2 + e * 0.3, e * 0.3, -0.6], [-h / 2 + e, 0, 0], [h / 2 - e, 0, 0], [h / 2 - e * 0.3, e * 0.3, 0.6], [h / 2, e, 0.92]] as const;
    net.n = 0;
    for (const [y, inn, up] of rows)
      for (const [x, z, cs, sn] of rim) {
        const q = norm([cs * Math.sqrt(1 - up * up), up, sn * Math.sqrt(1 - up * up)]);
        this.vert([x + cs * (r - inn), cy + y, z + sn * (r - inn)], q, q, up > 0.5 ? top : c, 0, o, net);
      }
    for (let k = 0; k + 1 < rows.length; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        for (const q of [k * n + i, (k + 1) * n + j, k * n + j, k * n + i, (k + 1) * n + i, (k + 1) * n + j]) this.again(q);
      }
    for (const up of [1, -1]) {
      const at = (i: number): V3 => {
        const [x, z, cs, sn] = rim[i % n]!;
        return [x + cs * (r - e), cy + (up * h) / 2, z + sn * (r - e)];
      };
      const out = (i: number): V3 => [rim[i % n]![2], 0, rim[i % n]![3]];
      const [k, up3]: [V3, V3] = [up > 0 ? top : c, [0, up, 0]];
      for (let i = 0; i < n; i++) {
        const [a, b] = up > 0 ? [i + 1, i] : [i, i + 1];
        this.vert([cx, cy + (up * h) / 2, cz], up3, ZERO, k, 1, o);
        this.vert(at(a), up3, out(a), k, 1, o);
        this.vert(at(b), up3, out(b), k, 1, o);
      }
    }
  }

  /** an upright solid over an outline in the ground plane (counter-clockwise seen from above, x right / z down) */
  prism(pts: readonly (readonly [number, number])[], y0: number, y1: number, top: Col, side: Col, ink = this.ink): void {
    let cx = 0;
    let cz = 0;
    for (const p of pts) {
      cx += p[0] / pts.length;
      cz += p[1] / pts.length;
    }
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      this.tri([cx, y1, cz], [a[0], y1, a[1]], [b[0], y1, b[1]], top);
      if (y1 > y0) this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], side);
    }
    if (ink > 0) {
      const loop = [...pts, pts[0]!];
      this.line(loop.map((p): V3 => [p[0], y1, p[1]]), ink);
      if (y1 - y0 > 0.02) this.line(loop.map((p): V3 => [p[0], y0, p[1]]), ink);
    }
  }

  /** round solid along y through rings; colour per ring height */
  tube(rings: readonly Ring[], col: Col | ((y: number) => Col), opts: { n?: number; capTop?: boolean; capBottom?: boolean; edge?: number } = {}): void {
    const n = this.some(opts.n ?? 12, rings.reduce((r, k) => Math.max(r, k.rx, k.rz ?? 0), 0));
    // the last step round ends exactly where the first began
    const turn = (i: number): number => ((i % n) / n) * Math.PI * 2;
    const at = (r: Ring, i: number): V3 => {
      const a = turn(i);
      return [(r.cx ?? 0) + Math.cos(a) * r.rx, r.y, (r.cz ?? 0) + Math.sin(a) * (r.rz ?? r.rx)];
    };
    const nor = (k: number, i: number): V3 => {
      const r = rings[k]!;
      // a ring that is only a point: the tip
      if (r.rx < 1e-6) return [0, k ? 1 : -1, 0];
      const a = turn(i);
      const lo = rings[Math.max(0, k - 1)]!;
      const hi = rings[Math.min(rings.length - 1, k + 1)]!;
      // where the rings go down again it is the inside of something open: it looks to the middle
      const down = hi.y - lo.y < -1e-4 ? -1 : 1;
      const slope = (lo.rx - hi.rx) / Math.max(1e-4, down * (hi.y - lo.y));
      return norm([down * Math.cos(a) * (r.rz ?? r.rx), slope * Math.min(r.rx, 1) || 0, down * Math.sin(a) * r.rx]);
    };
    const o = this.outline;
    net.n = 0;
    for (let k = 0; k < rings.length; k++)
      for (let i = 0; i < n; i++) {
        const q = nor(k, i);
        this.vert(at(rings[k]!, i), q, q, ZERO, 0, o, net);
      }
    for (let k = 0; k + 1 < rings.length; k++) {
      const A = rings[k]!;
      const B = rings[k + 1]!;
      const c = C(typeof col === 'function' ? col((A.y + B.y) / 2) : col);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [a0, a1, b0, b1] = [k * n + i, k * n + j, (k + 1) * n + i, (k + 1) * n + j];
        if (A.rx >= 1e-6) {
          this.again(a0, c);
          this.again(b1, c);
          this.again(a1, c);
        }
        if (B.rx < 1e-6) continue;
        this.again(a0, c);
        this.again(b0, c);
        this.again(b1, c);
      }
    }
    const cap = (r: Ring, up: number): void => {
      const c = C(typeof col === 'function' ? col(r.y) : col);
      const mid: V3 = [r.cx ?? 0, r.y, r.cz ?? 0];
      const nn: V3 = [0, up, 0];
      for (let i = 0; i < n; i++) {
        const a = at(r, i);
        const b = at(r, i + 1);
        const ha = norm(sub(a, mid));
        const hb = norm(sub(b, mid));
        this.vert(mid, nn, [0, 0, 0], c, 1, this.outline);
        if (up > 0) {
          this.vert(b, nn, hb, c, 1, this.outline);
          this.vert(a, nn, ha, c, 1, this.outline);
        } else {
          this.vert(a, nn, ha, c, 1, this.outline);
          this.vert(b, nn, hb, c, 1, this.outline);
        }
      }
    };
    if (opts.capTop !== false) cap(rings[rings.length - 1]!, 1);
    if (opts.capBottom !== false) cap(rings[0]!, -1);
    if (opts.edge) {
      const r = rings[rings.length - 1]!;
      const loop: V3[] = [];
      for (let i = 0; i <= n; i++) loop.push(at(r, i));
      this.line(loop, opts.edge);
    }
  }

  /**
   * An ellipsoid. `limit(phi)` (radians from the top, phi = 0 toward +z) keeps only a cap: hair, hats.
   * `bump(theta, phi)` scales the radius. `lean` pulls the shading normal toward the direction from a
   * common centre, so a crown of many balls is shaded as one mass. `inside(p)`: the numbers (bits) of
   * the other balls this point is well inside of: what lies in one of them is never seen, and left out.
   */
  ball(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    col: Col,
    opts: { nLon?: number; nLat?: number; limit?: (phi: number) => number; bump?: (theta: number, phi: number) => number; lean?: { c: V3; k: number }; inside?: (p: V3) => number } = {}
  ): void {
    const nLon = this.some(opts.nLon ?? 14, Math.max(rx, rz), !!opts.bump);
    const nLat = this.rows(opts.nLat ?? 9, Math.max(rx, ry, rz), !!opts.bump);
    const c = C(col);
    // at the very top (and bottom) all directions meet in one point, however bumpy it is around it
    let tip = 1;
    if (opts.bump) {
      tip = 0;
      for (let i = 0; i < nLon; i++) tip += opts.bump(0, (i / nLon) * Math.PI * 2) / nLon;
    }
    const P = (i: number, j: number): V3 => {
      const phi = ((i % nLon) / nLon) * Math.PI * 2;
      const th = (j / nLat) * (opts.limit ? opts.limit(phi > Math.PI ? phi - Math.PI * 2 : phi) : Math.PI);
      if (j === 0) return [cx, cy + ry * tip, cz];
      if (j === nLat && !opts.limit) return [cx, cy - ry * (opts.bump ? opts.bump(Math.PI, 0) : 1), cz];
      const k = opts.bump ? opts.bump(th, phi) : 1;
      return [cx + Math.sin(phi) * Math.sin(th) * rx * k, cy + Math.cos(th) * ry * k, cz + Math.cos(phi) * Math.sin(th) * rz * k];
    };
    const hull = (p: V3): V3 => norm([(p[0] - cx) / (rx * rx), (p[1] - cy) / (ry * ry), (p[2] - cz) / (rz * rz)]);
    const shade = (p: V3, h: V3): V3 => {
      const L = opts.lean;
      if (!L) return h;
      const d = norm(sub(p, L.c));
      return norm([h[0] + (d[0] - h[0]) * L.k, h[1] + (d[1] - h[1]) * L.k, h[2] + (d[2] - h[2]) * L.k]);
    };
    net.n = 0;
    const lost: number[] = [];
    for (let j = 0; j <= nLat; j++)
      for (let i = 0; i < nLon; i++) {
        const p = P(i, j);
        const h = hull(p);
        this.vert(p, shade(p, h), h, c, 0, this.outline, net);
        lost.push(opts.inside ? opts.inside(p) : 0);
      }
    for (let j = 0; j < nLat; j++) {
      for (let i = 0; i < nLon; i++) {
        const next = (i + 1) % nLon;
        const [a, b, d, e] = [j * nLon + i, (j + 1) * nLon + i, (j + 1) * nLon + next, j * nLon + next];
        if (j > 0 && !(lost[a]! & lost[d]! & lost[e]!)) {
          this.again(a);
          this.again(d);
          this.again(e);
        }
        if ((j < nLat - 1 || opts.limit) && !(lost[a]! & lost[b]! & lost[d]!)) {
          this.again(a);
          this.again(b);
          this.again(d);
        }
      }
    }
  }

  /** a bent thing through points, so thick at each of them; closed with a small tip at both ends. `fine`: a curve of so many pieces from each to the next, seen from close by */
  hose(way_: readonly V3[], thick_: readonly number[], col: Col, sides = 9, fine = 1): void {
    const [pts, thick] = this.bend || fine < 2 ? [way_, thick_] : between(way_, thick_, fine);
    const n = this.some(sides, Math.max(...thick));
    const c = C(col);
    const last = pts.length - 1;
    const way = (k: number): V3 => norm(sub(pts[Math.min(last, k + 1)]!, pts[Math.max(0, k - 1)]!));
    net.n = 0;
    // each ring is turned as little as can be against the one before: nothing twists
    let e: V3 = Math.abs(way(0)[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    for (let k = 0; k <= last; k++) {
      const d = way(k);
      const s = e[0] * d[0] + e[1] * d[1] + e[2] * d[2];
      e = norm([e[0] - d[0] * s, e[1] - d[1] * s, e[2] - d[2] * s]);
      const u = cross(e, d);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const q: V3 = [0, 1, 2].map((j) => e[j]! * Math.cos(a) + u[j]! * Math.sin(a)) as [number, number, number];
        this.vert([0, 1, 2].map((j) => pts[k]![j]! + q[j]! * thick[k]!) as [number, number, number], q, q, c, 0, this.outline, net);
      }
    }
    for (const k of [0, last]) {
      const d = way(k);
      const out = k ? 1 : -1;
      const tip = d.map((x) => x * out) as [number, number, number];
      this.vert([0, 1, 2].map((j) => pts[k]![j]! + tip[j]! * thick[k]! * 0.7) as [number, number, number], tip, tip, c, 0, this.outline, net);
    }
    const [from, to] = [(last + 1) * n, (last + 1) * n + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      for (const q of [from, i, j, to, last * n + j, last * n + i]) this.again(q);
      for (let k = 0; k < last; k++) for (const q of [k * n + i, (k + 1) * n + j, k * n + j, k * n + i, (k + 1) * n + i, (k + 1) * n + j]) this.again(q);
    }
  }

  /** a rounded limb from a to b */
  limb(a: V3, b: V3, ra: number, rb: number, col: Col, n = 9): void {
    const d = sub(b, a);
    const len = Math.hypot(d[0], d[1], d[2]);
    const rx = Math.acos(Math.max(-1, Math.min(1, d[1] / (len || 1))));
    const ry = Math.atan2(d[0], d[2]);
    // its ends are half balls
    const steps = this.bend ? 2 : 4;
    const ends = Array.from({ length: steps }, (_, i) => [Math.sin((i / steps) * (Math.PI / 2)), Math.cos((i / steps) * (Math.PI / 2))] as const);
    this.at(
      a[0],
      a[1],
      a[2],
      () =>
        this.tube(
          [
            ...ends.map(([out, up]): Ring => ({ y: -ra * up, rx: ra * out })),
            { y: 0, rx: ra },
            { y: len, rx: rb },
            ...ends.map(([out, up]): Ring => ({ y: len + rb * up, rx: rb * out })).reverse()
          ],
          col,
          { n, capTop: false, capBottom: false }
        ),
      ry,
      rx
    );
  }

  build(): MeshData {
    return { verts: this.v.data.slice(0, this.v.n), lines: this.l.data.slice(0, this.l.n) };
  }
}
