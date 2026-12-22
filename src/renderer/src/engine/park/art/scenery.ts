/** Everything in the park that stands still, and the ducks (pure models, no GPU). */
import { mixHex } from '../../core/palette';
import { mulberry32 } from '../../core/rng';
import { LINE, Mesher, PAINT, VERT, type MeshData } from '../render/mesher';
import { cross, dot, norm, type V3 } from '../render/math';
import { BASKET, BENCHES, BLANKETS, edge, GATE, PATH, PATH2, POND, ROUND, TABLE, toLine, TREE, type ParkMap, type Pt, type TreeDef } from '../world/map';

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

function island(m: Mesher, map: ParkMap, rnd: () => number): void {
  const n = map.kind === 'park' ? 96 : 48;
  const wob = Array.from({ length: n }, () => rnd());
  const at = (i: number, s: number): Pt => {
    const a = (-(i % n) / n) * Math.PI * 2;
    const pw = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v), map.e);
    const k = s * (1 + Math.sin(a * 5 + 1) * 0.008 + Math.sin(a * 9) * 0.006);
    return [pw(Math.cos(a)) * map.A * k, pw(Math.sin(a)) * map.B * k];
  };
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
  layer(0.996, lip, 0.985, mid, C.soil);
  layer(0.985, mid, 0.95, low, C.soil2);
  const ring = (s: number, y: (i: number) => number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => [at(i, s)[0], y(i), at(i, s)[1]]);
  m.line(ring(1, () => 0), 1.2);
  m.line(ring(1, lip), 0.8, '#5d6b45');
  m.line(ring(0.987, mid), 0.7, '#80604a');
  m.line(ring(0.95, low), 1.2);
  for (let i = 0; i < n; i += 3) {
    if (wob[i]! < 0.45) continue;
    const [x, z] = at(i, 0.992);
    const y = (-0.3 - wob[i]! * 0.2) * S;
    m.ball(x, y, z, 0.1 * (0.6 + S * 0.5), 0.07 * (0.6 + S * 0.5), 0.1 * (0.6 + S * 0.5), C.stone2, { nLon: 8, nLat: 6 });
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
  // roots: out of the cliff, over the first ledges, the tips hanging free
  const roots = map.kind === 'park' ? 9 : 4;
  for (let r = 0; r < roots; r++) {
    const i = Math.floor(((r + 0.3 + far() * 0.4) / roots) * n);
    const w = (map.kind === 'park' ? 0.075 : 0.035) * (0.8 + far() * 0.5);
    const pt = (s: number, q: number, side: number): V3 => {
      const [x, z] = at(i + side, s);
      return [x, deep(s, q), z];
    };
    const way = [pt(0.93, 0.0, 0), pt(0.85, 0.62, 0), pt(0.775, 0.86, 1), pt(0.735, 0.93, 1)];
    for (let q = 0; q < 3; q++) m.limb(way[q]!, way[q + 1]!, w * (1 - q * 0.28), w * (0.72 - q * 0.26), C.trunk, 7);
  }
}

function ribbon(m: Mesher, pts: readonly Pt[], w: number, y: number, rnd: () => number): void {
  const L: V3[] = [];
  const R: V3[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    const k = w / 2 + (rnd() - 0.5) * 0.09;
    L.push([p[0] + nx * k, y, p[1] + nz * k]);
    R.push([p[0] - nx * k, y, p[1] - nz * k]);
  });
  for (let i = 0; i + 1 < pts.length; i++) {
    m.quad(L[i]!, L[i + 1]!, R[i + 1]!, R[i]!, C.sand);
  }
  m.line(L, 0.7, '#b9a684');
  m.line(R, 0.7, '#b9a684');
}

/** the side the park was painted from (toward the viewer of the opening view) */
const FRONT: V3 = norm([Math.SQRT1_2 * Math.cos((34 * Math.PI) / 180), Math.sin((34 * Math.PI) / 180), Math.SQRT1_2 * Math.cos((34 * Math.PI) / 180)]);
/**
 * What only shows once the island is turned goes into a model of its own, with its own dice: the
 * front keeps every stroke it had. Both are joined in the end.
 */
