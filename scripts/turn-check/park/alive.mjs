/** The park with everything going on at once: what is amber, what it costs, and what comes to rest again. */
import { readFileSync } from 'node:fs';
import { longestWait, max, owed, part, reach, tug } from '../motion.mjs';
import { pages, worst } from '../limits.mjs';
import { longestTask } from '../trace.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('./judge.mjs').Ctx} Ctx */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });

/** fifteen at work, each at a seat of their own, with a list of eight steps, four of them done @param {Park} s */
async function fifteen(s) {
  await s.many(15, { todos: Park.todos(4, 8) });
  // until everybody sits: the way from the gate takes up to 20 s
  await s.until('__park.actors().filter((a) => /^a\\d/.test(a.id)).every((a) => !a.outside && a.spot && a.spot === a.goal)', 40, 1000);
  await s.wait(1500);
}
/** rows of flags that stand in the picture, by the pixels every one of them makes: whose they are @param {Park} s @returns {Promise<string[]>} */
const flagsUp = (s) => s.eval(`(() => {
  const all = __park.props().filter((p) => p.kind === 'flag' || p.kind === 'stick');
  const rows = new Map();
  for (const p of all) {
    const a = __park.actors().filter((q) => q.kind === 'agent' && q.spot).sort((q, r) => Math.hypot(q.x - p.x, q.z - p.z) - Math.hypot(r.x - p.x, r.z - p.z))[0];
    if (a) rows.set(a.id, [...(rows.get(a.id) ?? []), p]);
  }
  // all of them at once are left out: what is missing around each row then was that row
  __park.paint();
  const was = __park.pixels();
  const now = __park.without((p) => p.kind === 'flag' || p.kind === 'stick', () => __park.pixels());
  const b = __park.box(), k = was.width / b.width;
  const up = [];
  for (const [id, row] of rows) {
    const seen = row.filter((p) => {
      const q = __park.to(p.x, 0.3, p.z);
      let c = 0;
      for (let y = Math.round((q.y - b.y) * k) - 8; y < (q.y - b.y) * k + 8; y++) for (let x = Math.round((q.x - b.x) * k) - 6; x < (q.x - b.x) * k + 6; x++) {
        const i = 4 * (y * was.width + x);
        if (Math.abs(was.data[i] - now.data[i]) + Math.abs(was.data[i + 1] - now.data[i + 1]) + Math.abs(was.data[i + 2] - now.data[i + 2]) > 24) c++;
      }
      return c >= 6;
    });
    if (seen.length >= Math.min(4, row.length)) up.push(id);
  }
  return up;
})()`);

/**
 * All at once, again and again: a plane to somebody, somebody with a folder, leaves, smoke, a duck on
 * land. Asked of the simulation itself, so that it does not hang on where a click lands.
 * @param {Park} s @param {number} ms how long
 */
function everything(s, ms) {
  const at = [];
  for (let t = 60; t < ms; t += 700) at.push({ ms: t, do: () => s.eval(`(() => { const p = __park.sim(); const w = __park.actors().filter((a) => a.kind === 'agent' && a.level === 'working' && a.spot && !a.play); const a = w[${Math.round(t / 700)} % Math.max(1, w.length)]; if (a) p.play('handover', a.id); p.touch('tree', ${Math.round(t / 700) % 5}, 0, 0); })()`) });
  return at;
}
/** what is there for as long as the scene lasts: an error, two who have something to bring, a duck that comes ashore @param {Park} s */
async function begin(s) {
  await s.change('a03', () => ({ status: 'error', activity: 'none', lastError: 'made up' }));
  await s.wait(1500);
  await s.eval("(() => { for (let i = 0; i < 3; i++) __park.sim().touch('duck', 0, 0, 0); })()");
  for (const id of ['a01', 'a06', 'a11']) await s.change(id, (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 60, edits: 2, commands: 0, summary: 'made up' } }));
  await s.until("__park.props('duckWalk').length > 0", 12);
}
const KINDS = ['plane', 'folder', 'leaf', 'smoke', 'duckWalk'];
const COUNT = `(() => { const n = {}; const out = __park.props(); for (const p of out) n[p.kind] = (n[p.kind] ?? 0) + 1; n.carried = __park.actors().filter((a) => a.play?.kind === 'deliver').length; return n; })()`;
/** how many of the five kinds are really drawn: read now from the pixels @param {Park} s */
async function inPicture(s) {
  /** @type {Record<string, number>} */
  const px = {};
  for (const kind of KINDS) px[kind] = (await s.drawn(kind)).n;
  // somebody who brings a folder has it in the hands, that is part of the person
  if (!px.folder) px.folder = await s.eval("__park.actors().filter((a) => a.play?.kind === 'deliver' && a.pose[27] > 0.5).length");
  return px;
}
/** @param {Row[]} r frames in which it turned */
const turning = (r) => r.filter((x, i) => i && x.yaw !== /** @type {Row} */ (r[i - 1]).yaw);
/** @param {Row[]} r */
const costs = (r) => r.map((x) => x.cpu + (x.gpu ?? 0));

