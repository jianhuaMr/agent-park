/**
 * The small things that come and go in the park (pure models, no GPU): paper planes, flags, folders,
 * puffs, birds. One model per kind and colour; the simulation says where they are (sim/stage.ts).
 *
 * Every model looks toward +z and is whole from all sides. Things that stand or lie have y = 0 at
 * the bottom; things that fly turn around their middle.
 */
import { mixHex } from '../../core/palette';
import { mulberry32 } from '../../core/rng';
import type { PropKind } from '../sim/stage';
import { AFAR, INK, Mesher, PAINT, type MeshData } from '../render/mesher';
import type { V3 } from '../render/math';
import { BASKET } from '../world/map';
import { DOOR_KNOB, DOOR_STEP, doorOutline, doorSkin, duckMesh, hamperMesh, joined, PENNANT_W, RUG_COLS, rollMesh, rugMesh, tuftMesh } from './scenery';

/** the colours of each kind; `Prop.tint` counts through them (never amber: that is "someone waits for you") */
export const PROP_TINTS: Record<PropKind, readonly string[]> = {
  plane: ['#fdfbf4', '#dfeaf0', '#f3dfe0'],
  flag: ['#a9d3b3', '#a6d0e4', '#cbbfec', '#f4ecdc'],
  stick: ['#c79f78'],
  folder: ['#7ba6d8', '#8fb4de', '#6f9ccb'],
  smoke: ['#c4c1bd', '#aeabaa'],
  leaf: ['#8db173', '#a3c284', '#ecbcc0'],
  bird: ['#8fb0c4', '#d9b9ae'],
  ripple: ['#f4fbfa'],
  lid: ['#c39a70'],
  sandwich: ['#f0dcb4'],
  duck: ['#fbf7ee'],
  duckWalk: ['#fbf7ee'],
  paper: ['#fffdf6'],
  // ---- v0.1.2
  // by `signTint`: five widths on a table, then the same on the lawn
  sign: Array.from({ length: 10 }, () => '#c79f78'),
  cup: ['#f4ecdc', '#a6d0e4', '#cbbfec'],
  apple: ['#d98c80'],
  riceBall: ['#fbf7ee'],
  cookie: ['#d8ab76'],
  melon: ['#ef9d98'],
  crumbs: ['#e9cf9c'],
  birdSit: ['#8fb0c4', '#d9b9ae'],
  stone: ['#b9b4ab'],
  boat: ['#fdfbf4'],
  frog: ['#8db173'],
  // a thing is one stiff piece, so what a squirrel, a butterfly and the door do with themselves are models of their own:
  // SQUIRREL, `butterflyTint` and `doorTint` say which number is which
  squirrel: ['#b98564', '#b98564'],
  acorn: ['#a9825f'],
  butterfly: ['#f4ecdc', '#cbbfec', '#a6d0e4', '#f4ecdc', '#cbbfec', '#a6d0e4', '#f4ecdc', '#cbbfec', '#a6d0e4'],
  board: ['#d8b48c'],
  worn: ['#c1cf9e'],
  trail: ['#d0d0a6'],
  // what tells two of a kind apart: the top book, the cushion, the flask, the pot, the ribbon, the fur
  keepBooks: ['#7ba6d8', '#a9d3b3', '#cbbfec'],
  keepCushion: ['#cbbfec', '#e9c0bd', '#b5d3c0'],
  keepFlask: ['#a9d3b3', '#a3c4e2', '#e7b9b6'],
  keepPlant: ['#c98267', '#9fc3d9', '#f1e7d6'],
  keepHat: ['#e7b9b6', '#a3c4e2', '#a9cfae'],
  keepToy: ['#fbf7ee', '#dcc6ae', '#cdd2dc'],
  sapling: ['#8db173', '#8db173', '#8db173', '#8db173', '#8db173', '#ecbcc0'],
  duckling: ['#f1e9d6'],
  door: ['#9dbdbb', '#9dbdbb', '#9dbdbb', '#9dbdbb', '#9dbdbb'],
  // ---- v0.1.3
  rug: ['#e7b9b6', '#a9c8d4', '#c9bfdf', '#b7d1b0'],
  // rolling, then the same with straps around them
  rugRoll: ['#e7b9b6', '#a9c8d4', '#c9bfdf', '#b7d1b0', '#e7b9b6', '#a9c8d4', '#c9bfdf', '#b7d1b0'],
  hamper: ['#c39a70'],
  pennant: ['#e8b4b4', '#fbf6ea', '#a9c8d4', '#c9bfdf', '#b7d1b0'],
  tuft: ['#8caa6c', '#8caa6c']
};

/**
 * A project's board (`sign`), all there is to know about it for whoever puts it somewhere or writes on it.
 * The letters are `ink` high (m), and a name is so many `ems` of that wide at most, one number for each
 * width there is; `edge` is left free on both sides. The face is `h` high and leans back by `lean` (rad),
 * so that it is read from above. Its middle is `table` above a table, or `lawn` above the grass.
 */
export const SIGN = { ink: 0.165, ems: [2.6, 4, 5.4, 6.8, 8.3], edge: 0.055, h: 0.22, lean: 0.35, table: 0.21, lawn: 0.4 } as const;
/** the model for a name that is `em` wide */
export function signTint(em: number, lawn: boolean): number {
  const n = SIGN.ems.length;
  const k = SIGN.ems.findIndex((w) => em <= w);
  return (k < 0 ? n - 1 : k) + (lawn ? n : 0);
}
/** the face of that model: how wide it is, how wide the words on it may be, and how high its middle is, m */
export function signFace(tint: number): { w: number; room: number; y: number } {
  const n = SIGN.ems.length;
  const room = SIGN.ems[tint % n]! * SIGN.ink;
  return { w: room + 2 * SIGN.edge, room, y: tint >= n ? SIGN.lawn : SIGN.table };
}
/** the two squirrels: on all fours, and sitting up with the paws at the chest */
export const SQUIRREL = { run: 0, sit: 1 } as const;
/** the colours of a butterfly, and its wings: 0 = closed over the back … 1 = spread flat */
export const BUTTERFLIES = 3;
/** how far the wings are raised over the back in each of the three models (rad): half, spread, closed */
const WINGS = [0.5, 0.12, 1.25] as const;
export const butterflyTint = (colour: number, open: number): number => (Math.abs(Math.trunc(colour) || 0) % BUTTERFLIES) + BUTTERFLIES * (open > 0.66 ? 1 : open > 0.25 ? 0 : 2);
/** how far the door of each `door` model stands open (rad), and the model for `open` = 0 (a chink) … 1 (wide) */
const DOOR_OPEN = [0.22, 0.5, 0.85, 1.2, 1.5] as const;
export const doorTint = (open: number): number => Math.max(0, Math.min(DOOR_OPEN.length - 1, Math.round((open || 0) * (DOOR_OPEN.length - 1))));
/** the six ages of the little tree (`sapling`, by tint): how high each is */
export const SAPLING_H = [0.42, 0.42, 0.56, 0.78, 0.96, 1.12] as const;
/** the chess board: so wide, and its top so high above the table */
export const BOARD = { w: 0.54, h: 0.024 } as const;
/** a stretch of trodden path (`trail`) is so long: the next one begins where it ends */
export const TRAIL_L = 0.5;

/** how much higher the next folder of a pile lies */
export const FOLDER_H = 0.045;
/** the ring of a ripple at scale 1 */
export const RIPPLE_R = 0.5;

const both = (m: Mesher, a: V3, b: V3, c: V3, col: string, back = col): void => {
  m.tri(a, b, c, col);
  m.tri(c, b, a, back);
};

function plane(m: Mesher, col: string): void {
  const shade = mixHex(col, '#8e9fb4', 0.28);
  const nose: V3 = [0, 0, 0.27];
  for (const s of [1, -1]) {
    const tip: V3 = [s * 0.19, 0.05, -0.2];
    const fold: V3 = [s * 0.022, 0.03, -0.2];
    const keel: V3 = [0, -0.085, -0.2];
    both(m, nose, tip, fold, col);
    both(m, nose, fold, keel, shade);
    m.line([nose, tip, fold, nose], 1.1);
    m.line([fold, keel], 1);
  }
  m.line([nose, [0, -0.085, -0.2]], 1.1);
}

