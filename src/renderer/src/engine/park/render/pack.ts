/**
 * The mesher's models as the graphics card takes them (pure): short numbers, equal corners once,
 * round things first, then what lies level. Piece by piece, for work between two pictures.
 */
import { LINE, VERT, type MeshData } from './mesher';
import { weld } from './weld';

/** bytes per corner: place 3 floats, normal 4 shorts, outline direction, colour + outline, (flat, paint, bone) */
export const CORNER = 32;
export const STROKE = 36;
/** a line darker than this is ink: thin and strong, it would tremble without a soft edge */
const DARK = 0.34;

/** the painted surfaces of a model */
export interface Surface {
  corners: ReturnType<typeof weld>;
  /** places and bones alone */
  bare: ReturnType<typeof weld>;
  /** corners of its triangles, and how many of them (the first ones) are round: only they have an outline */
  count: number;
  round: number;
  /** … and how many after those look straight up: the lawn, ways, water, blankets */
  level: number;
}
export interface Packed extends Surface {
  /** … for a look from further away (mesher.ts) */
  afar: Surface | null;
  strokes: Uint8Array;
  /** how many lines, and how many of them (the first ones) are dark */
  lines: number;
  dark: number;
}

export function* packing(d: MeshData): Generator<void, Packed> {
  const near = yield* surface(d.verts);
  yield;
  const afar = d.afar ? yield* surface(d.afar) : null;
  return { ...near, afar, ...packLines(d.lines) };
}
function* surface(v: Float32Array): Generator<void, Surface> {
  const n = v.length / VERT;
  const long = new Float32Array((n * CORNER) / 4);
  const short = new Int16Array(long.buffer);
  const small = new Int8Array(long.buffer);
  const byte = new Uint8Array(long.buffer);
  const bare = new Float32Array(n * 4);
  const bones = new Uint8Array(bare.buffer);
  // the three corners of a triangle are of one kind
  const kind = (s: number): number => (v[s + 13]! > 0 ? 0 : v[s + 12] && v[s + 4] === 1 && !v[s + 14] ? 1 : 2);
  const end = [0, 0, 0];
  let k = 0;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const s = i * VERT;
      if (kind(s) !== pass) continue;
      const o = k * CORNER;
      for (let j = 0; j < 3; j++) {
        long[o / 4 + j] = bare[k * 4 + j] = v[s + j]!;
        short[o / 2 + 6 + j] = Math.round(v[s + 3 + j]! * 32767);
        small[o + 20 + j] = Math.round(v[s + 6 + j]! * 127);
        byte[o + 24 + j] = Math.round(v[s + 9 + j]! * 255);
      }
      byte[o + 27] = Math.round(Math.min(1, v[s + 13]!) * 255);
      byte[o + 28] = v[s + 12]!; // flat
      byte[o + 29] = v[s + 15]!; // paint
      byte[o + 30] = bones[k * 16 + 12] = v[s + 14]!;
      k++;
    }
    end[pass] = k;
  }
  yield;
  const corners = weld(long, CORNER / 4);
  yield;
  return { corners, bare: weld(bare, 4), count: n, round: end[0]!, level: end[1]! - end[0]! };
}

/** x, y, z, radius */
export type Ball = readonly [number, number, number, number];
/** a ball around the corners of a list with `size` numbers each, the place first */
export function ballOf(v: Float32Array, size: number): Ball {
  if (!v.length) return [0, 0, 0, 0];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i += size)
    for (let k = 0; k < 3; k++) {
      const a = v[i + k]!;
      if (a < lo[k]!) lo[k] = a;
      if (a > hi[k]!) hi[k] = a;
    }
  const [x, y, z] = lo.map((a, k) => (a + hi[k]!) / 2) as [number, number, number];
  let r = 0;
  for (let i = 0; i < v.length; i += size) r = Math.max(r, Math.hypot(v[i]! - x, v[i + 1]! - y, v[i + 2]! - z));
  return [x, y, z, r];
}

/** its lines (`STROKE`), the dark ones first */
function packLines(l: Float32Array): { strokes: Uint8Array; lines: number; dark: number } {
  const n = l.length / LINE;
  const out = new DataView(new ArrayBuffer(n * STROKE));
  let k = 0;
  let dark = 0;
  for (const ink of [true, false]) {
    for (let i = 0; i < n; i++) {
      const s = i * LINE;
      if (0.3 * l[s + 6]! + 0.59 * l[s + 7]! + 0.11 * l[s + 8]! < DARK !== ink) continue;
      const o = k++ * STROKE;
      for (let j = 0; j < 6; j++) out.setFloat32(o + j * 4, l[s + j]!, true);
      for (let j = 0; j < 3; j++) out.setUint8(o + 24 + j, Math.round(l[s + 6 + j]! * 255));
      for (let j = 0; j < 2; j++) out.setUint8(o + 28 + j, Math.min(255, Math.round(l[s + 9 + j]! * 64)));
      out.setUint8(o + 30, l[s + 11]!);
      out.setUint8(o + 31, ink ? 1 : 0);
      out.setFloat32(o + 32, l[s + 12]!, true);
    }
    if (ink) dark = k;
  }
  return { strokes: new Uint8Array(out.buffer), lines: n, dark };
}
