/**
 * (v0.1.2) The small picture of a kept group photo (src/shared/parkMemory.ts): THUMB_W × THUMB_H squares
 * of colour, which the park paints on the line between the flags. `thumbOf` is pure; `thumbOfPng` needs a
 * browser to unpack the PNG.
 */
import { THUMB_H, THUMB_W } from '@shared/parkMemory';

/** the picture is unpacked this wide for the squares: enough for an even average, little to hold */
const UNPACK_W = THUMB_W * 10;

/**
 * A picture (RGBA, rows from the top) as THUMB_W × THUMB_H × 3 bytes of RGB in base64: the middle of it in
 * the squares' proportions, each square the average of what lies in it. '' when the pixels are not a
 * `width` × `height` picture.
 */
export function thumbOf(pixels: Uint8ClampedArray, width: number, height: number): string {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || pixels.length !== width * height * 4) return '';
  // the largest part of the picture in the squares' proportions, from its middle
  const wide = width * THUMB_H > height * THUMB_W;
  const cw = wide ? (height * THUMB_W) / THUMB_H : width;
  const ch = wide ? height : (width * THUMB_H) / THUMB_W;
  const x0 = (width - cw) / 2;
  const y0 = (height - ch) / 2;
  let bytes = '';
  for (let ty = 0; ty < THUMB_H; ty++) {
    const top = Math.min(height - 1, Math.floor(y0 + (ty * ch) / THUMB_H));
    const bottom = Math.min(height, Math.max(top + 1, Math.floor(y0 + ((ty + 1) * ch) / THUMB_H)));
    for (let tx = 0; tx < THUMB_W; tx++) {
      const left = Math.min(width - 1, Math.floor(x0 + (tx * cw) / THUMB_W));
      const right = Math.min(width, Math.max(left + 1, Math.floor(x0 + ((tx + 1) * cw) / THUMB_W)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = top; y < bottom; y++) {
        for (let i = (y * width + left) * 4, end = (y * width + right) * 4; i < end; i += 4) {
          r += pixels[i]!;
          g += pixels[i + 1]!;
          b += pixels[i + 2]!;
        }
      }
      const n = (bottom - top) * (right - left);
      bytes += String.fromCharCode(Math.round(r / n), Math.round(g / n), Math.round(b / n));
    }
  }
  return btoa(bytes);
}

/** a part of a picture, in fractions of its width and height */
export interface PicturePart {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** the pixels of `part` in a picture of that size: whole ones, inside the part, at least one */
export function partPixels(part: PicturePart, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const x = Math.min(width - 1, Math.max(0, Math.ceil(part.x * width)));
  const y = Math.min(height - 1, Math.max(0, Math.ceil(part.y * height)));
  const right = Math.min(width, Math.floor((part.x + part.w) * width));
  const bottom = Math.min(height, Math.floor((part.y + part.h) * height));
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}

/** the small picture of a PNG, or of a part of it (the photo on its card); '': it could not be unpacked here */
export async function thumbOfPng(png: Blob, part: PicturePart = { x: 0, y: 0, w: 1, h: 1 }): Promise<string> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return '';
  let bitmap: ImageBitmap | null = null;
  try {
    // made small by the browser, beside the pictures on the screen: the park may still be turning
    bitmap = await createImageBitmap(png, { resizeWidth: UNPACK_W, resizeQuality: 'medium' });
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    ctx.drawImage(bitmap, 0, 0);
    const p = partPixels(part, bitmap.width, bitmap.height);
    return thumbOf(ctx.getImageData(p.x, p.y, p.w, p.h).data, p.w, p.h);
  } catch {
    return '';
  } finally {
    bitmap?.close();
  }
}