function stick(m: Mesher): void {
  // from afar two full lines of ink would leave no wood between them
  m.outline = 0.5;
  m.tube([{ y: 0, rx: 0.022 }, { y: 0.62, rx: 0.019 }], PROP_TINTS.stick[0]!, { n: 7 });
  m.outline = 1;
}

function flag(m: Mesher, col: string): void {
  stick(m);
  m.ball(0, 0.63, 0, 0.026, 0.026, 0.026, '#fbf7ee', { nLon: 8, nLat: 6 });
  // a pennant with a little wind in it
  const top: V3[] = [[0, 0.605, 0], [0.13, 0.575, 0.03], [0.3, 0.485, -0.012]];
  const low: V3[] = [[0, 0.365, 0], [0.13, 0.4, 0.03], [0.3, 0.485, -0.012]];
  // cloth lets the light through: the same colour from every side
  m.paint = PAINT.unlit;
  both(m, low[0]!, low[1]!, top[1]!, col);
  both(m, low[0]!, top[1]!, top[0]!, col);
  both(m, low[1]!, top[2]!, top[1]!, mixHex(col, '#ffffff', 0.16));
  m.paint = PAINT.thing;
  m.line([...top, low[1]!, low[0]!, top[0]!], 1.1);
}

/** lying on its back, the tab at -z; person.ts draws the same one in a hand */
export function folderOn(m: Mesher, col: string): void {
  const [w, d] = [0.36, 0.27];
  const dark = mixHex(col, INK, 0.14);
  // ink around the covers only, and thin at the bottom: a pile must not turn into a black block
  const [x, z] = [w / 2, d / 2];
  m.box(0, 0.006, 0, w, 0.012, d, dark, { ink: 0 });
  m.line([[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z], [-x, 0, -z]], 0.7, mixHex(col, INK, 0.6));
  m.box(0, 0.021, 0.004, w - 0.035, 0.018, d - 0.02, '#fffdf6', { ink: 0 });
  m.box(0, 0.036, -0.006, w, 0.012, d - 0.012, col, { ink: 0 });
  m.line([[-x, 0.042, -z], [x, 0.042, -z], [x, 0.042, z - 0.012], [-x, 0.042, z - 0.012], [-x, 0.042, -z]], 0.9);
  // the tab at the back, and a label
  m.box(-0.1, 0.03, -d / 2 - 0.016, 0.11, 0.012, 0.034, col, { ink: 0.6 });
  m.quad([-0.075, 0.0425, 0.0], [-0.075, 0.0425, 0.06], [0.075, 0.0425, 0.06], [0.075, 0.0425, 0.0], '#fffdf6');
  m.line([[-0.05, 0.0435, 0.03], [0.05, 0.0435, 0.03]], 0.9, '#7b93ad');
}

function smoke(m: Mesher, col: string): void {
  const pale = mixHex(col, '#ffffff', 0.3);
  const lean = { c: [0, -0.1, 0] as V3, k: 0.4 };
  m.ball(0, 0, 0, 0.115, 0.105, 0.11, pale, { nLon: 14, nLat: 9, lean });
  m.ball(0.1, -0.03, 0.02, 0.08, 0.072, 0.08, col, { nLon: 12, nLat: 8, lean });
  m.ball(-0.095, -0.035, -0.01, 0.085, 0.076, 0.082, col, { nLon: 12, nLat: 8, lean });
  m.ball(0.01, -0.03, -0.085, 0.075, 0.07, 0.07, col, { nLon: 12, nLat: 8, lean });
  m.ball(-0.01, -0.035, 0.085, 0.075, 0.068, 0.07, pale, { nLon: 12, nLat: 8, lean });
}

function leaf(m: Mesher, col: string): void {
  // larger than life: it has to be seen from far away. A shallow bowl, so that from its edge it is still a leaf and no
  // stroke; and thin ink of its own colour, or there would be more ink than leaf
  const rim: V3[] = [[0, 0.03, 0.145], [0.062, 0.045, 0.06], [0.066, 0.045, -0.035], [0, 0.012, -0.12], [-0.066, 0.045, -0.035], [-0.062, 0.045, 0.06]];
  for (let i = 0; i < 6; i++) both(m, [0, 0, 0], rim[i]!, rim[(i + 1) % 6]!, i < 3 ? col : mixHex(col, '#ffffff', 0.25));
  const ink = mixHex(col, INK, 0.7);
  m.line([...rim, rim[0]!], 0.8, ink);
  m.line([rim[3]!, [0, 0.03, -0.175]], 1, ink);
}

function bird(m: Mesher, col: string): void {
  const pale = mixHex(col, '#ffffff', 0.5);
  m.ball(0, 0, 0, 0.074, 0.068, 0.12, col, { nLon: 12, nLat: 8 });
  m.ball(0, -0.022, 0.018, 0.062, 0.054, 0.096, pale, { nLon: 10, nLat: 7 });
  m.ball(0, 0.05, 0.115, 0.064, 0.06, 0.062, col, { nLon: 11, nLat: 8 });
  m.at(0, 0.044, 0.166, () => m.tube([{ y: 0, rx: 0.02 }, { y: 0.05, rx: 0.002 }], '#a98a72', { n: 6, capTop: false }), 0, Math.PI / 2);
  m.outline = 0;
  for (const s of [1, -1]) m.ball(s * 0.052, 0.064, 0.138, 0.011, 0.012, 0.011, '#33292a', { nLon: 6, nLat: 5 });
  m.outline = 1;
  const tip = mixHex(col, INK, 0.12);
  for (const s of [1, -1]) {
    // the wing: broad, its back edge a little higher than the front one: a bird climbs with its beak up, and one that
    // comes toward the viewer would show nothing but the edges of flat wings. Ink around it only
    const a: V3 = [s * 0.045, 0.02, 0.07];
    const b: V3 = [s * 0.045, 0.06, -0.075];
    const c: V3 = [s * 0.17, 0.09, 0.085];
    const d: V3 = [s * 0.18, 0.145, -0.1];
    const e: V3 = [s * 0.3, 0.17, -0.03];
    both(m, a, c, d, pale, col);
    both(m, a, d, b, pale, col);
    both(m, c, e, d, tip);
    m.line([a, c, e, d, b], 0.8);
  }
  both(m, [0, 0.02, -0.08], [0.055, 0.03, -0.215], [-0.055, 0.03, -0.215], tip);
  m.line([[0, 0.02, -0.08], [0.055, 0.03, -0.215], [-0.055, 0.03, -0.215], [0, 0.02, -0.08]], 0.8);
}

function ripple(m: Mesher, col: string): void {
  const ring = (r: number, from: number, to: number): V3[] => Array.from({ length: 19 }, (_, i): V3 => {
    const a = from + ((to - from) * i) / 18;
    return [Math.cos(a) * r, 0.022, Math.sin(a) * r];
  });
  // a pen never closes a circle on water
  m.line(ring(RIPPLE_R, 0.1, 2.9), 1.7, col, 0.6);
  m.line(ring(RIPPLE_R, 3.2, 6.1), 1.7, col, 0.6);
  m.line(ring(RIPPLE_R * 0.62, 1.2, 3.9), 1.2, col, 0.6);
  m.line(ring(RIPPLE_R * 0.62, 4.5, 6.9), 1.2, col, 0.6);
}

/** a flag of the bunting: it hangs from the line, which goes along +x from its origin */
function pennant(m: Mesher, col: string): void {
  const [p, q, t]: [V3, V3, V3] = [[0, 0, 0], [PENNANT_W, 0, 0], [PENNANT_W / 2, -0.25, 0]];
  // (it swings: with the light on it, it would change its colour from one picture to the next)
  m.paint = PAINT.unlit;
  m.tri(p, q, t, col);
  m.tri(q, p, t, col);
  m.line([p, t, q], 0.8);
}

