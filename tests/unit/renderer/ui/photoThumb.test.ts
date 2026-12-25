/** The small picture of a kept photo: 48×32 squares, each the average of what lies in it, from the middle of the picture. */
import { describe, expect, it } from 'vitest';
import { isThumb, THUMB_H, THUMB_W } from '@shared/parkMemory';
import { cardPicture } from '../../../../src/renderer/src/ui/lib/parkMemoryLink';
import { PHOTO_H, PHOTO_W } from '../../../../src/renderer/src/ui/lib/photoCard';
import { partPixels, thumbOf, thumbOfPng } from '../../../../src/renderer/src/ui/lib/photoThumb';

type Rgb = [number, number, number];
/** a picture painted by a rule, RGBA */
function picture(w: number, h: number, at: (x: number, y: number) => Rgb): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) px.set([...at(x, y), 255], (y * w + x) * 4);
  }
  return px;
}
/** the squares of a small picture */
function squares(thumb: string): Rgb[][] {
  const bytes = Uint8Array.from(atob(thumb), (c) => c.charCodeAt(0));
  expect(bytes).toHaveLength(THUMB_W * THUMB_H * 3);
  return Array.from({ length: THUMB_H }, (_, y) => Array.from({ length: THUMB_W }, (_, x): Rgb => [bytes[(y * THUMB_W + x) * 3]!, bytes[(y * THUMB_W + x) * 3 + 1]!, bytes[(y * THUMB_W + x) * 3 + 2]!]));
}

describe('thumbOf', () => {
  it('is what the memory takes: base64 of exactly 48×32×3 bytes', () => {
    const t = thumbOf(picture(96, 64, () => [10, 20, 30]), 96, 64);
    expect(isThumb(t)).toBe(true);
    expect(squares(t).flat().every((c) => c.join() === '10,20,30')).toBe(true);
  });

  it('a square is the average of its part of the picture, rows from the top', () => {
    // 2×2 pixels to a square: black and white make grey; the upper half red, the lower blue
    const checks = squares(thumbOf(picture(96, 64, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])), 96, 64));
    expect(checks[0]![0]).toEqual([128, 128, 128]);
    expect(checks[31]![47]).toEqual([128, 128, 128]);
    const halves = squares(thumbOf(picture(480, 320, (_x, y) => (y < 160 ? [200, 0, 0] : [0, 0, 200])), 480, 320));
    expect(halves[0]![5]).toEqual([200, 0, 0]);
    expect(halves[15]![40]).toEqual([200, 0, 0]);
    expect(halves[16]![40]).toEqual([0, 0, 200]);
    // left to right as well
    const sides = squares(thumbOf(picture(480, 320, (x) => (x < 240 ? [0, 90, 0] : [90, 0, 0])), 480, 320));
    expect([sides[3]![23], sides[3]![24]]).toEqual([[0, 90, 0], [90, 0, 0]]);
  });

  it('a picture of other proportions: its middle, nothing squeezed', () => {
    // wider: 100 green pixels on either side are cut away
    const wide = squares(thumbOf(picture(680, 320, (x) => (x < 100 || x >= 580 ? [0, 255, 0] : [50, 50, 50])), 680, 320));
    expect(wide.flat().every((c) => c.join() === '50,50,50')).toBe(true);
    // taller: 40 rows above and below are cut away
    const tall = squares(thumbOf(picture(480, 400, (_x, y) => (y < 40 || y >= 360 ? [0, 255, 0] : [50, 50, 50])), 480, 400));
    expect(tall.flat().every((c) => c.join() === '50,50,50')).toBe(true);
    // a disc in the middle stays in the middle and round
    const disc = squares(thumbOf(picture(600, 300, (x, y) => (Math.hypot(x - 300, y - 150) < 60 ? [255, 255, 255] : [0, 0, 0])), 600, 300));
    expect(disc[16]![24]).toEqual([255, 255, 255]);
    expect(disc[16]![24 - 8]).toEqual([0, 0, 0]);
    expect(disc[16 - 8]![24]).toEqual([0, 0, 0]);
  });

  it('a picture smaller than the squares still fills them', () => {
    const t = thumbOf(picture(3, 2, (x, y) => [x * 100, y * 100, 7]), 3, 2);
    expect(isThumb(t)).toBe(true);
    const s = squares(t);
    expect(s[0]![0]).toEqual([0, 0, 7]);
    expect(s[31]![47]).toEqual([200, 100, 7]);
  });

  it('the same picture, the same small picture; the pixels are left alone', () => {
    const px = picture(211, 173, (x, y) => [(x * 7) % 256, (y * 5) % 256, (x + y) % 256]);
    const copy = px.slice();
    expect(thumbOf(px, 211, 173)).toBe(thumbOf(px, 211, 173));
    expect(px).toEqual(copy);
  });

  it("what is not a picture of that size: ''", () => {
    const px = picture(4, 4, () => [1, 2, 3]);
    for (const [w, h] of [[4, 5], [0, 4], [4, 0], [-4, -4], [2.5, 4], [Number.NaN, 4]] as const) expect(thumbOf(px, w, h)).toBe('');
    expect(thumbOf(new Uint8ClampedArray(0), 0, 0)).toBe('');
  });

  it('a part of a picture: whole pixels inside it, never none', () => {
    expect(partPixels({ x: 0, y: 0, w: 1, h: 1 }, 480, 320)).toEqual({ x: 0, y: 0, w: 480, h: 320 });
    expect(partPixels({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 105, 55)).toEqual({ x: 11, y: 6, w: 52, h: 27 });
    expect(partPixels({ x: 0.999, y: 2, w: 0.0001, h: -1 }, 10, 10)).toEqual({ x: 9, y: 9, w: 1, h: 1 });
  });

  it('the picture on its card: the paper around it is left out, and it has the proportions of the squares', () => {
    const part = cardPicture();
    expect(part.x).toBeGreaterThan(0.03);
    expect(part.y).toBeGreaterThan(0.03);
    expect(part.x + part.w).toBeLessThan(0.97);
    expect(part.y + part.h).toBeLessThan(0.9); // the foot with the date
    const cardW = PHOTO_W / part.w;
    const cardH = PHOTO_H / part.h;
    expect((part.w * cardW) / (part.h * cardH)).toBeCloseTo(THUMB_W / THUMB_H, 6);
  });

  it("where a PNG cannot be unpacked there is none: ''", async () => {
    expect(await thumbOfPng(new Blob(['x']))).toBe('');
  });
});
