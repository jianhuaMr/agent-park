/**
 * A photo on the line of memories (pure, no GPU): a small card with a white edge, hung by a wooden peg.
 * The picture is the photo's own small one, a square of paint for each of its squares; neighbours of
 * nearly one colour are one piece.
 */
import { THUMB_H, THUMB_W } from '../../../../../shared/parkMemory';
import { Mesher, PAINT, type MeshData } from '../render/mesher';
import type { V3 } from '../render/math';

/** the card: so wide and high (m), the white around the picture, and more of it below */
export const PHOTO_CARD = { w: 0.42, h: 0.318, edge: 0.02, foot: 0.036, peg: 0.012 } as const;
/** squares whose colours differ by no more than this (of 255, each of red, green, blue) are painted as one */
export const SAME = 6;
const PAPER = '#fdfaf2';
const BACK = '#efe7d6';

/** the picture as few pieces as its colours allow: left, top, width, height (squares) and the colour (0 … 1) */
export function photoPieces(thumb: Uint8Array): { x: number; y: number; w: number; h: number; col: V3 }[] {
  const [W, H] = [THUMB_W, THUMB_H];
  const done = new Uint8Array(W * H);
  const at = (x: number, y: number, k: number): number => thumb[(y * W + x) * 3 + k] ?? 0;
  const like = (x: number, y: number, x0: number, y0: number): boolean => !done[y * W + x] && [0, 1, 2].every((k) => Math.abs(at(x, y, k) - at(x0, y0, k)) <= SAME);
  const out: { x: number; y: number; w: number; h: number; col: V3 }[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (done[y * W + x]) continue;
      let w = 1;
      while (x + w < W && like(x + w, y, x, y)) w++;
      let h = 1;
      rows: for (; y + h < H; h++) for (let i = 0; i < w; i++) if (!like(x + i, y + h, x, y)) break rows;
      const sum = [0, 0, 0];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          done[(y + j) * W + x + i] = 1;
          for (let k = 0; k < 3; k++) sum[k]! += at(x + i, y + j, k);
        }
      out.push({ x, y, w, h, col: [sum[0]! / (w * h * 255), sum[1]! / (w * h * 255), sum[2]! / (w * h * 255)] });
    }
  return out;
}

/**
 * `thumb`: THUMB_W × THUMB_H × 3 bytes, RGB, rows from the top (shared/parkMemory.ts); what is missing
 * of it is black. The origin is where the peg holds the line; the card hangs down from there and
 * shows its picture toward +z. Its back is paper.
 */
export function photoCardMesh(thumb: Uint8Array): MeshData {
  const m = new Mesher(() => 0.5);
  const { w, h, edge, foot, peg } = PHOTO_CARD;
  const [x0, y1, y0] = [-w / 2, -peg, -peg - h];
  const cell = (w - 2 * edge) / THUMB_W;
  const [px, py] = [x0 + edge, y1 - edge];
  // the white around the picture, in four pieces: nothing lies under the paint of the picture
  const bottom = py - THUMB_H * cell;
  const white = (ax: number, ay: number, bx: number, by: number): void => m.quad([ax, ay, 0], [bx, ay, 0], [bx, by, 0], [ax, by, 0], PAPER);
  white(x0, y0, -x0, bottom);
  white(x0, py, -x0, y1);
  white(x0, bottom, px, py);
  white(-px, bottom, -x0, py);
  m.paint = PAINT.unlit;
  for (const p of photoPieces(thumb)) {
    const [l, t] = [px + p.x * cell, py - p.y * cell];
    m.quad([l, t - p.h * cell, 0], [l + p.w * cell, t - p.h * cell, 0], [l + p.w * cell, t, 0], [l, t, 0], p.col);
  }
  m.paint = PAINT.thing;
  m.quad([-x0, y0, 0], [x0, y0, 0], [x0, y1, 0], [-x0, y1, 0], BACK);
  m.line([[x0, y0, 0], [-x0, y0, 0], [-x0, y1, 0], [x0, y1, 0], [x0, y0, 0]], 0.8);
  m.line([[px, bottom, 0.0005], [-px, bottom, 0.0005], [-px, py, 0.0005], [px, py, 0.0005], [px, bottom, 0.0005]], 0.5, '#b9ad9a');
  // the peg: two small pieces of wood over the line and the top of the card
  for (const z of [0.007, -0.007]) m.box(0, -0.014, z, 0.024, 0.062, 0.01, '#c79f78', { ink: 0.7 });
  m.line([[-0.013, -0.006, 0.0125], [0.013, -0.006, 0.0125]], 1, '#8d7f74');
  m.line([[0.013, -0.006, -0.0125], [-0.013, -0.006, -0.0125]], 1, '#8d7f74');
  return m.build();
}
