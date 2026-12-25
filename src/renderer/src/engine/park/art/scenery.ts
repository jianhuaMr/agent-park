/** Everything in the park that stands still, and the ducks (pure models, no GPU). */
import { mixHex } from '../../core/palette';
import { mulberry32 } from '../../core/rng';
import { AFAR, around, LINE, Mesher, PAINT, VERT, type MeshData, type Ring } from '../render/mesher';
import { cross, dot, norm, type V3 } from '../render/math';
import { cupOn } from './cup';
import { BASKET, BLANKET_W, BENCHES, BLANKETS, BUSHES, edge, EXIT, GATE, LINE_END, PATH, PATH2, POND, ROUND, STONES, TABLE, toLine, TREE, type ParkMap, type Pt, type TreeDef } from '../world/map';

const C = {
  lawn: '#b2c991', lip: '#8fab6e', soil: '#c39c7a', soil2: '#a67f63', sand: '#ece0c8', wood: '#c79f78', wood2: '#a97f5c', dark: '#8a664c',
  leaf: '#8db173', leaf2: '#a3c284', leaf3: '#789d66', mark: '#5f7f50', pine: '#6f9a7c', pine2: '#7faa88', pink: '#ecbcc0', pink2: '#f4d0d0', trunk: '#9c7a60', birch: '#f1ece0', birchLeaf: '#b3cb8c',
  water: '#a5d0d3', stone: '#cfc9c0', stone2: '#b9b4ae', white: '#fbf7ee'
};

const smooth = (pts: readonly Pt[], per = 8): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const d = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const f = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
};

/** counter-clockwise seen from above with x right, z toward the viewer */
const loop = (n: number, f: (a: number, i: number) => Pt): Pt[] => Array.from({ length: n }, (_, i) => f((-i / n) * Math.PI * 2, i));

/** corners of the lawn */
const rims = (map: ParkMap): number => (map.kind === 'park' ? 96 : 48);
/** the i-th corner of the lawn; `s` = 1: on its edge, less inside */
function rimAt(map: ParkMap, i: number, s: number): Pt {
  const n = rims(map);
  const a = (-(i % n) / n) * Math.PI * 2;
  const pw = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v), map.e);
  const k = s * (1 + Math.sin(a * 5 + 1) * 0.008 + Math.sin(a * 9) * 0.006);
  return [pw(Math.cos(a)) * map.A * k, pw(Math.sin(a)) * map.B * k];
}

function island(m: Mesher, map: ParkMap, rnd: () => number): void {
  const n = rims(map);
  const wob = Array.from({ length: n }, () => rnd());
  const at = (i: number, s: number): Pt => rimAt(map, i, s);
  const S = map.kind === 'park' ? 1 : 0.42;
  m.paint = PAINT.lawn;
  for (let i = 0; i < n; i++) {
    const a = at(i, 1);
    const b = at(i + 1, 1);
    m.tri([0, 0, 0], [a[0], 0, a[1]], [b[0], 0, b[1]], C.lawn);
  }
  m.paint = PAINT.thing;
  const layer = (s0: number, y0: (i: number) => number, s1: number, y1: (i: number) => number, col: string): void => {
    for (let i = 0; i < n; i++) {
      const a = at(i, s0);
      const b = at(i + 1, s0);
      const c = at(i + 1, s1);
      const d = at(i, s1);
      m.quad([d[0], y1(i), d[1]], [c[0], y1(i + 1), c[1]], [b[0], y0(i + 1), b[1]], [a[0], y0(i), a[1]], col);
    }
  };
  const lip = (i: number): number => -(0.13 + (wob[i % n]! > 0.5 ? 0.1 : 0) + wob[i % n]! * 0.05) * (S < 1 ? 0.7 : 1);
  const mid = (i: number): number => (-0.62 - wob[(i + 7) % n]! * 0.09) * S;
  const low = (i: number): number => (-0.98 - wob[(i * 5) % n]! * 0.3) * S;
  layer(1, () => 0, 0.999, lip, C.lip);
  // one skin from the grass down: where a layer stood back, paper shone through beside its line
  layer(0.999, lip, 0.985, mid, C.soil);
  layer(0.985, mid, 0.95, low, C.soil2);
  const ring = (s: number, y: (i: number) => number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => [at(i, s)[0], y(i), at(i, s)[1]]);
  m.line(ring(1, () => 0), 1.2, undefined, 0, true);
  m.line(ring(0.999, lip), 0.8, '#5d6b45');
  m.line(ring(0.985, mid), 0.7, '#80604a');
  m.line(ring(0.95, low), 1.2);
  for (let i = 0; i < n; i += 3) {
    if (wob[i]! < 0.45) continue;
    const [x, z] = at(i, 0.992);
    const y = (-0.3 - wob[i]! * 0.2) * S;
    m.ball(x, y, z, 0.1 * (0.6 + S * 0.5), 0.07 * (0.6 + S * 0.5), 0.1 * (0.6 + S * 0.5), C.stone2, round(0.11));
  }
  rock(map, at, n, low);
}

/**
 * What the island floats on: ledges of rock narrowing downward, closed at the bottom, with a few
 * roots hanging out. All of it lies behind the cliff in the opening view (34 degrees): a point `d`
 * inside the edge may be tan(34) * d deeper than the edge, not more.
 */
function rock(map: ParkMap, at: (i: number, s: number) => Pt, n: number, low: (i: number) => number): void {
  const m = extra;
  const step = map.kind === 'park' ? 3 : 4;
  const k = n / step;
  const top = map.kind === 'park' ? -0.98 : -0.98 * 0.42;
  const deep = (s: number, q: number): number => top - Math.tan((34 * Math.PI) / 180) * map.B * (0.95 - s) * q;
  const dice = Array.from({ length: k * 9 }, () => far());
  const ring = (row: number, s: number, q: number, rough: number): V3[] =>
    Array.from({ length: k }, (_, i): V3 => {
      const t = s + (dice[row * k + i]! - 0.5) * rough;
      const [x, z] = at(i * step, t);
      return [x, deep(t, q - dice[((row + 3) % 9) * k + ((i * 5) % k)]! * 0.1), z];
    });
  // walls drop, ledges run inward; the shade below the island is cool, so the paint is warm
  const rows = [ring(0, 0.88, 0.35, 0.02), ring(1, 0.83, 0.86, 0.04), ring(2, 0.7, 0.52, 0.04), ring(3, 0.63, 0.86, 0.06), ring(4, 0.48, 0.62, 0.05), ring(5, 0.4, 0.84, 0.07), ring(6, 0.24, 0.76, 0.06), ring(7, 0.15, 0.82, 0.05)];
  const cols = ['#a17f5e', '#cba47e', '#9d7f64', '#c5a283', '#9a7f69', '#bfa186', '#957f6c', '#b89d85'];
  // from the finer edge of the cliff to the first ledge
  const rim = (i: number): V3 => [at(i, 0.95)[0], low(i), at(i, 0.95)[1]];
  const half = Math.ceil(step / 2);
  for (let i = 0; i < k; i++) {
    const [c, d] = [rows[0]![i]!, rows[0]![(i + 1) % k]!];
    for (let q = 0; q < step; q++) m.tri(q < half ? c : d, rim(i * step + q + 1), rim(i * step + q), cols[0]!);
    m.tri(c, d, rim(i * step + half), cols[0]!);
  }
  for (let r = 0; r + 1 < rows.length; r++)
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      m.quad(rows[r + 1]![i]!, rows[r + 1]![j]!, rows[r]![j]!, rows[r]![i]!, cols[r + 1]!);
    }
  const last = rows[rows.length - 1]!;
  for (let i = 0; i < k; i++) m.tri([0, deep(0, 0.74), 0], last[(i + 1) % k]!, last[i]!, cols[6]!);
  // ink under each ledge, where one layer ends and the next begins
  rows.forEach((row, r) => r && m.line([...row, row[0]!], r % 2 ? 0.9 : 0.6, r % 2 ? '#5d4c42' : '#80604a'));
  // roots: out of the cliff and over the ledges in one long bend, with a thinner one that leaves it half way
  const roots = map.kind === 'park' ? 8 : 4;
  const along = (i: number, s: number): Pt => {
    const [p, q, t] = [at(Math.floor(i + n) % n, s), at(Math.floor(i + n + 1) % n, s), i - Math.floor(i)];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  m.outline = 0.6;
  for (let r = 0; r < roots; r++) {
    const from = ((r + 0.3 + far() * 0.4) / roots) * n;
    const w = map.B * 0.0085 * (0.85 + far() * 0.4);
    const way = (far() < 0.5 ? -1 : 1) * (n / 48);
    const long = 0.8 + far() * 0.35;
    // how far around, how far in, how deep: t = 0 in the cliff, 1 = the tip
    const pt = (t: number, off: number): V3 => {
      const s = 0.945 - 0.23 * long * t;
      const [x, z] = along(from + way * (Math.sin(t * 2.6) * 0.8 + off), s);
      return [x, deep(s, 0.02 + 0.74 * Math.sin((Math.min(1, t * 1.15) * Math.PI) / 2)), z];
    };
    const hose = (t0: number, t1: number, w0: number, off: number): void => {
      const u = Array.from({ length: 13 }, (_, j) => j / 12);
      m.hose(u.map((t) => pt(t0 + (t1 - t0) * t, off * t ** 1.3)), u.map((t) => w0 * (1 - 0.75 * t)), '#b08c6c', around(w0));
    };
    hose(0, 1, w, 0);
    hose(0.4, 0.85, w * 0.55, -(1 + far() * 0.6));
  }
  m.outline = 1;
}