/** its origin is the middle of the hinge (`LIDS`): a negative pitch opens it */
function lid(m: Mesher, col: string): void {
  const { w, d } = BASKET;
  m.at(0, 0, d / 2, () => {
    // it reaches over the rim; closed, the basket looks like one piece
    const [x, z, y0, y1] = [w / 2 + 0.003, d / 2 + 0.003, -0.018, 0.01];
    m.box(0, (y0 + y1) / 2, 0, x * 2, y1 - y0, z * 2, col, { top: '#d8b48c', ink: 0 });
    m.line([[-x, y1, -z], [x, y1, -z], [x, y1, z], [-x, y1, z], [-x, y1, -z]], 0.9);
    m.line([[-x, y0, -z], [x, y0, -z], [x, y0, z], [-x, y0, z], [-x, y0, -z]], 0.5, '#8a664c');
    for (const [px, pz] of [[x, z], [-x, z], [x, -z], [-x, -z]] as const) m.line([[px, y0, pz], [px, y1, pz]], 0.9);
    // the cloth inside
    m.box(0, -0.0195, 0, w - 0.04, 0.003, d - 0.04, '#f1e6d2', { ink: 0 });
    m.line([[-0.16, 0.01, 0], [-0.12, 0.14, 0], [0.12, 0.14, 0], [0.16, 0.01, 0]], 2.4, '#8a664c');
  });
}

/** it lies flat, the tip at -z; person.ts puts the same one into a hand */
export function sandwichOn(m: Mesher, col: string): void {
  // one closed body in the colours of its layers: that way the ink goes around the outside, and none lies between bread
  // and bread, where there is no room for it. Lying, it shows a slice of bread and the filling from every side
  const [bread, crust, green, ham] = [0.055, '#d8ab76', '#9cc67a', '#eda9a2'];
  const at = (y: number, k: number): { y: number; rx: number; rz: number } => ({ y, rx: 0.165 * k, rz: 0.2 * k });
  m.outline = 1.5;
  m.at(0, 0, 0.03, () => {
    m.tube(
      [at(0, 1), at(bread, 1), at(bread + 0.002, 1.1), at(bread + 0.024, 1.1), at(bread + 0.026, 1.05), at(bread + 0.044, 1.05), at(bread + 0.046, 1), at(2 * bread + 0.046, 1)],
      (y) => (y >= 2 * bread + 0.046 ? col : y < bread || y > bread + 0.045 ? crust : y < bread + 0.025 ? green : ham),
      { n: 3 }
    );
    // a body grown sideways has no ink below it
    m.line([0, 1, 2, 3].map((i): V3 => [Math.cos((i * Math.PI) / 1.5) * 0.165, 0, Math.sin((i * Math.PI) / 1.5) * 0.2]), 0.9);
  }, Math.PI / 2);
  m.outline = 1;
}

function duckWalk(m: Mesher): void {
  const foot = '#cf8f76';
  for (const s of [1, -1]) {
    const z = s * 0.045;
    m.limb([s * 0.055, 0.1, z * 0.3], [s * 0.06, 0.025, z], 0.014, 0.013, foot, 7);
    m.ball(s * 0.063, 0.014, z + 0.035, 0.045, 0.014, 0.055, foot, { nLon: 9, nLat: 5 });
  }
}

function paper(m: Mesher, col: string): void {
  // slightly curled: a sheet, not a tile
  const x = 0.12;
  const at = (u: number, side: number): V3 => [side * x, 0.012 + u * u * 0.035, u * 0.155];
  const us = [-1, -0.4, 0.3, 1];
  for (let i = 0; i < 3; i++) {
    const [a, b, c, d] = [at(us[i]!, -1), at(us[i + 1]!, -1), at(us[i + 1]!, 1), at(us[i]!, 1)];
    m.quad(a, b, c, d, col);
    m.quad(d, c, b, a, mixHex(col, '#8e9fb4', 0.12));
  }
  m.line([...us.map((u) => at(u, 1)), ...[...us].reverse().map((u) => at(u, -1)), at(-1, 1)], 1.1);
  for (let i = 0; i < 4; i++) for (const dy of [0.003, -0.003]) {
    const p = at(-0.6 + i * 0.36, 0);
    m.line([[-0.08, p[1] + dy, p[2]], [i === 3 ? 0.01 : 0.08, p[1] + dy, p[2]]], 1, '#7b93ad');
  }
}


// ------------------------------------------------------------------ v0.1.2

const LAWN = '#b2c991';
const WOOD = '#c79f78';
const WOOD2 = '#a97f5c';

/** a flat piece on the ground, the same from below: nothing of a thing is open */
const flat = (m: Mesher, pts: readonly V3[], col: string): void => {
  for (let i = 1; i + 1 < pts.length; i++) both(m, pts[0]!, pts[i]!, pts[i + 1]!, col);
};

/** a board that leans back a little: on a table on two short feet, in the grass on two posts. The face looks toward +z */
function sign(m: Mesher, col: string, tint: number): void {
  const { h, lean } = SIGN;
  const { w, y } = signFace(tint);
  const lawn = y === SIGN.lawn;
  const face = mixHex(col, '#fff6e4', 0.62);
  // what it stands on is under its middle, so that a wide one may reach over the edge of a table
  const x = Math.min(0.24, w * 0.3);
  const [r, back] = [lawn ? 0.018 : 0.014, -0.036];
  for (const s of [1, -1]) {
    if (!lawn) m.box(s * x, 0.011, back, 0.05, 0.022, 0.15, WOOD2, { ink: 0.7 });
    m.box(s * x, (y - 0.03) / 2, back, 2 * r, y - 0.03, 0.024, WOOD2, { ink: 0.8 });
  }
  m.at(0, y, 0, () => {
    m.box(0, 0, -0.011, w, h, 0.022, face, { ink: 1 });
    // the grain, at the back only: the front is for the name
    for (const k of [-0.05, 0.02, 0.06]) m.line([[-w / 2 + 0.04, k, -0.0225], [w / 2 - 0.05 - Math.abs(k), k, -0.0225]], 0.7, '#b89a78');
  }, 0, -lean);
}

/** what is in a cup */
export const COFFEE = '#b08a70';
/** as the ones on the tables, with something in it */
function cup(m: Mesher, col: string): void {
  m.tube([{ y: 0, rx: 0.042 }, { y: 0.095, rx: 0.046 }], col, { n: 12, edge: 0.7 });
  m.outline = 0;
  m.tube([{ y: 0.0955, rx: 0.038 }, { y: 0.096, rx: 0.038 }], COFFEE, { n: 12 });
  m.outline = 1;
}

/** it stands on its bottom */
export function appleOn(m: Mesher, col: string): void {
  // a dimple at the top, a little narrower below
  const bump = (th: number): number => 1 - 0.16 * Math.exp(-((th / 0.42) ** 2)) - 0.06 * Math.max(0, th - 1.6);
  m.ball(0, 0.086, 0, 0.09, 0.092, 0.09, col, { nLon: 12, nLat: 9, bump });
  m.outline = 0;
  m.ball(0.036, 0.12, 0.064, 0.014, 0.022, 0.01, mixHex(col, '#ffffff', 0.32), { nLon: 7, nLat: 5 });
  m.outline = 1;
  m.limb([0, 0.155, 0], [0.014, 0.2, 0], 0.008, 0.007, '#8a664c', 6);
  const leaf: V3[] = [[0.01, 0.175, 0], [0.05, 0.2, 0.022], [0.092, 0.192, 0.004], [0.052, 0.178, -0.018]];
  flat(m, leaf, '#8db173');
  m.line([...leaf, leaf[0]!], 0.7, '#5f7f50');
}

/** a rice ball on its base: three soft corners, a strip of seaweed around the bottom */
export function riceBallOn(m: Mesher, col: string): void {
  // seen from the front a triangle, from the side an oval
  const bump = (th: number, phi: number): number => 1 + 0.2 * Math.cos(3 * th) * Math.sin(phi) ** 2;
  m.ball(0, 0.098, 0, 0.118, 0.118, 0.062, col, { nLon: 14, nLat: 10, bump });
  const dark = '#56645a';
  m.box(0, 0.046, 0, 0.1, 0.088, 0.136, dark, { ink: 0 });
  for (const z of [0.0685, -0.0685]) m.line([[-0.05, 0.004, z], [-0.05, 0.09, z], [0.05, 0.09, z], [0.05, 0.004, z]], 0.8);
}

