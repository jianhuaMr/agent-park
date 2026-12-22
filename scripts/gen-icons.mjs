#!/usr/bin/env node
/**
 * `npm run icons` — regenerate the app + tray icons (original pixel art, pure Node:
 * hand-written PNG encoder over node:zlib, no native deps).
 *
 *   resources/icon.png                 512x512  (32x32 art upscaled x16, nearest neighbour):
 *                                      window / notification icon, Windows .ico, Linux (512 is
 *                                      the largest hicolor theme size)
 *   resources/icon-1024.png            1024x1024 (x32): macOS only (electron-builder.yml
 *                                      mac.icon), so the .icns gets a sharp 512@2x (ic10)
 *   resources/tray/trayTemplate.png    16x16    macOS template (black on transparent)
 *   resources/tray/trayTemplate@2x.png 32x32
 *   resources/tray/tray.png            16x16    coloured (Windows / Linux)
 *   resources/tray/tray@2x.png         32x32
 *
 * Motif: a round park tree on a lawn by day, with a bench below it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/* --------------------------------- PNG encoder --------------------------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** @param {Uint8Array} buf */
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param {string} type @param {Uint8Array} data */
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** RGBA8 image -> PNG bytes. @param {Image} img */
function encodePng(img) {
  const { width, height, data } = img;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0))
  ]);
}

/* ------------------------------------ image ------------------------------------ */

class Image {
  /** @param {number} width @param {number} height */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4);
  }
  /** @param {number} x @param {number} y @param {string | null} color '#rrggbb' | '#rrggbbaa' | null (clear) */
  set(x, y, color) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    if (color === null) {
      this.data.fill(0, i, i + 4);
      return;
    }
    const v = parseInt(color.slice(1), 16);
    const hasAlpha = color.length === 9;
    this.data[i] = (hasAlpha ? v >>> 24 : v >>> 16) & 0xff;
    this.data[i + 1] = (hasAlpha ? v >>> 16 : v >>> 8) & 0xff;
    this.data[i + 2] = (hasAlpha ? v >>> 8 : v) & 0xff;
    this.data[i + 3] = hasAlpha ? v & 0xff : 0xff;
  }
  /** @param {number} x @param {number} y @param {number} w @param {number} h @param {string | null} color */
  rect(x, y, w, h, color) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, color);
  }
  /** nearest-neighbour upscale @param {number} k */
  scaled(k) {
    const out = new Image(this.width * k, this.height * k);
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        const s = (Math.floor(y / k) * this.width + Math.floor(x / k)) * 4;
        out.data.set(this.data.subarray(s, s + 4), (y * out.width + x) * 4);
      }
    }
    return out;
  }
}

/* ----------------------------------- palette ----------------------------------- */

const C = {
  ink: '#2f2a26',
  sky: '#bfe3ea',
  skyLow: '#dcf0ec',
  cloud: '#fdf9ef',
  grass: '#8fbf6a',
  grassLight: '#b3d584',
  soil: '#b98563',
  leaf: '#5f9e58',
  leafLight: '#8ac46e',
  leafDark: '#3f7a48',
  blossom: '#f2a7b5',
  trunk: '#8a5a3c',
  bench: '#c98d5a',
  black: '#000000'
};

/* ---------------------------------- app icon ---------------------------------- */

/** filled disc @param {Image} img @param {number} cx @param {number} cy @param {number} r @param {string | null} color */
function disc(img, cx, cy, r, color) {
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) img.set(x, y, color);
}

function drawAppIcon() {
  const img = new Image(32, 32);
  // rounded square, 1px ink border, corner radius 3
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const dx = Math.max(0, 4 - x, x - 27);
      const dy = Math.max(0, 4 - y, y - 27);
      const d = Math.hypot(dx, dy);
      if (d > 3.6) continue;
      const edge = d > 2.6 || x === 0 || y === 0 || x === 31 || y === 31;
      img.set(x, y, edge ? C.ink : y < 14 ? C.sky : y < 23 ? C.skyLow : y < 24 ? C.grassLight : y < 29 ? C.grass : C.soil);
    }
  }
  // clouds
  img.rect(3, 7, 5, 2, C.cloud);
  img.rect(4, 6, 3, 1, C.cloud);
  img.rect(25, 10, 4, 2, C.cloud);
  // trunk, then the crown (ink outline first)
  img.rect(14, 18, 5, 9, C.ink);
  img.rect(15, 18, 3, 8, C.trunk);
  /** @type {[number, number, number][]} */
  const crown = [[11.5, 14, 5.5], [21, 14.5, 5.5], [16.5, 10, 6]];
  for (const [x, y, r] of crown) disc(img, x, y, r + 1, C.ink);
  for (const [x, y, r] of crown) disc(img, x, y, r, C.leafDark);
  for (const [x, y, r] of crown) disc(img, x - 0.5, y - 1, r - 1, C.leaf);
  disc(img, 14.5, 8, 2.6, C.leafLight);
  disc(img, 9.5, 12.5, 1.6, C.leafLight);
  for (const [x, y] of /** @type {[number, number][]} */ ([[19, 9], [12, 16], [23, 14], [17, 14]])) img.set(x, y, C.blossom);
  // bench
  img.rect(21, 22, 7, 1, C.ink);
  img.rect(21, 23, 7, 2, C.bench);
  img.rect(21, 25, 7, 1, C.ink);
  img.rect(22, 26, 1, 2, C.ink);
  img.rect(26, 26, 1, 2, C.ink);
  return img;
}

/* ---------------------------------- tray icons ---------------------------------- */

/** @param {boolean} mono macOS template (black on transparent) */
function drawTray(mono) {
  const img = new Image(16, 16);
  /** @type {[number, number, number][]} */
  const crown = [[5, 7, 3.6], [11, 7, 3.6], [8, 4.5, 3.8]];
  if (mono) {
    for (const [x, y, r] of crown) disc(img, x, y, r + 0.6, C.black);
    img.rect(7, 10, 2, 5, C.black);
    img.rect(3, 15, 10, 1, C.black);
    return img;
  }
  img.rect(6, 9, 4, 6, C.ink);
  img.rect(7, 9, 2, 6, C.trunk);
  img.rect(2, 14, 12, 2, C.ink);
  img.rect(3, 14, 10, 1, C.grassLight);
  img.rect(7, 13, 2, 1, C.trunk);
  for (const [x, y, r] of crown) disc(img, x, y, r + 0.6, C.ink);
  for (const [x, y, r] of crown) disc(img, x, y, r - 0.4, C.leaf);
  disc(img, 7, 4, 1.6, C.leafLight);
  img.set(11, 6, C.blossom);
  return img;
}

/* ------------------------------------ write ------------------------------------ */

/** @param {string} rel @param {Image} img */
function write(rel, img) {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, encodePng(img));
  console.log(`${rel}  ${img.width}x${img.height}`);
}

const icon = drawAppIcon();
write('resources/icon.png', icon.scaled(16));
write('resources/icon-1024.png', icon.scaled(32));
const mono = drawTray(true);
write('resources/tray/trayTemplate.png', mono);
write('resources/tray/trayTemplate@2x.png', mono.scaled(2));
const color = drawTray(false);
write('resources/tray/tray.png', color);
write('resources/tray/tray@2x.png', color.scaled(2));