/** a way over the lawn: sand between two uneven edges, ending where the lawn ends */
interface Way {
  L: Pt[];
  R: Pt[];
  y: number;
}
function wayAlong(map: ParkMap, pts: readonly Pt[], w: number, y: number, rnd: () => number): Way {
  const L: Pt[] = [];
  const R: Pt[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    const k = w / 2 + (rnd() - 0.5) * 0.09;
    L.push([p[0] + nx * k, p[1] + nz * k]);
    R.push([p[0] - nx * k, p[1] - nz * k]);
  });
  // where it leaves the island it goes a little further, and is cut off at the edge
  for (const S of [L, R])
    for (const [end, next] of [[0, 1], [S.length - 1, S.length - 2]] as const) {
      const [p, q] = [S[end]!, S[next]!];
      if (edge(map, p[0], p[1]) < 0.94) continue;
      const l = Math.hypot(p[0] - q[0], p[1] - q[1]);
      S[end] = [p[0] + ((p[0] - q[0]) / l) * 0.4, p[1] + ((p[1] - q[1]) / l) * 0.4];
    }
  return { L: bent(L), R: bent(R), y };
}
/** the same points with a curve between them instead of corners */
function bent(S: readonly Pt[]): Pt[] {
  const at = (i: number): Pt => S[Math.max(0, Math.min(S.length - 1, i))]!;
  const out: Pt[] = [];
  for (let i = 0; i + 1 < S.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < BENT; k++) {
      const t = k / BENT;
      const on = (j: 0 | 1): number => b[j] + 0.5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j])));
      out.push([on(0), on(1)]);
    }
  }
  out.push(at(S.length - 1));
  return out;
}
const BENT = 4;
/** the sand between its edges, and the edges, but not across the way it runs into */
function ribbon(m: Mesher, map: ParkMap, { L, R, y }: Way, other: Way): void {
  // at the end of the lawn it lies flat: nothing stands out over its edge
  const up = (p: Pt): V3 => {
    const t = Math.max(0, Math.min(1, (edge(map, p[0], p[1]) - 0.9) / 0.08));
    return [p[0], y + (0.003 - y) * t * t * (3 - 2 * t), p[1]];
  };
  for (let i = 0; i + 1 < L.length; i++) {
    const cut = onLawn(map, [L[i]!, L[i + 1]!, R[i + 1]!, R[i]!]).map(up);
    m.paint = PAINT.sand;
    // painted as level to its very end, where it sinks to the grass: else the brush changes there
    for (let k = 1; k + 1 < cut.length; k++) m.leaf(cut[0]!, cut[k]!, cut[k + 1]!, [0, 1, 0], C.sand, 1);
    m.paint = PAINT.thing;
  }
  for (const S of [L, R]) {
    let run: V3[] = [];
    const end = (): void => {
      if (run.length > 1) m.line(run, 0.7, '#b9a684');
      run = [];
    };
    for (let i = 0; i + 1 < S.length; i++) {
      const [a, b] = [S[i]!, S[i + 1]!];
      const at = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const stops = [0, ...meetings(a, b, other), 1];
      for (let k = 0; k + 1 < stops.length; k++) {
        const [t0, t1] = [stops[k]!, stops[k + 1]!];
        const cut = onWay(other, at((t0 + t1) / 2)) ? [] : onLawn(map, [at(t0), at(t1)]);
        if (cut.length < 2) {
          end();
          continue;
        }
        if (!run.length) run.push(up(cut[0]!));
        run.push(up(cut[1]!));
      }
    }
    end();
  }
}
const turnOf = (a: Pt, b: Pt, p: Pt): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
/** where on the way from `a` (0) to `b` (1) the edges of `w` are crossed, in order */
function meetings(a: Pt, b: Pt, w: Way): number[] {
  const out: number[] = [];
  for (const S of [w.L, w.R])
    for (let i = 0; i + 1 < S.length; i++) {
      const [c, d] = [S[i]!, S[i + 1]!];
      if (turnOf(a, b, c) > 0 === turnOf(a, b, d) > 0) continue;
      const [e, f] = [turnOf(c, d, a), turnOf(c, d, b)];
      if (e > 0 !== f > 0) out.push(e / (e - f));
    }
  return out.sort((x, y) => x - y);
}
function onWay(w: Way, p: Pt): boolean {
  const within = (a: Pt, b: Pt, c: Pt): boolean => {
    const [u, v, x] = [turnOf(a, b, p), turnOf(b, c, p), turnOf(c, a, p)];
    return (u >= 0 && v >= 0 && x >= 0) || (u <= 0 && v <= 0 && x <= 0);
  };
  for (let i = 0; i + 1 < w.L.length; i++) if (within(w.L[i]!, w.L[i + 1]!, w.R[i + 1]!) || within(w.L[i]!, w.R[i + 1]!, w.R[i]!)) return true;
  return false;
}
/** what of a flat piece (or of a line: two points) lies on the lawn */
function onLawn(map: ParkMap, piece: readonly Pt[]): Pt[] {
  let out = [...piece];
  if (piece.every((p) => edge(map, p[0], p[1]) < 0.95)) return out;
  const n = rims(map);
  const [cx, cz] = [0, 1].map((k) => piece.reduce((s, p) => s + p[k as 0 | 1], 0) / piece.length) as [number, number];
  for (let i = 0; i < n; i++) {
    const a = rimAt(map, i, 1);
    const b = rimAt(map, i + 1, 1);
    if (Math.hypot((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cz) > 1.2) continue;
    // the lawn is on the side of the origin
    const side = (p: Pt): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const s0 = Math.sign(side([0, 0]));
    const next: Pt[] = [];
    out.forEach((p, k) => {
      const d = side(p) * s0;
      if (d >= 0) next.push(p);
      if (out.length === 2 && k === 1) return;
      const q = out[(k + 1) % out.length]!;
      const e = side(q) * s0;
      if (d >= 0 === e >= 0) return;
      const t = d / (d - e);
      next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    });
    out = next;
  }
  return out;
}

/** the side the park was painted from (toward the viewer of the opening view) */
const FRONT: V3 = norm([Math.SQRT1_2 * Math.cos((34 * Math.PI) / 180), Math.sin((34 * Math.PI) / 180), Math.SQRT1_2 * Math.cos((34 * Math.PI) / 180)]);
/**
 * What only shows once the island is turned goes into a model of its own, with its own dice: the
 * front keeps every stroke it had. Both are joined in the end.
 */
let far = mulberry32(711);
let extra = new Mesher(far);
/** how round the model is that is made just now: 0, or `AFAR` (mesher.ts) */
let bend = 0;
/** like `m.at`, for both models */
const at2 = (m: Mesher, x: number, y: number, z: number, fn: () => void, ry = 0, s = 1): void => {
  m.at(x, y, z, () => extra.at(x, y, z, fn, ry, 0, 0, s), ry, 0, 0, s);
};
const mark = (m: Mesher, n: number): void => {
  m.bone = extra.bone = n;
};
/** … and to its trunk, its limbs and what hangs in it: they go thin with the leaves, or a stump would stand in the thin place; but only leaves hide somebody */
const HANG = 0.5;
/** corners of a ball of this radius */
const round = (r: number): { nLon: number; nLat: number } => {
  const n = around(r);
  return { nLon: n, nLat: Math.max(6, Math.ceil(n / 2)) };
};

type Bump = (theta: number, phi: number) => number;

/** `p` moved along the opening line of sight onto the surface of a crown ball: the front looks the same, the sides do too */
function onto(p: V3, c: V3, r: number, bump: Bump): V3 {
  const F = FRONT;
  let k = 1.012;
  let q = p;
  for (let n = 0; n < 3; n++) {
    const [a, b] = [r * k, r * k * 0.9];
    const o: V3 = [(p[0] - c[0]) / a, (p[1] - c[1]) / b, (p[2] - c[2]) / a];
    const f: V3 = [F[0] / a, F[1] / b, F[2] / a];
    const A = f[0] * f[0] + f[1] * f[1] + f[2] * f[2];
    const B = o[0] * f[0] + o[1] * f[1] + o[2] * f[2];
    const D = B * B - A * (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - 1);
    const t = (Math.sqrt(Math.max(0, D)) - B) / A;
    q = [p[0] + F[0] * t, p[1] + F[1] * t, p[2] + F[2] * t];
    const u = norm([(q[0] - c[0]) / a, (q[1] - c[1]) / b, (q[2] - c[2]) / a]);
    k = 1.012 * bump(Math.acos(Math.max(-1, Math.min(1, u[1]))), Math.atan2(u[0], u[2]));
  }
  return q;
}

/** little curved leaf marks all over a crown ball: the ones at the front first, exactly where they always were. Without a colour only the dice are thrown: whatever is made after it stays where it was */
function leafMarks(m: Mesher, c: V3, r: number, count: number, col: string | null, size: number, bump: Bump): void {
  for (const back of [false, true]) {
    const dice = back ? far : m.rnd;
    for (let i = 0; i < count; i++) {
      const u = dice() * 2 - 1;
      const a = dice() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const d: V3 = [Math.cos(a) * s, u, Math.sin(a) * s];
      const front = dot(d, FRONT);
      if (back ? front > 0.1 : front < 0.3) continue;
      const t1 = norm(cross(d, [0.2, 1, 0.1]));
      const t2 = cross(d, t1);
      const w = size * (0.7 + dice() * 0.6);
      const sg = dice() < 0.5 ? 1 : -1;
      const pt = (k: number, h: number): V3 => {
        const p: V3 = [d[0] * r * 1.012 + (t1[0] * k + t2[0] * h * sg) * w, d[1] * r * 1.012 + (t1[1] * k + t2[1] * h * sg) * w, d[2] * r * 1.012 + (t1[2] * k + t2[2] * h * sg) * w];
        if (!back) return onto([c[0] + p[0], c[1] + p[1], c[2] + p[2]], c, r, bump);
        const n = norm(p);
        const e = r * 1.012 * bump(Math.acos(n[1]), Math.atan2(n[0], n[2]));
        return [c[0] + n[0] * e, c[1] + n[1] * e * 0.9, c[2] + n[2] * e];
      };
      if (col) (back ? extra : m).line([pt(-1, 0), pt(-0.5, 0.45), pt(0, 0.6), pt(0.5, 0.45), pt(1, 0)], 0.9, col, 0.6);
    }
  }
}

type Balls = readonly (readonly [number, number, number, number])[];
/** the balls of a crown a point lies in, as bits; `k` times their size */
function within(balls: Balls, p: V3, k: number): number {
  let bits = 0;
  balls.forEach((b, i) => {
    if (Math.hypot(p[0] - b[0], (p[1] - b[1]) / 0.9, p[2] - b[2]) < b[3] * k) bits |= 1 << i;
  });
  return bits;
}

/**
 * Leaves all over a crown ball, three by three, a lighter one for each two darker: small painted shapes that lie on it.
 * They have no ink of their own, and none lies where the crown ends: there the ink keeps running
 */
function leaves(m: Mesher, c: V3, r: number, count: number, cols: readonly [string, string], bump: Bump, hidden: (p: V3) => boolean): void {
  const dice = mulberry32(count * 31 + Math.round(c[0] * 97));
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const u = 1 - (2 * (i + 0.5)) / count;
    const s = Math.sqrt(1 - u * u);
    const a = i * golden + (dice() - 0.5) * 0.5;
    const d: V3 = [Math.cos(a) * s, u, Math.sin(a) * s];
    // from below nobody looks at it
    if (u < -0.8) continue;
    const t1 = norm(cross(d, [0.2, 1, 0.1]));
    const t2 = cross(d, t1);
    const turn = dice() * Math.PI * 2;
    const size = 0.05 + dice() * 0.022;
    const on = (x: number, y: number): V3 => {
      const n = norm([d[0] + (t1[0] * x + t2[0] * y) / r, d[1] + (t1[1] * x + t2[1] * y) / r, d[2] + (t1[2] * x + t2[2] * y) / r]);
      const e = r * 1.012 * bump(Math.acos(n[1]), Math.atan2(n[0], n[2]));
      return [c[0] + n[0] * e, c[1] + n[1] * e * 0.9, c[2] + n[2] * e];
    };
    if (hidden(on(0, 0))) continue;
    for (let k = 0; k < 3; k++) {
      const b = turn + (k - 1) * 0.95;
      const [cs, sn] = [Math.cos(b), Math.sin(b)];
      const w = size * (k === 1 ? 1.15 : 0.9);
      const at = (along: number, across: number): V3 => on((cs * along - sn * across) * w, (sn * along + cs * across) * w);
      const rim = [at(0.35, 0), at(0.6, 0.24), at(0.95, 0.38), at(1.3, 0.4), at(1.65, 0.29), at(2.1, 0), at(1.65, -0.29), at(1.3, -0.4), at(0.95, -0.38), at(0.6, -0.24)];
      // whichever way it was laid, it looks outward
      const col = cols[k === 1 ? 0 : 1];
      for (let j = 1; j + 1 < rim.length; j++) {
        const [p, q, z] = [rim[0]!, rim[j]!, rim[j + 1]!];
        const out = dot(cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], [z[0] - p[0], z[1] - p[1], z[2] - p[2]]), d) > 0;
        m.leaf(p, out ? q : z, out ? z : q, d, col);
      }
    }
  }
}