let far = mulberry32(711);
let extra = new Mesher(far);
/** like `m.at`, for both models */
const at2 = (m: Mesher, x: number, y: number, z: number, fn: () => void, ry = 0, s = 1): void => {
  m.at(x, y, z, () => extra.at(x, y, z, fn, ry, 0, 0, s), ry, 0, 0, s);
};
const mark = (m: Mesher, n: number): void => {
  m.bone = extra.bone = n;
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

/** little curved leaf marks all over a crown ball: the ones at the front first, exactly where they always were */
function leafMarks(m: Mesher, c: V3, r: number, count: number, col: string, size: number, bump: Bump): void {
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
      (back ? extra : m).line([pt(-1, 0), pt(-0.5, 0.45), pt(0, 0.6), pt(0.5, 0.45), pt(1, 0)], 0.9, col, 0.6);
    }
  }
}

function crown(m: Mesher, balls: readonly (readonly [number, number, number, number])[], cols: readonly string[], vein: string, marks: number): void {
  let cy = 0;
  for (const b of balls) cy += b[1] / balls.length;
  balls.forEach((b, i) => {
    const bump: Bump = (t, p) => 1 + Math.sin(p * 5 + i) * Math.sin(t * 5 + i * 2) * 0.03;
    m.ball(b[0], b[1], b[2], b[3], b[3] * 0.9, b[3], cols[i % cols.length]!, { nLon: 18, nLat: 11, lean: { c: [0, cy - 0.3, 0], k: 0.55 }, bump });
    leafMarks(m, [b[0], b[1], b[2]], b[3], Math.round(marks * b[3] * b[3]), vein, 0.085, bump);
  });
}