piece('alive.median alive.p95 alive.max alive.gap', async ({ open, say, log, atEnd }) => {
  /** `kinds`, `rows`: what was in the picture, NaN as long as nobody has looked @type {{ mid: number, p95: number, max: number, gap: number, kinds: number, rows: number }[]} */
  const all = [];
  atEnd(() => {
    // the three who bring something have finished their list
    const looked = all.filter((x) => !Number.isNaN(x.kinds));
    const seen = looked.length ? Math.min(...looked.map((x) => (x.rows >= 12 ? x.kinds : 0))) : 0;
    const why = seen < 5 && looked.length ? `; drawn: ${Math.min(...looked.map((x) => x.kinds))} of five kinds, ${Math.min(...looked.map((x) => x.rows))} of 12 rows of flags` : '';
    for (const [id, k] of /** @type {const} */ ([['alive.median', 'mid'], ['alive.p95', 'p95'], ['alive.max', 'max'], ['alive.gap', 'gap']])) {
      const v = all.map((x) => x[k]);
      say(id, worst(id, v), seen, `${pages(v.length)}: ${v.map((x) => x.toFixed(1)).join(' / ')}${why}`);
    }
  });
  for (let i = 0; i < 3; i++) {
    const s = await open({ live: true, fresh: true });
    await fifteen(s);
    await begin(s);
    const from = await s.stage.empty(0.06, 0.88);
    const wide = (await s.stage.box()).w * 0.62;
    // the first drag after opening, as it comes; then 3 s of turning, and the usual cost
    const cold = await s.stage.live({ ms: 3400, at: everything(s, 3000), hands: [{ down: 250, up: 3250, path: (ms) => ({ x: from.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: from.y }) }] });
    const c = turning(cold);
    const known = (/** @type {Row[]} */ r) => r.length > 60 && r.filter((x) => x.gpu === null).length < r.length * 0.1;
    const page = { mid: NaN, p95: known(c) ? part(costs(c), 0.95) : NaN, max: known(c) ? max(costs(c)) : NaN, gap: c.length > 60 ? longestWait(cold, [{ after: owed(cold, 'px'), sure: 3200 }]) : NaN, kinds: NaN, rows: NaN };
    all.push(page);
    const p = await s.stage.empty(0.06, 0.88);
    const warm = await s.stage.live({ ms: 6200, at: everything(s, 6000), hands: [{ down: 0, up: 6100, path: (ms) => ({ x: p.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: p.y }) }] });
    const w = turning(warm.filter((x) => x.t > 3000));
    if (known(w)) page.mid = part(costs(w), 0.5);
    // what was in the picture is read now, while it still goes on
    await s.stage.freeze();
    const px = await inPicture(s);
    // a row can stand behind a tree or somebody else: looked at from three sides
    const up = new Set(await flagsUp(s));
    for (const yaw of [2.1, 4.2]) {
      await s.eval(`__probe.engine().setPose({ yaw: ${yaw} }, 0)`);
      await s.stage.rest(200);
      for (const id of await flagsUp(s)) up.add(id);
    }
    const flags = up.size;
    // a plane is in the air for a second, and leaves may fall behind a tree: a slow page may be frozen between two
    for (let k = 0; k < 8 && KINDS.some((q) => !px[q]); k++) {
      for (const { do: throwOne } of everything(s, 100)) await throwOne();
      await s.stage.play({ hz: 60, ms: 350 });
      for (const q of KINDS) if (!px[q]) px[q] = (await s.drawn(q)).n;
    }
    const n = KINDS.filter((k) => (px[k] ?? 0) > 0).length;
    [page.kinds, page.rows] = [n, flags];
    log(`  ${c.length} + ${w.length} frames; ${KINDS.map((k) => `${k} ${px[k]} px`).join(', ')}; ${flags} rows of flags`);
    if (n < 5) log('  not everything that plays is drawn');
    await s.close();
  }
});

