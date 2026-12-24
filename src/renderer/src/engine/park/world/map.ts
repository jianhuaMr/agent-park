/**
 * Where everything in the park is (pure). Ground plane x / z in metres; the viewer looks from the
 * +x +z corner, so things with a small x + z are at the back. People's places are all generated
 * from here; there is always a place for one more person on the lawn.
 */
import { mulberry32 } from '../../core/rng';
import type { SeatKind } from '../art/person';

export interface Spot {
  id: string;
  x: number;
  z: number;
  /** facing, radians: 0 = +z, PI/2 = +x */
  yaw: number;
  seat: SeatKind;
}
export type Pt = readonly [number, number];
export interface Circle {
  x: number;
  z: number;
  r: number;
}
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface TreeDef {
  x: number;
  z: number;
  kind: 'round' | 'pine' | 'birch' | 'blossom';
  s: number;
}
export interface ParkMap {
  kind: 'park' | 'widget';
  /** island half sizes and corner roundness */
  A: number;
  B: number;
  e: number;
  /** picture-plane bounds of everything: left, bottom, right, top */
  bounds: readonly [number, number, number, number];
  /** work places at tables, best first */
  desks: Spot[];
  /** team blankets: the lead's place first */
  teams: Spot[][];
  me: Spot | null;
  /** next to me, for people who wait for me */
  ask: Spot[];
  leisure: Spot[];
  naps: Spot[];
  gate: { inside: Pt; outside: Pt } | null;
  trees: TreeDef[];
  circles: Circle[];
  rects: Rect[];
  /** extra places on the lawn, made on demand */
  lawn(i: number): Spot;
}

export const TREE = { x: -3.7, z: -3.9, plaza: 2.75, bench: 1.25 };
export const TABLE = { x: 2.7, z: -1.75, len: 6.6, w: 1.05 };
export const ROUND: readonly Circle[] = [
  { x: -2.1, z: 1.75, r: 0.62 },
  { x: 5.5, z: -5.5, r: 0.62 }
];
export const POND = { x: -6.3, z: 2.0, rx: 1.75, rz: 1.95 };
export const BLANKETS: readonly (Circle & { turn: number })[] = [
  { x: 2.0, z: 2.75, r: 1.3, turn: 0.1 },
  { x: 5.75, z: 3.0, r: 1.3, turn: -0.12 },
  { x: -1.6, z: 5.5, r: 1.3, turn: 0.18 },
  { x: 2.3, z: 6.1, r: 1.3, turn: -0.05 }
];
/** the picnic basket on each blanket: its place and turn there, its size (closed), and how high it stands */
export const BASKET = { x: 0.08, y: 0.03, z: -0.05, turn: 0.5, w: 0.42, d: 0.28, h: 0.2 };
/** where the lid of each basket belongs: the middle of its hinge. A closed lid has pitch 0, an open one about -1.9 */
export const LIDS: readonly { x: number; y: number; z: number; yaw: number }[] = BLANKETS.map((b) => {
  const yaw = b.turn + BASKET.turn;
  const [c, s] = [Math.cos(b.turn), Math.sin(b.turn)];
  return {
    x: b.x + c * BASKET.x + s * BASKET.z - (Math.sin(yaw) * BASKET.d) / 2,
    y: BASKET.y + BASKET.h - 0.01,
    z: b.z - s * BASKET.x + c * BASKET.z - (Math.cos(yaw) * BASKET.d) / 2,
    yaw
  };
});
export const BENCHES: readonly { x: number; z: number; yaw: number }[] = [
  { x: -8.15, z: -0.55, yaw: 0.75 },
  { x: -0.2, z: -5.6, yaw: 0.1 }
];
export const GATE = { x: -4.95, z: 7.55 };
/** the sandy path, drawn and kept free */
export const PATH: readonly Pt[] = [[9.72, 0.55], [6.8, 0.5], [3.4, 0.42], [0.4, 0.25], [-1.6, -0.9], [-2.8, -2.4]];
/**
 * (v0.1.2) The way out, where the sandy path leaves the lawn in the east: two short posts, one on each
 * side of the path, a small lantern on the second. `x`, `z`: the middle between them; `h`: how high the
 * top of each post is (a bird can sit there).
 */
export const EXIT = {
  x: 9.15,
  z: 0.55,
  posts: [
    { x: 9.15, z: -0.2, h: 0.78 },
    { x: 9.15, z: 1.3, h: 1.12 }
  ]
} as const;
export const PATH2: readonly Pt[] = [[-0.5, 0.0], [-3.3, 0.35], [-4.35, 2.6], [-4.2, 5.2], [-4.9, 7.4], [-5.2, 8.6]];

export const TO_VIEWER = Math.PI / 4;

