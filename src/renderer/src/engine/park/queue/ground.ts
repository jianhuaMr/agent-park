/** What the little queue stands on: a thin strip of turf, a shut laptop, a sleeping duck (pure models). */
import { mulberry32 } from '../../core/rng';
import { Mesher, PAINT, type MeshData } from '../render/mesher';
import type { V3 } from '../render/math';

const C = { lawn: '#b2c991', lip: '#8fab6e', soil: '#c39c7a', path: '#e6d8bb', mark: '#6f8f5b', dark: '#5f7f50' };
/** half the depth of the strip and its height, metres */
export const DEPTH = 0.5;
export const THICK = 0.075;

/** `length` metres of turf around x = 0, its ends worn away */
export function groundMesh(length: number, inset = 0.1): MeshData {
  const rnd = mulberry32(77);
  const m = new Mesher(rnd);
  const X = length / 2 - inset;
  const n = Math.round(length * 10);
  // both long edges wander a little; toward the ends they meet
  const edge = (side: 1 | -1): (readonly [number, number])[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const u = (i / n) * 2 - 1;
      const t = Math.max(0, 1 - (X - Math.abs(u) * X) / 0.5);
      const round = Math.sqrt(1 - Math.min(1, t * t));
      return [u * X + (rnd() - 0.5) * 0.03, side * DEPTH * round * (0.93 + rnd() * 0.07)] as const;
    });
  const near = edge(1);
  const far = edge(-1);
  m.paint = PAINT.lawn;
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [far[i]!, near[i]!, near[i + 1]!, far[i + 1]!];
    m.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [c[0], 0, c[1]], [d[0], 0, d[1]], C.lawn);
  }
  // worn places where people stand and walk
  for (let x = -X + 0.7; x < X - 0.6; x += 0.9 + rnd() * 0.9) {
    const r = 0.28 + rnd() * 0.3;
    const z = 0.05 + rnd() * 0.12;
    const pts = Array.from({ length: 14 }, (_, i): readonly [number, number] => {
      const a = (-i / 14) * Math.PI * 2;
      const k = 0.88 + rnd() * 0.2;
      return [x + Math.cos(a) * r * k, z + Math.sin(a) * 0.17 * k];
    });
    m.prism(pts, 0.004, 0.004, C.path, C.path, 0);
  }
  m.paint = PAINT.thing;
  for (let i = 0; i < n; i++) {
    const a = near[i]!;
    const b = near[i + 1]!;
    const drop = 0.03 + (i % 5 === 0 ? 0.018 : 0);
    m.quad([a[0], -THICK, a[1]], [b[0], -THICK, b[1]], [b[0], -0.03, b[1]], [a[0], -0.03, a[1]], C.soil);
    m.quad([a[0], -drop, a[1] + 0.004], [b[0], -drop, b[1] + 0.004], [b[0], 0, b[1] + 0.004], [a[0], 0, a[1] + 0.004], C.lip);
  }
  const at = (y: number, dz = 0) => (p: readonly [number, number]): V3 => [p[0], y, p[1] + dz];
  m.line([...far.map(at(0)), ...[...near].reverse().map(at(0, 0.006))], 1);
  m.line(near.map(at(-THICK, 0.006)), 1.2);
  // grass: tufts of three blades, most of them behind the people
  for (let x = -X + 0.15; x < X - 0.1; x += 0.22 + rnd() * 0.42) {
    const back = rnd() < 0.72;
    const z = back ? -0.36 - rnd() * 0.08 : 0.4;
    const h = back ? 0.1 + rnd() * 0.12 : 0.05 + rnd() * 0.05;
    for (const s of [-1, 0, 1]) m.line([[x + s * 0.018, 0, z], [x + s * 0.045, h * (s ? 0.72 : 1), z]], 1.5, s ? C.mark : C.dark, 0.4);
  }
  // a few daisies
  m.outline = 0.8;
  for (const u of [-0.83, -0.29, 0.36, 0.9]) {
    const x = u * X + rnd() * 0.2;
    m.line([[x, 0, -0.38], [x + 0.01, 0.13, -0.38]], 1.2, C.mark);
    m.ball(x + 0.01, 0.15, -0.38, 0.042, 0.03, 0.042, '#fbf7ee', { nLon: 9, nLat: 6 });
    m.outline = 0;
    m.ball(x + 0.01, 0.168, -0.36, 0.018, 0.014, 0.018, '#e9c98a', { nLon: 7, nLat: 5 });
    m.outline = 0.8;
  }
  return m.build();
}

/** upright, its long side along z: carried under the arm, or held flat against the chest when turned */
export function shutLaptopMesh(): MeshData {
  const m = new Mesher(() => 0.5);
  m.box(0, 0, 0, 0.034, 0.25, 0.35, '#d5d7da', { ink: 1 });
  m.outline = 0;
  for (const x of [0.02, -0.02]) m.ball(x, 0.01, 0, 0.004, 0.026, 0.026, '#8fb09a', { nLon: 9, nLat: 6 });
  return m.build();
}

/** a duck asleep, its head laid back on its wings */
export function sleepingDuckMesh(): MeshData {
  const m = new Mesher(mulberry32(9));
  const w = '#fbf7ee';
  m.ball(0, 0.1, 0, 0.225, 0.115, 0.15, w, { nLon: 18, nLat: 11 });
  m.limb([-0.18, 0.13, 0], [-0.285, 0.2, 0], 0.062, 0.018, w, 9);
  m.ball(0.12, 0.215, 0.03, 0.095, 0.088, 0.09, w, { nLon: 14, nLat: 9 });
  m.ball(0.055, 0.185, 0.115, 0.05, 0.02, 0.03, '#d49a6c', { nLon: 9, nLat: 6 });
  m.line([[0.115, 0.224, 0.118], [0.135, 0.214, 0.122], [0.158, 0.222, 0.116]], 1.5);
  m.line([[-0.12, 0.13, 0.135], [-0.05, 0.095, 0.152], [0.03, 0.115, 0.146]], 1.1, '#a89a82', 0.4);
  return m.build();
}
