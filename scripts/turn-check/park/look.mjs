/** The picture itself: the front against v0.1.0, where the shadows fall, how wide the ink is, how a tree crown gives way. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { browser, serve } from '../lib.mjs';
import { jumps } from '../motion.mjs';
import { before } from './before.mjs';
import { need, Park } from './park.mjs';
import { SEATED } from './steps.mjs';

/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });

/** the canvas of the park without what is written over it, small enough to be sent: base64 of its colours */
const SHEET = `(() => { const g = __park.e().gpu.canvas; __park.paint(); const c = document.createElement('canvas'); c.width = g.width; c.height = g.height; const x = c.getContext('2d'); x.fillStyle = '#fbf8f1'; x.fillRect(0, 0, c.width, c.height); x.drawImage(g, 0, 0); return c.toDataURL('image/png'); })()`;

piece('look.front', async ({ open, say, pictures }) => {
  const at = await serve(await before());
  const b = await browser();
  let [worst, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  try {
    for (const [name, make] of /** @type {[string, (t: number) => Record<string, any>[]][]} */ ([
      ['nobody', () => []],
      ['fifteen at work', (t) => Array.from({ length: 15 }, (_, i) => Park.agent(`a${String(i).padStart(2, '0')}`, t))]
    ])) {
      const s = await open({ query: '&empty=1', fresh: true });
      // v0.1.0 had a side bar and bars around the park, now the window is the park (V012 A1): the same picture, not the same window
      const old = await Park.start(b, at.url, { query: '&empty=1', fresh: true, w: 1424 + 380, h: 861 + 88 }, null);
      /** @type {string[]} */
      const sheets = [];
      for (const p of [old, s]) {
        await p.people(make);
        await p.skip(60_000);
        await p.stage.rest(500);
        // whoever is there on their own account sits elsewhere since: the first picture is the park alone.
        // Far aside, not below the ground: v0.1.0 paints everybody at height 0
        if (name === 'nobody') await p.eval('__park.actors().forEach((a) => { a.x = 1e4; })');
        sheets.push(await p.eval(SHEET));
      }
      // the same people in the same poses, or it is no comparison of the picture: they are left out where they differ
      const who = "Object.fromEntries(__park.actors().map((a) => [a.id, [a.x, a.z, a.yaw, ...a.pose.slice(0, 20)].map((v) => Math.round(v * 50) / 50)]))";
      const [was, now] = [await old.eval(who), await s.eval(who)];
      const boxes = "(() => { const e = __park.e(), k = e.view.scale; return Object.fromEntries(__park.actors().map((a) => { const [x, y] = (e.orbit ?? e).toScreen(a.x, 0, a.z); return [a.id, [x - 0.7 * k, y - 1.7 * k, 2.4 * k, 2.2 * k]]; })); })()";
      const [then, here] = [await old.eval(boxes), await s.eval(boxes)];
      const other = name === 'nobody' ? [] : Object.keys({ ...was, ...now }).filter((id) => JSON.stringify(was[id]) !== JSON.stringify(now[id]));
      const d = await s.eval(`(async () => {
        const read = async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
        const [a, b] = [await read(${JSON.stringify(sheets[0])}), await read(${JSON.stringify(sheets[1])})];
        if (a.width !== b.width || a.height !== b.height) return { size: [a.width, a.height, b.width, b.height] };
        // flags, folders and whoever stands otherwise are no part of the comparison
        const k = __park.e().view.scale, out = ${JSON.stringify(other.flatMap((id) => [then[id], here[id]]).filter(Boolean))};
        const S = __park.sim(), o = __park.e().orbit;
        for (const p of __park.props()) { const [x, y] = o.toScreen(p.x, p.y ?? 0, p.z); out.push([x - 0.5 * k, y - 0.9 * k, k, 1.2 * k]); }
        const map = new ImageData(a.width, a.height); let n = 0, all = 0, left = 0, far = 0;
        for (let y = 0, i = 0; y < a.height; y++) for (let x = 0; x < a.width; x++, i += 4) {
          map.data[i + 3] = 255;
          if (out.some((r) => x >= r[0] && y >= r[1] && x < r[0] + r[2] && y < r[1] + r[3])) { left++; map.data[i + 2] = 60; continue; }
          all++;
          const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
          map.data[i] = map.data[i + 1] = Math.min(255, d * 4);
          if (d <= 12) continue;
          n++, (map.data[i] = 255);
          // and is there nothing like it one px further either? then it is no smoothing of an edge
          let like = 255;
          for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const j = i + 4 * (v * a.width + u); if (j >= 0 && j < a.data.length) like = Math.min(like, Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]))); }
          if (like > 12) far++;
        }
        const c = document.createElement('canvas'); c.width = a.width; c.height = a.height; c.getContext('2d').putImageData(map, 0, 0);
        return { n, all, left, far, map: c.toDataURL('image/png') };
      })()`);
      await old.close();
      if (d.size) {
        worst = 100;
        notes.push(`${name}: another size, ${d.size.join(' ')}`);
        continue;
      }
      mkdirSync(pictures, { recursive: true });
      const file = (/** @type {string} */ kind) => join(pictures, `front-${name.replace(/ /g, '-')}-${kind}.png`);
      [['v010', sheets[0]], ['now', sheets[1]], ['differs', d.map]].forEach(([kind, url]) => writeFileSync(file(/** @type {string} */ (kind)), Buffer.from(String(url).split(',')[1] ?? '', 'base64')));
      // more than a third left out is no comparison any more
      if (d.left < (d.all + d.left) / 3) n++;
      const share = (100 * d.n) / d.all;
      worst = Math.max(worst, share);
      notes.push(`${name}: ${share.toFixed(2)}%, ${((100 * d.far) / d.all).toFixed(2)}% unlike every place 1 px around, left out ${((100 * d.left) / (d.all + d.left)).toFixed(0)}% with ${other.length} people`);
    }
  } finally {
    await b.close();
    at.close();
  }
  say('look.front', worst, n, `${notes.join('; ')}; the maps of differences: front-…-differs.png`);
});

// ---------------------------------------------------------------- shadows

/**
 * For everybody and every crown: the pixels that are darker because they stand there, but show
 * something else than them. Painted four times: with and without them, in the sun and without shade.
 */
const SHADES = `(() => {
  const e = __park.e(), g = e.gpu, real = g.render;
  let dark = false;
  g.render = function (w, h, v, l, o) { return real.call(g, w, h, v, dark ? l.map((d) => ({ ...d, shadow: false })) : l, o); };
  const again = () => { g.keptOf.scale = 0; if (!dark) g.sun.yaw = NaN; __park.paint(); };
  const sun = (on) => { dark = !on; if (on) delete g.sunMap; else { g.sunMap = () => undefined; g.sun.m.fill(0); g.sun.m[12] = 9; g.sun.m[15] = 1; } again(); };
  const own = document.createElement('canvas'), [W, H] = [(own.width = g.canvas.width), (own.height = g.canvas.height)], c = own.getContext('2d', { willReadFrequently: true });
  const read = () => { c.clearRect(0, 0, W, H); c.drawImage(g.canvas, 0, 0); return c.getImageData(0, 0, W, H).data; };
  const items = __park.actors().filter((a) => !a.outside && a.kind !== 'me').slice(0, 12).map((a) => ({ name: a.id, foot: e.orbit.toScreen(a.x, 0, a.z), off: () => { const y = a.y; a.y = -60; return () => { a.y = y; }; } }));
  (e.veils?.blobs ?? []).forEach((b, i) => { const d = g.crowns?.[i]; if (d) items.push({ name: 'crown ' + i, foot: e.orbit.toScreen(b.x, 0, b.z), off: () => { const m = d.mesh; d.mesh = __park.nothing(m); return () => { d.mesh = m; }; } }); });
  try {
    sun(true); const lit = read(); sun(false); const flat = read();
    const back = items.map((q) => { const on = q.off(); again(); const flat1 = read(); return [on, flat1]; }).map(([on, d]) => (on(), d));
    sun(true);
    return items.map((q, k) => {
      const on = q.off(); again(); const lit1 = read(); on();
      let [n, x] = [0, 0];
      for (let i = 0; i < lit.length; i += 4) {
        if (Math.abs(flat[i] - back[k][i]) + Math.abs(flat[i + 1] - back[k][i + 1]) + Math.abs(flat[i + 2] - back[k][i + 2]) > 3) continue;
        if (lit1[i] + lit1[i + 1] + lit1[i + 2] - lit[i] - lit[i + 1] - lit[i + 2] <= 18) continue;
        n++; x += (i / 4) % W;
      }
      return { name: q.name, n, off: n ? x / n - q.foot[0] : 0 };
    });
  } finally {
    delete g.sunMap; delete g.render; dark = false; again();
  }
})()`;

piece('look.shadow', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(12);
  await s.skip(25_000);
  await s.until(SEATED, 20, 1000);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const yaw of [0, 90, 180, 270]) {
    await s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180} }, 0)`);
    await s.stage.rest(600);
    for (const q of await s.eval(SHADES)) {
      // a shadow that lies nearly all under or behind something says nothing about its side
      if (q.n < 25) continue;
      n++;
      if (q.off <= 0) bad++, notes.push(`${q.name} at yaw ${yaw}: ${q.off.toFixed(0)} px`);
    }
  }
  say('look.shadow', bad, n, notes.slice(0, 6).join(', '));
});

// ---------------------------------------------------------------- ink

/**
 * The width of single lines of the drawing, from the pixels: the same picture with its ink and without,
 * what the ink covers summed up across the line. `segs`: [ax, ay, az, bx, by, bz]. At twice the size.
 */
const WIDTHS = `(segs) => {
  const e = __park.e(), g = e.gpu, [w, h] = [Math.round(e.w * 2), Math.round(e.h * 2)];
  const shot = () => { const c = e.photo(w, h); const d = c.getContext('2d').getImageData(0, 0, w, h).data; c.width = 0; return d; };
  // people stand in the way of lines, and have lines of their own
  const ys = __park.actors().map((a) => [a, a.y]); ys.forEach(([a]) => { a.y = -60; });
  const crowns = (g.crowns ?? []).map((d) => [d, d.mesh]);
  crowns.forEach(([d, m]) => { d.mesh = __park.nothing(m); });
  try {
    const A = shot();
    g.inkOf = () => undefined;
    const B = shot();
    delete g.inkOf;
    const ink = [59, 52, 47], k = w / e.w;
    const cover = (x, y) => { // between four pixels
      const [X, Y] = [Math.floor(x - 0.5), Math.floor(y - 0.5)], [u, v] = [x - 0.5 - X, y - 0.5 - Y]; let sum = 0;
      for (const [i, j, f] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
        const px = X + i, py = Y + j; if (px < 0 || py < 0 || px >= w || py >= h) return NaN;
        const o = (py * w + px) * 4; const [b, a] = [B[o] + B[o + 1] + B[o + 2], A[o] + A[o + 1] + A[o + 2]]; const full = b - 158;
        if (full < 90) return NaN;
        sum += (f * (b - a)) / full;
      }
      return sum;
    };
    return segs.map((s) => {
      const [p, q] = [e.orbit.toScreen(s[0], s[1], s[2]), e.orbit.toScreen(s[3], s[4], s[5])].map((c) => [c[0] * k, c[1] * k]);
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 24) return null;
      const [nx, ny] = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L], got = [];
      for (let i = 0; i < 24; i++) {
        const t = 0.2 + (0.6 * i) / 23, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; let sum = 0, edge = 0, top = 0, side = 0;
        for (let d = -7; d <= 7; d += 0.25) { const v = cover(x + nx * d, y + ny * d); sum += v * 0.25; side += v * d * 0.25; if (Math.abs(d) > 4.5) edge = Math.max(edge, Math.abs(v)); else top = Math.max(top, v); }
        // one line alone, all of it: nothing at both ends, dark in the middle, and as much to the one
        // side as to the other (half of it may be behind something, or a second line close beside it)
        if (sum > 0 && edge < 0.08 && top > 0.55 && Math.abs(side / sum) < 0.25) got.push(sum / k);
      }
      got.sort((a, b) => a - b);
      return got.length >= 8 ? got[got.length >> 1] : null;
    });
  } finally { delete g.inkOf; ys.forEach(([a, y]) => { a.y = y; }); crowns.forEach(([d, m]) => { d.mesh = m; }); g.keptOf.scale = 0; __park.paint(); }
}`;

piece('look.ink', async ({ open, say, map, root }) => {
  const { PARK_MAP } = await map();
  const art = (/** @type {string} */ f) => import(pathToFileURL(join(root, 'src', 'renderer', 'src', 'engine', 'park', f)).href);
  const [{ sceneryMesh }, { LINE }] = [await art('art/scenery.ts'), await art('render/mesher.ts')];
  const { lines } = sceneryMesh(PARK_MAP);
  /** @type {number[][]} */
  const segs = [];
  for (let i = 0; i < lines.length; i += LINE) {
    const v = [...lines.subarray(i, i + 6)];
    // lines that are drawn as wide at both ends as the pen is, the pieces of the bunting rope among them (0.434 m and more): nothing stands before those
    if (Math.hypot((v[3] ?? 0) - (v[0] ?? 0), (v[4] ?? 0) - (v[1] ?? 0), (v[5] ?? 0) - (v[2] ?? 0)) > 0.43 && lines[i + 9] === lines[i + 10] && (v[1] ?? 0) > 0.05) segs.push(v);
  }
  need(segs.length >= 10, 'no lines to measure');
  const s = await open({ fresh: true, query: '&empty=1' });
  await s.stage.rest(500);
  // from well above: there the edges of tables, boxes and benches are to be seen from every side
  /** @type {(number | null)[][]} */
  const read = [];
  for (let i = 0; i < 24; i++) {
    await s.eval(`__park.e().setPose({ yaw: ${(i * Math.PI) / 12}, pitch: 1.12 }, 0)`);
    await s.stage.rest(50);
    read.push(await s.eval(`(${WIDTHS})(${JSON.stringify(segs.slice(0, 1500).map((q) => q.map((v) => Math.round(v * 1e4) / 1e4)))})`));
  }
  // the sixty that can be read from the most sides, each from close by, where nothing else is near: first
  // from six sides, the best thirty from six more, and the best ten of them from all the others
  const sixty = segs.map((_, k) => ({ k, n: read.filter((r) => r[k] !== null).length })).sort((a, b) => b.n - a.n).slice(0, 60);
  /** @type {{ k: number, w: number[] }[]} */
  let best = sixty.map(({ k }) => ({ k, w: [] }));
  for (const [sides, stay] of /** @type {[(i: number) => boolean, number][]} */ ([[(i) => i % 4 === 0, 40], [(i) => i % 4 === 2, 16], [(i) => i % 2 === 1, 10]])) {
    for (let i = 0; i < 24; i++) for (const q of sides(i) ? best : []) {
      const v = /** @type {number[]} */ (segs[q.k]);
      const mid = [0, 1, 2].map((j) => ((v[j] ?? 0) + (v[j + 3] ?? 0)) / 2);
      // something may stand before its middle: then one of its halves, the pen is as wide there
      const w = await s.eval(`(() => { __park.e().setPose({ yaw: ${(i * Math.PI) / 12}, pitch: 1.12, scale: 5, x: ${mid[0]}, y: ${mid[1]}, z: ${mid[2]} }, 0); return (${WIDTHS})(${JSON.stringify([v, [...v.slice(0, 3), ...mid], [...mid, ...v.slice(3)]])}).find((x) => x !== null) ?? null; })()`);
      if (w !== null) q.w.push(w);
    }
    best = best.sort((a, b) => b.w.length - a.w.length).slice(0, stay);
  }
  const n = best.reduce((m, q) => m + q.w.length, 0);
  need(n > 20, 'no line of the drawing can be read');
  // each against itself: pens of several widths are part of the drawing
  const spread = best.filter((q) => q.w.length > 1).map((q) => 100 * (Math.max(...q.w) / Math.min(...q.w) - 1));
  say('look.ink', Math.max(...spread), n, `ten of ${segs.length} lines, ${Math.min(...best.flatMap((q) => q.w)).toFixed(2)} to ${Math.max(...best.flatMap((q) => q.w)).toFixed(2)} px wide`);
});

// ---------------------------------------------------------------- crowns

/** which crowns are thin now, for whom, and how much: as the engine hands it to the card */
const THIN = "__park.e().veils.thin.map((t) => ({ n: t.n, most: Math.max(0, ...Array.from({ length: t.n }, (_, i) => t.holes[i * 4 + 3])) }))";
/**
 * Crown `i` now: which share of it is thin, and its thinnest place (strength, 1 = solid; over blocks of
 * 8 px). Three pictures: as it is, solid, and without the crown.
 */
const CROWN = (/** @type {number} */ i) => `(() => {
  const e = __park.e(), g = e.gpu, t = e.veils.thin, own = document.createElement('canvas');
  const [w, h] = [(own.width = g.canvas.width), (own.height = g.canvas.height)], c = own.getContext('2d', { willReadFrequently: true });
  const read = () => { c.clearRect(0, 0, w, h); c.drawImage(g.canvas, 0, 0); return c.getImageData(0, 0, w, h).data; };
  g.keptOf.scale = 0; __park.paint(); const T = read();
  const had = t.map((q) => q.n); t.forEach((q) => { q.n = 0; }); g.keptOf.scale = 0; __park.paint(); const S = read(); t.forEach((q, k) => { q.n = had[k]; });
  const X = __park.crown(${i}, read); if (!X) return null;
  const B = 8, cols = Math.ceil(w / B), on = new Float64Array(cols * Math.ceil(h / B)), was = new Float64Array(on.length);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const d = [0, 1, 2].map((k) => S[o + k] - X[o + k]), m = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (m < 900) continue;
    const p = (y >> 3) * cols + (x >> 3), a = [0, 1, 2].reduce((v, k) => v + (T[o + k] - X[o + k]) * d[k], 0);
    on[p] += a; was[p] += m;
  }
  let [n, thin, least] = [0, 0, 1];
  for (let p = 0; p < on.length; p++) if (was[p] > 900 * 16) { n++; const v = on[p] / was[p]; if (v < 0.9) thin++; least = Math.min(least, v); }
  return { n, share: thin / n, least };
})()`;

piece('crown.part crown.back crown.jumps', async ({ open, say, map }) => {
  const hip = (await map()).P.hipY;
  const s = await open({ query: '&empty=1', fresh: true });
  need(await s.eval('!!(__park.e().veils?.thin && __park.e().gpu?.crowns?.length)'), 'no crown can be told from the rest');
  await s.many(14);
  await s.skip(25_000);
  await s.until(SEATED, 20, 1000);
  await s.stage.front();
  // from which sides nobody is behind a crown: there somebody is put behind the big one, alone, near its edge
  /** @type {number[]} */
  const free = [];
  for (let yaw = 0; yaw < 360; yaw += 15) {
    await s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180} }, 0)`);
    await s.stage.rest(300);
    if ((await s.eval(THIN)).every((/** @type {{ n: number }} */ t) => t.n === 0)) free.push(yaw);
  }
  let [part, found, least, back, jump, times] = [0, 0, 1, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.eval("(() => { const s = __park.sim(), go = s.step.bind(s); window.__put = null; s.step = (...a) => { go(...a); const p = window.__put, q = p && s.actors.get(p.id); if (q) [q.x, q.z] = [p.x, p.z]; }; })()");
  /** @type {{ yaw: number, i: number, x: number, z: number }[]} */
  const one = [];
  for (const side of [0.68, -0.68, 0.5, -0.5, 0.8, -0.8]) for (const yaw of free) {
    const at = await s.eval(`(() => {
      const e = __park.e(), o = ${(yaw * Math.PI) / 180}; e.setPose({ yaw: o }, 0); e.step(0);
      const b = e.veils.blobs[0], { r, f } = e.view.cam, T = [b.x + r[0] * b.rx * ${side}, b.y, b.z + r[2] * b.rx * ${side}], t = (1.2 - T[1]) / f[1];
      return { x: T[0] + f[0] * t, z: T[2] + f[2] * t };
    })()`);
    // on the island, and not in the water
    if (Math.hypot(at.x / 8.6, at.z / 7.2) < 0.95 && Math.hypot(at.x + 6.3, at.z - 2) > 2.6) one.push({ yaw, i: 0, ...at });
  }
  need(one.length, 'nobody can be put behind the crown');
  const turn = (/** @type {number} */ yaw) => s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180} }, 400)`);
  // spread over all that were found
  const third = Math.max(1, Math.floor(one.length / 3));
  for (const q of one.map((_, k) => /** @type {typeof one[number]} */ (one[((k % 3) * third + Math.floor(k / 3)) % one.length])).slice(0, 24)) {
    if (found > 3 && back > 2 && times > 2) break;
    await s.eval(`void (window.__put = { id: 'a00', x: ${q.x}, z: ${q.z} })`);
    await s.eval(`__park.e().setPose({ yaw: ${(q.yaw * Math.PI) / 180} }, 0)`);
    await s.stage.rest(1500);
    const c = await s.eval(CROWN(q.i));
    if (!c?.n) {
      notes.push(`yaw ${q.yaw}: not thin`);
      continue;
    }
    // whoever is under a thin place, and is their face there
    const faces = /** @type {{ id: string, seen: number }[]} */ (await s.eval(`(() => { const e = __park.e(), t = e.veils.thin[${q.i}], w = e.veils.who; return __park.faces(__park.actors().filter((a) => a.id === 'a00' && t.n && (w.get(a) ?? w.get(a.id))?.s.at > 0.9), ${hip}); })()`));
    if (faces.some((f) => f.seen > 0.5)) found++;
    part = Math.max(part, 100 * c.share);
    notes.push(`yaw ${q.yaw}: ${(100 * c.share).toFixed(0)}% for ${faces.length}`);
    // to the nearest side from which nobody is hidden, not even the one who was put there
    let away = q.yaw;
    for (const yaw of [...free].sort((a, b) => Math.abs(((a - q.yaw + 540) % 360) - 180) - Math.abs(((b - q.yaw + 540) % 360) - 180))) {
      if (yaw === q.yaw) continue;
      await s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180} }, 0)`);
      await s.stage.rest(900);
      away = yaw;
      if ((await s.eval(THIN)).every((/** @type {{ n: number }} */ t) => t.n === 0)) break;
    }
    await s.eval(`__park.e().setPose({ yaw: ${(q.yaw * Math.PI) / 180} }, 0)`);
    await s.stage.rest(1200);
    if (times < 3) {
      const id = faces[0]?.id;
      if (id) {
        /** strength of the thin place, there, half way back, there again, away @type {Row[][]} */
        const runs = [];
        for (const hz of [120, 480]) {
          await s.eval(`__park.e().setPose({ yaw: ${(away * Math.PI) / 180} }, 0)`);
          await s.stage.rest(1500);
          // no yaw of the camera in it: only how thin it is over this face. A place that has come off the
          // crown is not in its list any more, so it is asked for by the person
          await s.watch(`(() => { const v = __park.e().veils, a = __park.sim().actors.get('a00'), w = v.who.get(a) ?? v.who.get('a00'); if (!w) return 0; let on = null; for (const t of v.thin) for (let k = 0; k < t.n; k++) on = Math.max(on ?? 0, t.holes[k * 4 + 3]); return 100 * (on ?? w.s.at); })()`);
          const at = (/** @type {number} */ yaw) => () => s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180} }, 0)`);
          const r = await s.stage.play({ hz, ms: 1100, at: [{ ms: 50, do: at(q.yaw) }, { ms: 170, do: at(away) }, { ms: 260, do: at(q.yaw) }, { ms: 800, do: at(away) }] });
          await s.watch(null);
          runs.push(r.map((x) => ({ ...x, scale: x.w })));
        }
        const [slow, fast] = /** @type {[Row[], Row[]]} */ (runs);
        if (Math.max(...slow.map((x) => Number(x.scale))) > 90) times++;
        // all of it within one picture is no push at all, and `jumps` looks at pushes
        const once = Math.max(...fast.map((x, i) => (i ? Math.abs(Number(x.scale) - Number(/** @type {Row} */ (fast[i - 1]).scale)) : 0)));
        const j = Math.max(jumps(slow, fast, 'scale'), once);
        if (j > 40) notes.push(`yaw ${q.yaw}: ${once.toFixed(0)}% in one picture of 480`);
        jump = Math.max(jump, j);
      }
      await s.eval(`__park.e().setPose({ yaw: ${(q.yaw * Math.PI) / 180} }, 0)`);
      await s.stage.rest(1200);
    }
    await turn(away);
    // the view has turned away as soon as nobody is behind it any more: from then on 1.5 s
    await s.until(`Math.abs(Math.atan2(Math.sin(__park.e().getPose().yaw - ${(away * Math.PI) / 180}), Math.cos(__park.e().getPose().yaw - ${(away * Math.PI) / 180}))) < 0.02`, 6, 100);
    await s.stage.rest(1500);
    const d = await s.eval(CROWN(q.i));
    if (d?.n) back++, (least = Math.min(least, d.least));
  }
  say('crown.part', part, found, notes.join(', '));
  say('crown.back', 100 * least, back);
  say('crown.jumps', jump, times, notes.filter((t) => t.includes('480')).join(', '));
});

/** @type {Record<string, string>} */
export const SPOILS = {
  repaint: `(e) => { const g = e.gpu, go = g.render; g.render = function (...a) { const r = go.apply(g, a); const gl = g.gl; if (gl) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); } return r; }; const d = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (c, ...a) { const r = d.call(this, c, ...a); if (c === g.canvas) { const o = this.globalCompositeOperation, f = this.fillStyle; this.globalCompositeOperation = 'lighter'; this.fillStyle = 'rgb(20,0,0)'; this.fillRect(0, 0, this.canvas.width, this.canvas.height); this.globalCompositeOperation = o; this.fillStyle = f; } return r; }; }`,
  sunstill: `(e) => { const g = e.gpu, p = Object.getPrototypeOf(g), eye = g.eye, map = p.sunMap; let sun = null; const still = (c) => { sun ??= [...c.sun]; return { ...c, sun }; }; g.eye = function (v, ...a) { return eye.call(g, { ...v, cam: still(v.cam) }, ...a); }; p.sunMap = function (c, ...a) { return map.call(this, still(c), ...a); }; }`,
  thickline: `(e) => { const g = e.gpu, go = g.inkWidth; g.inkWidth = function (v) { return go.call(g, v) * (1 + 0.45 * Math.abs(Math.sin(v.cam?.yaw ?? 0))); }; }`,
  balding: `(e) => { const g = e.gpu, V = e.veils, th = g.thinly, end = V.end.bind(V), was = new Set(); g.thinly = function (m, b, h, l, ghost, paint, ink) { const all = (g.crowns ?? []).some((c) => c.mesh === m); return th.call(g, m, b, h, l, ghost, all ? paint * 0.3 : paint, all ? ink * 0.3 : ink); }; V.end = () => { end(); V.thin.forEach((t, i) => { if (t.n) was.add(i); else if (was.has(i)) { t.n = 1; t.holes[0] = 999; t.holes[1] = 999; t.holes[2] = 0; t.holes[3] = 0; } }); }; }`,
  flick: `(e) => { const V = e.veils, go = V.add.bind(V); V.add = (id, dt, c, x, y, z) => go(id, dt, c, x, y, z, true); }`
};