const ROUNDED: Balls = [[0, 1.95, 0, 0.82], [0.62, 1.68, 0.12, 0.55], [-0.6, 1.72, 0.18, 0.56], [0.12, 1.62, 0.56, 0.52], [-0.1, 2.5, -0.05, 0.55], [0.42, 2.25, 0.1, 0.5]];
/** a crown in full leaf: every ball has soft humps, and leaves on them */
function leafy(m: Mesher, balls: Balls, cols: readonly string[]): void {
  let cy = 0;
  for (const b of balls) cy += b[1] / balls.length;
  balls.forEach((b, i) => {
    const bump: Bump = (t, p) => 1 + Math.sin(t) * (Math.sin(p * 6 + i * 1.7 + Math.sin(t * 3 + i)) * 0.032 + Math.sin(p * 10 - t * 7 + i * 2.3) * 0.018) + Math.sin(t * 7 + i * 1.3) * Math.sin(t) * 0.02;
    const col = cols[i % cols.length]!;
    const n = around(b[3]);
    m.ball(b[0], b[1], b[2], b[3], b[3] * 0.9, b[3], col, { nLon: Math.round(n * 1.3), nLat: Math.round(n * 0.65), lean: { c: [0, cy - 0.3, 0], k: 0.55 }, bump, inside: (p) => within(balls, p, 0.93) & ~(1 << i) });
    leafMarks(m, [b[0], b[1], b[2]], b[3], Math.round(26 * b[3] * b[3]), null, 0.085, bump);
    leaves(m, [b[0], b[1], b[2]], b[3], Math.round(125 * b[3] * b[3]), [mixHex(col, '#fff6c9', 0.17), mixHex(col, '#2f5a3c', 0.13)], bump, (p) => (within(balls, p, 0.99) & ~(1 << i)) !== 0);
  });
}

function crown(m: Mesher, balls: Balls, cols: readonly string[], vein: string, marks: number): void {
  let cy = 0;
  for (const b of balls) cy += b[1] / balls.length;
  balls.forEach((b, i) => {
    const bump: Bump = (t, p) => 1 + Math.sin(p * 5 + i) * Math.sin(t * 5 + i * 2) * 0.03;
    m.ball(b[0], b[1], b[2], b[3], b[3] * 0.9, b[3], cols[i % cols.length]!, { ...round(b[3]), lean: { c: [0, cy - 0.3, 0], k: 0.55 }, bump, inside: (p) => within(balls, p, 0.93) & ~(1 << i) });
    leafMarks(m, [b[0], b[1], b[2]], b[3], Math.round(marks * b[3] * b[3]), vein, 0.085, bump);
  });
}

/** `top` marks what belongs to the crown (see `split`) */
function tree(m: Mesher, t: TreeDef, top: number): void {
  at2(m, t.x, 0, t.z, () => {
    if (t.kind === 'pine') {
      mark(m, top + HANG);
      m.tube([{ y: 0, rx: 0.15 }, { y: 0.7, rx: 0.11 }], C.trunk, { n: around(0.15) });
      mark(m, top);
      for (let i = 0; i < 4; i++) {
        const y = 0.5 + i * 0.55;
        const r = 0.98 - i * 0.2;
        m.tube([{ y, rx: r * 0.93 }, { y: y + 0.09, rx: r }, { y: y + 0.45, rx: r * 0.58 }, { y: y + 0.86, rx: 0.05 + (3 - i) * 0.05 }], i % 2 ? C.pine : C.pine2, { n: around(r) });
        // a needle lies on the skirt, or it would stand off where the tree ends
        const needle = (a: number): V3[] => [[a, 0.24], [a + 0.04, 0.17]].map(([b, h]): V3 => {
          const q = r * (1 - (0.42 * (h! - 0.09)) / 0.36) + 0.008;
          return [Math.sin(b!) * q, y + h!, Math.cos(b!) * q];
        });
        for (let k = 0; k < 7; k++) m.line(needle(0.785 + (k - 3) * 0.4 + m.rnd() * 0.2), 0.9, '#50755d');
        for (let k = 0; k < 9; k++) extra.line(needle(0.785 + Math.PI + (k - 4) * 0.33 + far() * 0.1), 0.9, '#50755d');
      }
      mark(m, 0);
      return;
    }
    mark(m, top + HANG);
    if (t.kind === 'birch') {
      m.limb([0, 0, 0], [0.05, 2.2, 0], 0.11, 0.07, C.birch, around(0.11));
      for (let k = 0; k < 7; k++) m.line([[0.07, 0.25 + k * 0.23, 0.09], [0.115 - (k % 2) * 0.05, 0.26 + k * 0.23, 0.05 + (k % 2) * 0.05]], 1.6, '#6a5c52');
      for (let k = 0; k < 9; k++) {
        const a = 2.6 + ((k * 2.1) % 3.4);
        const [y, r] = [0.3 + k * 0.17, 0.112 - k * 0.003];
        const cx = (0.05 * y) / 2.2;
        extra.line([[cx + Math.sin(a) * r, y, Math.cos(a) * r], [cx + Math.sin(a + 0.5) * r, y + 0.01, Math.cos(a + 0.5) * r]], 1.6, '#6a5c52');
      }
      mark(m, top);
      crown(m, [[0, 2.35, 0, 0.62], [0.32, 2.0, 0.2, 0.42], [-0.3, 2.05, 0.12, 0.42], [0.04, 2.9, 0, 0.42]], [C.birchLeaf, mixHex(C.birchLeaf, '#ffffff', 0.12)], '#7e9a5c', 30);
      mark(m, 0);
      return;
    }
    const pink = t.kind === 'blossom';
    if (pink) m.limb([0, 0, 0], [0.04, 1.15, 0], 0.17, 0.12, C.trunk, around(0.17));
    else {
      // it widens toward the ground
      m.paint = PAINT.wood;
      m.tube([{ y: -0.02, rx: 0.246 }, { y: 0.02, rx: 0.226 }, { y: 0.06, rx: 0.207 }, { y: 0.12, rx: 0.184 }, { y: 0.22, rx: 0.165 }, { y: 0.5, rx: 0.15, cx: 0.012 }, { y: 0.9, rx: 0.135, cx: 0.03 }, { y: 1.25, rx: 0.12, cx: 0.04 }], C.trunk, { n: around(0.17) });
      m.paint = PAINT.thing;
      for (const [a, y0, y1] of [[0.35, 0.28, 0.52], [0.95, 0.45, 0.82], [1.5, 0.25, 0.44], [2.6, 0.4, 0.75], [3.6, 0.26, 0.5], [4.6, 0.42, 0.78], [5.7, 0.3, 0.55]] as const) {
        const on = (y: number, b: number): V3 => {
          const q = (y < 0.5 ? 0.168 - (y - 0.2) * 0.055 : 0.153 - (y - 0.5) * 0.037) + 0.002;
          return [Math.sin(b) * q + 0.03 * y, y, Math.cos(b) * q];
        };
        m.line([on(y0, a), on(y0 * 0.6 + y1 * 0.4, a + 0.07), on(y1, a + 0.02)], 0.9, '#7b5e49', 0.7);
      }
    }
    m.limb([0.02, 0.85, 0], [0.4, 1.45, 0.1], 0.08, 0.05, C.trunk, around(0.08));
    m.limb([0.02, 0.8, 0], [-0.38, 1.4, 0.1], 0.08, 0.05, C.trunk, around(0.08));
    mark(m, top);
    if (!pink) {
      leafy(m, ROUNDED, [C.leaf, C.leaf2, C.leaf3]);
      mark(m, 0);
      return;
    }
    crown(
      m,
      ROUNDED,
      [C.pink, C.pink2, '#e9b3ba'],
      '#c98c95',
      26
    );
    mark(m, 0);
    m.outline = 0;
    for (let k = 0; k < 14; k++) m.ball((m.rnd() - 0.35) * 1.5, 0.02, (m.rnd() - 0.35) * 1.5, 0.035, 0.008, 0.028, C.pink2, { nLon: 6, nLat: 4 });
    m.outline = 1;
  }, 0, t.s);
}