/** it lies flat */
export function cookieOn(m: Mesher, col: string): void {
  m.tube([{ y: 0, rx: 0.082 }, { y: 0.012, rx: 0.1 }, { y: 0.026, rx: 0.1 }, { y: 0.036, rx: 0.086 }], col, { n: 12 });
  m.outline = 0;
  for (const [x, z, r] of [[0.03, 0.02, 0.017], [-0.045, 0.035, 0.014], [-0.02, -0.045, 0.016], [0.052, -0.04, 0.012], [-0.005, 0.068, 0.011], [-0.066, -0.014, 0.011]] as const) {
    m.ball(x, 0.035, z, r, 0.008, r, '#7d5a49', { nLon: 7, nLat: 4 });
    m.ball(x * 0.9, 0.001, -z * 0.9, r, 0.008, r, '#7d5a49', { nLon: 7, nLat: 4 });
  }
  m.outline = 1;
}

/** a slice of melon on its side: the tip at -z, the rind at +z */
export function melonOn(m: Mesher, col: string): void {
  const [R, half, h, n] = [0.27, 0.62, 0.05, 8];
  const rim = (r: number, y: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = -half + (2 * half * i) / n;
    return [Math.sin(a) * r, y, Math.cos(a) * r - 0.13];
  });
  const tip = (y: number): V3 => [0, y, -0.13];
  const [rind, pale, side] = ['#8fb884', '#f6efd9', mixHex(col, '#c9736f', 0.3)];
  for (const [y, up] of [[h, true], [0, false]] as const) {
    const [flesh, white, green] = [rim(R - 0.04, y), rim(R - 0.016, y), rim(R, y)];
    for (let i = 0; i < n; i++) {
      const tri = (a: V3, b: V3, c: V3, colour: string): void => (up ? m.tri(a, b, c, colour) : m.tri(c, b, a, colour));
      tri(tip(y), flesh[i]!, flesh[i + 1]!, col);
      tri(flesh[i]!, white[i]!, white[i + 1]!, pale);
      tri(flesh[i]!, white[i + 1]!, flesh[i + 1]!, pale);
      tri(white[i]!, green[i]!, green[i + 1]!, rind);
      tri(white[i]!, green[i + 1]!, white[i + 1]!, rind);
    }
    m.line([tip(y), ...green, tip(y)], 0.9);
    // seeds
    for (const [a, r] of [[-0.3, 0.13], [0.05, 0.1], [0.34, 0.15], [-0.08, 0.18], [0.2, 0.2], [-0.4, 0.2]] as const) {
      const [x, z] = [Math.sin(a) * r, Math.cos(a) * r - 0.13];
      m.line([[x, y + (up ? 0.001 : -0.001), z], [x + Math.sin(a) * 0.016, y + (up ? 0.001 : -0.001), z + Math.cos(a) * 0.016]], 1.6, '#5b4640');
    }
  }
  const [lo, hi] = [rim(R, 0), rim(R, h)];
  for (let i = 0; i < n; i++) m.quad(lo[i]!, lo[i + 1]!, hi[i + 1]!, hi[i]!, rind);
  m.quad(tip(0), lo[0]!, hi[0]!, tip(h), side);
  m.quad(lo[n]!, tip(0), tip(h), hi[n]!, side);
  for (const p of [tip(0), lo[0]!, lo[n]!]) m.line([p, [p[0], h, p[2]]], 0.9);
}

function crumbs(m: Mesher, col: string): void {
  const rnd = mulberry32(9);
  m.outline = 0.6;
  for (let i = 0; i < 11; i++) {
    const [a, r, s] = [rnd() * Math.PI * 2, 0.03 + rnd() * 0.13, 0.011 + rnd() * 0.012];
    m.ball(Math.cos(a) * r, s * 0.55, Math.sin(a) * r * 0.8, s, s * 0.6, s * 0.85, i % 3 ? col : mixHex(col, '#b98a5e', 0.4), { nLon: 6, nLat: 4 });
  }
  m.outline = 1;
}

/** on its feet, which are the origin: tipped forward by `pitch` it pecks */
function birdSit(m: Mesher, col: string): void {
  const pale = mixHex(col, '#ffffff', 0.5);
  const dark = mixHex(col, INK, 0.14);
  const leg = '#a98a72';
  for (const s of [1, -1]) {
    m.line([[s * 0.022, 0.058, -0.005], [s * 0.024, 0.004, 0.0]], 1.3, leg);
    m.line([[s * 0.024, 0.004, -0.014], [s * 0.024, 0.004, 0.03]], 1.2, leg);
  }
  // the body sits back over the feet, the tail down behind
  m.at(0, 0.105, -0.01, () => {
    m.ball(0, 0, 0, 0.07, 0.066, 0.1, col, { nLon: 12, nLat: 8 });
    m.ball(0, -0.016, 0.022, 0.06, 0.054, 0.08, pale, { nLon: 10, nLat: 7 });
    for (const s of [1, -1]) m.ball(s * 0.058, 0.004, -0.02, 0.018, 0.04, 0.074, dark, { nLon: 8, nLat: 6 });
    const tail: V3[] = [[0.03, 0.012, -0.08], [-0.03, 0.012, -0.08], [-0.038, 0.004, -0.19], [0.038, 0.004, -0.19]];
    flat(m, tail, dark);
    m.line([...tail, tail[0]!], 0.8);
  }, 0, -0.32);
  m.ball(0, 0.172, 0.062, 0.06, 0.056, 0.058, col, { nLon: 11, nLat: 8 });
  m.at(0, 0.166, 0.112, () => m.tube([{ y: 0, rx: 0.018 }, { y: 0.045, rx: 0.002 }], '#a98a72', { n: 6, capTop: false }), 0, Math.PI / 2);
  m.outline = 0;
  for (const s of [1, -1]) m.ball(s * 0.049, 0.186, 0.084, 0.01, 0.011, 0.01, '#33292a', { nLon: 6, nLat: 5 });
  m.outline = 1;
}

/** a flat pebble, around its middle: it flies */
function stone(m: Mesher, col: string): void {
  m.ball(0, 0, 0, 0.06, 0.02, 0.048, col, { nLon: 10, nLat: 6, bump: (t, p) => 1 + Math.sin(p * 3 + 1) * Math.sin(t * 2) * 0.08 });
}

/** a folded boat: its bottom at 0, bow and stern along z */
function boat(m: Mesher, col: string): void {
  const shade = mixHex(col, '#8e9fb4', 0.26);
  const [bow, stern, kf, kb, top]: V3[] = [[0, 0.085, 0.17], [0, 0.085, -0.17], [0, 0, 0.09], [0, 0, -0.09], [0, 0.15, 0]];
  for (const s of [1, -1]) {
    const g: V3 = [s * 0.062, 0.07, 0];
    both(m, bow!, kf!, g, col, shade);
    both(m, kf!, kb!, g, col, shade);
    both(m, kb!, stern!, g, col, shade);
    // the sail in the middle: what is left of the sheet
    both(m, top!, g, [0, 0.03, 0.075], s > 0 ? col : shade);
    both(m, top!, [0, 0.03, -0.075], g, s > 0 ? shade : col);
    m.line([bow!, g, stern!], 1.1);
    m.line([g, top!], 0.9);
  }
  m.line([bow!, kf!, kb!, stern!], 1.1);
  m.line([[0, 0.03, 0.075], top!, [0, 0.03, -0.075]], 0.9);
}