/** my table place: where deliveries lie (beside my laptop, at the end of the long table), and who brings one stands */
export const PILE = { x: TABLE.x + TABLE.len / 2 - 0.27, y: 0.765, z: TABLE.z - 0.22 };
export const DROP: Spot = { id: 'drop', x: TABLE.x + TABLE.len / 2 + 0.36, z: PILE.z, yaw: -Math.PI / 2, seat: 'stand' };
/** nice points to stroll to; all on open ground */
export const STROLLS: readonly Pt[] = [[-0.5, 0.05], [-3.4, 0.5], [-4.1, 3.4], [3.6, 0.6], [7.2, 0.7], [0.3, 4.1], [-3.9, 6.2], [8.0, -0.9], [0.3, -4.0], [4.0, 4.5], [7.4, 4.6], [-6.6, 5.2]];

/** distance from a point to a polyline */
export function toLine(pts: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const l = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l));
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
  }
  return best;
}

/** 1 = on the island's edge, less inside */
export function edge(m: Pick<ParkMap, 'A' | 'B' | 'e'>, x: number, z: number): number {
  const q = 2 / m.e;
  return Math.pow(Math.pow(Math.abs(x) / m.A, q) + Math.pow(Math.abs(z) / m.B, q), 1 / q);
}

function lawnSpots(m: ParkMap): (i: number) => Spot {
  const list: Spot[] = [];
  const rnd = mulberry32(77);
  const lim = m.kind === 'widget' ? 0.7 : 0.86;
  const taken: Circle[] = [...m.circles, ...[...m.desks, ...m.leisure, ...m.naps, ...m.ask, ...m.teams.flat()].map((s) => ({ x: s.x, z: s.z, r: 0.55 }))];
  return (i) => {
    let gap = 1.15;
    for (let tries = 0; list.length <= i && tries < 4000; tries++) {
      if (tries % 400 === 399) gap *= 0.75;
      const x = (rnd() * 2 - 1) * m.A;
      const z = (rnd() * 2 - 1) * m.B;
      if (edge(m, x, z) > lim) continue;
      if (m.kind === 'park' && (toLine(PATH, x, z) < 0.95 || toLine(PATH2, x, z) < 0.8 || Math.hypot(x - TREE.x, z - TREE.z) < TREE.plaza)) continue;
      if (taken.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + gap * 0.62)) continue;
      if (m.rects.some((r) => x > r.x0 - 0.5 && x < r.x1 + 0.5 && z > r.z0 - 0.5 && z < r.z1 + 0.5)) continue;
      taken.push({ x, z, r: gap * 0.6 });
      list.push({ id: `lawn${list.length}`, x, z, yaw: TO_VIEWER + (rnd() - 0.5) * 1.1, seat: 'ground' });
    }
    return list[i] ?? { id: `lawn${i}`, x: ((i * 7) % 11) - 5, z: 4 + ((i * 3) % 4), yaw: TO_VIEWER, seat: 'ground' };
  };
}