/** which way the little door looks: away from the opening view */
const DOOR = Math.PI * 1.25;

/** the trunk of the big tree, from its root up: height, radius */
const TRUNK: readonly Pt[] = [[0.2, 0.52], [0.42, 0.4], [1.1, 0.32], [2.0, 0.3], [2.6, 0.33]];
/** … it leans a little: how far its middle is off, at each of these heights */
const LEAN = [0, 0, 0, 0.05, 0.08];
function bark(y: number): number {
  let i = 0;
  while (i + 2 < TRUNK.length && TRUNK[i + 1]![0] < y) i++;
  const [a, b] = [TRUNK[i]!, TRUNK[i + 1]!];
  return a[1] + ((b[1] - a[1]) * (y - a[0])) / (b[0] - a[0]);
}

/** a line in the bark, from one height to another */
const furrow = (a: number, y0: number, y1: number): V3[] =>
  [0, 0.25, 0.5, 0.75, 1].map((t): V3 => {
    const y = y0 + (y1 - y0) * t;
    const r = bark(y) + 0.004;
    return [Math.sin(a) * r + 0.05 * Math.max(0, (y - 1.1) / 0.9), y, Math.cos(a) * r];
  });

/** on the bark at the little door, in the tree's own space: x to the side, h up from the door's foot, d out of the bark */
const onBark = (x: number, h: number, d: number): V3 => {
  const y = 0.25 + h;
  const a = DOOR + x / 0.4;
  const r = bark(y) + d;
  return [Math.sin(a) * r, y, Math.cos(a) * r];
};
/** the outline of the door: up the right side, over the arch, down the left: w wide on each side, h high */
const ARCH = 8;
const arch = (w: number, h: number): Pt[] => {
  const up = Array.from({ length: ARCH }, (_, i): Pt => [w, ((h - w) * i) / ARCH]);
  const over = Array.from({ length: 2 * ARCH + 1 }, (_, i): Pt => [Math.cos((i / (2 * ARCH)) * Math.PI) * w, h - w + Math.sin((i / (2 * ARCH)) * Math.PI) * w]);
  return [...up, ...over, ...up.map(([x, y]): Pt => [-x, y]).reverse()];
};
/** the door itself, inside its frame */
const DOOR_W = 0.137;
const DOOR_H = 0.444;
/**
 * Where the little door is in the park: the middle of its foot on the bark, the way it looks, and its
 * size. An open one (props.ts, `door`) is drawn there, with this yaw.
 */
export const TREE_DOOR = ((): { x: number; y: number; z: number; yaw: number; w: number; h: number } => {
  const [x, y, z] = onBark(0, 0, 0);
  return { x: TREE.x + x, y, z: TREE.z + z, yaw: DOOR, w: DOOR_W * 2, h: DOOR_H };
})();
/** a point of the bark at the door (as `onBark`) in the door's own space: the origin at `TREE_DOOR`, +z out of the tree */
function atDoor(x: number, h: number, d: number): V3 {
  const [px, py, pz] = onBark(x, h, d);
  const [ox, oy, oz] = onBark(0, 0, 0);
  const [s, c] = [Math.sin(DOOR), Math.cos(DOOR)];
  return [(px - ox) * c - (pz - oz) * s, py - oy, (px - ox) * s + (pz - oz) * c];
}
/** the outline of the door in its own space, `d` out of the bark */
export const doorOutline = (d: number): V3[] => arch(DOOR_W, DOOR_H).map(([x, h]) => atDoor(x, h, d));

/** the door's own surface, as round as the bark, `d` out of it: rows from the foot to the top, each from left to right seen from outside */
export function doorSkin(d: number): V3[][] {
  const inner = arch(DOOR_W, DOOR_H);
  return Array.from({ length: (inner.length - 1) / 2 + 1 }, (_, k) => Array.from({ length: 7 }, (_, i) => atDoor((-1 + i / 3) * inner[k]![0], inner[k]![1], d)));
}
/** its knob, in the door's own space */
export const DOOR_KNOB: V3 = atDoor(0.094, 0.19, 0.026);
/** the step in front of it is so high above the door's foot */
export const DOOR_STEP = 0.05;

/** somebody small lives in the big tree: a frame that grows out of the bark, and a door as round as the trunk */
function littleDoor(): void {
  const m = extra;
  const on = onBark;
  const row = (w: number, h: number, d: number): V3[] => arch(w, h).map(([x, y]) => on(x, y, d));
  // the frame, from the bark to the door
  m.skin([row(0.192, 0.507, -0.015), row(0.185, 0.5, 0.024), row(0.172, 0.486, 0.034), row(0.148, 0.456, 0.034), row(0.138, 0.445, 0.024), row(0.136, 0.443, 0)], C.wood2);
  m.line(row(0.188, 0.503, 0.012), 1);
  m.line(row(0.138, 0.445, 0.02), 0.9);
  // the door: from side to side, foot to top
  const inner = arch(DOOR_W, DOOR_H);
  const half = (inner.length - 1) / 2;
  const across = (k: number): V3[] => Array.from({ length: 7 }, (_, i) => on((-1 + i / 3) * inner[k]![0], inner[k]![1], 0.008));
  m.skin(Array.from({ length: half + 1 }, (_, k) => across(k)), '#9dbdbb');
  for (const x of [-0.047, 0.047]) m.line(Array.from({ length: 7 }, (_, i) => on(x, (i / 6) * 0.43, 0.012)), 0.7, '#6f918f');
  m.at(...on(0.094, 0.19, 0.026), () => m.ball(0, 0, 0, 0.02, 0.02, 0.02, '#fbf4e8', { nLon: 12, nLat: 8 }));
  m.at(Math.sin(DOOR) * 0.6, 0.27, Math.cos(DOOR) * 0.6, () => m.box(0, 0, 0, 0.34, 0.05, 0.16, C.stone, { ink: 0.9 }), DOOR);
}

const BIG: Balls = [
  [0, 3.9, 0, 1.45], [1.35, 3.45, 0.1, 1.0], [-1.3, 3.5, 0.2, 1.02], [0.25, 3.3, 1.2, 0.95], [-0.3, 3.5, -1.2, 1.0], [0.85, 4.3, 0.5, 0.95],
  [-0.85, 4.4, 0.35, 0.95], [0.05, 4.95, 0.05, 0.95], [1.0, 3.2, 1.0, 0.66], [-0.95, 3.15, 1.0, 0.68], [1.0, 3.7, -0.9, 0.85]
];

