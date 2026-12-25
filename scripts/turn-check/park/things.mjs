/** What can be touched besides people: trees, the pond, the baskets, the ducks, the pile. Where, how soon, and what the camera and the hand do meanwhile. */
import { reach } from '../motion.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const last = (/** @type {Row[]} */ r) => /** @type {Row} */ (r[r.length - 1]);

/** I am there, and one delivery lies on my table; nobody else is in the way of the hand @param {(o?: import('./park.mjs').Open) => Promise<Park>} open */
async function garden(open) {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.people((t) => [Park.agent('d', t, { status: 'done', activity: 'none', statusSince: t - 60_000, delivery: { at: t - 60_000, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } })]);
  await s.skip(12_000);
  need((await s.eval('(() => { const t = []; __park.sim().touches(t); return t.length; })()')) > 0, 'nothing can be touched');
  return s;
}
/** a thing as the simulation tells it: the ball around it, and where its middle is on the page @param {Park} s @returns {Promise<{ kind: string, index: number, x: number, y: number, z: number, r: number, p: Pt, px: number }[]>} */
const touches = (s) => s.eval('(() => { const t = [], k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr; __park.sim().touches(t); return t.map((q) => ({ ...q, p: __park.to(q.x, q.y, q.z), px: q.r * k })); })()');
/**
 * The drawn shape of a thing: places on the page (whole CSS px) of which it is the very thing the eye
 * sees there, and places more than 10 px outside of all of them, but not far. Read from the pixels
 * the thing makes; the water, of which nothing can be left out, from its shape on the ground, less
 * what stands or swims in front of it.
 */
const SHAPE = (/** @type {string} */ kind, /** @type {number} */ index, /** @type {unknown} */ pond, /** @type {number} */ n) => `(() => {
  const P = ${JSON.stringify(pond)}, c = __probe.pageCanvas(), b = __park.box(), kind = ${JSON.stringify(kind)}, index = ${index};
  const t = []; __park.sim().touches(t);
  const ball = t.find((q) => q.kind === kind && q.index === index);
  if (!ball) return null;
  const k = c.width / b.width, scale = __park.e().orbit.view.scale / __park.e().orbit.view.dpr;
  const mid = __park.to(ball.x, ball.y, ball.z), d = Math.max(40, ball.r * scale * 1.5 + 30);
  const r = { x: Math.round(mid.x - d), y: Math.round(mid.y - d), w: Math.round(2 * d), h: Math.round(2 * d) };
  __park.paint();
  const was = __park.pixels(r), W = was.width, H = was.height;
  const mask = new Uint8Array(W * H);
  const mark = (now, v, by = 14) => { if (!now) return false; for (let i = 0; i < W * H; i++) if (Math.max(Math.abs(was.data[4 * i] - now.data[4 * i]), Math.abs(was.data[4 * i + 1] - now.data[4 * i + 1]), Math.abs(was.data[4 * i + 2] - now.data[4 * i + 2])) > by) mask[i] = v; return true; };
  const near = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  if (kind === 'pond') {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const g = __park.ground(r.x + (x + 0.5) / k, r.y + (y + 0.5) / k); if (Math.hypot((g[0] - P.x) / P.rx, (g[1] - P.z) / P.rz) < 0.97) mask[y * W + x] = 1; }
    mark(__park.without((p) => p.kind === 'duck', () => __park.pixels(r)), 0, 3);
    for (const q of t) if (q.kind === 'tree') mark(__park.crown(q.index, () => __park.pixels(r)), 0, 3);
    // whoever stands there, with the words over them
    const who = __park.actors().filter((a) => !a.outside), ys = who.map((a) => a.y);
    for (const a of who) a.y = -60;
    __park.paint();
    mark(__park.pixels(r), 0, 3);
    who.forEach((a, i) => { a.y = ys[i]; });
    __park.paint();
  } else if (kind === 'tree') { if (!mark(__park.crown(index, () => __park.pixels(r)), 1, 5)) return null; }
  else if (kind === 'duck') mark(__park.without((p) => p.kind === 'duck' && near(p, ball) < 0.3, () => __park.pixels(r)), 1);
  else if (kind === 'basket') mark(__park.without((p) => p.kind === 'lid' && near(p, ball) < 0.5, () => __park.pixels(r)), 1);
  else mark(__park.without((p) => p.kind === 'folder', () => __park.pixels(r)), 1);
  // single points are the grain of the paper: only where the neighbours belong to it as well
  const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  const inside = [], solid = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!at(x, y)) continue;
    let c4 = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (at(x + dx, y + dy)) c4++;
    if (c4 >= 5) solid.push([x, y]);
    if (c4 === 8) inside.push([x, y]);
  }
  if (solid.length < 12) return { inside: [], outside: [], n: solid.length };
  const page = ([x, y]) => ({ x: r.x + (x + 0.5) / k, y: r.y + (y + 0.5) / k });
  const free = (p) => document.elementFromPoint(p.x, p.y) === c;
  const pick = (all, m) => { const out = []; for (let i = 0; i < m * 3 && out.length < m; i++) { const p = page(all[Math.floor(((i * 0.618034) % 1) * all.length)]); if (free(p)) out.push(p); } return out; };
  // a ring outside: along rays from the middle, 11 to 26 px beyond the last point of the shape
  const [mx, my] = [solid.reduce((q, p) => q + p[0], 0) / solid.length, solid.reduce((q, p) => q + p[1], 0) / solid.length];
  const outside = [];
  for (let i = 0; i < 48 && outside.length < ${n}; i++) {
    const a = i * 2.39996, [ux, uy] = [Math.cos(a), Math.sin(a)];
    // below a crown is its trunk: that is the tree as well
    if (kind === 'tree' && uy > 0.5) continue;
    let far = 0;
    for (const [x, y] of solid) far = Math.max(far, (x - mx) * ux + (y - my) * uy);
    const q = { x: r.x + (mx + ux * (far + (11 + (i % 4) * 5) * k)) / k, y: r.y + (my + uy * (far + (11 + (i % 4) * 5) * k)) / k };
    if (free(q)) outside.push(q);
  }
  return { inside: pick(inside.length > 40 ? inside : solid, ${n}), outside, n: solid.length };
})()`;

