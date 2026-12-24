/** The small island on the desktop with its handle, and the other places that show the park: the second screen, the queue. */
import { browser, serve } from '../lib.mjs';
import { reach } from '../motion.mjs';
import { before } from './before.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const last = (/** @type {Row[]} */ r) => /** @type {Row} */ (r[r.length - 1]);

/**
 * What the page tells of the handle: where it is, how strong, and whether the pointer finds it.
 * It is known by its mark `widget-turn`, nothing else of it is.
 */
const HANDLE = `(() => {
  const h = document.querySelector('[data-testid="widget-turn"]');
  if (!h) return null;
  const r = h.getBoundingClientRect();
  let o = 1;
  for (let p = h; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity);
  const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
  const at = document.elementFromPoint(x, y);
  const there = getComputedStyle(h).visibility !== 'hidden' && getComputedStyle(h).display !== 'none' && r.width > 0;
  return { x, y, w: r.width, h: r.height, strong: there ? o : 0, hit: !!at && h.contains(at) };
})()`;
/** the window moves the page asked for, from now on */
const SPY = `(() => { const o = window.office; window.__moves = 0; if (o.__spied) return; o.__spied = true; for (const n of ['dragWidget', 'startWidgetDrag', 'moveWidget']) if (typeof o[n] === 'function') { const f = o[n].bind(o); o[n] = (...a) => (window.__moves++, f(...a)); } })()`;
const moves = (/** @type {Park} */ s) => /** @type {Promise<number>} */ (s.eval('window.__moves'));

/** the small island, the pointer beside it; its middle and the points one may press @param {(o?: import('./park.mjs').Open) => Promise<Park>} open @param {boolean} live */
async function island(open, live) {
  const s = await open({ page: 'widget', live, fresh: true });
  await s.eval(SPY);
  /** @type {{ lawn: Pt, middle: Pt, corner: Pt, table: Pt | null, tree: Pt | null, rim: Pt | null, box: { x: number, y: number, w: number, h: number } }} */
  const p = await s.eval(`(() => {
    const m = __park.sim().map, b = __park.box(), c = __probe.pageCanvas();
    const free = (x, y) => { const k = __park.e().pick(x, y); return k && k.kind === 'ground' && document.elementFromPoint(x, y) === c; };
    let lawn = null;
    for (let r = 0.2; r < 12 && !lawn; r += 0.2) for (let i = 0; i < 16 && !lawn; i++) { const q = __park.to(Math.cos(i * 0.3927) * r, 0, Math.sin(i * 0.3927) * r); if (free(q.x, q.y) && free(q.x + 6, q.y) && free(q.x - 6, q.y)) lawn = q; }
    // nobody sits in front of these: a press on somebody is a click on them
    const clear = (q) => { const k = __park.e().hit ? __park.e().hit({ clientX: q.x, clientY: q.y }) : null; return !k && !!__park.e().pick(q.x, q.y) && document.elementFromPoint(q.x, q.y) === c; };
    const around = (x, y, z, r) => { for (let d = 0; d <= r; d += 0.1) for (let i = 0; i < 8; i++) { const q = __park.to(x + Math.cos(i * 0.785) * d, y, z + Math.sin(i * 0.785) * d); if (clear(q) && clear({ x: q.x + 2, y: q.y }) && clear({ x: q.x - 2, y: q.y })) return q; } return null; };
    let table = null;
    for (const d of m.desks) table ??= around(d.x + Math.sin(d.yaw) * 0.5, 0.7, d.z + Math.cos(d.yaw) * 0.5, 0.4);
    let tree = null;
    for (const t of m.trees ?? []) tree ??= around(t.x, 2.2 * t.s, t.z, 0.4);
    // the ground nearest to the rim, in front: what is beside the island belongs to the desktop
    let rim = null;
    for (let y = b.bottom; y > b.y + b.height / 2 && !rim; y -= 1) if (free(b.x + b.width / 2, y - 5) && __park.e().pick(b.x + b.width / 2, y)) rim = { x: b.x + b.width / 2, y: y - 3 };
    return { rim, lawn, middle: __park.to(0, 0, 0), corner: { x: b.x + 6, y: b.y + 6 }, table, tree, box: { x: b.x, y: b.y, w: b.width, h: b.height } };
  })()`);
  need(p.lawn, 'no lawn on the small island');
  await s.stage.mouse('mouseMoved', p.corner);
  return { s, ...p };
}