/** the big tree in the middle of the plaza, with a bench around it */
function bigTree(m: Mesher): void {
  const R = TREE.plaza;
  m.paint = PAINT.sand;
  m.prism(loop(144, (a) => [TREE.x + Math.cos(a) * R, TREE.z + Math.sin(a) * R]), 0.0, 0.028, C.sand, '#cfc0a2', 0.9);
  m.paint = PAINT.thing;
  for (let k = 0; k < 2; k++) {
    const r = R - 0.3 - k * 0.62;
    m.line(loop(145, (a) => [TREE.x + Math.cos(a * (145 / 144)) * r, TREE.z + Math.sin(a * (145 / 144)) * r]).map((p): V3 => [p[0], 0.031, p[1]]), 0.7, '#c9b796');
  }
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    m.line([[TREE.x + Math.cos(a) * (R - 0.3), 0.031, TREE.z + Math.sin(a) * (R - 0.3)], [TREE.x + Math.cos(a) * R, 0.031, TREE.z + Math.sin(a) * R]], 0.6, '#c9b796');
  }
  at2(m, TREE.x, 0, TREE.z, () => {
    m.tube([{ y: 0.02, rx: 0.86 }, { y: 0.24, rx: 0.86 }], C.stone, { n: around(0.86), edge: 1 });
    m.tube([{ y: 0.241, rx: 0.76 }, { y: 0.25, rx: 0.76 }], '#97b277', { n: around(0.76) });
    // ring bench: planks on short legs
    const n = 30;
    for (let i = 0; i < n; i++) {
      const a0 = (-i / n) * Math.PI * 2;
      const a1 = (-(i + 0.93) / n) * Math.PI * 2;
      m.prism([[Math.cos(a0) * 1.02, Math.sin(a0) * 1.02], [Math.cos(a0) * 1.46, Math.sin(a0) * 1.46], [Math.cos(a1) * 1.46, Math.sin(a1) * 1.46], [Math.cos(a1) * 1.02, Math.sin(a1) * 1.02]], 0.36, 0.42, i % 3 ? C.wood : mixHex(C.wood, '#ffffff', 0.12), C.wood2, 0.7);
      if (i % 5 === 0) m.box(Math.cos(a0) * 1.25, 0.18, Math.sin(a0) * 1.25, 0.09, 0.36, 0.09, C.dark, { ink: 0.8 });
    }
    mark(m, 1 + HANG);
    m.tube(TRUNK.map(([y, rx], i) => ({ y, rx, cx: LEAN[i]! })), C.trunk, { n: around(0.5) });
    for (const [x, z] of [[0.45, 0.3], [0.1, 0.52], [-0.4, 0.38], [0.5, -0.2]] as const) m.limb([x * 0.4, 0.5, z * 0.4], [x * 1.15, 0.24, z * 1.15], 0.13, 0.05, C.trunk, around(0.13));
    m.limb([0.1, 2.0, 0], [1.05, 2.9, 0.15], 0.18, 0.1, C.trunk, around(0.18));
    m.limb([0, 2.0, 0], [-0.95, 2.95, 0.25], 0.18, 0.1, C.trunk, around(0.18));
    m.limb([0.05, 2.1, 0.05], [0.2, 2.95, 0.85], 0.15, 0.09, C.trunk, around(0.15));
    for (let k = 0; k < 9; k++) {
      const a = 0.2 + k * 0.17;
      m.line(furrow(a, 0.7 + (k % 3) * 0.12, 1.15 + (k % 4) * 0.2), 1, '#775a46', 0.7);
    }
    for (let k = 0; k < 11; k++) {
      const a = 2.5 + k * 0.27;
      if (Math.abs(a - DOOR) < 0.5) continue;
      extra.line(furrow(a, 0.7 + (k % 3) * 0.12, 1.15 + (k % 4) * 0.2), 1, '#775a46', 0.7);
    }
    for (const [a, l] of [[DOOR - 0.72, 0.6], [DOOR + 0.78, 0.56], [DOOR + 1.5, 0.5]] as const) extra.limb([Math.sin(a) * 0.22, 0.52, Math.cos(a) * 0.22], [Math.sin(a) * l, 0.24, Math.cos(a) * l], 0.13, 0.05, C.trunk, around(0.13));
    littleDoor();
    mark(m, 1);
    crown(m, BIG, [C.leaf, C.leaf2, C.leaf, C.leaf3, C.leaf2], C.mark, 24);
    // paper lanterns in the tree
    mark(m, 1 + HANG);
    [[1.45, 2.55, 0.75, '#fbf4e8'], [0.75, 2.2, 1.45, '#eec4c4'], [-0.75, 2.3, 1.3, '#bcd6dc'], [1.9, 2.75, -0.1, '#d6cbe4']].forEach(([x, y, z, col]) => {
      const p = [x as number, y as number, z as number] as const;
      m.line([[p[0], p[1] + 0.13, p[2]], [p[0] * 0.98, p[1] + 0.75, p[2] * 0.98]], 0.8);
      m.ball(p[0], p[1], p[2], 0.15, 0.17, 0.15, col as string, round(0.16));
    });
    for (const [x, y, z, col] of [[-1.25, 2.62, -0.95, '#eec4c4'], [-0.2, 2.45, -1.5, '#fbf4e8'], [0.95, 2.85, -1.05, '#bcd6dc']] as const) {
      extra.line([[x, y + 0.13, z], [x * 0.98, y + 0.75, z * 0.98]], 0.8);
      extra.ball(x, y, z, 0.15, 0.17, 0.15, col, round(0.16));
    }
    mark(m, 0);
  });
}

function mug(m: Mesher, x: number, y: number, z: number, col: string): void {
  m.at(x, y, z, () => cupOn(m, col, x * 7));
}

function longTable(m: Mesher): void {
  const { x, z, len, w } = TABLE;
  for (const s of [1, -1]) {
    for (let k = 0; k < 2; k++) m.box(x, 0.4, z + s * (w / 2 + 0.24 + k * 0.17), len - 0.1, 0.045, 0.155, C.wood, { ink: 0.9 });
    for (const q of [-0.42, 0, 0.42]) m.box(x + q * len, 0.19, z + s * (w / 2 + 0.32), 0.09, 0.38, 0.26, C.wood2, { ink: 0.8 });
  }
  for (const q of [-0.4, 0, 0.4]) {
    m.box(x + q * len, 0.35, z, 0.1, 0.7, 0.14, C.wood2, { ink: 0.9 });
    m.box(x + q * len, 0.66, z, 0.1, 0.09, w - 0.16, C.wood2, { ink: 0.8 });
    m.box(x + q * len, 0.05, z, 0.12, 0.08, w - 0.1, C.wood2, { ink: 0.8 });
  }
  for (let k = 0; k < 5; k++) m.box(x, 0.735, z + (k - 2) * (w / 5), len, 0.05, w / 5 - 0.012, k % 2 ? C.wood : mixHex(C.wood, '#fff4e0', 0.18), { ink: 0.8 });
  // a runner and a few things on it
  m.box(x - 0.2, 0.763, z, 1.0, 0.008, 0.3, '#e9d3cc', { ink: 0.7 });
  m.at(x - 0.2, 0.765, z, () => {
    m.tube([{ y: 0, rx: 0.06 }, { y: 0.1, rx: 0.085 }, { y: 0.17, rx: 0.05 }], '#b9d0d6', { n: 12, edge: 0.7 });
    for (let k = 0; k < 6; k++) {
      const a = k * 1.05;
      const p: V3 = [Math.cos(a) * 0.1, 0.36 + (k % 2) * 0.06, Math.sin(a) * 0.1];
      m.line([[0, 0.15, 0], p], 0.9, '#6f8f5b');
      m.ball(p[0], p[1], p[2], 0.05, 0.045, 0.05, k % 3 ? '#f2c9cc' : '#fbf6ec', { nLon: 9, nLat: 6 });
    }
  });
  mug(m, x - 2.15, 0.76, z + 0.12, '#f3ede0');
  mug(m, x + 1.75, 0.76, z - 0.05, '#b8cfd8');
  for (let k = 0; k < 3; k++) m.at(x + 0.85, 0.765 + k * 0.022, z + 0.04, () => m.box(0, 0.011, 0, 0.3, 0.02, 0.21, ['#8fb0b8', '#f3ead8', '#cfa3a8'][k]!, { ink: 0.7 }), k * 0.25);
}

/** a round board with a rounded edge, on its own height; `soft`: how much of it is round */
const disc = (y0: number, y1: number, r: number, soft: number): Ring[] => [
  { y: y0, rx: r - soft }, { y: y0 + soft * 0.3, rx: r - soft * 0.3 }, { y: y0 + soft, rx: r },
  { y: y1 - soft, rx: r }, { y: y1 - soft * 0.6, rx: r - soft * 0.08 }, { y: y1 - soft * 0.3, rx: r - soft * 0.3 }, { y: y1, rx: r - soft }
];

function roundTable(m: Mesher, x: number, z: number): void {
  m.at(x, 0, z, () => {
    // one turned foot, wide on the ground and wide again under the top
    m.paint = PAINT.wood;
    m.tube([{ y: 0, rx: 0.3 }, { y: 0.015, rx: 0.318 }, { y: 0.04, rx: 0.318 }, { y: 0.06, rx: 0.295 }, { y: 0.085, rx: 0.17 }, { y: 0.12, rx: 0.1 }, { y: 0.2, rx: 0.075 }, { y: 0.5, rx: 0.07 }, { y: 0.61, rx: 0.095 }, { y: 0.665, rx: 0.17 }, { y: 0.7, rx: 0.24 }], C.wood2, { n: around(0.32) });
    m.paint = PAINT.thing;
    m.tube(disc(0.7, 0.76, 0.68, 0.022), C.white, { n: around(0.68) });
    // a ring let into the top
    m.line(loop(65, (a) => [Math.cos(a * (65 / 64)) * 0.6, Math.sin(a * (65 / 64)) * 0.6]).map((p): V3 => [p[0], 0.7605, p[1]]), 0.8, '#ddd2c2');
    for (const a of [-2.36, 2.75, -1.2, 0.8]) {
      const r = 0.98;
      m.at(Math.sin(a) * r, 0, Math.cos(a) * r, () => {
        m.tube([{ y: 0, rx: 0.142 }, { y: 0.02, rx: 0.155 }, { y: 0.05, rx: 0.155 }, { y: 0.12, rx: 0.13 }, { y: 0.26, rx: 0.122 }, { y: 0.35, rx: 0.15 }], '#a9bfb2', { n: around(0.155) });
        // a cushion with a seam
        m.tube([{ y: 0.33, rx: 0.19 }, { y: 0.342, rx: 0.212 }, { y: 0.362, rx: 0.22 }, { y: 0.385, rx: 0.217 }, { y: 0.405, rx: 0.2 }, { y: 0.413, rx: 0.17 }, { y: 0.418, rx: 0.1 }, { y: 0.42, rx: 0.01 }], '#c5d6c9', { n: around(0.215) });
        m.line(loop(41, (b) => [Math.cos(b * (41 / 40)) * 0.2185, Math.sin(b * (41 / 40)) * 0.2185]).map((p): V3 => [p[0], 0.364, p[1]]), 0.7, '#8fa89a');
      });
    }
    // beside the middle, between two places: the middle is for a chess board
    mug(m, -0.1, 0.76, 0.49, '#e8c3c3');
  });
}