/** ms into the drag of 3 s: when the ten are told to the page */
const NEWS = 1500;
piece('crowd.task crowd.gap', async ({ open, say, atEnd }) => {
  /** `there`: NaN as long as nobody has looked @type {{ task: number, what: string, gap: number, there: number, turned: number }[]} */
  const tries = [];
  atEnd(() => {
    const there = Math.min(...tries.map((x) => x.there).filter((x) => !Number.isNaN(x)));
    const turned = Math.min(...tries.map((x) => x.turned));
    const seen = turned >= 1 && Number.isFinite(there) ? there : 0;
    const why = `${there < 10 ? `; only ${Math.max(0, there)} of ten with their flags in the picture` : ''}; the island turned for ${turned.toFixed(1)} s after they came`;
    say('crowd.task', worst('crowd.task', tries.map((x) => x.task)), seen, `${pages(tries.length)}: ${tries.map((x) => `${x.task.toFixed(1)} ${x.what}`).join(' / ')}${why}`);
    say('crowd.gap', worst('crowd.gap', tries.map((x) => x.gap)), seen, `${pages(tries.length)}: ${tries.map((x) => x.gap.toFixed(1)).join(' / ')}${why}`);
  });
  for (let i = 0; i < 3; i++) {
    const s = await open({ live: true, fresh: true });
    await s.many(5, { todos: Park.todos(4, 8) });
    await s.wait(9000);
    const from = await s.stage.empty(0.06, 0.88);
    const w = (await s.stage.box()).w * 0.7;
    const t = await s.now();
    s.list = [...s.list, ...Array.from({ length: 10 }, (_, k) => Park.agent(`n${i}${k}`, t, { todos: Park.todos(4, 8), createdAt: t }))];
    const rows = await s.stage.live({
      ms: 3700,
      tasks: true,
      hands: [{ down: 200, up: 3200, path: (ms) => ({ x: from.x + tug(ms) + w * reach(ms / 2900), y: from.y }) }],
      at: [{ ms: NEWS, do: () => s.send() }]
    });
    const { task, what } = longestTask(s.stage.log, 200, 3190);
    // the island turned when they came, and went on turning: s of it from then on
    const moved = turning(rows);
    const turned = moved.some((x) => x.t < NEWS) ? moved.filter((x) => x.t > NEWS).reduce((n, x) => n + x.gap, 0) / 1000 : 0;
    const page = { task, what, gap: longestWait(rows, [{ after: owed(rows, 'px'), sure: 2850 }]), there: NaN, turned };
    tries.push(page);
    // … and they are really there in the end, with their flags
    await s.stage.freeze();
    await s.skip(25_000);
    await s.until(`__park.actors().filter((a) => a.id.startsWith('n${i}') && !a.outside && a.spot && a.spot === a.goal).length === 10`, 10, 1000);
    page.there = Math.min((await flagsUp(s)).length, 15) - 5;
    await s.close();
  }
});