/** small enough to be found only by who looks closely */
function frog(m: Mesher, col: string): void {
  const pale = mixHex(col, '#f3f0d8', 0.6);
  const dark = mixHex(col, INK, 0.16);
  m.ball(0, 0.036, -0.005, 0.045, 0.034, 0.058, col, { nLon: 10, nLat: 7 });
  m.ball(0, 0.026, 0.012, 0.038, 0.024, 0.044, pale, { nLon: 9, nLat: 6 });
  m.ball(0, 0.048, 0.04, 0.04, 0.026, 0.034, col, { nLon: 10, nLat: 7 });
  for (const s of [1, -1]) {
    m.ball(s * 0.022, 0.074, 0.042, 0.0145, 0.0145, 0.0145, col, { nLon: 8, nLat: 6 });
    m.ball(s * 0.05, 0.02, -0.03, 0.02, 0.02, 0.04, dark, { nLon: 8, nLat: 6 });
    m.ball(s * 0.058, 0.007, 0.004, 0.014, 0.007, 0.022, dark, { nLon: 7, nLat: 4 });
    m.ball(s * 0.036, 0.007, 0.055, 0.011, 0.007, 0.016, dark, { nLon: 7, nLat: 4 });
    m.outline = 0;
    m.ball(s * 0.027, 0.077, 0.053, 0.006, 0.007, 0.005, '#33292a', { nLon: 6, nLat: 4 });
    m.outline = 1;
  }
}

function squirrel(m: Mesher, col: string, sits: boolean): void {
  const pale = '#f3e2c8';
  const dark = mixHex(col, INK, 0.16);
  const head = (x: number, y: number, z: number, tip: number): void => {
    m.at(x, y, z, () => {
      m.ball(0, 0, 0, 0.05, 0.046, 0.058, col, { nLon: 11, nLat: 8 });
      m.ball(0, -0.012, 0.03, 0.034, 0.026, 0.034, pale, { nLon: 9, nLat: 6 });
      for (const s of [1, -1]) {
        m.ball(s * 0.03, 0.045, -0.018, 0.013, 0.022, 0.011, col, { nLon: 7, nLat: 5 });
        m.outline = 0;
        m.ball(s * 0.039, 0.01, 0.026, 0.0085, 0.01, 0.008, '#33292a', { nLon: 6, nLat: 5 });
        m.outline = 1;
      }
      m.outline = 0;
      m.ball(0, -0.004, 0.061, 0.008, 0.006, 0.006, '#6b4a40', { nLon: 6, nLat: 4 });
      m.outline = 1;
    }, 0, tip);
  };
  // thick, and thickest two thirds of the way along
  const tail = (pts: V3[]): void => m.hose(pts, pts.map((_, i) => 0.022 + 0.04 * Math.sin((i / (pts.length - 1)) ** 0.8 * Math.PI) ** 0.7), mixHex(col, '#e8c9a8', 0.18), 9);
  if (sits) {
    m.ball(0, 0.085, -0.01, 0.062, 0.085, 0.062, col, { nLon: 12, nLat: 9 });
    m.ball(0, 0.085, 0.022, 0.044, 0.064, 0.04, pale, { nLon: 10, nLat: 7 });
    head(0, 0.2, 0.022, 0.1);
    for (const s of [1, -1]) {
      m.ball(s * 0.052, 0.035, 0.012, 0.03, 0.036, 0.05, dark, { nLon: 8, nLat: 6 });
      m.ball(s * 0.05, 0.01, 0.055, 0.016, 0.01, 0.028, dark, { nLon: 7, nLat: 4 });
      m.limb([s * 0.045, 0.14, 0.02], [s * 0.02, 0.118, 0.072], 0.014, 0.012, col, 7);
    }
    tail([[0, 0.03, -0.06], [0, 0.07, -0.12], [0, 0.15, -0.15], [0, 0.23, -0.135], [0, 0.285, -0.095], [0, 0.3, -0.05]]);
    return;
  }
  m.ball(0, 0.075, -0.01, 0.055, 0.052, 0.1, col, { nLon: 12, nLat: 8 });
  m.ball(0, 0.058, 0.0, 0.042, 0.036, 0.08, pale, { nLon: 10, nLat: 6 });
  head(0, 0.115, 0.105, 0.25);
  for (const s of [1, -1]) {
    m.ball(s * 0.048, 0.04, -0.06, 0.024, 0.036, 0.046, dark, { nLon: 8, nLat: 6 });
    m.ball(s * 0.05, 0.009, -0.03, 0.014, 0.009, 0.03, dark, { nLon: 7, nLat: 4 });
    m.limb([s * 0.036, 0.06, 0.06], [s * 0.04, 0.012, 0.085], 0.014, 0.012, col, 7);
  }
  tail([[0, 0.085, -0.1], [0, 0.11, -0.16], [0, 0.16, -0.21], [0, 0.215, -0.235], [0, 0.26, -0.225], [0, 0.285, -0.19]]);
}

/** it stands on its tip-less end, the cup on top */
function acorn(m: Mesher, col: string): void {
  m.ball(0, 0.052, 0, 0.04, 0.052, 0.04, mixHex(col, '#f0d9b8', 0.35), { nLon: 10, nLat: 8 });
  shellOf(m, [0, 0.062, 0], [0.047, 0.05, 0.047], mixHex(col, INK, 0.12), 1.35);
  m.limb([0, 0.108, 0], [0.006, 0.128, 0], 0.007, 0.006, '#8a664c', 6);
}
/** the top of a ball down to `limit` (rad), closed below */
function shellOf(m: Mesher, c: V3, r: V3, col: string, limit: number): void {
  m.ball(c[0], c[1], c[2], r[0], r[1], r[2], col, { nLon: 10, nLat: 5, limit: () => limit });
  const n = 10;
  const [y, q] = [c[1] + Math.cos(limit) * r[1], Math.sin(limit)];
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
    m.tri([c[0], y, c[2]], [c[0] + Math.sin(b) * r[0] * q, y, c[2] + Math.cos(b) * r[2] * q], [c[0] + Math.sin(a) * r[0] * q, y, c[2] + Math.cos(a) * r[2] * q], col);
  }
}

/** around its body; `up`: how far each pair of wings is raised over the back (rad) */
function butterfly(m: Mesher, col: string, up: number): void {
  const edge = mixHex(col, INK, 0.55);
  const spot = mixHex(col, '#e7a9b4', 0.55);
  m.outline = 0.6;
  m.limb([0, 0, -0.034], [0, 0.004, 0.03], 0.007, 0.008, '#5b4b47', 6);
  m.outline = 1;
  for (const s of [1, -1]) m.line([[0, 0.006, 0.034], [s * 0.022, 0.03, 0.07]], 0.7, '#5b4b47');
  m.paint = PAINT.unlit;
  for (const s of [1, -1]) {
    // in the plane of the wing: out, and along the body
    const at = (out: number, z: number): V3 => [s * Math.cos(up) * out, Math.sin(up) * out + 0.004, z];
    const fore = [at(0.008, 0.024), at(0.075, 0.07), at(0.112, 0.05), at(0.1, 0.004), at(0.008, -0.004)];
    const hind = [at(0.008, -0.004), at(0.088, -0.006), at(0.08, -0.058), at(0.04, -0.066), at(0.008, -0.03)];
    flat(m, fore, col);
    flat(m, hind, mixHex(col, '#ffffff', 0.22));
    for (const k of [0.0006, -0.0006]) {
      const dot = [at(0.07, 0.036), at(0.088, 0.046), at(0.092, 0.03), at(0.076, 0.022)].map((q): V3 => [q[0] - s * Math.sin(up) * k, q[1] + Math.cos(up) * k, q[2]]);
      m.tri(dot[0]!, dot[1]!, dot[2]!, spot);
      m.tri(dot[2]!, dot[1]!, dot[0]!, spot);
      m.tri(dot[0]!, dot[2]!, dot[3]!, spot);
      m.tri(dot[3]!, dot[2]!, dot[0]!, spot);
    }
    m.line([...fore, ...hind.slice(1), hind[0]!], 0.7, edge);
  }
  m.paint = PAINT.thing;
}