piece('thing.pick', async ({ open, say, map }) => {
  const s = await garden(open);
  const { POND } = await map();
  let [bad, all, set] = [0, 0, 0];
  /** @type {Map<string, number>} */
  const wrong = new Map();
  await s.eval('__park.spy(true)');
  const read = (/** @type {string} */ kind, /** @type {number} */ index) => s.eval(SHAPE(kind, index, { x: POND.x, z: POND.z, rx: POND.rx, rz: POND.rz }, 12));
  for (const yaw of [0, 90, 180, 270]) {
    await s.stage.front(yaw);
    for (const kind of ['tree', 'pond', 'basket', 'duck', 'folders']) {
      // of those there are several: another one at every side, and one that can be seen
      const same = (await touches(s)).filter((t) => t.kind === kind);
      let shape = null;
      let name = '';
      let index = 0;
      for (let i = 0; i < same.length && !(shape && shape.inside.length >= 12); i++) {
        const t = /** @type {typeof same[number]} */ (same[(i + (kind === 'tree' && !yaw ? 0 : yaw / 90)) % same.length]);
        name = kind + t.index;
        index = t.index;
        shape = await read(kind, index);
      }
      if (!shape || shape.inside.length < 12) {
        const over = await s.eval("(() => { const b = __park.box(), q = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return q === __probe.pageCanvas() ? '' : ', the page lies over the park'; })()");
        wrong.set(`${kind} not seen at ${yaw} (${same.length} there, ${shape?.n ?? 0} px${over})`, 0);
        continue;
      }
      for (const where of /** @type {const} */ (['inside', 'outside'])) for (let i = 0; i < shape[where].length; i++) {
        // 24 clicks take more than a second, and what swims has gone on by then: its shape is read before each
        if (kind === 'duck' || kind === 'pond') shape = (await read(kind, index)) ?? shape;
        const p = shape[where][i];
        if (!p) break;
        await s.eval('void (__park.taps.length = 0)');
        await s.stage.play({ hz: 60, ms: 50, hands: Park.clicks(p, { at: 4, hold: 20 }) });
        /** @type {string[]} */
        const taps = await s.eval('__park.taps');
        const did = taps.includes(name);
        all++;
        if (taps.length && where === 'inside') set++;
        // whatever else it set off is taken back: the next click finds the park as it was
        if (await s.eval('!!__park.e().selected || !!__park.e().followId || !!document.querySelector("[role=dialog], [aria-modal=true]")')) {
          await shut(s);
          await s.eval('(() => { const e = __park.e(); e.follow(null); e.select(null); })()');
          await s.stage.front(yaw);
        }
        if (did !== (where === 'inside')) bad++, wrong.set(`${kind} ${where} at ${yaw}`, (wrong.get(`${kind} ${where} at ${yaw}`) ?? 0) + 1);
      }
    }
  }
  await s.eval('__park.spy(false)');
  say('thing.pick', (100 * bad) / all, set, `${bad} of ${all}: ${[...wrong].map(([k, n]) => (n ? `${k} ${n}` : k)).join(', ')}`);
});