piece('handle.shown handle.hidden', async ({ open, say }) => {
  // styles that glide do so on the browser's own clock
  const { s, lawn, corner } = await island(open, true);
  let [shown, left, n, times] = [0, 0, 0, 0];
  await s.watch(HANDLE);
  for (let i = 0; i < 3; i++) {
    const r = await s.stage.live({ ms: 1500, unread: true, at: [{ ms: 100, do: () => s.stage.mouse('mouseMoved', lawn) }] });
    const first = r.find((x) => x.w && x.w.strong >= 0.5 && x.w.hit);
    if (first) n++;
    shown = Math.max(shown, first ? (first.t - 100) / 1000 : 1.4);
    times++;
    await s.stage.mouse('mouseMoved', corner);
    const out = await s.stage.live({ ms: 1200, unread: true });
    if (out.some((x) => x.t > 600 && x.w && (x.w.strong > 0.02 || x.w.hit))) left++;
  }
  await s.watch(null);
  need((await s.eval(HANDLE)) !== null || n, 'no handle under the small island');
  say('handle.shown', Math.max(0, shown), times, `${n} of 3 times`);
  say('handle.hidden', left, n);
});

/** the pointer goes onto the island, and from there down to the handle @param {Park} s @param {Pt} lawn */
async function reachHandle(s, lawn) {
  await s.stage.mouse('mouseMoved', lawn);
  await new Promise((r) => setTimeout(r, 450));
  await s.stage.rest(300);
  /** @type {{ x: number, y: number, w: number, strong: number, hit: boolean } | null} */
  const h = await s.eval(HANDLE);
  need(h, 'no handle under the small island');
  await s.stage.mouse('mouseMoved', h);
  await s.stage.rest(100);
  return h;
}

piece('handle.turn handle.window handle.rest handle.home', async ({ open, say }) => {
  const { s, lawn, corner, table, tree, rim } = await island(open, false);
  const home = async () => {
    await s.eval("__probe.engine().setPose({ yaw: 0, scale: 'auto', x: 0, y: null, z: 0 }, 0)");
    await s.stage.rest(300);
  };
  // the handle, pulled to either side and past its own edge
  const turned = [];
  let towed = 0;
  for (const way of [1, -1]) {
    await home();
    const h = await reachHandle(s, lawn);
    await s.eval('void (window.__moves = 0)');
    const r = await s.stage.play({ hz: 60, ms: 1500, hands: [{ down: 20, up: 620, path: (ms) => ({ x: h.x + way * 100 * reach(ms / 450), y: h.y + 3 }) }] });
    turned.push(Math.abs(last(r).yaw - /** @type {Row} */ (r[0]).yaw));
    towed += await moves(s);
  }
  say('handle.turn', Math.min(...turned), turned.length, turned.map((x) => x.toFixed(0)).join(' and '));
  await home();
  await s.stage.mouse('mouseMoved', lawn);
  await s.eval('void (window.__moves = 0)');
  for (let i = 0; i < 6; i++) {
    await s.stage.mouse('mouseWheel', lawn, { deltaX: 0, deltaY: 100 });
    await s.stage.rest(60);
  }
  towed += await moves(s);

  // everything else of the island moves the window
  let [bad, n, asked] = [0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const [what, p] of /** @type {[string, Pt | null][]} */ ([['lawn', lawn], ['table', table], ['tree', tree], ['rim', rim]])) {
    if (!p) continue;
    await s.stage.mouse('mouseMoved', corner);
    await home();
    // a hand comes to the place first, and presses then
    await s.stage.mouse('mouseMoved', p);
    await s.stage.rest(200);
    await s.eval('void (window.__moves = 0)');
    const r = await s.stage.play({ hz: 60, ms: 900, hands: [{ down: 100, up: 500, path: (ms) => ({ x: p.x + 60 * reach(ms / 350), y: p.y }) }] });
    const [m, t] = [await moves(s), Math.abs(last(r).yaw - /** @type {Row} */ (r[0]).yaw)];
    n++;
    if (what === 'lawn') asked += m;
    if (!m || t > 0.05) bad++, notes.push(`${what}: ${m ? `turned ${t.toFixed(1)} deg` : 'the window stays'}`);
  }
  say('handle.window', towed, asked, `${towed} moves under the handle and the wheel`);
  say('handle.rest', bad, n, notes.join(', '));

  // two quick clicks on the handle
  let [off, m] = [0, 0];
  for (const yaw of [2, -1]) {
    await home();
    await s.eval(`__probe.engine().setPose({ yaw: ${yaw} }, 0)`);
    await s.stage.rest(300);
    const h = await reachHandle(s, lawn);
    await s.eval('void (window.__moves = 0)');
    await s.click(h, { n: 2, gap: 160 });
    await s.stage.rest(3000);
    const { yaw: y } = await s.stage.pose();
    off = Math.max(off, Math.abs(((((y + 180) % 360) + 360) % 360) - 180) + 100 * (await moves(s)));
    m++;
  }
  say('handle.home', off, m);
});