/** open at the top: its lid is a model of its own (props.ts, placed by `LIDS`) */
function basket(m: Mesher): void {
  const { w, d, h } = BASKET;
  const [x, z, y0, y1] = [w / 2, d / 2, 0.01, 0.01 + h - 0.02];
  at2(m, BASKET.x, BASKET.y, BASKET.z, () => {
    const col = '#c39a70';
    const cloth = '#f1e6d2';
    const ring = (q: number, y: number): V3[] => [[-x + q, y, -z + q], [x - q, y, -z + q], [x - q, y, z - q], [-x + q, y, z - q], [-x + q, y, -z + q]];
    const wall = (lo: V3[], hi: V3[], c: string): void => {
      for (let i = 0; i < 4; i++) m.quad(lo[i]!, hi[i]!, hi[i + 1]!, lo[i + 1]!, c);
    };
    wall(ring(0, y0), ring(0, y1), col);
    wall(ring(0, y1), ring(0.02, y1), cloth);
    wall(ring(0.02, y1), ring(0.02, 0.05), cloth);
    m.quad([-x, 0.05, -z], [-x, 0.05, z], [x, 0.05, z], [x, 0.05, -z], '#e2d3b8');
    m.line(ring(0, y0), 0.9);
    m.line(ring(0, y1), 0.9);
    for (const [px, pz] of [[x, z], [-x, z], [x, -z], [-x, -z]] as const) m.line([[px, y0, pz], [px, y1, pz]], 0.9);
    // the weave, on all four sides
    for (let i = 0; i < 3; i++) {
      const y = 0.06 + i * 0.05;
      m.line([[-x, y, z + 0.002], [x, y, z + 0.002]], 0.7, '#8a664c');
      m.line([[x + 0.002, y, z], [x + 0.002, y, -z]], 0.7, '#8a664c');
      extra.line([[x, y, -z - 0.002], [-x, y, -z - 0.002]], 0.7, '#8a664c');
      extra.line([[-x - 0.002, y, -z], [-x - 0.002, y, z]], 0.7, '#8a664c');
    }
    extra.line(ring(0.02, y1), 0.6, '#8d7f74');
  }, BASKET.turn);
}

/** the stripes of each blanket */
export const RUG_COLS: readonly (readonly [string, string])[] = [['#e7b9b6', '#fbf3ea'], ['#a9c8d4', '#f7f5ee'], ['#c9bfdf', '#f8f4f0'], ['#b7d1b0', '#faf6ea']];
const STRIPES = 7;
/**
 * A blanket that rolls out (sim/rugs.ts): it stands on its edge here, y is the way it unrolls, along the
 * stripes, so that it can be shortened without anybody seeing it. Its upper side looks to -z.
 */
export function rugMesh(k: number): MeshData {
  const m = new Mesher(mulberry32(61));
  const s = BLANKET_W;
  const h = s / 2;
  for (let i = 0; i < STRIPES; i++) m.box((i - (STRIPES - 1) / 2) * (s / STRIPES), h, -0.018, s / STRIPES, s, 0.022, RUG_COLS[k]![i % 2]!, { ink: 0 });
  m.line([[-h, 0, -0.031], [h, 0, -0.031], [h, s, -0.031], [-h, s, -0.031], [-h, 0, -0.031]], 1);
  for (let i = 0; i < 12; i++) for (const y of [0, s]) {
    const x = (i / 11 - 0.5) * s;
    m.line([[x, y, -0.025], [x, y + (y ? 0.07 : -0.07), -0.015]], 0.8, '#8d7f74');
  }
  return m.build();
}
/** … and what is still rolled up of it: 1 m thick (radius), along y. `tied`: with two straps around it */
export function rollMesh(k: number, tied: boolean): MeshData {
  const m = new Mesher(mulberry32(62));
  const s = BLANKET_W;
  const rings = Array.from({ length: STRIPES }, (_, i) => [{ y: (i * s) / STRIPES + 0.0005, rx: 1 }, { y: ((i + 1) * s) / STRIPES - 0.0005, rx: 1 }]).flat();
  m.tube(rings, (y) => RUG_COLS[k]![Math.min(STRIPES - 1, Math.floor((y / s) * STRIPES)) % 2]!, { n: 18 });
  // how it is wound, on both ends
  for (const y of [-0.003, s + 0.003]) m.line(Array.from({ length: 34 }, (_, i): V3 => {
    const a = (i / 33) * Math.PI * 4.5;
    const r = 0.86 - (i / 33) * 0.7;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }), 0.8, '#8d7f74');
  if (tied) for (const y of [0.5, s - 0.5]) m.tube([{ y: y - 0.035, rx: 1.07 }, { y: y + 0.035, rx: 1.07 }], '#b98a5e', { n: 18, edge: 0.6 });
  return m.build();
}
/** the basket alone, for those blankets: its lid is `lid` (props.ts) as ever */
export function hamperMesh(bent = 0): MeshData {
  const was = extra;
  extra = new Mesher(mulberry32(63), bent);
  const m = new Mesher(mulberry32(63), bent);
  basket(m);
  const all = joined(m.build(), extra.build());
  extra = was;
  return all;
}

function blanket(m: Mesher, b: { x: number; z: number; turn: number }, k: number): void {
  const [a, c] = RUG_COLS[k]!;
  at2(m, b.x, 0, b.z, () => {
    const n = 7;
    const s = BLANKET_W;
    for (let i = 0; i < n; i++) m.box(0, 0.018, (i - (n - 1) / 2) * (s / n), s, 0.022, s / n, i % 2 ? c : a, { ink: 0 });
    m.line([[-s / 2, 0.031, -s / 2], [s / 2, 0.031, -s / 2], [s / 2, 0.031, s / 2], [-s / 2, 0.031, s / 2], [-s / 2, 0.031, -s / 2]], 1);
    for (let i = 0; i < 12; i++) for (const e of [1, -1]) m.line([[(e * s) / 2, 0.025, (i / 11 - 0.5) * s], [e * (s / 2 + 0.07), 0.015, (i / 11 - 0.5) * s]], 0.8, '#8d7f74');
    basket(m);
  }, b.turn);
}

function pond(m: Mesher, rnd: () => number): void {
  const shore = (a: number): Pt => {
    const k = 1 + Math.sin(a * 2 + 0.6) * 0.07 + Math.sin(a * 3) * 0.05;
    return [POND.x + Math.cos(a) * POND.rx * k, POND.z + Math.sin(a) * POND.rz * k];
  };
  m.paint = PAINT.water;
  m.prism(loop(80, shore), 0.012, 0.012, C.water, C.water, 1);
  m.paint = PAINT.thing;
  loop(40, shore).forEach((p, i) => {
    if (i % 2 && rnd() < 0.45) return;
    const s = 0.11 + rnd() * 0.09;
    m.ball(p[0], 0.03, p[1], s * 1.25, s * 0.72, s, rnd() < 0.5 ? C.stone : C.stone2, round(s * 1.25));
  });
  for (const [x, z, r] of [[-0.7, -0.6, 0.2], [-0.35, -0.95, 0.14], [0.55, 0.95, 0.19], [-0.95, 0.4, 0.15]] as const) {
    // a leaf with a slit
    const pad = Array.from({ length: 26 }, (_, i): Pt => {
      const a = -((1 + (i / 25) * 12) / 14) * Math.PI * 2;
      return [POND.x + x + Math.cos(a) * r, POND.z + z + Math.sin(a) * r];
    });
    m.prism([[POND.x + x, POND.z + z], ...pad], 0.014, 0.03, '#8fb884', '#759d6c', 0.8);
  }
  m.ball(POND.x - 0.7, 0.07, POND.z - 0.6, 0.075, 0.055, 0.075, '#f6d5d8', { nLon: 9, nLat: 6 });
  for (const [x, z, w] of [[0.3, -0.5, 0.35], [-0.2, 0.7, 0.3], [0.9, 0.2, 0.25]] as const) m.line([[POND.x + x - w / 2, 0.018, POND.z + z + w / 2], [POND.x + x, 0.018, POND.z + z + 0.03], [POND.x + x + w / 2, 0.018, POND.z + z - w / 2]], 1.1, '#f4fbfa', 0.6);
  for (let i = 0; i < 9; i++) {
    const a = 0.75 + i * 0.1;
    const x = POND.x - Math.sin(a) * POND.rx * 1.05;
    const z = POND.z + Math.cos(a) * POND.rz * 1.05;
    const h = 0.6 + rnd() * 0.4;
    m.line([[x, 0, z], [x + (rnd() - 0.5) * 0.15, h, z + (rnd() - 0.5) * 0.15]], 1.4, '#6f8f5b');
    if (i % 2) m.limb([x, h - 0.12, z], [x, h + 0.06, z], 0.032, 0.032, '#9a6f55', 7);
  }
}

function benchAt(m: Mesher, b: { x: number; z: number; yaw: number }): void {
  m.at(b.x, 0, b.z, () => {
    for (const x of [-0.68, 0.68]) {
      m.box(x, 0.2, 0, 0.07, 0.4, 0.4, '#7d8b84', { ink: 0.8 });
      m.box(x, 0.62, -0.22, 0.06, 0.5, 0.05, '#7d8b84', { ink: 0.8 });
    }
    for (const z of [-0.13, 0.03, 0.19]) m.box(0, 0.42, z, 1.6, 0.04, 0.14, C.wood, { ink: 0.9 });
    for (const y of [0.62, 0.79]) m.box(0, y, -0.18, 1.6, 0.13, 0.035, C.wood, { ink: 0.9 });
  }, b.yaw);
}