/** a chess board in the middle of a game, for a round table: the players sit at +z and -z */
function board(m: Mesher, col: string): void {
  const { w, h } = BOARD;
  const sq = 0.058;
  const [paleSq, darkSq] = ['#f6ecd8', '#9c8273'];
  m.box(0, h / 2, 0, w, h, w, col, { top: mixHex(col, '#ffffff', 0.12), ink: 0.9 });
  const y = h + 0.0006;
  flat(m, [[-4 * sq, y, -4 * sq], [-4 * sq, y, 4 * sq], [4 * sq, y, 4 * sq], [4 * sq, y, -4 * sq]], paleSq);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      if ((i + j) % 2) continue;
      const [x, z] = [(i - 4) * sq, (j - 4) * sq];
      flat(m, [[x, y + 0.0004, z], [x, y + 0.0004, z + sq], [x + sq, y + 0.0004, z + sq], [x + sq, y + 0.0004, z]], darkSq);
    }
  m.line([[-4 * sq, y, -4 * sq], [4 * sq, y, -4 * sq], [4 * sq, y, 4 * sq], [-4 * sq, y, 4 * sq], [-4 * sq, y, -4 * sq]], 0.7, '#8a664c');
  const [white, black] = ['#fbf7ee', '#6f5d5a'];
  const man = (i: number, j: number, c: string, tall: number): void => {
    m.at((i - 3.5) * sq, h, (j - 3.5) * sq, () => {
      m.tube([{ y: 0, rx: 0.02 }, { y: 0.012, rx: 0.02 }, { y: 0.02, rx: 0.011 }, { y: 0.03 + tall, rx: 0.009 }], c, { n: 8 });
      m.ball(0, 0.042 + tall, 0, 0.014, 0.014, 0.014, c, { nLon: 8, nLat: 6 });
      if (tall > 0.03) m.ball(0, 0.06 + tall, 0, 0.006, 0.008, 0.006, c, { nLon: 6, nLat: 4 });
    });
  };
  m.outline = 0.7;
  // a game well under way: i across, j from black's side (0) to white's (7)
  for (const [i, j, t] of [[4, 7, 0.04], [6, 7, 0.02], [0, 7, 0.02], [5, 6, 0], [6, 6, 0], [0, 6, 0], [3, 4, 0], [2, 5, 0.02], [4, 4, 0]] as const) man(i, j, white, t);
  for (const [i, j, t] of [[4, 0, 0.04], [7, 0, 0.02], [2, 0, 0.02], [0, 1, 0], [5, 1, 0], [6, 1, 0], [3, 3, 0], [5, 2, 0.02], [1, 2, 0]] as const) man(i, j, black, t);
  m.outline = 1;
}

/** grass that has been sat on: paler, pressed flat, no edge to speak of. `fade` says how much of it shows */
function worn(m: Mesher, col: string): void {
  const n = 26;
  const ring = (k: number): V3[] => Array.from({ length: n }, (_, i): V3 => {
    const a = (-i / n) * Math.PI * 2;
    const r = k * (1 + Math.sin(a * 3 + 1) * 0.07 + Math.sin(a * 7 + 2) * 0.04 * k);
    return [Math.cos(a) * 0.4 * r, 0.006, Math.sin(a) * 0.31 * r];
  });
  const rings = [ring(0.5), ring(0.78), ring(1)];
  const cols = [col, mixHex(col, LAWN, 0.45), mixHex(col, LAWN, 0.78)];
  m.paint = PAINT.lawn;
  flat(m, rings[0]!, col);
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      flat(m, [rings[k]![i]!, rings[k + 1]![i]!, rings[k + 1]![j]!, rings[k]![j]!], cols[k + 1]!);
    }
  m.paint = PAINT.thing;
  // blades that lie down, all one way
  const rnd = mulberry32(5);
  for (let i = 0; i < 9; i++) {
    const [a, r] = [rnd() * Math.PI * 2, Math.sqrt(rnd()) * 0.55];
    const [x, z] = [Math.cos(a) * 0.4 * r, Math.sin(a) * 0.31 * r];
    m.line([[x, 0.008, z], [x + 0.05, 0.008, z + 0.012 + rnd() * 0.02]], 0.9, mixHex(col, '#7f9c62', 0.45), 0.5);
  }
}

/** a stretch of a way that feet have made, along +z from -TRAIL_L / 2 to +TRAIL_L / 2: as wide at both ends, so that the next one goes on from it */
function trail(m: Mesher, col: string): void {
  const n = 6;
  const half = TRAIL_L / 2;
  const side = (s: number, k: number): V3[] => Array.from({ length: n + 1 }, (_, i): V3 => {
    const u = i / n;
    const w = 0.15 * k + Math.sin(u * Math.PI) * Math.sin(u * 9 + s) * 0.012;
    return [s * w, 0.007, -half + u * TRAIL_L];
  });
  m.paint = PAINT.lawn;
  const bands: [number, string][] = [[0.5, col], [0.8, mixHex(col, LAWN, 0.45)], [1, mixHex(col, LAWN, 0.78)]];
  for (const s of [1, -1]) {
    let inner: V3[] = Array.from({ length: n + 1 }, (_, i): V3 => [0, 0.007, -half + (i / n) * TRAIL_L]);
    for (const [k, c] of bands) {
      const outer = side(s, k);
      for (let i = 0; i < n; i++) flat(m, s > 0 ? [inner[i]!, inner[i + 1]!, outer[i + 1]!, outer[i]!] : [inner[i]!, outer[i]!, outer[i + 1]!, inner[i + 1]!], c);
      inner = outer;
    }
  }
  m.paint = PAINT.thing;
}

// what somebody leaves at their place: small, and each to be told from the others at a glance

function keepBooks(m: Mesher, col: string): void {
  const cols = ['#cfa3a8', '#f3ead8', col];
  for (let k = 0; k < 3; k++)
    m.at(k === 1 ? 0.012 : 0, k * 0.034, k === 2 ? -0.008 : 0, () => {
      m.box(0, 0.016, 0, 0.21 - k * 0.012, 0.032, 0.15 - k * 0.008, cols[k]!, { ink: 0.8 });
      m.box(0.004, 0.016, 0.002, 0.2 - k * 0.012, 0.022, 0.148 - k * 0.008, '#fffdf6', { ink: 0 });
    }, [0.12, -0.2, 0.34][k]!);
  // a marker looks out of the top one
  flat(m, [[0.02, 0.1, 0.06], [0.04, 0.1, 0.06], [0.04, 0.1, 0.11], [0.03, 0.1, 0.1], [0.02, 0.1, 0.11]], '#e7b9b6');
}

function keepCushion(m: Mesher, col: string): void {
  const pinch = (th: number): number => 1 - 0.3 * Math.exp(-((th / 0.5) ** 2)) - 0.3 * Math.exp(-(((Math.PI - th) / 0.5) ** 2));
  m.ball(0, 0.05, 0, 0.17, 0.062, 0.17, col, { nLon: 16, nLat: 9, bump: pinch });
  m.outline = 0;
  m.ball(0, 0.094, 0, 0.018, 0.008, 0.018, mixHex(col, '#ffffff', 0.5), { nLon: 8, nLat: 4 });
  m.outline = 1;
  m.line(Array.from({ length: 21 }, (_, i): V3 => [Math.cos((i / 20) * Math.PI * 2) * 0.172, 0.05, Math.sin((i / 20) * Math.PI * 2) * 0.172]), 0.8, mixHex(col, INK, 0.45));
}

function keepFlask(m: Mesher, col: string): void {
  m.tube([{ y: 0, rx: 0.04 }, { y: 0.012, rx: 0.046 }, { y: 0.17, rx: 0.046 }, { y: 0.19, rx: 0.036 }], col, { n: 12 });
  m.tube([{ y: 0.19, rx: 0.038 }, { y: 0.245, rx: 0.034 }], '#f6f1e6', { n: 12, edge: 0.7 });
  for (const y of [0.05, 0.062]) m.line(Array.from({ length: 13 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * 0.047, y, Math.sin((i / 12) * Math.PI * 2) * 0.047]), 0.8, '#f6f1e6');
}