/** what is laid over the island: cards and lists, by the names the page gives them */
const OVER = `[...document.querySelectorAll('[data-testid="widget-quick"], [data-testid="widget-pill-list"], [data-testid="widget-hover"], [data-testid="widget-away"]')].filter((e) => e.getBoundingClientRect().height > 0 && getComputedStyle(e).visibility !== 'hidden').map((e) => e.dataset.testid)`;
piece('widget.close', async ({ open, say }) => {
  const { s, lawn } = await island(open, false);
  // more people than the island has places for: the others are a list behind a small sign
  await s.many(14);
  await s.wait(3000);
  let [left, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 250));
    await s.stage.rest(400);
  };
  // the card of somebody
  const who = await s.eval(`(() => { const a = __park.actors().find((q) => q.kind === 'agent'); const r = a && __park.e().agentScreenRect(a.id), b = __park.box(); return r && { x: b.x + r.x + r.width / 2, y: b.y + r.y + r.height * 0.4 }; })()`);
  need(who, 'nobody on the small island');
  const pill = `(() => { const p = document.querySelector('[data-testid="widget-folded"]'); const r = p?.getBoundingClientRect(); return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`;
  for (const [what, at] of /** @type {[string, Pt | null][]} */ ([['card', who], ['list', await s.eval(pill)]])) {
    if (!at) {
      notes.push(`nothing opens the ${what}`);
      continue;
    }
    await s.click(at);
    await settle();
    const open_ = await s.eval(OVER);
    if (!open_.length) {
      notes.push(`no ${what} after a click`);
      continue;
    }
    n++;
    const p = (await s.eval(`document.elementFromPoint(${lawn.x}, ${lawn.y}) === __probe.pageCanvas()`)) ? lawn : await s.stage.empty(0.2, 0.8);
    await s.click(p);
    await settle();
    // whatever only hangs on the pointer comes and goes with it
    const still = (await s.eval(OVER)).filter((/** @type {string} */ x) => open_.includes(x) && x !== 'widget-hover');
    if (still.length) left++, notes.push(`the ${what} stays: ${still.join(' ')}`);
  }
  say('widget.close', left, n, notes.join(', '));
});

piece('widget.only', async ({ open, say }) => {
  const { s } = await island(open, false);
  await s.people((t) => [Park.agent('a', t, { todos: Park.todos(2, 5) }), Park.agent('b', t, { status: 'error', activity: 'none', lastError: 'made up' }), Park.agent('c', t, { status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true } })]);
  await s.wait(1500);
  await s.moments([{ agentId: 'a', startAt: await s.now(), endAt: await s.now() }]);
  await s.change('a', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } }));
  let [other, smoke, drawn] = [0, 0, 0];
  for (let i = 0; i < 10; i++) {
    await s.stage.play({ hz: 15, ms: 1200 });
    /** @type {{ kind: string }[]} */
    const all = await s.props();
    smoke += all.filter((p) => p.kind === 'smoke').length;
    other += all.filter((p) => p.kind !== 'smoke').length;
    other += await s.eval('(() => { const t = []; __park.sim().touches(t); return t.length + __park.actors().filter((a) => a.play).length; })()');
    drawn += (await s.drawn('smoke')).n;
  }
  need(drawn > 0, 'the smoke is not drawn on the small island');
  say('widget.only', other, smoke, `${drawn} px of smoke`);
});

