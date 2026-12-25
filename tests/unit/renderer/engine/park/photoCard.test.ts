/** A photo on the line of memories: a small picture made of few pieces, with a white edge and a peg. */
import { describe, expect, it } from 'vitest';
import { PHOTO_CARD, photoCardMesh, photoPieces, SAME } from '../../../../../src/renderer/src/engine/park/art/photoCard';
import { rgb } from '../../../../../src/renderer/src/engine/park/render/math';
import { LINE, VERT } from '../../../../../src/renderer/src/engine/park/render/mesher';
import { THUMB_H, THUMB_W } from '../../../../../src/shared/parkMemory';

/** synthetic pictures: sky over a lawn with a few people; noise; one colour */
function picture(kind: 'scene' | 'noise' | 'plain'): Uint8Array {
  const t = new Uint8Array(THUMB_W * THUMB_H * 3);
  let seed = 7;
  const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < THUMB_H; y++)
    for (let x = 0; x < THUMB_W; x++) {
      const i = (y * THUMB_W + x) * 3;
      let c = [200, 222, 236];
      if (kind === 'plain') c = [120, 160, 110];
      else if (kind === 'noise') c = [rnd() * 255, rnd() * 255, rnd() * 255];
      else if (y > 18) c = [176, 204, 138];
      else if (Math.hypot(x - 24, y - 9) < 7) c = [120, 164, 110];
      if (kind === 'scene' && y > 16 && y < 24 && x % 7 === 3) c = [230, 150 + x, 150];
      t.set(c, i);
    }
  return t;
}

describe('a photo card', () => {
  it('is few triangles for an ordinary picture, and never more than every dot of it', () => {
    const plain = photoCardMesh(picture('plain'));
    const scene = photoCardMesh(picture('scene'));
    const noise = photoCardMesh(picture('noise'));
    const tris = (d: { verts: Float32Array }): number => d.verts.length / VERT / 3;
    expect(tris(plain)).toBeLessThan(80);
    expect(tris(scene)).toBeLessThan(400);
    // the worst there is: one piece per dot, and what the card itself is made of
    expect(tris(noise)).toBeLessThanOrEqual(THUMB_W * THUMB_H * 2 + 80);
    expect(photoPieces(picture('plain')).length).toBe(1);
  });
  it('shows every dot once, in its own colour or one that looks the same', () => {
    for (const kind of ['scene', 'noise', 'plain'] as const) {
      const t = picture(kind);
      const seen = new Uint8Array(THUMB_W * THUMB_H);
      for (const p of photoPieces(t)) {
        for (let y = p.y; y < p.y + p.h; y++)
          for (let x = p.x; x < p.x + p.w; x++) {
            seen[y * THUMB_W + x]!++;
            for (let k = 0; k < 3; k++) expect(Math.abs(p.col[k]! * 255 - t[(y * THUMB_W + x) * 3 + k]!)).toBeLessThanOrEqual(SAME + 0.5);
          }
      }
      expect(seen.every((n) => n === 1)).toBe(true);
    }
  });
  it('hangs from its peg: as wide as it says, white around the picture, paper behind, nothing open', () => {
    const d = photoCardMesh(picture('scene'));
    const v = d.verts;
    const lo = [9e9, 9e9, 9e9];
    const hi = [-9e9, -9e9, -9e9];
    const sum = [0, 0, 0];
    for (let i = 0; i < v.length; i += VERT) for (let k = 0; k < 3; k++) [lo[k], hi[k]] = [Math.min(lo[k]!, v[i + k]!), Math.max(hi[k]!, v[i + k]!)];
    for (let i = 0; i < v.length; i += VERT * 3) {
      const p = (k: number, j: number): number => v[i + k * VERT + j]!;
      const [a, b] = [1, 2].map((k) => [0, 1, 2].map((j) => p(k, j) - p(0, j))) as [number[], number[]];
      [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!].forEach((q, k) => (sum[k]! += q));
    }
    expect(Math.hypot(...sum)).toBeLessThan(0.002);
    expect(hi[0]! - lo[0]!).toBeCloseTo(PHOTO_CARD.w, 3);
    expect(lo[0]! + hi[0]!).toBeCloseTo(0, 4);
    // the line is at the origin: the peg reaches over it, the card hangs below
    expect(hi[1]!).toBeGreaterThan(0);
    expect(hi[1]!).toBeLessThan(0.04);
    expect(lo[1]!).toBeCloseTo(-PHOTO_CARD.h - PHOTO_CARD.peg, 3);
    expect(hi[2]! - lo[2]!).toBeLessThan(0.05);
    expect(d.lines.length / LINE).toBeGreaterThan(3);
    // the outermost corners of the front are white, and the back is paper all over
    const white = rgb('#fdfbf4');
    let back = 0;
    for (let i = 0; i < v.length; i += VERT) {
      if (v[i + 5]! > 0.9 && (Math.abs(v[i]!) > PHOTO_CARD.w / 2 - 0.001 || v[i + 1]! < -PHOTO_CARD.h + 0.001)) for (let k = 0; k < 3; k++) expect(Math.abs(v[i + 9 + k]! - white[k]!)).toBeLessThan(0.08);
      if (v[i + 5]! < -0.9 && Math.abs(v[i]!) > 0.05) back++;
    }
    expect(back).toBeGreaterThanOrEqual(6);
  });
  it('takes a picture of the wrong size as an empty one, and does not fall over', () => {
    const d = photoCardMesh(new Uint8Array(5));
    expect(d.verts.every(Number.isFinite)).toBe(true);
    expect(d.verts.length / VERT / 3).toBeLessThan(80);
  });
});
