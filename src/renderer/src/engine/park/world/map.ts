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
/** where the people of one project work together: a table, or a patch of the lawn */
export interface Zone {
  id: string;
  /** in the order they are taken */
  seats: Spot[];
  /** the foot of the project's board: on a table (y > 0) or on the lawn */
  sign: { x: number; y: number; z: number; scale: number };
  /** where it stands instead while the island is turned that far: `from` … `to` (degrees from the front view, 0 … 360) */
  turned: readonly { x: number; z: number; from: number; to: number }[];
}
/** somewhere I can sit down when it is clicked */
export interface Perch {
  kind: 'bench' | 'ring' | 'blanket' | 'seat';
  /** the blanket's or the bench's number */
  k: number;
  seats: Spot[];
  /** the balls the pointer finds it by: x, y, z, r */
  balls: readonly (readonly [number, number, number, number])[];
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
  /** the way out: where they look back once more, and where they are gone */
  exit: { inside: Pt; outside: Pt } | null;
  /** one for every project, best first (v0.1.2) */
  zones: Zone[];
  perches: Perch[];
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
/** how wide and long each is (m) */
export const BLANKET_W = 2.3;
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

/** bushes and stones on the lawn: x, z, size, and the colour of the flowers */
export const BUSHES: readonly (readonly [number, number, number, string?])[] = [
  [-4.6, -7.4, 0.9, '#fbf6ee'], [0.4, -7.7, 0.95], [6.2, -7.5, 1, '#f0c0c6'], [-9.0, -2.4, 0.8], [-8.6, -5.4, 0.7], [8.9, -1.5, 0.75, '#fbf6ee'], [7.9, 5.4, 0.7], [-2.4, 7.9, 0.7, '#cbbfe4']
];
export const STONES: readonly (readonly [number, number, number])[] = [[-4.2, -6.9, 0.3], [8.3, 3.6, 0.34], [8.55, 4.15, 0.2], [-8.4, 6.0, 0.28], [4.9, 7.6, 0.26]];
/** where the far end of the bunting is tied: high on the nearer birch, behind everybody who works */
export const LINE_END: readonly [number, number, number] = [1.87, 2.45, -7.14];

export const TO_VIEWER = Math.PI / 4;
/** (v0.1.2) the young tree beside the entrance path (it grows with the days the island was open), and where somebody crouches to look after it: behind it, as the front view has it */
export const SAPLING = { x: -3.2, z: 6.45, yaw: 0.5 } as const;
export const SAPLING_SPOT: Spot = { id: 'sapling', x: SAPLING.x - 0.42, z: SAPLING.z - 0.42, yaw: TO_VIEWER, seat: 'stand' };
/** the way out is the end of the sandy path in the east; who leaves is seen no more from `FADES` m before its last point on */
export const WAY_OUT: { inside: Pt; outside: Pt } = { inside: [8.75, 0.53], outside: [9.6, 0.55] };
export const FADES = 0.7;
/** under the arch, where who comes in stops for a look */
export const ARCH: Pt = [-4.93, 7.55];
/** patches of the lawn where a project works when the tables are taken; nobody else sits down within `GLADE` m of their middle */
export const GLADE = 1.7;
export const GLADES: readonly Pt[] = [[2.5, -5.5], [5.75, 6.25]];
/**
 * How four sit there, as the front view has it: m to the right and m toward the viewer from the middle. Side
 * by side and in two rows, so that no face is behind a head; the board stands in front of them, in the middle
 */
const GLADE_SEATS: readonly Pt[] = [[-0.4, -0.55], [0.4, -0.55], [-0.98, 0], [0.98, 0]];
const GLADE_SIGN: Pt = [0, 0.3];
/** a project's board at a round table stands on the grass before it, between two stools: on the table it would hide who works there */
const ROUND_SIGNS: readonly Pt[] = ROUND.map((c) => [c.x + 0.07, c.z + 1.16]);
/**
 * Seen from the side or from behind, a board would be hidden by its own table and the people at it. Then it stands in
 * another gap between two stools (rad around the table), or on another side of a glade (as `GLADE_SEATS`), with
 * the degrees from … to: from every side one of its places is in the open
 */
const ROUND_TURNED = [[[1.763, 40, 142], [4.503, 142, 215]], [[3.334, 45, 190]]] as const;
const GLADE_TURNED = [[[0, -1.78, 80, 225], [-1.5, -0.28, 225, 262]], [[0, -1.78, 62, 290]]] as const;
/** … and that of the long table on the grass behind its far end: on the table a head would be in front of it */
const LONG_SIGN: Pt = [TABLE.x - TABLE.len / 2 - 0.8, TABLE.z - 0.55];
/** nobody walks through its board, which turns to whoever looks (paths keep 0.2 m away as well). Any wider, and a group for the photo has to give way to it */
const LONG_SIGN_R = 0.3;
/** a board keeps its place until the view is this far past the end of its share (degrees): on the edge it would come and go */
const SIGN_HOLDS = 8;
const inside = (deg: number, from: number, to: number, more: number): boolean => (((deg - from + more) % 360) + 360) % 360 <= to - from + 2 * more;
/** which of its places a board has with the island turned by `yaw` (rad): -1 the ordinary one, else one of `turned`; `had`: the one it has now */
export function signTurn(z: Zone, yaw: number, had = -1): number {
  const deg = (yaw * 180) / Math.PI;
  const t = z.turned[had];
  if (t && inside(deg, t.from, t.to, SIGN_HOLDS)) return had;
  return z.turned.findIndex((q) => inside(deg, q.from, q.to, had < 0 ? -SIGN_HOLDS : 0));
}
/** how far from the shore (as the water's own size counts, 1 = the shore) the lawn still is the bank */
export const BANK = 1.5;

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
  // a project has one of these to itself: the long table (its board at the far end from me), a round table (before it,
  // between two stools), then a patch of the lawn, the board in front of them
  const onGlade = ([x, z]: Pt, [right, near]: Pt): Pt => [x + (right + near) * Math.SQRT1_2, z + (near - right) * Math.SQRT1_2];
  const glade = (mid: Pt, k: number): Zone => ({
    id: `glade${k}`,
    seats: GLADE_SEATS.map((o, i): Spot => {
      const [x, z] = onGlade(mid, o);
      // a little toward each other
      return { id: `glade${k}${i}`, x, z, yaw: TO_VIEWER - o[0] * 0.35, seat: 'ground' };
    }),
    sign: { x: onGlade(mid, GLADE_SIGN)[0], y: 0, z: onGlade(mid, GLADE_SIGN)[1], scale: 1 },
    turned: GLADE_TURNED[k]!.map(([right, near, from, to]) => ({ x: onGlade(mid, [right, near])[0], z: onGlade(mid, [right, near])[1], from, to }))
  });
  const zones: Zone[] = [
    { id: 'long', seats: [far[1]!, far[3]!, far[0]!, far[2]!, near[1]!, near[3]!, near[0]!, near[2]!, near[4]!], sign: { x: LONG_SIGN[0], y: 0, z: LONG_SIGN[1], scale: 1 }, turned: [{ x: TABLE.x + TABLE.len / 2 + 0.75, z: TABLE.z + 1.2, from: 140, to: 250 }] },
    ...ROUND.map((c, k): Zone => ({ id: `round${k}`, seats: round.slice(k * 4, k * 4 + 4), sign: { x: ROUND_SIGNS[k]![0], y: 0, z: ROUND_SIGNS[k]![1], scale: 1 }, turned: ROUND_TURNED[k]!.map(([a, from, to]) => ({ x: c.x + Math.sin(a) * 1.16, z: c.z + Math.cos(a) * 1.16, from, to })) })),
    ...GLADES.map(glade)
  ];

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
  // where I sit down: on a bench (in its middle too, when the two on it make room), anywhere on the ring under the tree, on a blanket, at my place
  const ball = (s: { x: number; z: number }, y: number, r: number): readonly [number, number, number, number] => [s.x, y, s.z, r];
  const around = Array.from({ length: 12 }, (_, i) => ring((i * Math.PI) / 6 + 0.02, 100 + i));
  const perches: Perch[] = [
    ...BENCHES.map((b, k): Perch => {
      const seats = [bench[k * 2]!, bench[k * 2 + 1]!, { id: `bench${k}m`, x: b.x + Math.sin(b.yaw) * 0.05, z: b.z + Math.cos(b.yaw) * 0.05, yaw: b.yaw, seat: 'bench' } satisfies Spot];
      return { kind: 'bench', k, seats, balls: seats.map((s) => ball(s, 0.5, 0.36)) };
    }),
    { kind: 'ring', k: 0, seats: around, balls: around.map((s) => ball(s, 0.42, 0.36)) },
    ...teams.map((t, k): Perch => ({ kind: 'blanket', k, seats: t, balls: t.map((s) => ball({ x: (s.x + BLANKETS[k]!.x) / 2, z: (s.z + BLANKETS[k]!.z) / 2 }, 0.03, 0.52)) })),
    { kind: 'seat', k: 0, seats: [me], balls: [ball(me, 0.45, 0.4)] }
  ];

