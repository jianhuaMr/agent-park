#!/usr/bin/env node
/**
 * `npm run icons` — render the app and tray icons from the hand-written drawings:
 *
 *   resources/logo.svg               the logo: tree, island, person with a laptop (40 px and up)
 *   resources/logo-small.svg         the tree alone with a thick line (up to 32 px)
 *   resources/tray/trayTemplate.svg  macOS menu bar silhouette
 *   resources/tray/trayWaitingTemplate.svg  … while somebody waits for you
 *
 * into
 *
 *   resources/icon.png                 512       window / notification icon, Linux
 *   resources/icon.icns                16…1024   macOS: the logo on a tile of Apple's grid (lib/mac-icon.mjs)
 *   resources/icon.ico                 16…256    Windows (exe, installer, taskbar)
 *   resources/tray/tray.png, @2x       16, 32    colour (Windows / Linux)
 *   resources/tray/trayTemplate.png, @2x  16, 32 macOS template (black on transparent), and trayWaitingTemplate
 *
 * A headless browser is the SVG renderer (Playwright's Chromium, else an installed Edge or
 * Chrome); every size is drawn from the vector, never scaled from another bitmap.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { encodeIcns, ICNS, macIconSvg } from './lib/mac-icon.mjs';

const resources = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources');
/** sizes in icon.ico; up to SMALL_MAX the simplified drawing is used */
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const SMALL_MAX = 32;

async function launch() {
  let lastError;
  for (const channel of [undefined, 'msedge', 'chrome']) {
    try {
      return await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

const browser = await launch();
const page = await browser.newPage();

/** @param {string} file SVG below resources/ @param {number} size */
const render = (file, size) => draw(readFileSync(join(resources, file), 'utf8'), size);

/**
 * @param {string} svg
 * @param {number} size
 * @returns {Promise<{ size: number, png: Buffer, rgba: Buffer }>}
 */
async function draw(svg, size) {
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const out = await page.evaluate(
    async ({ src, size }) => {
      const web = /** @type {any} */ (globalThis);
      const img = new web.Image();
      img.src = src;
      await img.decode();
      const canvas = web.document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no 2D canvas');
      ctx.drawImage(img, 0, 0, size, size);
      let bin = '';
      for (const b of ctx.getImageData(0, 0, size, size).data) bin += String.fromCharCode(b);
      return { png: canvas.toDataURL('image/png').split(',')[1] ?? '', rgba: btoa(bin) };
    },
    { src, size }
  );
  return { size, png: Buffer.from(out.png, 'base64'), rgba: Buffer.from(out.rgba, 'base64') };
}

/** 32-bit bitmap entry (BGRA, bottom-up, plus the 1-bit mask old readers want). @param {Buffer} rgba @param {number} size */
function bitmapEntry(rgba, size) {
  const maskRow = Math.ceil(size / 32) * 4;
  const out = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8); // colour + mask
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(size * size * 4 + maskRow * size, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      const d = 40 + (y * size + x) * 4;
      out[d] = rgba[s + 2] ?? 0;
      out[d + 1] = rgba[s + 1] ?? 0;
      out[d + 2] = rgba[s] ?? 0;
      const alpha = rgba[s + 3] ?? 0;
      out[d + 3] = alpha;
      if (alpha < 128) {
        const m = 40 + size * size * 4 + y * maskRow + (x >> 3);
        out[m] = (out[m] ?? 0) | (0x80 >> (x & 7));
      }
    }
  }
  return out;
}

/** 256 px as PNG, smaller sizes as bitmaps: what every Windows icon reader accepts. @param {{ size: number, png: Buffer, rgba: Buffer }[]} images */
function encodeIco(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  const bodies = images.map(({ size, png, rgba }, i) => {
    const body = size >= 256 ? png : bitmapEntry(rgba, size);
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(body.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += body.length;
    return body;
  });
  return Buffer.concat([head, ...bodies]);
}

/** @param {string} rel @param {Buffer} bytes @param {string} note */
function write(rel, bytes, note) {
  writeFileSync(join(resources, rel), bytes);
  console.log(`resources/${rel}  ${note}  ${bytes.length} bytes`);
}

try {
  /** @type {[string, string, number][]} */
  const pngs = [
    ['icon.png', 'logo.svg', 512],
    ['tray/tray.png', 'logo-small.svg', 16],
    ['tray/tray@2x.png', 'logo-small.svg', 32],
    ['tray/trayTemplate.png', 'tray/trayTemplate.svg', 16],
    ['tray/trayTemplate@2x.png', 'tray/trayTemplate.svg', 32],
    ['tray/trayWaitingTemplate.png', 'tray/trayWaitingTemplate.svg', 16],
    ['tray/trayWaitingTemplate@2x.png', 'tray/trayWaitingTemplate.svg', 32]
  ];
  for (const [rel, svg, size] of pngs) write(rel, (await render(svg, size)).png, `${size}x${size}`);
  const images = [];
  for (const size of ICO_SIZES) images.push(await render(size <= SMALL_MAX ? 'logo-small.svg' : 'logo.svg', size));
  write('icon.ico', encodeIco(images), ICO_SIZES.join(','));
  const drawings = { logo: readFileSync(join(resources, 'logo.svg'), 'utf8'), small: readFileSync(join(resources, 'logo-small.svg'), 'utf8') };
  const mac = new Map();
  for (const px of new Set(ICNS.map(([, size]) => size))) mac.set(px, await draw(macIconSvg(px, drawings), px));
  write('icon.icns', encodeIcns(mac), [...mac.keys()].join(','));
} finally {
  await browser.close();
}
