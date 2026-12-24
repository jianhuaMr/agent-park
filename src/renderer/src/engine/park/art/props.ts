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
import { duckMesh, joined } from './scenery';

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
  // ---- v0.1.2: stand-ins until each model is made
  sign: ['#c79f78'],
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
  squirrel: ['#b98564'],
  acorn: ['#a9825f'],
  butterfly: ['#f4ecdc', '#cbbfec', '#a6d0e4'],
  board: ['#d8b48c'],
  worn: ['#93b27a'],
  trail: ['#c9cfa0'],
  keepBooks: ['#7ba6d8'],
  keepCushion: ['#cbbfec'],
  keepFlask: ['#a9d3b3'],
  keepPlant: ['#8db173'],
  keepHat: ['#f4ecdc'],
  keepToy: ['#fbf7ee'],
  sapling: ['#8db173', '#8db173', '#8db173', '#8db173', '#8db173', '#ecbcc0'],
  duckling: ['#f3e3a0'],
  door: ['#b98564']
};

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

/** what is round comes with fewer corners as well, for the whole island in sight (mesher.ts) */
export function propMesh(kind: PropKind, tint: number): MeshData {
  const near = made(kind, tint, 0);
  const { verts } = made(kind, tint, AFAR);
  return verts.length < near.verts.length ? { ...near, afar: verts } : near;
}
function made(kind: PropKind, tint: number, bend: number): MeshData {
  const cols = PROP_TINTS[kind];
  const col = cols[Math.abs(Math.trunc(tint) || 0) % cols.length]!;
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
    default:
      // v0.1.2: not made yet, a small ball in its colour
      m.ball(0, 0.09, 0, 0.09, 0.09, 0.09, col, { nLon: 9, nLat: 7 });
  }
  return m.build();
}
