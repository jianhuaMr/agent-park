/**
 * Pure helpers of scripts/memory-check.mjs (tests/unit/scripts/memoryParts.test.ts): what the park has on
 * the graphics card, counted from its own calls, and Chromium's own accounting (memory-infra) by kind.
 */

/** bytes of one pixel, by the number WebGL has for the format: R8, RGBA8, RGBA, DEPTH24_STENCIL8, DEPTH_COMPONENT24 (kept as 32 bits), DEPTH_COMPONENT16 */
const PIXEL = /** @type {Record<number, number>} */ ({ 0x8229: 1, 0x8058: 4, 0x1908: 4, 0x88f0: 4, 0x81a6: 4, 0x81a5: 2, 0x1909: 1 });

/** @typedef {{ w: number, h: number, format: number, samples: number, levels?: number, kind: 'texture' | 'renderbuffer' }} Picture */
/** @typedef {{ pictures: Picture[], buffers: { target: number, bytes: number }[] }} Seen */

/** @param {Picture} p */
export const pictureBytes = (p) => {
  let n = 0;
  for (let l = 0; l < (p.levels ?? 1); l++) n += Math.max(1, p.w >> l) * Math.max(1, p.h >> l);
  return n * (PIXEL[p.format] ?? 4) * Math.max(1, p.samples);
};
/** @param {Seen} s */
export const graphicsBytes = (s) => s.pictures.reduce((n, p) => n + pictureBytes(p), 0) + s.buffers.reduce((n, b) => n + b.bytes, 0);

/** the same in MB, by what it is @param {Seen} s @returns {Record<string, number>} */
export function glMegabytes(s) {
  /** @type {Record<string, number>} */
  const out = {};
  const add = (/** @type {string} */ k, /** @type {number} */ n) => (out[k] = (out[k] ?? 0) + n / 1048576);
  for (const p of s.pictures) add(`${p.kind} ${p.w}x${p.h}${p.samples > 1 ? `, ${p.samples} samples` : ''}, ${NAMES[p.format] ?? p.format.toString(16)}`, pictureBytes(p));
  const targets = /** @type {Record<number, string>} */ ({ 0x8892: 'points', 0x8893: 'indices', 0x8a11: 'uniforms', 0x88eb: 'on the way back' });
  /** @type {Record<string, number>} */
  const count = {};
  for (const b of s.buffers) {
    const k = targets[b.target] ?? 'other';
    count[k] = (count[k] ?? 0) + 1;
  }
  for (const b of s.buffers) add(`${count[targets[b.target] ?? 'other']} buffers of ${targets[b.target] ?? 'other'}`, b.bytes);
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
}
const NAMES = /** @type {Record<number, string>} */ ({ 0x8229: 'grey', 0x8058: 'colour', 0x1908: 'colour', 0x88f0: 'depth and stencil', 0x81a6: 'depth', 0x81a5: 'depth 16' });

/**
 * The last complete dump of each process, MB by kind. Only the root of every allocator is taken (`v8`, not
 * `v8/isolate…`); where a root has no size of its own, the sum of its direct children that have one.
 * @param {{ traceEvents?: any[] }} trace @returns {Record<number, Record<string, number>>}
 */
export function dumpKinds(trace) {
  /** @type {Record<number, Record<string, number>>} */
  const out = {};
  for (const e of trace.traceEvents ?? []) {
    const all = e.ph === 'v' ? e.args?.dumps?.allocators : null;
    if (!all) continue;
    /** @type {Record<string, number>} */
    const own = {};
    /** @type {Record<string, number>} */
    const below = {};
    for (const [name, d] of Object.entries(all)) {
      const s = /** @type {any} */ (d).attrs?.size;
      if (!s) continue;
      const n = parseInt(s.value, 16) / 1048576;
      const parts = name.split('/');
      const root = /** @type {string} */ (parts[0]);
      if (root === 'global') continue;
      if (parts.length === 1) own[root] = n;
      else if (parts.length === 2) below[root] = (below[root] ?? 0) + n;
    }
    const kinds = { ...below, ...own };
    // a process sends its dump in several parts
    if (Object.keys(kinds).length) out[e.pid] = { ...(out[e.pid] ?? {}), ...kinds };
  }
  return out;
}

/** runs in every page before its own code: remembers what is on the card, and every canvas that was made */
export const WATCH_GL = `(() => {
  const P = globalThis.WebGL2RenderingContext?.prototype;
  if (!P || globalThis.__gl) return;
  const notes = new WeakMap();
  const cards = new Set();
  const at = (gl) => {
    let n = notes.get(gl);
    if (!n) {
      notes.set(gl, (n = { b: {}, unit: 0, units: {}, r: null, buffers: new Map(), pictures: new Map() }));
      cards.add(new WeakRef(gl));
    }
    return n;
  };
  const after = (name, f) => { const was = P[name]; P[name] = function (...a) { const r = was.apply(this, a); f(at(this), a); return r; }; };
  after('bindBuffer', (n, [t, b]) => { n.b[t] = b; });
  after('bindBufferBase', (n, [t, , b]) => { n.b[t] = b; });
  after('bufferData', (n, [t, d]) => { if (n.b[t]) n.buffers.set(n.b[t], { target: t, bytes: typeof d === 'number' ? d : (d?.byteLength ?? 0) }); });
  after('deleteBuffer', (n, [b]) => n.buffers.delete(b));
  after('activeTexture', (n, [u]) => { n.unit = u; });
  after('bindTexture', (n, [, t]) => { n.units[n.unit] = t; });
  const texture = (n, p) => { if (n.units[n.unit]) n.pictures.set(n.units[n.unit], { samples: 1, kind: 'texture', ...p }); };
  after('texStorage2D', (n, [, levels, format, w, h]) => texture(n, { w, h, format, levels }));
  after('texImage2D', (n, a) => { if (a.length >= 9 && a[1] === 0) texture(n, { w: a[3], h: a[4], format: a[2] }); });
  after('deleteTexture', (n, [t]) => n.pictures.delete(t));
  after('bindRenderbuffer', (n, [, r]) => { n.r = r; });
  after('renderbufferStorageMultisample', (n, [, samples, format, w, h]) => { if (n.r) n.pictures.set(n.r, { w, h, format, samples, kind: 'renderbuffer' }); });
  after('renderbufferStorage', (n, [, format, w, h]) => { if (n.r) n.pictures.set(n.r, { w, h, format, samples: 1, kind: 'renderbuffer' }); });
  after('deleteRenderbuffer', (n, [r]) => n.pictures.delete(r));
  // a context that was let go of has nothing any more
  globalThis.__gl = () => {
    const live = [...cards].map((c) => c.deref()).filter((gl) => gl && !gl.isContextLost()).map(at);
    return { pictures: live.flatMap((n) => [...n.pictures.values()]), buffers: live.flatMap((n) => [...n.buffers.values()]) };
  };
  const made = new Set();
  const take = (proto) => {
    const get = proto.getContext;
    proto.getContext = function (kind, ...o) {
      const c = get.call(this, kind, ...o);
      if (c && !this.__seen) {
        this.__seen = kind;
        made.add(new WeakRef(this));
      }
      return c;
    };
  };
  take(HTMLCanvasElement.prototype);
  if (globalThis.OffscreenCanvas) take(OffscreenCanvas.prototype);
  globalThis.__canvases = () => [...made].map((r) => r.deref()).filter(Boolean).map((c) => ({ w: c.width, h: c.height, kind: c.__seen }));
})();`;
