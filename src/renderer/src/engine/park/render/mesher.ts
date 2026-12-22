/**
 * Builds the park's models in code (pure, no GPU): painted triangles plus ink lines.
 *
 * - Round shapes (balls, tubes, limbs) get their outline from the renderer, which draws the same
 *   shape once more, grown a little, in ink (`HULL`): each vertex carries the direction to grow in.
 * - Flat shapes (boxes, planks) get explicit ink lines along their edges.
 * - Every vertex belongs to one bone (0 = the model itself); people move by turning bones.
 */
import { apply, applyDir, cross, dot, ident, mul, norm, rgb, sub, trs, VF, type M4, type V3 } from './math';

/** floats per vertex: position 3, normal 3, hull direction 3, colour 3, (flat, outline, bone, paint) */
export const VERT = 16;
/** floats per line: a 3, b 3, colour 3, (width px at a, at b, bone, seed) */
export const LINE = 13;

/** how a surface takes paint: ordinary things / the lawn (big soft patches) / water / unlit */
export const PAINT = { thing: 0, lawn: 1, water: 2, unlit: 3 } as const;

export interface MeshData {
  verts: Float32Array;
  lines: Float32Array;
}

export interface Ring {
  y: number;
  rx: number;
  rz?: number;
  cx?: number;
  cz?: number;
}
export type Col = string | V3;
const C = (c: Col): V3 => (typeof c === 'string' ? rgb(c) : c);

export const INK = '#3b342f';

export class Mesher {
  private readonly v: number[] = [];
  private readonly l: number[] = [];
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

  constructor(readonly rnd: () => number = Math.random) {}

  /** run `fn` with everything it adds placed at (x, y, z), turned and scaled */
  at(x: number, y: number, z: number, fn: () => void, ry = 0, rx = 0, rz = 0, s = 1, sy = s): this {
    this.stack.push(this.m);
    this.m = mul(this.m, trs(x, y, z, ry, rx, rz, s, sy));
    fn();
    this.m = this.stack.pop()!;
    return this;
  }

  private vert(p: V3, n: V3, h: V3, c: V3, flat: number, outline: number): void {
    const a = apply(this.m, p[0], p[1], p[2]);
    const nn = applyDir(this.m, n[0], n[1], n[2]);
    const hh = h[0] || h[1] || h[2] ? applyDir(this.m, h[0], h[1], h[2]) : h;
    this.v.push(a[0], a[1], a[2], nn[0], nn[1], nn[2], hh[0], hh[1], hh[2], c[0], c[1], c[2], flat, outline, this.bone, this.paint);
  }

  tri(a: V3, b: V3, c: V3, col: Col): void {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const k = C(col);
    const z: V3 = [0, 0, 0];
    this.vert(a, n, z, k, 1, 0);
    this.vert(b, n, z, k, 1, 0);
    this.vert(c, n, z, k, 1, 0);
  }
  quad(a: V3, b: V3, c: V3, d: V3, col: Col): void {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }

  /** an ink line; `w` in CSS px, thinner toward the ends when `taper` */
  line(pts: readonly V3[], w = this.ink, col: Col = this.inkColor, taper = 0): void {
    const k = C(col);
    const n = pts.length - 1;
    const width = (i: number): number => (taper ? w * (1 - taper * Math.abs((2 * i) / n - 1) ** 2) : w);
    for (let i = 0; i < n; i++) {
      const a = apply(this.m, ...pts[i]!);
      const b = apply(this.m, ...pts[i + 1]!);
      this.l.push(a[0], a[1], a[2], b[0], b[1], b[2], k[0], k[1], k[2], width(i), width(i + 1), this.bone, (this.seed = (this.seed * 1.37 + 0.71) % 97));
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
    const n = opts.n ?? 12;
    const at = (r: Ring, i: number): V3 => {
      const a = (i / n) * Math.PI * 2;
      return [(r.cx ?? 0) + Math.cos(a) * r.rx, r.y, (r.cz ?? 0) + Math.sin(a) * (r.rz ?? r.rx)];
    };
    const nor = (k: number, i: number): V3 => {
      const a = (i / n) * Math.PI * 2;
      const lo = rings[Math.max(0, k - 1)]!;
      const hi = rings[Math.min(rings.length - 1, k + 1)]!;
      const slope = (lo.rx - hi.rx) / Math.max(1e-4, hi.y - lo.y);
      return norm([Math.cos(a) * (rings[k]!.rz ?? rings[k]!.rx), slope * Math.min(rings[k]!.rx, 1) || 0, Math.sin(a) * rings[k]!.rx].map((v, j) => (j === 1 ? v * 1 : v)) as unknown as V3);
    };
    for (let k = 0; k + 1 < rings.length; k++) {
      const A = rings[k]!;
      const B = rings[k + 1]!;
      const c = C(typeof col === 'function' ? col((A.y + B.y) / 2) : col);
      for (let i = 0; i < n; i++) {
        const n00 = nor(k, i);
        const n01 = nor(k, i + 1);
        const n10 = nor(k + 1, i);
        const n11 = nor(k + 1, i + 1);
        const p00 = at(A, i);
        const p01 = at(A, i + 1);
        const p10 = at(B, i);
        const p11 = at(B, i + 1);
        const o = this.outline;
        this.vert(p00, n00, n00, c, 0, o);
        this.vert(p11, n11, n11, c, 0, o);
        this.vert(p01, n01, n01, c, 0, o);
        this.vert(p00, n00, n00, c, 0, o);
        this.vert(p10, n10, n10, c, 0, o);
        this.vert(p11, n11, n11, c, 0, o);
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
   * common centre, so a crown of many balls is shaded as one mass.
   */
  ball(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    col: Col,
    opts: { nLon?: number; nLat?: number; limit?: (phi: number) => number; bump?: (theta: number, phi: number) => number; lean?: { c: V3; k: number } } = {}
  ): void {
    const nLon = opts.nLon ?? 14;
    const nLat = opts.nLat ?? 9;
    const c = C(col);
    const P = (i: number, j: number): V3 => {
      const phi = (i / nLon) * Math.PI * 2;
      const th = (j / nLat) * (opts.limit ? opts.limit(phi > Math.PI ? phi - Math.PI * 2 : phi) : Math.PI);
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
    const put = (p: V3): void => {
      const h = hull(p);
      this.vert(p, shade(p, h), h, c, 0, this.outline);
    };
    for (let j = 0; j < nLat; j++) {
      for (let i = 0; i < nLon; i++) {
        const a = P(i, j);
        const b = P(i, j + 1);
        const d = P(i + 1, j + 1);
        const e = P(i + 1, j);
        if (j > 0) {
          put(a);
          put(d);
          put(e);
        }
        if (j < nLat - 1 || opts.limit) {
          put(a);
          put(b);
          put(d);
        }
      }
    }
  }

  /** a rounded limb from a to b */
  limb(a: V3, b: V3, ra: number, rb: number, col: Col, n = 9): void {
    const d = sub(b, a);
    const len = Math.hypot(d[0], d[1], d[2]);
    const rx = Math.acos(Math.max(-1, Math.min(1, d[1] / (len || 1))));
    const ry = Math.atan2(d[0], d[2]);
    const q = 0.7071;
    this.at(
      a[0],
      a[1],
      a[2],
      () =>
        this.tube(
          [
            { y: -ra, rx: ra * 0.12 },
            { y: -ra * q, rx: ra * q },
            { y: 0, rx: ra },
            { y: len, rx: rb },
            { y: len + rb * q, rx: rb * q },
            { y: len + rb, rx: rb * 0.12 }
          ],
          col,
          { n, capTop: false, capBottom: false }
        ),
      ry,
      rx
    );
  }

  /** little curved leaf marks on the visible side of a ball */
  leafMarks(cx: number, cy: number, cz: number, r: number, count: number, col: Col, size = 0.12): void {
    const r1 = this.rnd;
    for (let i = 0; i < count; i++) {
      const u = r1() * 2 - 1;
      const a = r1() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const d: V3 = [Math.cos(a) * s, u, Math.sin(a) * s];
      if (-dot(d, VF) < 0.3) continue;
      const t1 = norm(cross(d, [0.2, 1, 0.1]));
      const t2 = cross(d, t1);
      const w = size * (0.7 + r1() * 0.6);
      const sg = r1() < 0.5 ? 1 : -1;
      const pt = (k: number, h: number): V3 => [
        cx + d[0] * r * 1.012 + (t1[0] * k + t2[0] * h * sg) * w,
        cy + d[1] * r * 1.012 + (t1[1] * k + t2[1] * h * sg) * w,
        cz + d[2] * r * 1.012 + (t1[2] * k + t2[2] * h * sg) * w
      ];
      this.line([pt(-1, 0), pt(-0.5, 0.45), pt(0, 0.6), pt(0.5, 0.45), pt(1, 0)], 0.9, col, 0.6);
    }
  }

  build(): MeshData {
    return { verts: new Float32Array(this.v), lines: new Float32Array(this.l) };
  }
}
