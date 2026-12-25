/**
 * The macOS app icon: the logo on a tile of Apple's icon grid, and the .icns file around the pictures.
 * Pure (no browser, no files); scripts/gen-icons.mjs draws and writes.
 */

/** on a 1024 px canvas the tile is 824 px wide with corners of 185.4 px; the rest is room for its shadow */
const CANVAS = 1024;
const TILE = 824;
const CORNER = 185.4 / TILE;

/**
 * A square with the system's continuous corners: they begin 1.53 radii from the end of the side and have
 * no point where the line stops and the circle begins.
 * @param {number} at left and top @param {number} size @param {number} r
 */
export function tilePath(at, size, r) {
  const n = (/** @type {number} */ v) => Number(v.toFixed(3));
  const end = at + size;
  // one corner, from one side round to the other; u runs along the first side, v along the second
  const corner = [[1.08849296, 0], [0.86840694, 0], [0.63149379, 0.07491139], [0.37282383, 0.16905956], [0.16905956, 0.37282383], [0.07491139, 0.63149379], [0, 0.86840694], [0, 1.08849296], [0, 1.52866498]];
  /** @param {(u: number, v: number) => [number, number]} to */
  const round = (to) => `C${corner.map(([u, v]) => to((u ?? 0) * r, (v ?? 0) * r).map(n).join(' ')).join(' ')}`;
  const far = 1.52866498 * r;
  return [
    `M${n(at + far)} ${n(at)}`,
    `H${n(end - far)}`,
    round((u, v) => [end - u, at + v]),
    `V${n(end - far)}`,
    round((u, v) => [end - v, end - u]),
    `H${n(at + far)}`,
    round((u, v) => [at + u, end - v]),
    `V${n(at + far)}`,
    round((u, v) => [at + v, at + u]),
    'Z'
  ].join('');
}

/** the drawing without its paper edge: on a tile of paper it is not needed. @param {string} svg */
export function withoutEdge(svg) {
  const bare = svg.replace(/<g fill="#fdf9ef" stroke="#fdf9ef"[\s\S]*?<\/g>/, '');
  if (bare === svg) throw new Error('the paper edge was not found in the drawing');
  return bare;
}

/**
 * One size of the icon as SVG. Very small ones get the simple drawing and a tile that fills more of them,
 * with its sides on whole pixels.
 * @param {number} px @param {{ logo: string, small: string }} drawings SVG texts
 */
export function macIconSvg(px, { logo, small }) {
  const tiny = px <= 32;
  const edge = tiny ? (px / 16 / px) * CANVAS : (CANVAS - TILE) / 2;
  const size = CANVAS - 2 * edge;
  const path = tilePath(edge, size, size * CORNER);
  // the drawing keeps a little more air above than below: the tree is round, the island is wide
  const share = tiny ? 0.84 : 0.87;
  const inner = size * share;
  const x = (CANVAS - inner) / 2;
  const y = edge + (size - inner) * (tiny ? 0.45 : 0.48);
  const art = withoutEdge(tiny ? small : logo)
    .replace(/<\?xml[^>]*>/, '')
    .replace('<svg ', `<svg x="${x}" y="${y}" width="${inner}" height="${inner}" `);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS} ${CANVAS}" width="${px}" height="${px}">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset="1" stop-color="#f1e6cd"/></linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c9b994"/></linearGradient>
    <filter id="lift" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="${tiny ? 0 : 10}" stdDeviation="${tiny ? 0 : 10}" flood-color="#000" flood-opacity="${tiny ? 0 : 0.28}"/></filter>
    <clipPath id="in"><path d="${path}"/></clipPath>
  </defs>
  <path d="${path}" fill="url(#tile)"${tiny ? '' : ' filter="url(#lift)"'}/>
  <path d="${path}" fill="none" stroke="url(#rim)" stroke-width="${tiny ? CANVAS / px : 6}" clip-path="url(#in)" opacity="${tiny ? 0.6 : 1}"/>
  ${art}
</svg>`;
}

/** what is in the file: type, px. The two smallest are pixels, the rest PNG: what iconutil writes */
export const ICNS = /** @type {const} */ ([
  ['ic04', 16],
  ['ic05', 32],
  ['ic11', 32],
  ['ic12', 64],
  ['ic07', 128],
  ['ic13', 256],
  ['ic08', 256],
  ['ic14', 512],
  ['ic09', 512],
  ['ic10', 1024]
]);
const RAW = new Set(['ic04', 'ic05']);

/** Apple's run lengths: under 128 that many bytes and one more follow, from 128 on the next byte is meant n - 125 times. @param {Uint8Array} bytes */
export function packRuns(bytes) {
  /** @type {number[]} */
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    let run = 1;
    while (run < 130 && bytes[i + run] === bytes[i] && i + run < bytes.length) run++;
    if (run >= 3) {
      out.push(run + 125, bytes[i] ?? 0);
      i += run;
      continue;
    }
    const from = i;
    while (i < bytes.length && i - from < 128 && !(bytes[i] === bytes[i + 1] && bytes[i] === bytes[i + 2] && i + 2 < bytes.length)) i++;
    out.push(i - from - 1, ...bytes.subarray(from, i));
  }
  return Uint8Array.from(out);
}

/** alpha, red, green, blue, each packed for itself. @param {Uint8Array} rgba */
function argb(rgba) {
  const n = rgba.length / 4;
  const parts = [3, 0, 1, 2].map((c) => packRuns(Uint8Array.from({ length: n }, (_, i) => rgba[i * 4 + c] ?? 0)));
  return Buffer.concat([Buffer.from('ARGB'), ...parts]);
}

/** @param {Map<number, { png: Buffer, rgba: Buffer }>} pictures by px */
export function encodeIcns(pictures) {
  const entries = ICNS.map(([type, px]) => {
    const p = pictures.get(px);
    if (!p) throw new Error(`no picture of ${px} px`);
    const body = RAW.has(type) ? argb(p.rgba) : p.png;
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(body.length + 8, 4);
    return Buffer.concat([head, body]);
  });
  const all = Buffer.concat(entries);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1');
  head.writeUInt32BE(all.length + 8, 4);
  return Buffer.concat([head, all]);
}