function build(): ParkMap {
  const desks: Spot[] = [];
  const step = 1.24;
  const seatZ = TABLE.w / 2 + 0.3;
  const xs = [0, 1, 2, 3, 4].map((i) => TABLE.x + (i - 2) * step);
  // the far side looks at the viewer; my place is an ordinary one there, at the gate end
  const far = xs.map((x, i): Spot => ({ id: `far${i}`, x, z: TABLE.z - seatZ, yaw: 0, seat: 'table' }));
  const near = xs.map((x, i): Spot => ({ id: `near${i}`, x, z: TABLE.z + seatZ, yaw: Math.PI, seat: 'table' }));
  const me = far.pop()!;
  desks.push(far[1]!, far[3]!, far[0]!, far[2]!);
  const round: Spot[] = [];
  ROUND.forEach((c, k) => {
    for (const [i, a] of [[0, -2.36], [1, 2.75], [2, -1.2], [3, 0.8]] as const) {
      const r = c.r + 0.36;
      round.push({ id: `round${k}${i}`, x: c.x + Math.sin(a) * r, z: c.z + Math.cos(a) * r, yaw: a + Math.PI, seat: 'table' });
    }
  });
  desks.push(round[0]!, round[4]!, near[1]!, round[1]!, round[5]!, near[3]!, round[2]!, round[6]!, near[0]!, near[2]!, round[3]!, round[7]!, near[4]!);

  const teams = BLANKETS.map((b, k) =>
    [Math.PI * 1.25, Math.PI * 0.86, Math.PI * 1.64, Math.PI * 0.5, Math.PI * 1.98, Math.PI * 0.2].map((a, i): Spot => ({ id: `team${k}${i}`, x: b.x + Math.sin(a) * 1.0, z: b.z + Math.cos(a) * 1.0, yaw: a + Math.PI, seat: 'ground' }))
  );
  const endX = TABLE.x + TABLE.len / 2;
  // the end of the table first, then around my chair; seen from the front no head hides another
  const ask: Spot[] = ([[endX + 0.55, -2.55], [endX + 0.95, -1.55], [endX + 0.75, -3.6], [endX + 1.65, -2.3], [endX - 0.3, -3.5], [endX + 0.3, -1.2], [endX - 1.2, -3.6], [endX - 1.8, -3.4]] as const).map(([x, z], i) => ({ id: `ask${i}`, x, z, yaw: TO_VIEWER * 0.55 + (i === 1 ? 0.2 : 0), seat: 'stand' }));

  const ring = (a: number, i: number): Spot => ({ id: `tree${i}`, x: TREE.x + Math.sin(a) * (TREE.bench + 0.06), z: TREE.z + Math.cos(a) * (TREE.bench + 0.06), yaw: a, seat: 'bench' });
  const bench = BENCHES.flatMap((b, k) => [0.42, -0.42].map((d, i): Spot => ({ id: `bench${k}${i}`, x: b.x + Math.cos(b.yaw) * d + Math.sin(b.yaw) * 0.05, z: b.z - Math.sin(b.yaw) * d + Math.cos(b.yaw) * 0.05, yaw: b.yaw, seat: 'bench' })));
  const leisure: Spot[] = [
    ring(0.15, 0), bench[0]!, { id: 'pond0', x: -5.0, z: 4.35, yaw: -2.5, seat: 'stand' }, ring(1.35, 1), bench[2]!, bench[1]!,
    { id: 'pond1', x: -6.1, z: -0.55, yaw: 0.25, seat: 'stand' }, ring(2.35, 4), bench[3]!, { id: 'grass0', x: -7.2, z: 5.0, yaw: 0.9, seat: 'ground' },
    { id: 'pond2', x: -3.95, z: 2.95, yaw: -1.95, seat: 'stand' }, { id: 'grass1', x: 0.2, z: 2.6, yaw: 0.6, seat: 'ground' }, { id: 'grass2', x: 7.9, z: 2.0, yaw: 0.5, seat: 'ground' }
  ];
  const naps: Spot[] = [ring(0.78, 2), ring(-0.55, 3), { id: 'nap0', x: 7.3, z: -3.0, yaw: 0.6, seat: 'ground' }];

  const trees: TreeDef[] = [
    { x: -8.3, z: -3.4, kind: 'round', s: 0.95 }, { x: -7.1, z: -5.6, kind: 'pine', s: 1.15 }, { x: -5.9, z: -7.2, kind: 'blossom', s: 0.85 },
    { x: 1.9, z: -7.2, kind: 'birch', s: 1 }, { x: 3.3, z: -7.5, kind: 'birch', s: 0.82 }, { x: 8.2, z: -6.3, kind: 'round', s: 0.8 }, { x: 8.6, z: -3.9, kind: 'pine', s: 0.8 },
    { x: -8.7, z: 4.4, kind: 'blossom', s: 0.78 }, { x: -7.0, z: 7.1, kind: 'round', s: 0.62 }
  ];
  const circles: Circle[] = [
    { x: TREE.x, z: TREE.z, r: TREE.bench - 0.1 }, ...ROUND.map((c) => ({ ...c, r: c.r + 0.12 })), ...trees.map((t) => ({ x: t.x, z: t.z, r: 0.45 })),
    { x: POND.x, z: POND.z, r: 1.95 }, ...BENCHES.map((b) => ({ x: b.x, z: b.z, r: 0.5 })), ...BLANKETS.map((b) => ({ x: b.x, z: b.z, r: 0.95 })),
    { x: GATE.x - 0.85, z: GATE.z, r: 0.2 }, { x: GATE.x + 0.85, z: GATE.z, r: 0.2 }
  ];
  const rects: Rect[] = [{ x0: TABLE.x - TABLE.len / 2 - 0.1, z0: TABLE.z - TABLE.w / 2 - 0.35, x1: TABLE.x + TABLE.len / 2 + 0.1, z1: TABLE.z + TABLE.w / 2 + 0.35 }];
  const m: ParkMap = {
    kind: 'park', A: 9.7, B: 8.7, e: 0.62, bounds: [-10.75, -6.75, 10.75, 8.2], desks, teams, me, ask, leisure, naps,
    gate: { inside: [-4.75, 6.7], outside: [-5.1, 8.35] }, trees, circles, rects, lawn: () => me
  };
  m.lawn = lawnSpots(m);
  return m;
}

/** the desktop widget: a handful of people in a row on a small round lawn */
function buildWidget(): ParkMap {
  const desks: Spot[] = [0, -1, 1, -2, 2].map((k, i) => {
    const s = k * 1.03;
    const back = Math.abs(k) === 1 ? 0.78 : Math.abs(k) === 2 ? 0.48 : 0.9;
    return { id: `w${i}`, x: s * Math.SQRT1_2 + back, z: -s * Math.SQRT1_2 + back, yaw: TO_VIEWER - k * 0.08, seat: 'ground' };
  });
  const m: ParkMap = {
    kind: 'widget', A: 2.75, B: 2.75, e: 1, bounds: [-2.95, -1.98, 2.95, 1.66], desks, teams: [], me: null, ask: [], leisure: [], naps: [], gate: null,
    // at the sides: whole inside the picture, and out of the way of the bubbles in the middle
    trees: [{ x: -1.95, z: 1.2, kind: 'round', s: 0.4 }, { x: 1.2, z: -1.95, kind: 'blossom', s: 0.38 }], circles: [], rects: [], lawn: () => desks[0]!
  };
  m.lawn = lawnSpots(m);
  return m;
}

export const PARK_MAP = build();
export const WIDGET_MAP = buildWidget();