/** points in the amber of "waits for you" (shared/legend.ts), also when light and paper have changed it a little */
const AMBER = `(() => {
  const p = __park.pixels();
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const [r, g, b] = [p.data[i], p.data[i + 1], p.data[i + 2]];
    if (r < 190 || b > r * 0.45 || g > r * 0.9 || g < r * 0.66) continue;
    n++;
  }
  return n;
})()`;
piece('amber.false', async ({ open, say }) => {
  const s = await open();
  await fifteen(s);
  await begin(s);
  let [worst, kinds] = [0, 0];
  await s.eval("(() => { __park.sim().touch('basket', 1, 0, 0); })()");
  for (let i = 0; i < 6; i++) {
    await s.eval(`(() => { const a = __park.actors().find((q) => q.kind === 'agent' && q.level === 'working' && q.spot && !q.play); if (a) __park.sim().play('handover', a.id); __park.sim().touch('tree', ${i}, 0, 0); __park.sim().touch('pond', 0, __park.props('duck')[0]?.x ?? 0, __park.props('duck')[0]?.z ?? 0); })()`);
    await s.stage.play({ hz: 30, ms: 1300 });
    kinds = Math.max(kinds, Object.keys(await s.eval(COUNT)).length);
    await s.eval('__park.paint()');
    worst = Math.max(worst, await s.eval(AMBER));
  }
  const px = await inPicture(s);
  await s.change('a08', () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } }));
  await s.wait(2500);
  await s.eval('__park.paint()');
  const amber = await s.eval(AMBER);
  say('amber.false', worst, KINDS.filter((k) => px[k]).length >= 4 ? amber : 0, `${kinds} kinds of things, drawn: ${KINDS.map((k) => `${k} ${px[k]}`).join(' ')}; ${amber} amber points with one who waits`);
});

piece('play.uploads', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await s.many(6);
  await s.wait(22_000);
  const had = new Set((await s.props()).map((p) => p.kind));
  await s.watch('[...new Set(__park.props().map((p) => p.kind))]');
  const when = [
    { ms: 100, do: () => s.eval("__park.sim().play('handover', 'a00')") },
    { ms: 700, do: () => s.eval("void (__park.sim().touch('tree', 0, 0, 0), __park.sim().touch('basket', 1, 0, 0))") },
    { ms: 1200, do: () => s.eval("(() => { const d = __park.props('duck')[0]; __park.sim().touch('pond', 0, d.x, d.z); for (let i = 0; i < 3; i++) __park.sim().touch('duck', 0, 0, 0); })()") },
    { ms: 1500, do: () => s.change('a01', () => ({ status: 'error', activity: 'none', lastError: 'made up' })) },
    { ms: 1800, do: () => s.change('a02', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } })) },
    { ms: 2100, do: () => s.change('a03', () => ({ todos: Park.todos(2, 5) })) }
  ];
  const r = await s.stage.play({ hz: 60, ms: 16_000, at: when });
  await s.watch(null);
  const fresh = new Set(r.flatMap((x) => /** @type {string[]} */ (x.w)).filter((k) => !had.has(k)));
  const made = r.filter((x) => x.heavy);
  // seen for the first time, and really drawn: the flags stand still, they are the ones read from the pixels
  const px = (await s.drawn('flag')).n;
  need(px > 0, 'the things of the simulation are not drawn');
  say('play.uploads', made.reduce((n, x) => n + Object.values(x.heavy ?? {}).reduce((p, q) => p + q, 0), 0), fresh.size, `${[...fresh].join(' ')}${made[0] ? `; first at ${made[0].t.toFixed(0)} ms ${JSON.stringify(made[0].heavy)}` : ''}`);
});