piece('widget.walk', async ({ open, say }) => {
  const { s } = await island(open, false);
  // nobody walks on the small island: they change what they do, and words come and go
  const r = [];
  const states = [{ activity: 'thinking' }, { activity: 'reading' }, { status: 'done', activity: 'none' }, { activity: 'writing' }, { activity: 'running', currentTool: { id: 't', name: 'Bash', summary: 'made up', startedAt: 0 } }];
  // everybody goes through all of these, one after the other
  await s.many(5);
  await s.wait(2000);
  await s.watch('__park.sim().moving');
  r.push(...(await s.stage.play({
    hz: 60, ms: 16_000,
    at: Array.from({ length: 32 }, (_, i) => ({ ms: 100 + i * 480, do: () => s.change(`a0${i % 5}`, () => ({ ...states[(i + Math.floor(i / 5)) % states.length], liveText: { text: `words ${i}`, at: 0, kind: 'text' } })) }))
  })));
  await s.watch(null);
  // the most of any second in which somebody moves
  let [most, n] = [0, 0];
  const on = r.filter((x) => x.w);
  for (const x of on) most = Math.max(most, r.filter((y) => y.painted && y.t > x.t - 1000 && y.t <= x.t).length);
  n = on.filter((x) => x.painted).length;
  say('widget.walk', most, n, `${r.filter((x) => x.painted).length} pictures in 16 s, somebody moved in ${on.length} of ${r.length} frames`);
});

piece('widget.hand', async ({ open, say }) => {
  const { s, lawn } = await island(open, false);
  await s.many(5);
  await s.wait(1500);
  let [least, sec] = [100, 0];
  /** @type {string[]} */
  const notes = [];
  for (const how of ['wheel', 'handle']) {
    const h = how === 'handle' ? await reachHandle(s, lawn) : lawn;
    await s.stage.mouse('mouseMoved', h);
    const news = Array.from({ length: 5 }, (_, i) => ({ ms: 50 + i * 300, do: () => s.change(`a0${i}`, () => ({ activity: i % 2 ? 'thinking' : 'reading' })) }));
    const wheel = Array.from({ length: 11 }, (_, i) => ({ ms: 20 + i * 130, do: () => s.stage.mouse('mouseWheel', lawn, { deltaX: 0, deltaY: 60 }) }));
    const r = await s.stage.play({ hz: 60, ms: 1500, at: how === 'wheel' ? [...news, ...wheel] : news, hands: how === 'handle' ? [{ down: 20, up: 1480, path: (ms) => ({ x: h.x + 60 * Math.sin(ms / 230), y: h.y }) }] : [] });
    const on = r.filter((x, i) => i > 3 && x.yaw !== /** @type {Row} */ (r[i - 1]).yaw);
    const all = r.filter((x) => x.t > 100);
    // the wheel turns on while it is asked to: the frames without a turn at the end are no part of it
    const span = on.length ? all.filter((x) => x.t <= last(on).t) : [];
    const p = span.length ? (100 * span.filter((x) => x.painted).length) / span.length : 0;
    least = Math.min(least, p);
    sec += span.length / 60;
    notes.push(`${how}: ${p.toFixed(0)}% of ${span.length} frames`);
  }
  say('widget.hand', least, sec, notes.join(', '));
});

// ---------------------------------------------------------------- the second screen, the queue