/** `top` marks what belongs to the crown (see `split`) */
function tree(m: Mesher, t: TreeDef, top: number): void {
  at2(m, t.x, 0, t.z, () => {
    if (t.kind === 'pine') {
      m.tube([{ y: 0, rx: 0.15 }, { y: 0.7, rx: 0.11 }], C.trunk, { n: 9 });
      mark(m, top);
      for (let i = 0; i < 4; i++) {
        const y = 0.5 + i * 0.55;
        const r = 0.98 - i * 0.2;
        m.tube([{ y, rx: r * 0.93 }, { y: y + 0.09, rx: r }, { y: y + 0.45, rx: r * 0.58 }, { y: y + 0.86, rx: 0.05 + (3 - i) * 0.05 }], i % 2 ? C.pine : C.pine2, { n: 14 });
        for (let k = 0; k < 7; k++) {
          const a = 0.785 + (k - 3) * 0.4 + m.rnd() * 0.2;
          const q = r * 0.86;
          m.line([[Math.sin(a) * q, y + 0.24, Math.cos(a) * q], [Math.sin(a + 0.06) * (q + 0.07), y + 0.13, Math.cos(a + 0.06) * (q + 0.07)]], 0.9, '#50755d');
        }
        for (let k = 0; k < 9; k++) {
          const a = 0.785 + Math.PI + (k - 4) * 0.33 + far() * 0.1;
          const q = r * 0.86;
          extra.line([[Math.sin(a) * q, y + 0.24, Math.cos(a) * q], [Math.sin(a + 0.06) * (q + 0.07), y + 0.13, Math.cos(a + 0.06) * (q + 0.07)]], 0.9, '#50755d');
        }
      }
      mark(m, 0);
      return;
    }
    if (t.kind === 'birch') {
      m.limb([0, 0, 0], [0.05, 2.2, 0], 0.11, 0.07, C.birch);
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
    m.limb([0, 0, 0], [0.04, 1.15, 0], 0.17, 0.12, C.trunk);
    m.limb([0.02, 0.85, 0], [0.4, 1.45, 0.1], 0.08, 0.05, C.trunk);
    m.limb([0.02, 0.8, 0], [-0.38, 1.4, 0.1], 0.08, 0.05, C.trunk);
    mark(m, top);
    crown(
      m,
      [[0, 1.95, 0, 0.82], [0.62, 1.68, 0.12, 0.55], [-0.6, 1.72, 0.18, 0.56], [0.12, 1.62, 0.56, 0.52], [-0.1, 2.5, -0.05, 0.55], [0.42, 2.25, 0.1, 0.5]],
      pink ? [C.pink, C.pink2, '#e9b3ba'] : [C.leaf, C.leaf2, C.leaf3],
      pink ? '#c98c95' : C.mark,
      26
    );
    mark(m, 0);
    m.outline = 0;
    if (pink) for (let k = 0; k < 14; k++) m.ball((m.rnd() - 0.35) * 1.5, 0.02, (m.rnd() - 0.35) * 1.5, 0.035, 0.008, 0.028, C.pink2, { nLon: 6, nLat: 4 });
    m.outline = 1;
  }, 0, t.s);
}

/** which way the little door looks: away from the opening view */
const DOOR = Math.PI * 1.25;

/** somebody small lives in the big tree */
function littleDoor(): void {
  const m = extra;
  // an arch standing up: x to the side, -z up, y toward whoever stands in front of it
  const arch = (w: number, h: number): Pt[] => [[-w, 0], [w, 0], ...Array.from({ length: 9 }, (_, i): Pt => [Math.cos((i / 8) * Math.PI) * w, -(h - w) - Math.sin((i / 8) * Math.PI) * w])];
  m.at(Math.sin(DOOR) * 0.3, 0.25, Math.cos(DOOR) * 0.3, () => {
    m.at(0, 0, 0, () => {
      m.prism(arch(0.185, 0.5), 0, 0.2, C.wood2, C.wood2, 1);
      m.prism(arch(0.138, 0.445), 0.2, 0.206, '#9dbdbb', '#9dbdbb', 0.9);
      for (const x of [-0.047, 0.047]) m.line([[x, 0.208, 0], [x, 0.208, -0.43]], 0.7, '#6f918f');
      m.ball(0.094, 0.216, -0.19, 0.02, 0.016, 0.02, '#fbf4e8', { nLon: 8, nLat: 5 });
    }, 0, Math.PI / 2);
    m.box(0, 0.02, 0.28, 0.34, 0.05, 0.16, C.stone, { ink: 0.9 });
  }, DOOR);
}

/** the big tree in the middle of the plaza, with a bench around it */
function bigTree(m: Mesher): void {
  const R = TREE.plaza;
  m.prism(loop(48, (a) => [TREE.x + Math.cos(a) * R, TREE.z + Math.sin(a) * R]), 0.0, 0.028, C.sand, '#cfc0a2', 0.9);
  for (let k = 0; k < 2; k++) {
    const r = R - 0.3 - k * 0.62;
    m.line(loop(49, (a) => [TREE.x + Math.cos(a * (49 / 48)) * r, TREE.z + Math.sin(a * (49 / 48)) * r]).map((p): V3 => [p[0], 0.031, p[1]]), 0.7, '#c9b796');
  }
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    m.line([[TREE.x + Math.cos(a) * (R - 0.3), 0.031, TREE.z + Math.sin(a) * (R - 0.3)], [TREE.x + Math.cos(a) * R, 0.031, TREE.z + Math.sin(a) * R]], 0.6, '#c9b796');
  }
  at2(m, TREE.x, 0, TREE.z, () => {
    m.tube([{ y: 0.02, rx: 0.86 }, { y: 0.24, rx: 0.86 }], C.stone, { n: 28, edge: 1 });
    m.tube([{ y: 0.241, rx: 0.76 }, { y: 0.25, rx: 0.76 }], '#97b277', { n: 28 });
    // ring bench: planks on short legs
    const n = 30;
    for (let i = 0; i < n; i++) {
      const a0 = (-i / n) * Math.PI * 2;
      const a1 = (-(i + 0.93) / n) * Math.PI * 2;
      m.prism([[Math.cos(a0) * 1.02, Math.sin(a0) * 1.02], [Math.cos(a0) * 1.46, Math.sin(a0) * 1.46], [Math.cos(a1) * 1.46, Math.sin(a1) * 1.46], [Math.cos(a1) * 1.02, Math.sin(a1) * 1.02]], 0.36, 0.42, i % 3 ? C.wood : mixHex(C.wood, '#ffffff', 0.12), C.wood2, 0.7);
      if (i % 5 === 0) m.box(Math.cos(a0) * 1.25, 0.18, Math.sin(a0) * 1.25, 0.09, 0.36, 0.09, C.dark, { ink: 0.8 });
    }
    m.tube([{ y: 0.2, rx: 0.52 }, { y: 0.42, rx: 0.4 }, { y: 1.1, rx: 0.32 }, { y: 2.0, rx: 0.3, cx: 0.05 }, { y: 2.6, rx: 0.33, cx: 0.08 }], C.trunk, { n: 14 });
    for (const [x, z] of [[0.45, 0.3], [0.1, 0.52], [-0.4, 0.38], [0.5, -0.2]] as const) m.limb([x * 0.4, 0.5, z * 0.4], [x * 1.15, 0.24, z * 1.15], 0.13, 0.05, C.trunk);
    m.limb([0.1, 2.0, 0], [1.05, 2.9, 0.15], 0.18, 0.1, C.trunk);
    m.limb([0, 2.0, 0], [-0.95, 2.95, 0.25], 0.18, 0.1, C.trunk);
    m.limb([0.05, 2.1, 0.05], [0.2, 2.95, 0.85], 0.15, 0.09, C.trunk);
    for (let k = 0; k < 9; k++) {
      const a = 0.2 + k * 0.17;
      m.line([[Math.sin(a) * 0.36, 0.7 + (k % 3) * 0.12, Math.cos(a) * 0.36], [Math.sin(a) * 0.325, 1.15 + (k % 4) * 0.2, Math.cos(a) * 0.325]], 1, '#775a46', 0.7);
    }
    for (let k = 0; k < 11; k++) {
      const a = 2.5 + k * 0.27;
      if (Math.abs(a - DOOR) < 0.5) continue;
      extra.line([[Math.sin(a) * 0.36, 0.7 + (k % 3) * 0.12, Math.cos(a) * 0.36], [Math.sin(a) * 0.325 + 0.015, 1.15 + (k % 4) * 0.2, Math.cos(a) * 0.325]], 1, '#775a46', 0.7);
    }
    for (const [a, l] of [[DOOR - 0.72, 0.6], [DOOR + 0.78, 0.56], [DOOR + 1.5, 0.5]] as const) extra.limb([Math.sin(a) * 0.22, 0.52, Math.cos(a) * 0.22], [Math.sin(a) * l, 0.24, Math.cos(a) * l], 0.13, 0.05, C.trunk);
    littleDoor();
    mark(m, 1);
    crown(
      m,
      [
        [0, 3.9, 0, 1.45], [1.35, 3.45, 0.1, 1.0], [-1.3, 3.5, 0.2, 1.02], [0.25, 3.3, 1.2, 0.95], [-0.3, 3.5, -1.2, 1.0], [0.85, 4.3, 0.5, 0.95],
        [-0.85, 4.4, 0.35, 0.95], [0.05, 4.95, 0.05, 0.95], [1.0, 3.2, 1.0, 0.66], [-0.95, 3.15, 1.0, 0.68], [1.0, 3.7, -0.9, 0.85]
      ],
      [C.leaf, C.leaf2, C.leaf, C.leaf3, C.leaf2],
      C.mark,
      24
    );
    mark(m, 0);
    // paper lanterns in the tree
    [[1.45, 2.55, 0.75, '#fbf4e8'], [0.75, 2.2, 1.45, '#eec4c4'], [-0.75, 2.3, 1.3, '#bcd6dc'], [1.9, 2.75, -0.1, '#d6cbe4']].forEach(([x, y, z, col]) => {
      const p = [x as number, y as number, z as number] as const;
      m.line([[p[0], p[1] + 0.13, p[2]], [p[0] * 0.98, p[1] + 0.75, p[2] * 0.98]], 0.8);
      m.ball(p[0], p[1], p[2], 0.15, 0.17, 0.15, col as string, { nLon: 14, nLat: 9 });
    });
    for (const [x, y, z, col] of [[-1.25, 2.62, -0.95, '#eec4c4'], [-0.2, 2.45, -1.5, '#fbf4e8'], [0.95, 2.85, -1.05, '#bcd6dc']] as const) {
      extra.line([[x, y + 0.13, z], [x * 0.98, y + 0.75, z * 0.98]], 0.8);
      extra.ball(x, y, z, 0.15, 0.17, 0.15, col, { nLon: 14, nLat: 9 });
    }
  });
}