  const trees: TreeDef[] = [
    { x: -8.3, z: -3.4, kind: 'round', s: 0.95 }, { x: -7.1, z: -5.6, kind: 'pine', s: 1.15 }, { x: -5.9, z: -7.2, kind: 'blossom', s: 0.85 },
    { x: 1.9, z: -7.2, kind: 'birch', s: 1 }, { x: 3.3, z: -7.5, kind: 'birch', s: 0.82 }, { x: 8.2, z: -6.3, kind: 'round', s: 0.8 }, { x: 8.6, z: -3.9, kind: 'pine', s: 0.8 },
    { x: -8.7, z: 4.4, kind: 'blossom', s: 0.78 }, { x: -7.0, z: 7.1, kind: 'round', s: 0.62 }
  ];
  const circles: Circle[] = [
    { x: TREE.x, z: TREE.z, r: TREE.bench - 0.1 }, ...ROUND.map((c) => ({ ...c, r: c.r + 0.12 })), ...trees.map((t) => ({ x: t.x, z: t.z, r: 0.45 })),
    { x: POND.x, z: POND.z, r: 1.95 }, ...BENCHES.flatMap((b) => [0, 0.62, -0.62].map((d) => ({ x: b.x + Math.cos(b.yaw) * d, z: b.z - Math.sin(b.yaw) * d, r: d ? 0.26 : 0.5 }))),
    ...BUSHES.map(([x, z, s]) => ({ x, z, r: 0.55 * s })), ...STONES.map(([x, z, s]) => ({ x, z, r: 1.1 * s })), ...ROUND.map((_, k) => ({ x: ROUND_SIGNS[k]![0], z: ROUND_SIGNS[k]![1], r: 0.14 })), { x: LONG_SIGN[0], z: LONG_SIGN[1], r: LONG_SIGN_R }, ...EXIT.posts.map((p) => ({ x: p.x, z: p.z, r: 0.08 })), ...BLANKETS.map((b) => ({ x: b.x, z: b.z, r: 0.95 })),
    { x: GATE.x - 0.85, z: GATE.z, r: 0.2 }, { x: GATE.x + 0.85, z: GATE.z, r: 0.2 }, { x: SAPLING.x, z: SAPLING.z, r: 0.16 }
  ];
  const rects: Rect[] = [{ x0: TABLE.x - TABLE.len / 2 - 0.1, z0: TABLE.z - TABLE.w / 2 - 0.35, x1: TABLE.x + TABLE.len / 2 + 0.1, z1: TABLE.z + TABLE.w / 2 + 0.35 }];
  const m: ParkMap = {
    kind: 'park', A: 9.7, B: 8.7, e: 0.62, bounds: [-10.75, -6.75, 10.75, 8.2], desks, teams, me, ask, leisure, naps,
    gate: { inside: [-4.75, 6.7], outside: [-5.1, 8.35] }, exit: WAY_OUT, zones, perches, trees, circles, rects, lawn: () => me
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
    kind: 'widget', A: 2.75, B: 2.75, e: 1, bounds: [-2.95, -1.98, 2.95, 1.66], desks, teams: [], me: null, ask: [], leisure: [], naps: [], gate: null, exit: null, zones: [], perches: [],
    // at the sides: whole inside the picture, and out of the way of the bubbles in the middle
    trees: [{ x: -1.95, z: 1.2, kind: 'round', s: 0.4 }, { x: 1.2, z: -1.95, kind: 'blossom', s: 0.38 }], circles: [], rects: [], lawn: () => desks[0]!
  };
  m.lawn = lawnSpots(m);
  return m;
}

export const PARK_MAP = build();
export const WIDGET_MAP = buildWidget();