function gate(m: Mesher, rnd: () => number): void {
  at2(m, GATE.x, 0, GATE.z, () => {
    for (const z of [-0.85, 0.85]) {
      m.box(0, 1.05, z, 0.14, 2.1, 0.14, C.white, { ink: 1 });
      m.ball(0, 0.04, z, 0.24, 0.13, 0.22, C.leaf, round(0.24));
    }
    m.box(0, 2.12, 0, 0.16, 0.1, 2.1, C.white, { ink: 1 });
    m.box(0, 1.86, 0, 0.08, 0.07, 1.7, C.white, { ink: 0.9 });
    for (let i = 0; i < 15; i++) {
      const u = i / 14;
      const z = -1.0 + u * 2.0;
      const drop = u < 0.12 || u > 0.88 ? 0.25 : 0;
      m.ball((rnd() - 0.5) * 0.12, 2.24 - drop + rnd() * 0.08, z, 0.15 + rnd() * 0.06, 0.13, 0.16, i % 2 ? C.leaf : C.leaf2, round(0.18));
      if (i % 2) m.ball(0.13, 2.26 - drop, z, 0.055, 0.05, 0.055, i % 4 === 1 ? '#f0c0c6' : C.white, { nLon: 8, nLat: 5 });
      if (i % 2) extra.ball(-0.15, 2.25 - drop, z + 0.05, 0.055, 0.05, 0.055, i % 4 === 1 ? C.white : '#f0c0c6', { nLon: 8, nLat: 5 });
    }
  }, -Math.PI / 2);
}

/**
 * The way out: what the arch is to the way in, only smaller and plainer. Two short white posts with a
 * tuft of leaves at the foot, and a paper lantern on an arm of the taller one.
 */
function exit(m: Mesher): void {
  const [low, high] = EXIT.posts;
  for (const p of EXIT.posts) {
    m.box(p.x, p.h / 2, p.z, 0.12, p.h, 0.12, C.white, { ink: 1 });
    m.box(p.x, p.h + 0.012, p.z, 0.16, 0.024, 0.16, C.white, { ink: 0.9 });
    m.ball(p.x, 0.035, p.z, 0.2, 0.11, 0.18, p === low ? C.leaf2 : C.leaf, round(0.2));
  }
  // the arm reaches over the path's edge, the lantern hangs from its end
  const y = high.h - 0.13;
  const z = high.z - 0.3;
  m.box(high.x, y, (high.z + z) / 2 - 0.03, 0.05, 0.045, 0.36, C.white, { ink: 0.9 });
  m.line([[high.x, y - 0.022, high.z - 0.06], [high.x, y - 0.14, high.z - 0.06 + 0.001], [high.x, y - 0.022, high.z - 0.19]], 0.9);
  m.line([[high.x, y - 0.022, z], [high.x, y - 0.1, z]], 0.8);
  m.tube([{ y: y - 0.115, rx: 0.036 }, { y: y - 0.095, rx: 0.03 }].map((r) => ({ ...r, cx: high.x, cz: z })), C.wood2, { n: 9 });
  m.ball(high.x, y - 0.21, z, 0.095, 0.105, 0.095, '#fbf4e8', round(0.1));
  m.tube([{ y: y - 0.325, rx: 0.036 }, { y: y - 0.305, rx: 0.03 }].map((r) => ({ ...r, cx: high.x, cz: z })), C.wood2, { n: 9 });
  for (const k of [-0.05, 0.0, 0.05]) m.line(Array.from({ length: 9 }, (_, i): V3 => {
    const a = (i / 8) * Math.PI - Math.PI / 2 + Math.PI / 4;
    const r = 0.097 * Math.sqrt(1 - (k / 0.105) ** 2);
    return [high.x + Math.sin(a) * r, y - 0.21 + k, z + Math.cos(a) * r];
  }), 0.6, '#d9c9b4');
}

/** between the two beams of the gate and the leaves on them: a chink so narrow that its light on the ground is only a row of dots */
export function shutMesh(map: ParkMap): MeshData | undefined {
  if (map.kind !== 'park') return undefined;
  const m = new Mesher(mulberry32(3));
  at2(m, GATE.x, 0, GATE.z, () => m.box(0, 1.99, 0, 0.07, 0.24, 1.7, C.white, { ink: 0 }), -Math.PI / 2);
  return m.build();
}

/** the line from the big tree over the bench to the birch: the end at the tree, how far it hangs, and how many flags there is room for */
const LINE_TREE: V3 = [TREE.x + 1.2, 3.0, TREE.z + 0.5];
const LINE_SAG = 0.22;
const FLAGS = 9;
/** so much of the room each flag has is the flag: a photo fits into what is left */
const FLAG_PART = 0.29;
const onLine = (t: number): V3 => [LINE_TREE[0] + (LINE_END[0] - LINE_TREE[0]) * t, LINE_TREE[1] + (LINE_END[1] - LINE_TREE[1]) * t - LINE_SAG * 4 * t * (1 - t), LINE_TREE[2] + (LINE_END[2] - LINE_TREE[2]) * t];
/**
 * Where the photos of the line of memories hang (art/photoCard.ts): 0 is nearest the tree, for the
 * newest. Each is in the middle between two flags, clear of the leaves; the peg holds the line at
 * (x, y, z), and the card looks along `yaw`.
 */
export const PHOTO_LINE: readonly { x: number; y: number; z: number; yaw: number }[] = Array.from({ length: 6 }, (_, i) => {
  const [x, y, z] = onLine((i + 2 + (1 + FLAG_PART) / 2 + 0.05) / FLAGS);
  return { x, y, z, yaw: Math.atan2(LINE_TREE[2] - LINE_END[2], LINE_END[0] - LINE_TREE[0]) };
});

/** `leaves`: what of it is among them, at `foot`, belongs to the crown */
function bunting(m: Mesher, leaves: Balls, foot: V3): void {
  const at = onLine;
  const whose = (p: V3): void => mark(m, within(leaves, [p[0] - foot[0], p[1] - foot[1], p[2] - foot[2]], 1) ? 1 + HANG : 0);
  for (let i = 0; i < 20; i++) {
    whose(at((i + 0.5) / 20));
    m.line([at(i / 20), at((i + 1) / 20)], 1);
  }
  mark(m, 0);
}
/** the flags on it: they hang by themselves, so that the wind can have them (sim/wind.ts). The first would be among the leaves */
export const PENNANT_W = 0.2;
export const PENNANTS: readonly { x: number; y: number; z: number; yaw: number; roll: number; tint: number }[] = Array.from({ length: FLAGS - 1 }, (_, i) => {
  const [p, q] = [onLine((i + 1.05) / FLAGS), onLine((i + 1.05 + FLAG_PART) / FLAGS)];
  const flat = Math.hypot(q[0] - p[0], q[2] - p[2]);
  return { x: p[0], y: p[1], z: p[2], yaw: Math.atan2(p[2] - q[2], q[0] - p[0]), roll: Math.atan2(q[1] - p[1], flat), tint: i % 5 };
});

interface Tuft {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  tint: number;
}
/** every tuft of grass on the lawn: where, and how large. The wind has every other one: those are things of their own */
export const windy = (map: ParkMap): Tuft[] => tufts(map).filter((_, i) => i % 2 === 0);
function tufts(map: ParkMap): Tuft[] {
  const rnd = mulberry32(4243);
  const free = openLawn(map);
  const out: Tuft[] = [];
  for (let i = 0; i < 420; i++) {
    const [x, z, u, v] = [(rnd() * 2 - 1) * map.A, (rnd() * 2 - 1) * map.B, rnd(), rnd()];
    if (free(x, z, 0.1)) out.push({ x, z, yaw: 0, scale: 0.75 + u * 0.5, tint: v < 0.5 ? 0 : 1 });
  }
  return out;
}
/** one of them, three strokes: each leans towards the opening view or away from it, so that from there they are never one line */
export function tuftMesh(kind: number, col: string): MeshData {
  const m = new Mesher(mulberry32(60 + kind));
  tuft(m, kind, col);
  return m.build();
}
function tuft(m: Mesher, kind: number, col: string): void {
  const h = 0.125;
  for (const [i, [d, lean]] of ([[-0.05, 1], [0, -0.85], [0.055, 0.3]] as const).entries()) {
    const t = lean * h * 0.45;
    m.line([[d * 0.4, 0, -d * 0.4], [d * 1.4 + t * FRONT[0], h * (d ? 0.8 : 1) + t * FRONT[1], -d * 1.4 + t * FRONT[2]]], 1.1, i === kind ? '#7f9c62' : col);
  }
}

const openLawn = (map: ParkMap) => (x: number, z: number, pad: number): boolean => {
  const park = map.kind === 'park';
  return (
    edge(map, x, z) < 0.955 &&
    (!park || (toLine(PATH, x, z) > 0.75 && toLine(PATH2, x, z) > 0.62 && Math.hypot(x - TREE.x, z - TREE.z) > TREE.plaza + 0.15 && Math.hypot((x - POND.x) / (POND.rx + 0.3), (z - POND.z) / (POND.rz + 0.3)) > 1)) &&
    !map.rects.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad) &&
    ![...map.circles, ...(park ? BLANKETS.map((b) => ({ x: b.x, z: b.z, r: 1.55 })) : map.desks.map((d) => ({ x: d.x + 0.2, z: d.z + 0.2, r: 0.5 })))].some((c) => Math.hypot(c.x - x, c.z - z) < c.r + pad)
  );
};