function mug(m: Mesher, x: number, y: number, z: number, col: string): void {
  m.at(x, y, z, () => m.tube([{ y: 0, rx: 0.042 }, { y: 0.095, rx: 0.046 }], col, { n: 12, edge: 0.7 }));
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

function roundTable(m: Mesher, x: number, z: number): void {
  m.at(x, 0, z, () => {
    m.tube([{ y: 0, rx: 0.32 }, { y: 0.06, rx: 0.3 }, { y: 0.09, rx: 0.08 }, { y: 0.7, rx: 0.08 }], C.wood2, { n: 14 });
    m.tube([{ y: 0.7, rx: 0.68 }, { y: 0.76, rx: 0.68 }], C.white, { n: 28, edge: 1 });
    for (const a of [-2.36, 2.75, -1.2, 0.8]) {
      const r = 0.98;
      m.at(Math.sin(a) * r, 0, Math.cos(a) * r, () => {
        m.tube([{ y: 0, rx: 0.15 }, { y: 0.34, rx: 0.13 }], '#a9bfb2', { n: 12 });
        m.tube([{ y: 0.34, rx: 0.215 }, { y: 0.42, rx: 0.215 }], '#c5d6c9', { n: 16, edge: 0.7 });
      });
    }
    mug(m, 0.05, 0.76, 0.03, '#e8c3c3');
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

function blanket(m: Mesher, b: { x: number; z: number; turn: number }, k: number): void {
  const [a, c] = [['#e7b9b6', '#fbf3ea'], ['#a9c8d4', '#f7f5ee'], ['#c9bfdf', '#f8f4f0'], ['#b7d1b0', '#faf6ea']][k % 4]! as [string, string];
  at2(m, b.x, 0, b.z, () => {
    const n = 7;
    const s = 2.3;
    for (let i = 0; i < n; i++) m.box(0, 0.018, (i - (n - 1) / 2) * (s / n), s, 0.022, s / n, i % 2 ? c : a, { ink: 0 });
    m.line([[-s / 2, 0.031, -s / 2], [s / 2, 0.031, -s / 2], [s / 2, 0.031, s / 2], [-s / 2, 0.031, s / 2], [-s / 2, 0.031, -s / 2]], 1);
    for (let i = 0; i < 12; i++) for (const e of [1, -1]) m.line([[(e * s) / 2, 0.025, (i / 11 - 0.5) * s], [e * (s / 2 + 0.07), 0.015, (i / 11 - 0.5) * s]], 0.8, '#8d7f74');
    basket(m);
  }, b.turn);
}

function pond(m: Mesher, rnd: () => number): void {
  const pts = loop(40, (a) => {
    const k = 1 + Math.sin(a * 2 + 0.6) * 0.07 + Math.sin(a * 3) * 0.05;
    return [POND.x + Math.cos(a) * POND.rx * k, POND.z + Math.sin(a) * POND.rz * k];
  });
  m.paint = PAINT.water;
  m.prism(pts, 0.012, 0.012, C.water, C.water, 1);
  m.paint = PAINT.thing;
  pts.forEach((p, i) => {
    if (i % 2 && rnd() < 0.45) return;
    const s = 0.11 + rnd() * 0.09;
    m.ball(p[0], 0.03, p[1], s * 1.25, s * 0.72, s, rnd() < 0.5 ? C.stone : C.stone2, { nLon: 9, nLat: 6 });
  });
  for (const [x, z, r] of [[-0.7, -0.6, 0.2], [-0.35, -0.95, 0.14], [0.55, 0.95, 0.19], [-0.95, 0.4, 0.15]] as const) {
    m.prism(loop(14, (a, i) => (i === 0 ? [POND.x + x, POND.z + z] : [POND.x + x + Math.cos(a) * r, POND.z + z + Math.sin(a) * r])), 0.014, 0.03, '#8fb884', '#759d6c', 0.8);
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
      m.ball(0, 0.04, z, 0.24, 0.13, 0.22, C.leaf, { nLon: 10, nLat: 7 });
    }
    m.box(0, 2.12, 0, 0.16, 0.1, 2.1, C.white, { ink: 1 });
    m.box(0, 1.86, 0, 0.08, 0.07, 1.7, C.white, { ink: 0.9 });
    for (let i = 0; i < 15; i++) {
      const u = i / 14;
      const z = -1.0 + u * 2.0;
      const drop = u < 0.12 || u > 0.88 ? 0.25 : 0;
      m.ball((rnd() - 0.5) * 0.12, 2.24 - drop + rnd() * 0.08, z, 0.15 + rnd() * 0.06, 0.13, 0.16, i % 2 ? C.leaf : C.leaf2, { nLon: 10, nLat: 7 });
      if (i % 2) m.ball(0.13, 2.26 - drop, z, 0.055, 0.05, 0.055, i % 4 === 1 ? '#f0c0c6' : C.white, { nLon: 8, nLat: 5 });
      if (i % 2) extra.ball(-0.15, 2.25 - drop, z + 0.05, 0.055, 0.05, 0.055, i % 4 === 1 ? C.white : '#f0c0c6', { nLon: 8, nLat: 5 });
    }
  }, -Math.PI / 2);
}

function bunting(m: Mesher, a: V3, b: V3, sag: number, n: number): void {
  const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  m.line(Array.from({ length: 21 }, (_, i) => at(i / 20)), 1);
  const cols = ['#e8b4b4', '#fbf6ea', '#a9c8d4', '#c9bfdf', '#b7d1b0'];
  for (let i = 0; i < n; i++) {
    const p = at((i + 0.3) / n);
    const q = at((i + 0.8) / n);
    const t: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 0.24, (p[2] + q[2]) / 2];
    m.tri(p, q, t, cols[i % 5]!);
    m.tri(q, p, t, cols[i % 5]!);
    m.line([p, t, q], 0.8);
  }
}

function meadow(m: Mesher, map: ParkMap, rnd: () => number): void {
  const park = map.kind === 'park';
  const free = (x: number, z: number, pad: number): boolean =>
    edge(map, x, z) < 0.955 &&
    (!park || (toLine(PATH, x, z) > 0.75 && toLine(PATH2, x, z) > 0.62 && Math.hypot(x - TREE.x, z - TREE.z) > TREE.plaza + 0.15 && Math.hypot((x - POND.x) / (POND.rx + 0.3), (z - POND.z) / (POND.rz + 0.3)) > 1)) &&
    !map.rects.some((r) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad) &&
    ![...map.circles, ...(park ? BLANKETS.map((b) => ({ x: b.x, z: b.z, r: 1.55 })) : map.desks.map((d) => ({ x: d.x + 0.2, z: d.z + 0.2, r: 0.5 })))].some((c) => Math.hypot(c.x - x, c.z - z) < c.r + pad);
  const n = park ? 260 : 60;
  for (let i = 0; i < n; i++) {
    const x = (rnd() * 2 - 1) * map.A;
    const z = (rnd() * 2 - 1) * map.B;
    if (!free(x, z, 0.1)) continue;
    const h = 0.09 + rnd() * 0.07;
    for (const d of [-0.05, 0, 0.055]) m.line([[x + d * 0.4, 0, z - d * 0.4], [x + d * 1.4, h * (d ? 0.8 : 1), z - d * 1.4]], 1.1, rnd() < 0.5 ? '#7f9c62' : '#8caa6c');
  }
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
  return { verts: add(a.verts, b.verts), lines: add(a.lines, b.lines) };
}
const split = (d: MeshData, n: number): MeshData => ({ verts: pick(d.verts, VERT, 14, n), lines: pick(d.lines, LINE, 11, n) });

function ballAround(mesh: MeshData): Crown {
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
  return { mesh, x, y, z, r };
}

const made = new WeakMap<ParkMap, { still: MeshData; crowns: Crown[] }>();
function world(map: ParkMap): { still: MeshData; crowns: Crown[] } {
  let w = made.get(map);
  if (!w) {
    far = mulberry32(711);
    extra = new Mesher(far);
    const near = build(map);
    const all = joined(near, extra.build());
    extra = new Mesher(far);
    const n = map.trees.length + (map.kind === 'park' ? 1 : 0);
    w = { still: split(all, 0), crowns: Array.from({ length: n }, (_, i) => ballAround(split(all, i + 1))) };
    made.set(map, w);
  }
  return w;
}

/** everything that stands still, without the tree crowns */
export const sceneryMesh = (map: ParkMap): MeshData => world(map).still;

/** the tree crowns with their marks. In the park number 0 is the big tree, then `map.trees` in order; in the widget just `map.trees` */
export const crownMeshes = (map: ParkMap): Crown[] => world(map).crowns;

function build(map: ParkMap): MeshData {
  const rnd = mulberry32(2024);
  const m = new Mesher(rnd);
  island(m, map, rnd);
  map.trees.forEach((t, i) => tree(m, t, i + (map.kind === 'park' ? 2 : 1)));
  if (map.kind === 'park') {
    ribbon(m, smooth(PATH2), 0.85, 0.014, rnd);
    ribbon(m, smooth(PATH), 1.15, 0.02, rnd);
    bigTree(m);
    longTable(m);
    for (const c of ROUND) roundTable(m, c.x, c.z);
    BLANKETS.forEach((b, k) => blanket(m, b, k));
    pond(m, rnd);
    for (const b of BENCHES) benchAt(m, b);
    gate(m, rnd);
    // bunting from the big tree over the long table to a pole
    const pole: V3 = [6.4, 2.9, -4.3];
    m.tube([{ y: 0, rx: 0.06 }, { y: 2.95, rx: 0.045 }].map((r) => ({ ...r, cx: pole[0], cz: pole[2] })), C.white, { n: 9 });
    m.ball(pole[0], 3.0, pole[2], 0.08, 0.08, 0.08, '#e8b4b4', { nLon: 9, nLat: 7 });
    bunting(m, [TREE.x + 1.2, 3.0, TREE.z + 0.5], pole, 0.65, 17);
    for (const [x, z, s, f] of [
      [-4.6, -7.4, 0.9, '#fbf6ee'], [0.4, -7.7, 0.95, undefined], [6.2, -7.5, 1, '#f0c0c6'], [-8.9, 1.2, 0.8, undefined], [-8.6, -5.4, 0.7, undefined], [8.9, -1.5, 0.75, '#fbf6ee'], [7.9, 5.4, 0.7, undefined], [-2.4, 7.9, 0.7, '#cbbfe4']
    ] as const) bush(m, x, z, s, f);
    for (const [x, z, s] of [[-4.2, -6.9, 0.3], [8.3, 3.6, 0.34], [8.55, 4.15, 0.2], [-8.4, 6.0, 0.28], [4.9, 7.6, 0.26]] as const) m.ball(x, s * 0.3, z, s * 1.2, s * 0.75, s, C.stone, { nLon: 12, nLat: 8, bump: (t, p) => 1 + Math.sin(p * 3) * Math.sin(t * 4) * 0.07 });
  } else {
    bush(m, 1.2, -2.0, 0.42, '#f0c0c6');
    bush(m, -2.1, 0.95, 0.36);
    m.ball(0.9, 0.05, 2.2, 0.16, 0.1, 0.13, C.stone, { nLon: 10, nLat: 7 });
  }
  meadow(m, map, rnd);
  return m.build();
}

/** `lift` = how high its belly is: 0 on the water */
export function duckMesh(lift = 0): MeshData {
  const m = new Mesher(mulberry32(5));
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