/** one of each kind that the hand can reach now: by what the page itself says is there @param {Park} s @returns {Promise<Map<string, Pt>>} */
async function reachable(s) {
  /** @type {[string, Pt][]} */
  const l = await s.eval(`(() => {
    const t = [], k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr, c = __probe.pageCanvas(), out = new Map();
    __park.sim().touches(t);
    for (const q of t) {
      if (out.has(q.kind)) continue;
      const m = __park.to(q.x, q.y, q.z);
      for (let i = 0; i < 40 && !out.has(q.kind); i++) {
        const [a, d] = [i * 2.4, (i / 40) * q.r * k * 0.8], p = { x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d };
        if (document.elementFromPoint(p.x, p.y) !== c || document.elementFromPoint(p.x + 60, p.y) !== c) continue;
        const h = __park.e().pick(p.x, p.y);
        if (h?.kind === 'touch' && h.touch.kind === q.kind) out.set(q.kind, p);
      }
    }
    return [...out];
  })()`);
  need(l.length, 'the hand finds nothing to touch');
  return new Map(l);
}
/** how far the camera is from where it was: degrees, and shift and size on the same scale @param {Awaited<ReturnType<Park['view']>>} a @param {Awaited<ReturnType<Park['view']>>} b */
const moved = (a, b) => Math.max(Math.abs(a.yaw - b.yaw), Math.abs(a.pitch - b.pitch), 100 * Math.abs(a.scale / b.scale - 1), 10 * Math.hypot(a.x - b.x, a.z - b.z));
/** turned away, and from close by @param {Park} s @param {number} x @param {number} z */
async function aside(s, x, z) {
  await s.eval(`__probe.engine().setPose({ yaw: 0.6, scale: 1.7, x: ${x}, y: 0.6, z: ${z} }, 0)`);
  await s.stage.rest(600);
}
/** whatever a click may have opened is shut again @param {Park} s */
async function shut(s) {
  await s.stage.key('Escape');
  await new Promise((r) => setTimeout(r, 250));
  await s.stage.rest(300);
}