/** the kinds of the park that are really drawn on this page, each at least once @param {Park} s */
async function everyKind(s) {
  await s.people((t) => [
    ...Array.from({ length: 5 }, (_, i) => Park.agent(`a0${i}`, t, { todos: Park.todos(2, 5) })),
    // somebody free for a while: strolls come by themselves
    ...Array.from({ length: 5 }, (_, i) => Park.agent(`f0${i}`, t, { status: 'idle', activity: 'none', statusSince: t - 600_000 }))
  ]);
  await s.until("__park.actors().filter((a) => a.id.startsWith('a0')).every((a) => !a.outside && a.spot && a.spot === a.goal)", 40, 1000);
  await s.change('a01', () => ({ status: 'error', activity: 'none', lastError: 'made up' }));
  await s.change('a02', () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true } }));
  await s.change('a03', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } }));
  /** @type {Record<string, number>} */
  const px = { plane: 0, flag: 0, folder: 0, smoke: 0, sheet: 0, stroll: 0 };
  for (let i = 0; i < 160 && Object.values(px).some((n) => !n); i++) {
    // a plane is in the air for about a second
    if (!px.plane && i % 8 === 0) {
      const t = await s.now();
      await s.moments([{ agentId: i % 16 ? 'a04' : 'a00', startAt: t, endAt: t }]);
    }
    await s.stage.play({ hz: 20, ms: i < 20 ? 300 : 2000 });
    for (const k of ['plane', 'flag', 'folder', 'smoke']) if (!px[k]) px[k] = (await s.drawn(k)).n;
    if (!px.sheet) px.sheet = await s.eval("(() => { const a = __park.sim().actors.get('a02'); return a && a.pose[25] > 0.5 ? __park.person('a02').n : 0; })()");
    if (!px.stroll) px.stroll = await s.eval("(() => { const a = __park.actors().find((q) => q.play?.kind === 'stroll' && q.v > 0); return a ? __park.person(a.id).n : 0; })()");
  }
  return px;
}
piece('second.all', async ({ open, say }) => {
  const main = await everyKind(await open({ fresh: true }));
  const board = await everyKind(await open({ page: 'board', fresh: true }));
  const there = Object.keys(main).filter((k) => main[k]);
  const lost = there.filter((k) => !board[k]);
  say('second.all', lost.length, there.length, `${lost.length ? `not on the second screen: ${lost.join(' ')}` : there.join(' ')}${there.length < 6 ? `; not in the main window: ${Object.keys(main).filter((k) => !main[k]).join(' ')}` : ''}; the photo is told to it in no way a page can see: not read`);
});

piece('second.pointer', async ({ open, say }) => {
  const state = `(() => { const v = __park.view(), m = __park.me(), t = __park.props(); return JSON.stringify([v.yaw.toFixed(2), v.pitch.toFixed(2), v.scale.toFixed(3), __park.e().selected, m && !!m.way.length, m && !!__park.sim().plays?.look, t.filter((p) => ['leaf', 'ripple', 'bird'].includes(p.kind)).length > 0, __probe.pageCanvas().style.cursor]); })()`;
  /** the same place for both, found in the main window @type {(Pt & { gx: number, gz: number }) | undefined} */
  let lawn;
  /** @param {Park} s */
  const run = async (s) => {
    await s.many(4);
    await s.wait(20_000);
    let n = 0;
    /** @type {string[]} */
    const what = [];
    const b = await s.stage.box();
    const mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    lawn ??= await s.lawn(3.6, 0.9);
    const p = await s.to(lawn.gx, 0, lawn.gz);
    const who = await s.eval("(() => { const r = __park.e().agentScreenRect('a01'), b = __park.box(); return { x: b.x + r.x + r.width / 2, y: b.y + r.y + r.height * 0.35 }; })()");
    /** @type {[string, () => Promise<unknown>][]} */
    const acts = [
      ['a drag', () => s.stage.play({ hz: 60, ms: 500, hands: [{ down: 20, up: 420, path: (ms) => ({ x: p.x + ms * 0.5, y: p.y }) }] })],
      ['a click on somebody', () => s.click(who)],
      ['a click on the lawn', async () => (await s.eval('__park.e().select(null)'), await s.click(p), await s.stage.rest(400))],
      ['a double click', () => s.click(who, { n: 2 })],
      ['the wheel', () => s.stage.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }).then(() => s.stage.rest(300))]
    ];
    for (const [name, act] of acts) {
      const was = await s.eval(state);
      await act();
      if ((await s.eval(state)) !== was) n++, what.push(name);
    }
    return { n, what };
  };
  const main = await run(await open({ fresh: true }));
  const board = await run(await open({ page: 'board', fresh: true }));
  say('second.pointer', board.n, main.n, board.what.join(', ') || `in the main window: ${main.what.join(', ')}`);
});