piece('play.still', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  // who is free has things of their own to do (V012): not here, only what was played may move. What those cost: free.paints
  await s.eval('__park.sim().leisure?.(false)');
  await s.people((t) => [Park.agent('d', t, { status: 'done', activity: 'none', delivery: { at: t - 60_000, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } }), Park.agent('s', t, { status: 'resting', activity: 'none', statusSince: t - 600_000 })]);
  await s.wait(20_000);
  /** @type {[string, string, number][]} */
  const plays = [
    ['tree', "p.touch('tree', 0, 0, 0)", 8], ['pond', "p.touch('pond', 0, -6, 2)", 25], ['basket', "p.touch('basket', 0, 0, 0)", 20],
    ['duck', "for (let i = 0; i < 3; i++) p.touch('duck', 0, 0, 0)", 110], ['I look', 'p.lookMe(8, 4)', 4], ['I walk and go home', 'p.walkMe(0.3, 4.1)', 90],
    ['dropped', "p.lift('d'); p.carry(0, 4); setTimeout(() => p.drop(), 1000)", 20], ['photo and back', 'p.gather(true); setTimeout(() => p.gather(false), 9000)', 28]
  ];
  let [worst, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  // the time in the park when it paints although nothing moves: words count the minutes, and whoever reads a miss
  // has to know whether one of them had just gone by
  const clock = (/** @type {number} */ ms) => new Date(ms).toTimeString().slice(0, 8);
  /** @param {string} name @param {() => Promise<unknown>} act @param {number} sec */
  const one = async (name, act, sec) => {
    await act();
    // somebody has to look: the product itself wakes for a click, here the engine is asked for one picture
    await s.eval('__park.paint()');
    const r = await s.stage.play({ hz: 60, ms: 1500 });
    if (r.filter((x) => x.painted).length > 10) n++;
    await s.wait(sec * 1000);
    // a colleague on a stroll is no play: when it is over (a park that never says so is not waited for long)
    let k = 0;
    let when = '';
    for (let i = 0; i < 3; i++) {
      await s.until('!__park.sim().moving', 60, 1000);
      // the words count the minutes: not across one
      const left = 60_000 - ((await s.now()) % 60_000);
      if (left < 6500) await s.wait(left + 500);
      // the picture in which everything has come to rest
      await s.stage.rest(600);
      const from = await s.now();
      const still = (await s.stage.play({ hz: 60, ms: 5000 })).filter((x) => x.painted);
      k = still.length;
      if (k) when = `${k}, ${clock(from + /** @type {Row} */ (still[0]).t)} to ${clock(from + /** @type {Row} */ (still[k - 1]).t)}`;
      if (!k || !(await s.eval("__park.actors().some((a) => a.play?.kind === 'stroll')"))) break;
    }
    if (k) notes.push(`${name}: ${when}`);
    worst = Math.max(worst, k);
  };
  for (const [name, act, sec] of plays) await one(name, () => s.eval(`(() => { const p = __park.sim(); ${act}; __park.e().select(null); })()`), sec);
  await one('delivered', () => s.change('d', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } })), 25);
  say('play.still', worst, n, notes.join(', ') || `${n} plays`);
});

/** a picture that costs far too much: buffers of its own for every thing, forty times over */
const TREACLE = `(e) => {
  const get = e.sim.props;
  e.sim.props = function (out) {
    get.call(this, out);
    const gl = __probe.main()?.gl;
    if (!gl || !out.length) return;
    const from = __probe.realNow();
    for (let i = 0; i < 40 * out.length && __probe.realNow() - from < 24; i++) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(20000).map((_, k) => Math.sin(k)), gl.STATIC_DRAW);
      gl.deleteBuffer(b);
    }
  };
}`;
/** @type {Record<string, string>} */
export const SPOILS = {
  treacle: TREACLE,
  // on the browser's own clock only: when the rig stops the time to look at the picture, it is painted as ever
  stumble: `(e) => { const [go, draw] = [e.advance.bind(e), e.paint.bind(e)]; const still = () => { const t = __probe.now; return t % 1000 < 100 && Math.abs(__probe.realNow() - t) < 1; }; e.advance = (...a) => { if (!still()) go(...a); }; e.paint = (...a) => { if (!still()) draw(...a); }; }`,
  freeze: `() => { const hold = () => { const t = __probe.realNow(); if (Math.abs(t - __probe.now) < 1) while (__probe.realNow() - t < 42); __probe.real.set(hold, 450 + Math.random() * 300); }; hold(); }`,
  // burn.js: asked how long its work takes before anything is measured, and never while the rig stops the time
  card: `() => { ${readFileSync(new URL('../burn.js', import.meta.url), 'utf8')}; __burn.ready(60); const busy = () => { if (Math.abs(__probe.realNow() - __probe.now) < 1) __burn.now(); __probe.real.set(busy, 450 + Math.random() * 300); }; busy(); }`,
  pileup: `(e) => { const go = e.setAgents.bind(e); let n = 0; e.setAgents = (l) => { go(l); if (n && l.length - n > 5) { const from = __probe.realNow(); while (__probe.realNow() - from < 45); } n = l.length; }; }`,
  sunset: `(e) => { const go = e.tags.draw.bind(e.tags); e.tags.draw = () => { go(); const f = window.__park?.props('folder')[0]; if (!f) return; const p = __park.to(f.x, f.y, f.z), b = __park.box(), g = __probe.pageCanvas().getContext('2d'); g.fillStyle = '#ffc531'; g.fillRect(p.x - b.x - 6, p.y - b.y - 4, 12, 8); }; }`
};