piece('thing.double', async ({ open, say }) => {
  const s = await garden(open);
  let [far, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.eval('__park.spy(true, true)');
  for (const kind of ['tree', 'pond', 'basket', 'duck', 'folders']) for (const times of [2, 3]) {
    const t = (await touches(s)).filter((q) => q.kind === kind);
    const q = t[times === 3 && t.length > 1 ? 1 : 0];
    if (!q) continue;
    await aside(s, q.x, q.z);
    const p = (await reachable(s)).get(kind);
    if (!p) {
      notes.push(`${kind}: out of reach`);
      continue;
    }
    const was = await s.view();
    await s.eval('void (__park.taps.length = 0)');
    await s.click(p, { n: times, gap: 150 });
    if ((await s.eval('__park.taps')).some((/** @type {string} */ x) => x.startsWith(kind))) n++;
    await s.stage.rest(1500);
    const d = moved(await s.view(), was);
    if (d > 0.05) notes.push(`${kind}, ${times} clicks: ${d.toFixed(1)}`);
    far = Math.max(far, d);
    await shut(s);
  }
  await s.eval('__park.spy(false)');
  say('thing.double', far, n, notes.join(', '));
});

piece('thing.mixed', async ({ open, say }) => {
  const s = await garden(open);
  let [far, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.eval('__park.spy(true)');
  for (const kind of ['tree', 'pond', 'basket', 'duck', 'folders']) for (const first of ['thing', 'beside']) {
    const q = (await touches(s)).filter((t) => t.kind === kind)[0];
    if (!q) continue;
    await aside(s, q.x, q.z);
    // where the thing ends: two places 3 px apart, one on it and one not; around a duck there is the water, around a basket its blanket (V012 D4)
    /** @type {[Pt, Pt] | null} */
    const pair = await s.eval(`(() => {
      const t = [], c = __probe.pageCanvas(), k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr;
      __park.sim().touches(t);
      const q = t.find((x) => x.kind === ${JSON.stringify(kind)}), m = __park.to(q.x, q.y, q.z);
      const on = (p) => { if (document.elementFromPoint(p.x, p.y) !== c) return 'page'; const h = __park.e().pick(p.x, p.y); return h?.kind === 'touch' ? h.touch.kind : h?.kind ?? 'beside'; };
      for (let i = 0; i < 72; i++) {
        const a = i * 2.4, at = (d) => ({ x: Math.round(m.x + Math.cos(a) * d), y: Math.round(m.y + Math.sin(a) * d) });
        for (let d = 2; d < q.r * k * 1.4 + 20; d += 2) { const [p, o] = [at(d), at(d + 3)]; if (on(p) === ${JSON.stringify(kind)} && (on(o) === 'ground' || on(o) === 'beside'${kind === 'duck' ? " || on(o) === 'pond'" : kind === 'basket' ? " || on(o) === 'perch'" : ''})) return [p, o]; }
      }
      return null;
    })()`);
    if (!pair) {
      notes.push(`${kind}: no edge against the grass`);
      continue;
    }
    const [a, b] = first === 'thing' ? pair : [pair[1], pair[0]];
    const was = await s.view();
    const had = await s.eval('__probe.S.doubles');
    await s.click(a, { n: 2, gap: 170, second: b });
    if ((await s.eval('__probe.S.doubles')) > had) n++;
    await s.stage.rest(1500);
    const d = moved(await s.view(), was);
    if (d > 0.05) notes.push(`${kind}, ${first} first: ${d.toFixed(1)}`);
    far = Math.max(far, d);
    await shut(s);
  }
  await s.eval('__park.spy(false)');
  say('thing.mixed', far, n, notes.join(', '));
});

piece('thing.drag', async ({ open, say }) => {
  const s = await garden(open);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.eval('__park.spy(true)');
  for (const kind of ['tree', 'pond', 'basket', 'duck', 'folders']) {
    await s.stage.front(kind === 'folders' ? 0 : 20);
    let p = (await reachable(s)).get(kind);
    if (!p) {
      notes.push(`${kind}: out of reach`);
      continue;
    }
    await s.eval('void (__park.taps.length = 0)');
    await s.click(p);
    const answers = (await s.eval('__park.taps')).some((/** @type {string} */ x) => x.startsWith(kind));
    await s.stage.rest(400);
    await s.eval('void (__park.taps.length = 0)');
    // a duck has swum on since the click
    const q = (p = (await reachable(s)).get(kind) ?? p);
    const r = await s.stage.play({ hz: 60, ms: 700, hands: [{ down: 20, up: 560, path: (ms) => ({ x: q.x + 100 * reach(ms / 450), y: q.y }) }] });
    const [t, set] = [Math.abs(last(r).yaw - /** @type {Row} */ (r[0]).yaw), (await s.eval('__park.taps')).filter((/** @type {string} */ x) => x !== 'walk').length];
    if (answers) n++;
    if (t < 3 || set) bad++, notes.push(`${kind}: ${set ? 'set off' : `turned ${t.toFixed(1)} deg`}`);
  }
  await s.eval('__park.spy(false)');
  say('thing.drag', bad, n, notes.join(', '));
});

piece('hand.cursor', async ({ open, say }) => {
  const s = await garden(open);
  await s.people((t) => [.../** @type {any[]} */ (s.list), ...Array.from({ length: 4 }, (_, i) => Park.agent(`a0${i}`, t))]);
  await s.skip(25_000);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  const LOOK = `(() => {
    const c = __probe.pageCanvas(); let cur = getComputedStyle(c).cursor, title = '';
    for (let p = c; p; p = p.parentElement) title ||= p.title || p.getAttribute('aria-description') || '';
    const tips = [...document.querySelectorAll('[role="tooltip"], .tooltip')].filter((q) => q.getBoundingClientRect().height > 0 && getComputedStyle(q).visibility !== 'hidden');
    return { cur, words: title || tips.map((q) => q.innerText).join(' ') };
  })()`;
  /** @param {string} what @param {Pt} p @param {boolean} hand */
  const look = async (what, p, hand) => {
    await s.stage.mouse('mouseMoved', p);
    await s.stage.rest(150);
    // a tooltip of the browser or the page takes its time
    await new Promise((r) => setTimeout(r, 40));
    await s.stage.rest(700);
    const q = await s.eval(LOOK);
    n++;
    if ((q.cur === 'pointer') !== hand || q.words) bad++, notes.push(`${what}: ${q.words ? `"${q.words}"` : q.cur}`);
  };
  for (const yaw of [0, 140]) {
    await s.stage.front(yaw);
    // a second for each of them: a duck is looked for when it is its turn
    for (const kind of (await reachable(s)).keys()) {
      const p = (await reachable(s)).get(kind);
      if (p) await look(kind, p, true);
    }
    for (const id of ['a00', 'a02']) {
      const p = await s.eval(`__park.body('${id}')`);
      if (p) await look('somebody', p, true);
    }
    for (const [x, z] of /** @type {[number, number][]} */ ([[0.3, 4.1], [7.2, 0.7]])) await look('open lawn', await s.lawn(x, z), false);
  }
  say('hand.cursor', bad, n, notes.join(', '));
});

piece('pond.shore pond.last', async ({ open, say, map }) => {
  const s = await garden(open);
  const { POND } = await map();
  const E = JSON.stringify({ x: POND.x, z: POND.z, rx: POND.rx, rz: POND.rz });
  await s.eval('__park.spy(true, true)');
  let [bad, n, waves] = [0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const yaw of [0, 60, 180, 300]) {
    await s.stage.front(yaw);
    /** on the grass 0.25 m from the water, and on the water nearby: seen, with nothing in front now @returns {Promise<{ out: Pt, in: Pt }[]>} */
    const free = () => s.eval(`(() => {
      const P = ${E}, c = __probe.pageCanvas(), k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr, t = [], out = [];
      __park.sim().touches(t);
      const clear = (p) => document.elementFromPoint(p.x, p.y) === c && t.every((q) => { if (q.kind === 'pond') return true; const m = __park.to(q.x, q.y, q.z); return Math.hypot(m.x - p.x, m.y - p.y) > q.r * k + 6; });
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12 + 0.05, [nx, nz] = [Math.sin(a) / P.rx, Math.cos(a) / P.rz], l = Math.hypot(nx, nz);
        const [x, z] = [P.x + Math.sin(a) * P.rx, P.z + Math.cos(a) * P.rz];
        const [o, w] = [__park.to(x + (nx / l) * 0.25, 0, z + (nz / l) * 0.25), __park.to(x - (nx / l) * 0.45, 0, z - (nz / l) * 0.45)];
        const [h, g] = [__park.e().pick(o.x, o.y), __park.e().pick(w.x, w.y)];
        if (clear(o) && clear(w) && h && h.kind !== 'person' && g?.kind !== 'person') out.push({ out: o, in: w });
      }
      return out;
    })()`);
    for (let i = 0; i < 3; i++) {
      // looked for anew before every click: the ducks swim about, colleagues come to them, and I stand where I was sent
      const one = async () => {
        const at = await free();
        return at[i * Math.max(1, Math.floor(at.length / 3))];
      };
      const p = await one();
      if (!p) continue;
      await s.eval('void (__park.taps.length = 0)');
      const from = await s.me();
      await s.click(p.out);
      await s.stage.rest(700);
      const taps = await s.eval('__park.taps');
      const me = await s.me();
      n++;
      const walks = me.ways > 0 || Math.hypot(me.x - from.x, me.z - from.z) > 0.02;
      if (taps.some((/** @type {string} */ x) => x.startsWith('pond')) || !walks) bad++, notes.push(`yaw ${yaw}: ${walks ? 'a wave' : 'I stay'}`);
      const q = i % 2 === 0 ? await one() : null;
      if (q) {
        await s.eval('void (__park.taps.length = 0)');
        await s.click(q.in);
        await s.stage.rest(300);
        if ((await s.eval('__park.taps')).some((/** @type {string} */ x) => x.startsWith('pond'))) waves++;
      }
      await s.skip(6000);
    }
  }
  say('pond.shore', bad, n >= 12 ? waves : 0, `${n} clicks on the grass${notes.length ? `; ${notes.join(', ')}` : ''}`);

  // what swims on the water, and what stands before it
  let [lost, met] = [0, 0];
  /** @type {string[]} */
  const why = [];
  /** @type {Set<string>} */
  const kinds = new Set();
  await s.eval('__park.spy(true)');
  /** @param {string} name @param {Pt} p @param {number} yaw */
  const press = async (name, p, yaw) => {
    await s.eval('void (__park.taps.length = 0)');
    await s.click(p);
    const taps = await s.eval('__park.taps');
    kinds.add(name.replace(/\d+$/, ''));
    if (taps.length) met++;
    if (taps.some((/** @type {string} */ x) => x.startsWith('pond'))) lost++, why.push(`${name} at yaw ${yaw}`);
    await s.stage.rest(250);
  };
  for (const yaw of [0, 40, 80, 120, 160, 200, 240, 280, 320]) for (const pitch of [34, 16]) {
    await s.eval(`__probe.engine().setPose({ yaw: ${(yaw * Math.PI) / 180}, pitch: ${(pitch * Math.PI) / 180}, scale: 'auto', x: 0, y: null, z: 0 }, 0)`);
    await s.stage.rest(300);
    /** where one of them is seen over the water at this moment: a duck swims on, a third of its size in a third of a second @returns {Promise<Pt | null>} */
    const seenAt = (/** @type {string} */ name) => s.eval(`(() => {
      const P = ${E}, c = __probe.pageCanvas(), t = [], k = c.width / __park.box().width, scale = __park.e().orbit.view.scale / __park.e().orbit.view.dpr;
      const wet = (p) => { const g = __park.ground(p.x, p.y); return Math.hypot((g[0] - P.x) / P.rx, (g[1] - P.z) / P.rz) < 0.85; };
      __park.sim().touches(t);
      for (const q of t) {
        if (q.kind + q.index !== ${JSON.stringify(name)}) continue;
        const m = __park.to(q.x, q.y, q.z), r = __park.around(m, q.r * scale);
        // does it reach over the water at all? then the pixels tell where
        let any = false;
        for (let i = 0; i < 24 && !any; i++) any = wet({ x: m.x + Math.cos(i) * q.r * scale * (i % 5) / 5, y: m.y + Math.sin(i) * q.r * scale * (i % 5) / 5 });
        if (!any) continue;
        __park.paint();
        const a = __park.pixels(r), W = a.width;
        const b = q.kind === 'tree' ? __park.crown(q.index, () => __park.pixels(r)) : __park.without((p) => (q.kind === 'duck' ? p.kind === 'duck' : p.kind === 'lid') && Math.hypot(p.x - q.x, p.z - q.z) < 0.5, () => __park.pixels(r));
        if (!b) continue;
        const hit = [];
        for (let y = 2; y < a.height - 2; y += 2) for (let x = 2; x < W - 2; x += 2) {
          if (![[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dy]) => { const i = 4 * ((y + dy) * W + x + dx); return Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) > 6; })) continue;
          const p = { x: r.x + (x + 0.5) / k, y: r.y + (y + 0.5) / k };
          if (wet(p) && document.elementFromPoint(p.x, p.y) === c) hit.push(p);
        }
        // somebody can be pressed a little beside where they are drawn
        for (let i = 0, m = hit.length >> 1; hit.length >= 3 && i <= m; i++) for (const p of [hit[m - i], hit[m + i]]) if (p && __park.e().pick(p.x, p.y)?.kind !== 'person') return p;
      }
      return null;
    })()`);
    for (const { kind, index } of await touches(s)) {
      if (kind !== 'basket' && kind !== 'tree' && !(kind === 'duck' && yaw % 80 === 0 && pitch === 34)) continue;
      const p = await seenAt(kind + index);
      if (p) await press(kind + index, p, yaw);
    }
  }
  await s.eval('__park.spy(false)');
  say('pond.last', lost, met, `${[...kinds].join(', ')} over the water${why.length ? `; only a wave: ${why.slice(0, 4).join(', ')}` : ''}`);
});

/** what is there of a thing, for every frame */
const SEES = `(() => { const n = {}; for (const p of __park.props()) { n[p.kind] = (n[p.kind] ?? 0) + 1; if (p.kind === 'lid') (n.lids ??= []).push(p.pitch); } return n; })()`;
/** the first picture after letting go in which it is different @param {Row[]} r @param {number} up @param {(now: any, was: any) => boolean} other */
const pictures = (r, up, other) => {
  const was = r.filter((q) => q.t <= up).pop()?.w;
  const on = r.filter((q) => q.t > up && q.painted);
  const k = on.findIndex((q) => other(q.w, was));
  return k < 0 ? 60 : k + 1;
};

piece('thing.first', async ({ open, say }) => {
  let [worst, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  /** @type {[string, (now: any, was: any) => boolean, string][]} */
  const kinds = [
    ['basket', (a, b) => a.lids.some((/** @type {number} */ q, /** @type {number} */ i) => Math.abs(q - b.lids[i]) > 1e-4), 'lid'], ['tree', (a, b) => (a.leaf ?? 0) > (b.leaf ?? 0), 'leaf'],
    ['pond', (a, b) => (a.ripple ?? 0) > (b.ripple ?? 0), 'ripple'], ['duck', (a, b) => (a.ripple ?? 0) > (b.ripple ?? 0), 'ripple']
  ];
  for (const hz of [60, 144]) {
    const s = await garden(open);
    for (let i = 0; i < 2; i++) for (const [kind, other, made] of kinds) {
      await s.stage.front(i ? 180 : 0);
      const p = (await reachable(s)).get(kind);
      if (!p) {
        notes.push(`${kind}: out of reach`);
        continue;
      }
      await s.watch(SEES);
      const r = await s.stage.play({ hz, ms: 700, hands: Park.clicks(p, { at: 20, hold: 50 }) });
      await s.watch(null);
      const k = pictures(r, 70, other);
      // an answer that comes too late is an answer, and a number
      const late = k === 60 && Number.isFinite(await s.until(`((a, b) => (${other})(a, b))(${SEES}, ${JSON.stringify(r[0]?.w)})`, 4, 50));
      const px = (await s.drawn(made)).n;
      if ((k < 60 || late) && px > 0) n++;
      if (k > 1) notes.push(`${kind} at ${hz}: ${k < 60 ? k : 'never'}`);
      worst = Math.max(worst, k);
      await s.skip(12_000);
    }
  }
  say('thing.first', worst, n, notes.join(', '));
});

/** what a basket gives: one of five (V012 list 5), on its own blanket: colleagues have picnics elsewhere @param {number} k which basket */
const FOOD = (k) => `(() => { const b = __park.props('lid')[${k}]; return (p) => ['sandwich', 'apple', 'riceBall', 'cookie', 'melon'].includes(p.kind) && Math.hypot(p.x - b.x, p.z - b.z) < 1.6; })()`;
piece('basket.lid', async ({ open, say }) => {
  const s = await garden(open);
  let [late, n] = [0, 0];
  const baskets = (await touches(s)).filter((t) => t.kind === 'basket');
  for (const yaw of [0, 180]) for (const b of baskets) {
    if (n >= 6) break;
    await s.stage.front(yaw);
    const p = await s.eval(`(() => { const t = []; __park.sim().touches(t); const q = t.find((x) => x.kind === 'basket' && x.index === ${b.index}), m = __park.to(q.x, q.y, q.z); for (const [dx, dy] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [7, 3], [-7, 3]]) { const h = __park.e().pick(m.x + dx, m.y + dy); if (document.elementFromPoint(m.x + dx, m.y + dy) === __probe.pageCanvas() && h?.kind === 'touch' && h.touch.kind === 'basket' && h.touch.index === q.index) return { x: m.x + dx, y: m.y + dy }; } return null; })()`);
    if (!p) continue;
    const rest = (await s.props('lid'))[b.index].pitch;
    await s.click(p);
    const t = await s.until(`(() => { const o = __park.props(); return o.filter((p) => p.kind === 'lid')[${b.index}].pitch < ${rest} - 1 && o.some(${FOOD(b.index)}); })()`, 6, 50);
    const food = () => s.eval(`__park.drawn(${FOOD(b.index)})`);
    let seen = (await food()).n;
    // out of the basket, and still behind its edge
    if (!seen) await s.stage.play({ hz: 60, ms: 400 }), (seen = (await food()).n);
    if (seen) n++;
    late = Math.max(late, Number.isFinite(t) ? t : 6);
    await s.skip(75_000);
  }
  need(n, 'nothing to eat comes into the picture');
  say('basket.lid', late, n);
});

piece('duck.three', async ({ open, say }) => {
  let [out, n] = [0, 0];
  const s = await garden(open);
  for (let i = 0; i < 5; i++) {
    if ((await s.props('duckWalk')).length) break;
    let hits = 0;
    // they swim about, and a tree may be before them: from the first side where the hand finds the one
    const at = (/** @type {number} */ index) => s.eval(`(() => { const t = []; __park.sim().touches(t); for (const q of t.filter((x) => x.kind === 'duck' && x.index === ${index})) { const m = __park.to(q.x, q.y, q.z), h = __park.e().pick(m.x, m.y); if (h?.kind === 'touch' && h.touch.kind === 'duck' && h.touch.index === q.index) return m; } return null; })()`);
    let who = i % 2;
    for (const yaw of [0, 180, 90, 270, 45, 225]) {
      await s.stage.front(yaw);
      if (!(await at(who))) who = 1 - who;
      if (await at(who)) break;
    }
    for (let k = 0; k < 3; k++) {
      // it swims: the hand goes along
      const p = await at(who);
      if (p) hits++, await s.click(p, { hold: 50 });
      await s.stage.rest(210);
    }
    if (hits === 3) n++;
    await s.until("__park.props('duckWalk').length > 0", 15, 500);
    if ((await s.props('duckWalk')).length && (await s.drawn('duckWalk')).n) out++;
    // once around the pond and back into the water
    for (let k = 0; k < 12 && (await s.props('duckWalk')).length; k++) await s.skip(15_000);
    await s.skip(5000);
  }
  say('duck.three', out, n);
});

piece('tree.leaves tree.birds', async ({ open, say }) => {
  const s = await garden(open);
  let [lo, hi, blo, bhi, n, px] = [Infinity, 0, Infinity, 0, 0, 0];
  const trees = (await touches(s)).filter((t) => t.kind === 'tree').length;
  for (const yaw of [0, 180, 90]) {
    if (n >= 22) break;
    await s.stage.front(yaw);
    for (let i = 0; i < trees && n < 22; i++) {
      const p = await s.eval(`(() => { const t = []; __park.sim().touches(t); const k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr, q = t.find((x) => x.kind === 'tree' && x.index === ${i}), m = __park.to(q.x, q.y, q.z); for (let j = 0; j < 20; j++) { const p = { x: m.x + Math.cos(j * 2.4) * (j / 20) * q.r * k * 0.8, y: m.y + Math.sin(j * 2.4) * (j / 20) * q.r * k * 0.8 }, h = __park.e().pick(p.x, p.y); if (document.elementFromPoint(p.x, p.y) === __probe.pageCanvas() && h?.kind === 'touch' && h.touch.kind === 'tree' && h.touch.index === ${i}) return p; } return null; })()`);
      if (!p) continue;
      await s.watch("[__park.props('leaf').length, __park.props('bird').length]");
      const r = await s.stage.play({ hz: 30, ms: 1300, hands: Park.clicks(p) });
      await s.watch(null);
      const [l, b] = [Math.max(...r.map((q) => q.w[0])), Math.max(...r.map((q) => q.w[1]))];
      if (l) n++;
      if (px < 3) px += (await s.drawn('leaf')).n && (await s.drawn('bird')).n ? 1 : 0;
      [lo, hi, blo, bhi] = [Math.min(lo, l), Math.max(hi, l), Math.min(blo, b), Math.max(bhi, b)];
      await s.skip(10_000);
    }
  }
  need(n, 'no tree answers a click');
  need(px, 'neither leaves nor birds are drawn');
  say('tree.leaves', hi > 16 ? hi : lo, n, `${lo} to ${hi}, ${trees} trees`);
  say('tree.birds', bhi > 2 ? bhi : blo, n, `${blo} to ${bhi}`);
});

piece('pond.ring', async ({ open, say, map }) => {
  const s = await garden(open);
  const { POND } = await map();
  let [off, n, px] = [0, 0, 0];
  for (let i = 0; i < 48 && n < 12; i++) {
    if (i % 6 === 0) await s.stage.front([0, 100, 230][(i / 6) % 3]);
    const [a, r] = [i * 2.4, [0.3, 0.55, 0.8][i % 3] ?? 0];
    const p = await s.to(POND.x + Math.sin(a) * r * POND.rx, 0, POND.z + Math.cos(a) * r * POND.rz);
    // a duck, or a tree in front of the water, is the nearer one
    const h = await s.eval(`(() => { const h = __park.e().pick(${p.x}, ${p.y}); return h?.kind === 'touch' ? h.touch.kind : null; })()`);
    if (h !== 'pond') continue;
    // somebody free may throw stones or feed the ducks (V012 E2): only a ring that was not there before the click is the click's
    const place = (/** @type {{ x: number, z: number }} */ r) => `${r.x} ${r.z}`;
    const old = new Set((await s.props('ripple')).map(place));
    await s.click(p);
    const q = (await s.props('ripple')).find((r) => !old.has(place(r)));
    if (!q) {
      off = 60;
      continue;
    }
    n++;
    const at = await s.to(q.x, 0, q.z);
    off = Math.max(off, Math.hypot(at.x - p.x, at.y - p.y));
    await s.stage.rest(200);
    if ((await s.drawn('ripple')).n) px++;
    await s.skip(9000);
  }
  need(n && px, 'no ring on the water');
  say('pond.ring', off, n);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  // by the second release, not by `dblclick`: what the engine does with that event is what is asked here
  dblhome: `(e) => { addEventListener('mouseup', (q) => { if (q.target === __probe.pageCanvas() && q.button === 0 && q.detail >= 2 && e.pick(q.clientX, q.clientY)?.kind !== 'person') e.resetView(); }, true); }`,
  lastpress: `(e) => { addEventListener('mouseup', (q) => { if (q.target !== __probe.pageCanvas() || q.button !== 0 || q.detail < 2) return; const k = e.pick(q.clientX, q.clientY); if (!k || k.kind === 'ground') e.resetView(); }, true); }`,
  onpress: `(e) => { addEventListener('pointerdown', (q) => { const k = q.target === __probe.pageCanvas() && e.pick(q.clientX, q.clientY); if (k?.kind !== 'touch') return; const [x, z] = __park.ground(q.clientX, q.clientY); if (k.touch.kind === 'folders') e.emit('openDelivery', e.sim.topFolder); else e.sim.touch(k.touch.kind, k.touch.index, x, z); q.stopImmediatePropagation(); }, true); }`,
  unmarked: `(e) => { const c = __probe.pageCanvas(); const s = document.createElement('style'); s.textContent = 'canvas { cursor: default !important }'; document.head.append(s); c.title = 'click'; }`,
  roundpond: `(e) => { const go = e.pick.bind(e); e.pick = (x, y) => { const k = go(x, y); if (k && k.kind !== 'ground') return k; const t = []; e.sim.touches(t); const q = t.find((p) => p.kind === 'pond'); if (!q) return k; const m = __park.to(q.x, q.y, q.z); return Math.hypot(m.x - x, m.y - y) < (q.r * 1.2 * e.orbit.view.scale) / e.orbit.view.dpr ? { kind: 'touch', touch: q } : k; }; }`,
  flood: `(e) => { const go = e.pick.bind(e); e.pick = (x, y) => { const t = []; e.sim.touches(t); const q = t.find((p) => p.kind === 'pond'); const m = q && __park.to(q.x, q.y, q.z); return q && Math.hypot(m.x - x, m.y - y) < (q.r * e.orbit.view.scale) / e.orbit.view.dpr ? { kind: 'touch', touch: q } : go(x, y); }; }`
};
