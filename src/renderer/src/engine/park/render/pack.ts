/**
 * The mesher's models as the graphics card takes them (pure): short numbers, equal corners once,
 * round things first, then what lies level. Piece by piece, for work between two pictures.
 */
import { LINE, VERT, type MeshData } from './mesher';
import { weld } from './weld';

/** bytes per corner: place 3 floats, normal 4 shorts, outline direction, colour + outline, (flat, paint, bone, how much the bone before it counts) */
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
  /** how many at the very start and at the very end belong to things that are not always there (`MeshData.held`) */
  held: readonly [number, number];
}
export interface Packed extends Surface {
  /** around all of it: of a thing of lines alone, around those */
  ball: Ball;
  /** … for a look from further away (mesher.ts) */
  afar: Surface | null;
  strokes: Uint8Array;
  /** how many lines, and how many of them (the first ones) are dark */
  lines: number;
  dark: number;
  /** how many at the end of the dark ones, and at the end of the others, belong to such things */
  heldLines: readonly [number, number];
}

export function* packing(d: MeshData): Generator<void, Packed> {
  const held = d.held ?? Infinity;
  const near = yield* surface(d.verts, held);
  yield;
  const afar = d.afar ? yield* surface(d.afar, held) : null;
  const ends = (): Float32Array => Float32Array.from({ length: (d.lines.length / LINE) * 6 }, (_, i) => d.lines[Math.floor(i / 6) * LINE + (i % 6)]!);
  const ball = d.verts.length ? ballOf(near.bare.verts, 4) : ballOf(ends(), 3);
  return { ...near, afar, ball, ...packLines(d.lines, held) };
}
function* surface(v: Float32Array, held: number): Generator<void, Surface> {
  const n = v.length / VERT;
  const long = new Float32Array((n * CORNER) / 4);
  const short = new Int16Array(long.buffer);
  const small = new Int8Array(long.buffer);
  const byte = new Uint8Array(long.buffer);
  const bare = new Float32Array(n * 4);
  const bones = new Uint8Array(bare.buffer);
  // the three corners of a triangle are of one kind
  const kind = (s: number): number => (v[s + 13]! > 0 ? (v[s + 14]! >= held ? 0 : 1) : v[s + 14]! >= held ? 4 : v[s + 12] && v[s + 4] === 1 && !v[s + 14] ? 2 : 3);
  const end = [0, 0, 0, 0, 0];
  let k = 0;
  for (let pass = 0; pass < end.length; pass++) {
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
      const bone = Math.floor(v[s + 14]!);
      byte[o + 30] = bones[k * 16 + 12] = bone;
      byte[o + 31] = bones[k * 16 + 13] = Math.round((v[s + 14]! - bone) * 255);
      k++;
    }
    end[pass] = k;
  }
  yield;
  const corners = weld(long, CORNER / 4);
  yield;
  return { corners, bare: weld(bare, 4), count: n, round: end[1]!, level: end[2]! - end[1]!, held: [end[0]!, end[4]! - end[3]!] };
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
function packLines(l: Float32Array, held: number): Pick<Packed, 'strokes' | 'lines' | 'dark' | 'heldLines'> {
  const n = l.length / LINE;
  const out = new DataView(new ArrayBuffer(n * STROKE));
  let k = 0;
  const end = [0, 0, 0, 0];
  for (let pass = 0; pass < end.length; pass++) {
    const ink = pass < 2;
    for (let i = 0; i < n; i++) {
      const s = i * LINE;
      if (0.3 * l[s + 6]! + 0.59 * l[s + 7]! + 0.11 * l[s + 8]! < DARK !== ink || l[s + 11]! >= held !== pass % 2 > 0) continue;
      const o = k++ * STROKE;
      for (let j = 0; j < 6; j++) out.setFloat32(o + j * 4, l[s + j]!, true);
      for (let j = 0; j < 3; j++) out.setUint8(o + 24 + j, Math.round(l[s + 6 + j]! * 255));
      for (let j = 0; j < 2; j++) out.setUint8(o + 28 + j, Math.min(255, Math.round(l[s + 9 + j]! * 64)));
      out.setUint8(o + 30, l[s + 11]!);
      out.setUint8(o + 31, ink ? 1 : 0);
      out.setFloat32(o + 32, l[s + 12]!, true);
    }
    end[pass] = k;
  }
  return { strokes: new Uint8Array(out.buffer), lines: n, dark: end[1]!, heldLines: [end[1]! - end[0]!, end[3]! - end[2]!] };
}