/** three people who all want something stand in the line and do not walk about: `edge` px around whatever is ever drawn of them */
const LINE = (/** @type {(i: number) => import('./park.mjs').Snap} */ patch) => () => Array.from({ length: 3 }, (_, i) => Park.agent(`a0${i}`, 1e12, patch(i)));
/** what the queue shows of the park: the same people in it as v0.1.0 drew it, and now. Whatever is new there is too much. */
piece('queue.none', async ({ open, say }) => {
  /** @type {[string, (i: number) => import('./park.mjs').Snap][]} */
  const states = [
    ['a list and a task', () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true }, todos: Park.todos(4, 8) })],
    ['an error', () => ({ status: 'error', activity: 'none', lastError: 'made up' })],
    ['something finished', () => ({ status: 'done', activity: 'none', delivery: { at: 1e12, durationSec: 9, edits: 1, commands: 0, summary: 'made up' } })]
  ];
  /** @param {Park} s every pixel that is ever drawn in four seconds, for each of the states @returns {Promise<string[]>} */
  const drawn = async (s) => {
    const out = [];
    for (const [, patch] of states) {
      await s.people(LINE(patch));
      await s.wait(9000);
      await s.eval('void (window.__ever = null)');
      for (let i = 0; i < 40; i++) {
        if (i === 5) await s.moments([0, 1, 2].map((k) => ({ agentId: `a0${k}`, startAt: 1e12, endAt: 1e12 })));
        await s.stage.play({ hz: 30, ms: 100 });
        await s.eval('(() => { const p = __park.pixels(); const m = (window.__ever ??= { w: p.width, h: p.height, on: new Uint8Array(p.width * p.height) }); for (let i = 0; i < m.on.length; i++) if (p.data[4 * i + 3] > 10) m.on[i] = 1; })()');
      }
      out.push(await s.eval('(() => { const m = window.__ever; let t = ""; for (let i = 0; i < m.on.length; i++) t += m.on[i]; return m.w + " " + m.h + " " + t; })()'));
    }
    return /** @type {string[]} */ (out);
  };
  /** the status bar: what it is made of @param {import('@playwright/test').Browser} b @param {string} url */
  const bar = async (b, url) => {
    const page = await b.newPage({ viewport: { width: 700, height: 400 } });
    try {
      await page.goto(`${url}/widget.html?e2e=1&mock=w5&form=pill&locale=zh-CN`);
      await page.waitForSelector('[data-testid="widget-pill"]', { timeout: 20_000 });
      return /** @type {string} */ (await page.evaluate(`[...document.querySelectorAll('[data-testid="widget-pill"], [data-testid="widget-pill"] *')].map((e) => e.tagName).join(' ')`));
    } finally {
      await page.close();
    }
  };
  const at = await serve(await before());
  const b = await browser();
  let [was, now] = [/** @type {string[]} */ ([]), /** @type {string[]} */ ([])];
  let [barWas, barNow] = ['', ''];
  try {
    const o = /** @type {const} */ ({ page: 'widget', form: 'queue', fresh: true });
    const old = await Park.start(b, at.url, o, null);
    was = await drawn(old);
    await old.close();
    barWas = await bar(b, at.url);
    const s = await open(o);
    now = await drawn(s);
    barNow = await bar(b, new URL(s.stage.page.url()).origin);
  } finally {
    await b.close();
    at.close();
  }
  /** px drawn now more than 3 px away from anything drawn then @param {string} x @param {string} y */
  const more = (x, y) => {
    const [p, q] = [x.split(' '), y.split(' ')];
    const [w, h, a, c] = [Number(q[0]), Number(q[1]), p[2] ?? '', q[2] ?? ''];
    need(p[0] === q[0] && p[1] === q[1], 'the queue has another size than in v0.1.0');
    let n = 0;
    for (let i = 0; i < c.length; i++) {
      if (c[i] !== '1') continue;
      const [X, Y] = [i % w, Math.floor(i / w)];
      let near = false;
      for (let v = Math.max(0, Y - 3); v <= Math.min(h - 1, Y + 3) && !near; v++) if (a.slice(v * w + Math.max(0, X - 3), v * w + Math.min(w, X + 4)).includes('1')) near = true;
      if (!near) n++;
    }
    return n;
  };
  const px = states.map((_, i) => more(was[i] ?? '', now[i] ?? ''));
  const bad = px.filter((n) => n > 4).length + (barWas === barNow ? 0 : 1);
  say('queue.none', bad, (now.every((t) => (t.match(/1/g) ?? []).length > 500)) ? 3 : 0, `${states.map(([t], i) => `${t}: ${px[i]} px`).join(', ')}; the status bar is ${barWas === barNow ? 'made of the same' : 'made of something else'}`);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  // a strip that is always there, moves the window, and an island that turns under every drag
  stuck: `(e) => {
    const c = __probe.pageCanvas(), h = document.createElement('div');
    document.querySelector('[data-testid="widget-turn"]')?.setAttribute('data-testid', 'gone');
    new MutationObserver(() => { for (const x of document.querySelectorAll('[data-testid="widget-turn"]')) if (x !== h) x.setAttribute('data-testid', 'gone'); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid'] });
    h.dataset.testid = 'widget-turn';
    h.style.cssText = 'position:fixed;left:50%;bottom:4px;width:46px;height:16px;background:#999;z-index:99999';
    document.body.append(h);
    h.addEventListener('pointermove', (q) => q.buttons && window.office.dragWidget(0, 0));
    h.addEventListener('dblclick', () => window.office.dragWidget(0, 0));
    let x = null;
    addEventListener('pointerdown', (q) => { if (q.target === c) { x = q.clientX; q.stopImmediatePropagation(); } }, true);
    addEventListener('pointermove', (q) => { if (x !== null) { e.setPose({ yaw: e.getYaw() + (q.clientX - x) / 100 }, 0); x = q.clientX; q.stopImmediatePropagation(); } }, true);
    addEventListener('pointerup', () => { x = null; }, true);
  }`,
  latecomer: `() => { const s = document.createElement('style'); s.textContent = '@keyframes late { from { opacity: 0 } 90% { opacity: 0.1 } to { opacity: 1 } } [data-testid="widget-turn"].is-shown, [data-testid="widget-turn"][data-hit] { animation: late 1s linear }'; document.head.append(s); }`,
  towed: `(e) => { let y = e.getYaw(); const go = e.orbit.step.bind(e.orbit); e.orbit.step = (dt) => { go(dt); if (Math.abs(e.getYaw() - y) > 0.001 && document.hasFocus) window.office.dragWidget(0, 0); y = e.getYaw(); }; }`,
  mute: `(e) => { const go = e.emit; e.emit = function (n, v) { if (n !== 'select' || v !== null) return go.apply(this, arguments); }; }`,
  lavish: `(e) => { const go = e.sim.step.bind(e.sim); const again = () => { if (e.sim.moving) e.flow(); requestAnimationFrame(again); }; requestAnimationFrame(again); }`,
  thrifty: `(e) => { let [at, n] = [0, 0]; const paint = e.paint; e.paint = function (rest) { if (!rest && e.sim.moving && performance.now() - at < 32) return; at = performance.now(); return paint.call(this, rest); }; }`,
  partial: `(e) => { if (!window.__aoBoardEngine) return; e.sim.props = () => undefined; }`,
  touchable: `(e) => { if (!window.__aoBoardEngine) return; let x = null; const at = (q) => e.pick(q.clientX, q.clientY); addEventListener('pointerdown', (q) => { x = q.clientX; const k = at(q); e.select(k?.kind === 'person' ? k.id : null); }, true); addEventListener('pointermove', (q) => { if (x !== null) e.setPose({ yaw: e.getPose().yaw + (q.clientX - x) / 200 }, 0), (x = q.clientX); }, true); addEventListener('pointerup', () => { x = null; }, true); addEventListener('wheel', () => e.setPose({ yaw: e.getPose().yaw + 0.2 }, 0), true); }`,
  spill: `(e) => { let list = []; const set = e.setAgents.bind(e); e.setAgents = (l) => { list = l; set(l); }; let k = 0; const go = () => { const c = __probe.pageCanvas()?.getContext('2d'); if (c && list.some((a) => a.todos?.length)) { c.fillStyle = '#a9d3b3'; c.fillRect(10, 10, 12, 18); } if (c && list.some((a) => a.status === 'error')) { c.fillStyle = '#aeabaa'; c.fillRect(30, 40 - (k++ % 20), 10, 10); } requestAnimationFrame(go); }; requestAnimationFrame(go); }`
};