function keepPlant(m: Mesher, col: string): void {
  m.tube([{ y: 0, rx: 0.048 }, { y: 0.085, rx: 0.068 }, { y: 0.1, rx: 0.074 }], col, { n: 12, edge: 0.7 });
  m.outline = 0;
  m.tube([{ y: 0.1005, rx: 0.062 }, { y: 0.101, rx: 0.062 }], '#8a664c', { n: 12 });
  m.outline = 1;
  // a few round leaves on short stalks, one of them higher
  const LEAF = '#8db173';
  for (const [a, r, y, s] of [[0.3, 0.05, 0.17, 1], [2.2, 0.06, 0.15, 0.9], [4.1, 0.055, 0.16, 0.95], [5.4, 0.02, 0.23, 0.8], [1.2, 0.03, 0.205, 0.7]] as const) {
    const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
    m.line([[x * 0.2, 0.1, z * 0.2], [x * 0.8, y - 0.01, z * 0.8]], 1, '#6f8f5b');
    m.ball(x, y, z, 0.04 * s, 0.016 * s, 0.034 * s, s > 0.85 ? LEAF : mixHex(LEAF, '#ffffff', 0.18), { nLon: 9, nLat: 5 });
  }
}

function keepHat(m: Mesher, col: string): void {
  // a wide soft brim, a round crown, a ribbon
  const straw = '#f4ecdc';
  m.ball(0, 0.014, 0, 0.175, 0.014, 0.165, straw, { nLon: 18, nLat: 5, bump: (t, p) => 1 + Math.sin(p * 2 + 0.5) * 0.04 });
  m.tube([{ y: 0.016, rx: 0.092, rz: 0.086 }, { y: 0.07, rx: 0.088, rz: 0.082 }, { y: 0.1, rx: 0.07, rz: 0.066 }, { y: 0.112, rx: 0.036, rz: 0.034 }], mixHex(straw, '#ffffff', 0.15), { n: 14 });
  m.outline = 0;
  m.tube([{ y: 0.026, rx: 0.0935, rz: 0.0875 }, { y: 0.05, rx: 0.0915, rz: 0.0855 }], col, { n: 14, capTop: false, capBottom: false });
  m.outline = 1;
}

/** a small rabbit that sits */
function keepToy(m: Mesher, col: string): void {
  const pink = '#f0c4c8';
  m.ball(0, 0.06, 0, 0.06, 0.064, 0.055, col, { nLon: 11, nLat: 8 });
  m.ball(0, 0.15, 0.008, 0.056, 0.052, 0.052, col, { nLon: 11, nLat: 8 });
  for (const s of [1, -1]) {
    m.limb([s * 0.026, 0.19, 0], [s * 0.04, 0.262, -0.008], 0.016, 0.013, col, 7);
    m.ball(s * 0.045, 0.022, 0.05, 0.022, 0.02, 0.03, col, { nLon: 8, nLat: 5 });
    m.ball(s * 0.058, 0.085, 0.022, 0.016, 0.03, 0.018, col, { nLon: 7, nLat: 5 });
    m.outline = 0;
    m.ball(s * 0.022, 0.158, 0.056, 0.0065, 0.008, 0.005, '#33292a', { nLon: 6, nLat: 4 });
    m.ball(s * 0.034, 0.138, 0.05, 0.011, 0.008, 0.005, pink, { nLon: 6, nLat: 4 });
    m.outline = 1;
  }
  m.outline = 0;
  m.ball(0, 0.146, 0.06, 0.006, 0.005, 0.004, '#c98c95', { nLon: 6, nLat: 4 });
  m.outline = 1;
}

/** a few round leaf masses shaded as one, with the marks the park's trees have */
function leaves(m: Mesher, balls: readonly (readonly [number, number, number, number])[], cols: readonly string[], blossom?: string): void {
  let cy = 0;
  for (const b of balls) cy += b[1] / balls.length;
  const rnd = mulberry32(17);
  balls.forEach((b, i) => {
    m.ball(b[0], b[1], b[2], b[3], b[3] * 0.9, b[3], cols[i % cols.length]!, { nLon: 14, nLat: 9, lean: { c: [0, cy - 0.1, 0], k: 0.55 } });
    const on = (a: number, u: number, k = 1.012): V3 => {
      const s = Math.sqrt(1 - u * u);
      return [b[0] + Math.cos(a) * s * b[3] * k, b[1] + u * b[3] * 0.9 * k, b[2] + Math.sin(a) * s * b[3] * k];
    };
    for (let j = 0; j < Math.round(60 * b[3]); j++) {
      const [a, u] = [rnd() * Math.PI * 2, rnd() * 1.5 - 0.6];
      if (Math.abs(u) > 0.95) continue;
      const d = 0.035 / b[3];
      m.line([on(a - d, u), on(a - d / 2, u + d * 0.4), on(a, u + d * 0.5), on(a + d / 2, u + d * 0.4), on(a + d, u)], 0.8, '#5f7f50', 0.6);
    }
    if (!blossom) return;
    for (let j = 0; j < Math.round(46 * b[3]); j++) {
      const p = on(rnd() * Math.PI * 2, rnd() * 1.5 - 0.5, 1.0);
      m.outline = 0.5;
      m.ball(p[0], p[1], p[2], 0.028, 0.024, 0.028, j % 3 ? blossom : '#fbf4f0', { nLon: 7, nLat: 5 });
      m.outline = 1;
    }
  });
}

/** the little tree by the way in, at six ages: a sprout tied to a stake … a small tree in blossom */
function sapling(m: Mesher, col: string, age: number): void {
  const pale = mixHex(col, '#ffffff', 0.16);
  const h = SAPLING_H[age]!;
  // the soil it was planted in
  m.ball(0, 0.004, 0, 0.15, 0.022, 0.13, '#b08d70', { nLon: 12, nLat: 5 });
  const leaf = (x: number, y: number, z: number, a: number, s: number, c = col): void => {
    const [dx, dz] = [Math.sin(a), Math.cos(a)];
    const p: V3[] = [[x, y, z], [x + dx * 0.035 * s - dz * 0.022 * s, y + 0.02 * s, z + dz * 0.035 * s + dx * 0.022 * s], [x + dx * 0.085 * s, y + 0.024 * s, z + dz * 0.085 * s], [x + dx * 0.04 * s + dz * 0.022 * s, y + 0.008 * s, z + dz * 0.04 * s - dx * 0.022 * s]];
    flat(m, p, c);
    m.line([...p, p[0]!], 0.7, '#5f7f50');
  };
  if (age <= 3) {
    // the stake, and the string that holds the stem to it
    const top = age === 0 ? 0.4 : Math.min(0.62, h * 0.8);
    m.outline = 0.5;
    m.tube([{ y: 0, rx: 0.014, cx: 0.07 }, { y: top, rx: 0.012, cx: 0.07 }], WOOD, { n: 7 });
    m.outline = 1;
    const tie = age === 0 ? 0.1 : top * 0.62;
    m.line([[0.07, tie + 0.012, 0.013], [0.004, tie, 0.006], [0.004, tie, -0.006], [0.07, tie + 0.012, -0.013]], 1, '#f3ead8');
  }
  if (age <= 1) {
    // a sprout: a stem and two leaves; a few days later four
    const top = age === 0 ? 0.15 : 0.3;
    m.line([[0, 0.01, 0], [0.004, top * 0.6, 0], [0, top, 0]], 1.8, '#6f8f5b');
    leaf(0, top, 0, 1.2, age ? 1 : 0.8, pale);
    leaf(0, top, 0, 4.3, age ? 1 : 0.8);
    if (age) {
      leaf(0, 0.18, 0, 2.7, 0.9);
      leaf(0, 0.13, 0, 5.9, 0.8, pale);
    }
    return;
  }
  const trunk = h * (age === 2 ? 0.62 : 0.5);
  const r = 0.012 + age * 0.006;
  m.limb([0, 0, 0], [0.01, trunk, 0], r, r * 0.7, '#9c7a60', 8);
  const s = [0, 0, 0.115, 0.16, 0.2, 0.235][age]!;
  const top = h - s * 0.9;
  if (age === 2) leaves(m, [[0, top, 0, s], [0.08, top - 0.09, 0.04, s * 0.72]], [col, pale]);
  else {
    m.limb([0.005, trunk * 0.8, 0], [0.13 * (s / 0.2), top - s * 0.5, 0.03], r * 0.6, r * 0.4, '#9c7a60', 7);
    m.limb([0.005, trunk * 0.75, 0], [-0.12 * (s / 0.2), top - s * 0.45, 0.02], r * 0.6, r * 0.4, '#9c7a60', 7);
    leaves(m, [[0, top, 0, s], [s * 0.82, top - s * 0.42, 0.04, s * 0.72], [-s * 0.8, top - s * 0.36, 0.06, s * 0.74], [0.02, top - s * 0.45, s * 0.7, s * 0.66]], ['#8db173', '#a3c284', '#789d66'], age === 5 ? col : undefined);
  }
  if (age === 5) {
    m.outline = 0;
    const rnd = mulberry32(3);
    for (let k = 0; k < 7; k++) m.ball((rnd() - 0.5) * 0.5, 0.012, (rnd() - 0.5) * 0.5, 0.022, 0.006, 0.018, '#f4d0d0', { nLon: 6, nLat: 4 });
    m.outline = 1;
  }
}