function meadow(m: Mesher, map: ParkMap, rnd: () => number): void {
  const park = map.kind === 'park';
  const free = openLawn(map);
  const n = park ? 260 : 60;
  for (let i = 0; i < n; i++) {
    const x = (rnd() * 2 - 1) * map.A;
    const z = (rnd() * 2 - 1) * map.B;
    if (!free(x, z, 0.1)) continue;
    const h = 0.09 + rnd() * 0.07;
    for (const [d, lean] of [[-0.05, 1], [0, -0.85], [0.055, 0.3]] as const) {
      // each leans towards the opening view or away from it by as much as is its own, along the line of sight: from
      // there the same three strokes, and from no other side do they lie behind each other
      const t = lean * Math.min(0.065, h * 0.45);
      const col = rnd() < 0.5 ? '#7f9c62' : '#8caa6c';
      // (in the park they are models of their own, `tufts`; the flowers keep their places)
      if (!park) m.line([[x + d * 0.4, 0, z - d * 0.4], [x + d * 1.4 + t * FRONT[0], h * (d ? 0.8 : 1) + t * FRONT[1], z - d * 1.4 + t * FRONT[2]]], 1.1, col);
    }
  }
  if (park) tufts(map).forEach((q, i) => i % 2 && m.at(q.x, 0, q.z, () => tuft(m, q.tint, '#8caa6c'), q.yaw, 0, 0, q.scale));
  // flowers grow in little groups, mostly near the edge
  const groups = park ? 34 : 6;
  const cols = ['#fbf8f0', '#f0bcc4', '#cbbfe4', '#a9c4e4'];
  for (let g = 0; g < groups; g++) {
    const a = rnd() * Math.PI * 2;
    const r = park ? 0.55 + rnd() * 0.36 : 0.72 + rnd() * 0.16;
    const cx = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), map.e) * map.A * r;
    const cz = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), map.e) * map.B * r;
    const col = cols[Math.floor(rnd() * 4)]!;
    for (let k = 0; k < 5; k++) {
      const x = cx + (rnd() - 0.5) * 0.7;
      const z = cz + (rnd() - 0.5) * 0.7;
      if (!free(x, z, 0.12)) continue;
      const h = 0.14 + rnd() * 0.1;
      m.line([[x, 0, z], [x, h, z]], 1, '#6f8f5b');
      m.ball(x, h + 0.02, z, 0.052, 0.036, 0.052, col, { nLon: 8, nLat: 5 });
      m.outline = 0;
      m.ball(x + 0.008, h + 0.045, z + 0.008, 0.018, 0.014, 0.018, '#b8909a', { nLon: 6, nLat: 4 });
      m.outline = 1;
    }
  }
}

function bush(m: Mesher, x: number, z: number, s: number, flower?: string): void {
  at2(m, x, 0, z, () => {
    crown(m, [[0, 0.3, 0, 0.42], [0.36, 0.22, 0.08, 0.3], [-0.34, 0.23, 0.1, 0.32], [0.06, 0.2, 0.32, 0.28]], [C.leaf3, C.leaf, C.leaf2], C.mark, 34);
    if (flower) for (const [a, b, c] of [[0.1, 0.62, 0.22], [0.42, 0.4, 0.25], [-0.3, 0.48, 0.28], [0.12, 0.36, 0.56], [-0.05, 0.5, 0.42]] as const) m.ball(a, b, c, 0.055, 0.05, 0.055, flower, { nLon: 8, nLat: 5 });
    if (flower) for (const [a, b, c] of [[-0.1, 0.42, -0.38], [0.2, 0.28, -0.36], [-0.42, 0.22, -0.16], [-0.3, 0.2, -0.26], [0.0, 0.16, -0.42]] as const) extra.ball(a, b, c, 0.055, 0.05, 0.055, flower, { nLon: 8, nLat: 5 });
  }, 0, s);
}

/** a tree crown: its model stands where it belongs (draw it as it is); x, y, z, r = the ball around it */
export interface Crown {
  mesh: MeshData;
  /** what carries it and hangs in it: drawn and thinned with it */
  hang: MeshData;
  x: number;
  y: number;
  z: number;
  r: number;
}

/** the numbers of `src` whose record (`size` floats) carries mark `n` at `at`; the mark itself is wiped */
function pick(src: Float32Array, size: number, at: number, n: number): Float32Array {
  let k = 0;
  for (let i = at; i < src.length; i += size) if (src[i] === n) k++;
  const out = new Float32Array(k * size);
  k = 0;
  for (let i = 0; i < src.length; i += size) {
    if (src[i + at] !== n) continue;
    out.set(src.subarray(i, i + size), k);
    out[k + at] = 0;
    k += size;
  }
  return out;
}
/** two models as one */
export function joined(a: MeshData, b: MeshData): MeshData {
  const add = (p: Float32Array, q: Float32Array): Float32Array => {
    const out = new Float32Array(p.length + q.length);
    out.set(p);
    out.set(q, p.length);
    return out;
  };
  return { verts: add(a.verts, b.verts), lines: add(a.lines, b.lines), ...((a.afar || b.afar) && { afar: add(a.afar ?? a.verts, b.afar ?? b.verts) }) };
}
const split = (d: MeshData, n: number): MeshData => ({ verts: pick(d.verts, VERT, 14, n), lines: pick(d.lines, LINE, 11, n), ...(d.afar && { afar: pick(d.afar, VERT, 14, n) }) });

function ballAround(mesh: MeshData, hang: MeshData): Crown {
  const v = mesh.verts;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += VERT) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k]!, v[i + k]!);
    hi[k] = Math.max(hi[k]!, v[i + k]!);
  }
  const [x, y, z] = lo.map((a, k) => (a + hi[k]!) / 2) as [number, number, number];
  let r = 0;
  for (let i = 0; i < v.length; i += VERT) r = Math.max(r, Math.hypot(v[i]! - x, v[i + 1]! - y, v[i + 2]! - z));
  return { mesh, hang, x, y, z, r };
}

interface World {
  still: MeshData;
  crowns: Crown[];
}
/** only as long as somebody has it: 25 MB that are of no use once they are on the graphics card; to make them again takes half a second */
const made = new WeakMap<ParkMap, WeakRef<World>>();
function world(map: ParkMap): World {
  let w = made.get(map)?.deref();
  if (!w) {
    const all = { ...both(map, 0), afar: both(map, AFAR).verts };
    const n = map.trees.length + (map.kind === 'park' ? 1 : 0);
    w = { still: split(all, 0), crowns: Array.from({ length: n }, (_, i) => ballAround(split(all, i + 1), split(all, i + 1 + HANG))) };
    made.set(map, new WeakRef(w));
  }
  return w;
}

/** the front as it always was, and what only shows from elsewhere */
function both(map: ParkMap, flat: number): MeshData {
  bend = flat;
  far = mulberry32(711);
  extra = new Mesher(far, bend);
  const front = build(map);
  const all = joined(front, extra.build());
  bend = 0;
  extra = new Mesher(far);
  return all;
}

/** everything that stands still, without the tree crowns */
export const sceneryMesh = (map: ParkMap): MeshData => world(map).still;

/** the tree crowns with their marks. In the park number 0 is the big tree, then `map.trees` in order; in the widget just `map.trees` */
export const crownMeshes = (map: ParkMap): Crown[] => world(map).crowns;

function build(map: ParkMap): MeshData {
  const rnd = mulberry32(2024);
  const m = new Mesher(rnd, bend);
  island(m, map, rnd);
  map.trees.forEach((t, i) => tree(m, t, i + (map.kind === 'park' ? 2 : 1)));
  if (map.kind === 'park') {
    const side = wayAlong(map, smooth(PATH2), 0.85, 0.014, rnd);
    const main = wayAlong(map, smooth(PATH), 1.15, 0.02, rnd);
    ribbon(m, map, side, main);
    ribbon(m, map, main, side);
    bigTree(m);
    longTable(m);
    for (const c of ROUND) roundTable(m, c.x, c.z);
    // (the others come and go: sim/rugs.ts)
    blanket(m, BLANKETS[0]!, 0);
    pond(m, rnd);
    for (const b of BENCHES) benchAt(m, b);
    gate(m, rnd);
    // bunting from the big tree over the bench to the birch
    bunting(m, BIG, [TREE.x, 0, TREE.z]);
    exit(m);
    for (const [x, z, s, f] of BUSHES) bush(m, x, z, s, f);
    for (const [x, z, s] of STONES) m.ball(x, s * 0.3, z, s * 1.2, s * 0.75, s, C.stone, { ...round(s * 1.2), bump: (t, p) => 1 + Math.sin(p * 3) * Math.sin(t * 4) * 0.07 });
  } else {
    bush(m, 1.2, -2.0, 0.42, '#f0c0c6');
    bush(m, -2.1, 0.95, 0.36);
    m.ball(0.9, 0.05, 2.2, 0.16, 0.1, 0.13, C.stone, round(0.16));
  }
  meadow(m, map, rnd);
  return m.build();
}

/** `lift` = how high its belly is: 0 on the water */
export function duckMesh(lift = 0, bent = 0): MeshData {
  const m = new Mesher(mulberry32(5), bent);
  m.at(0, lift, 0, () => duck(m));
  return m.build();
}
function duck(m: Mesher): void {
  m.ball(0, 0.1, 0, 0.13, 0.1, 0.19, '#fbf7ee', { nLon: 14, nLat: 9 });
  m.limb([0, 0.16, -0.15], [0, 0.21, -0.22], 0.05, 0.02, '#fbf7ee', 8);
  m.ball(0, 0.27, 0.12, 0.085, 0.085, 0.085, '#fbf7ee', { nLon: 12, nLat: 8 });
  m.ball(0, 0.25, 0.22, 0.04, 0.018, 0.05, '#cf8f76', { nLon: 8, nLat: 5 });
  m.outline = 0;
  for (const x of [0.06, -0.06]) m.ball(x, 0.29, 0.175, 0.012, 0.014, 0.012, '#33292a', { nLon: 6, nLat: 5 });
}