/** a duck's young one, on the water */
function duckling(m: Mesher, col: string): void {
  const cap = mixHex(col, '#b39c84', 0.5);
  m.ball(0, 0.056, 0, 0.074, 0.058, 0.1, col, { nLon: 12, nLat: 8 });
  shellOf(m, [0, 0.062, -0.012], [0.068, 0.058, 0.094], cap, 0.95);
  m.limb([0, 0.085, -0.08], [0, 0.105, -0.112], 0.026, 0.012, cap, 7);
  m.ball(0, 0.152, 0.07, 0.056, 0.054, 0.056, col, { nLon: 11, nLat: 8 });
  shellOf(m, [0, 0.156, 0.066], [0.054, 0.054, 0.055], cap, 0.9);
  m.ball(0, 0.138, 0.128, 0.026, 0.012, 0.03, '#cf8f76', { nLon: 8, nLat: 5 });
  m.outline = 0;
  for (const x of [0.04, -0.04]) m.ball(x, 0.165, 0.106, 0.0095, 0.011, 0.0095, '#33292a', { nLon: 6, nLat: 5 });
  m.outline = 1;
}

/**
 * The little door of the big tree, open by `open` (rad): the dark way in, laid over the closed door of
 * the tree, and the door itself swung out on its left side. It stands where `TREE_DOOR` says.
 */
function door(m: Mesher, col: string, open: number): void {
  const inside = '#4f3f3a';
  // as round as the closed door, a little before it, and the same from behind: nothing of a thing is open
  const way = doorSkin(0.022);
  m.skin(way, inside);
  m.skin(way.map((row) => [...row].reverse()), inside);
  // the knob of the closed door looks out of the dark: a dark bump over it
  m.outline = 0;
  m.ball(DOOR_KNOB[0], DOOR_KNOB[1], DOOR_KNOB[2], 0.026, 0.026, 0.026, inside, { nLon: 9, nLat: 6 });
  m.outline = 1;
  // the leaf: flat, from the step up, leaning back as the trunk does, hung at its left edge a little before the frame
  const out = doorOutline(0.042).map((p): V3 => [p[0], Math.max(p[1], DOOR_STEP), p[2]]);
  const top = out.reduce((a, b) => (b[1] > a[1] ? b : a));
  const foot = Math.max(...out.filter((p) => p[1] <= DOOR_STEP).map((p) => p[2]));
  const lean = Math.atan2(foot - top[2], top[1] - DOOR_STEP);
  const hinge = Math.min(...out.map((p) => p[0]));
  const t = 0.014;
  m.at(hinge, DOOR_STEP, foot, () => m.at(0, 0, 0, () => {
    const face = (z: number): V3[] => out.map((p): V3 => [p[0] - hinge, (p[1] - DOOR_STEP) / Math.cos(lean), z]);
    const [front, back] = [face(t), face(0)];
    const w = Math.max(...front.map((p) => p[0]));
    const [edge, rear] = [mixHex(col, INK, 0.2), mixHex(col, INK, 0.12)];
    const n = front.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.tri([w / 2, 0.16, t], front[j]!, front[i]!, col);
      m.tri([w / 2, 0.16, 0], back[i]!, back[j]!, rear);
      m.quad(back[i]!, front[i]!, front[j]!, back[j]!, edge);
    }
    m.line([...front, front[0]!], 0.9);
    m.line([...back, back[0]!], 0.9);
    for (const x of [w * 0.33, w * 0.66]) for (const z of [t + 0.001, -0.001]) m.line([[x, 0.01, z], [x, 0.36, z]], 0.7, '#6f918f');
    m.ball(w * 0.84, 0.15, t + 0.012, 0.02, 0.02, 0.02, '#fbf4e8', { nLon: 12, nLat: 8 });
  }, -open), 0, -lean);
}

/** what is round comes with fewer corners as well, for the whole island in sight (mesher.ts) */
export function propMesh(kind: PropKind, tint: number): MeshData {
  const near = made(kind, tint, 0);
  const { verts } = made(kind, tint, AFAR);
  return verts.length < near.verts.length ? { ...near, afar: verts } : near;
}
function made(kind: PropKind, tint: number, bend: number): MeshData {
  const cols = PROP_TINTS[kind];
  const n = Math.abs(Math.trunc(tint) || 0) % cols.length;
  const col = cols[n]!;
  const m = new Mesher(mulberry32(31), bend);
  switch (kind) {
    case 'plane': plane(m, col); break;
    case 'flag': flag(m, col); break;
    case 'stick': stick(m); break;
    case 'folder': folderOn(m, col); break;
    case 'smoke': smoke(m, col); break;
    case 'leaf': leaf(m, col); break;
    case 'bird': bird(m, col); break;
    case 'ripple': ripple(m, col); break;
    case 'lid': lid(m, col); break;
    case 'sandwich': sandwichOn(m, col); break;
    case 'paper': paper(m, col); break;
    case 'duck': return duckMesh(0, bend);
    case 'duckWalk': {
      duckWalk(m);
      return joined(m.build(), duckMesh(0.055, bend));
    }
    case 'sign': sign(m, col, tint); break;
    case 'cup': cup(m, col); break;
    case 'apple': appleOn(m, col); break;
    case 'riceBall': riceBallOn(m, col); break;
    case 'cookie': cookieOn(m, col); break;
    case 'melon': melonOn(m, col); break;
    case 'crumbs': crumbs(m, col); break;
    case 'birdSit': birdSit(m, col); break;
    case 'stone': stone(m, col); break;
    case 'boat': boat(m, col); break;
    case 'frog': frog(m, col); break;
    case 'squirrel': squirrel(m, col, n === SQUIRREL.sit); break;
    case 'acorn': acorn(m, col); break;
    case 'butterfly': butterfly(m, col, WINGS[Math.floor(n / BUTTERFLIES)]!); break;
    case 'board': board(m, col); break;
    case 'worn': worn(m, col); break;
    case 'trail': trail(m, col); break;
    case 'keepBooks': keepBooks(m, col); break;
    case 'keepCushion': keepCushion(m, col); break;
    case 'keepFlask': keepFlask(m, col); break;
    case 'keepPlant': keepPlant(m, col); break;
    case 'keepHat': keepHat(m, col); break;
    case 'keepToy': keepToy(m, col); break;
    case 'sapling': sapling(m, col, n); break;
    case 'duckling': duckling(m, col); break;
    case 'door': door(m, col, DOOR_OPEN[n]!); break;
    case 'rug': return rugMesh(n);
    case 'rugRoll': return rollMesh(n % RUG_COLS.length, n >= RUG_COLS.length);
    case 'hamper': return hamperMesh(bend);
    case 'pennant': pennant(m, col); break;
    case 'tuft': return tuftMesh(n, col);
  }
  return m.build();
}
