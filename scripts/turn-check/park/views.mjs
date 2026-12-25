/** The camera around people, the heads at the edge of the picture, the button for the way home; and the system asking for less motion. */
import { sleep } from '../lib.mjs';
import { max, reach } from '../motion.mjs';
import { need, Park } from './park.mjs';
import { SEATED } from './steps.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const last = (/** @type {Row[]} */ r) => /** @type {Row} */ (r[r.length - 1]);
const gap = (/** @type {Pt} */ a, /** @type {Pt} */ b) => Math.hypot(a.x - b.x, a.y - b.y);
/** the shorter way between two directions, degrees @param {number} a @param {number} b */
const apart = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

piece('pan.shift', async ({ open, say }) => {
  const s = await open({ fresh: true });
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const [what, hand] of /** @type {const} */ ([['right button', { button: 'right' }], ['Shift', { modifiers: 8 }]])) for (const dir of [1, -1]) {
    // from close by: while all of the island is in the window it stays where it is
    await s.eval("__probe.engine().setPose({ yaw: 0.3, scale: 5, x: 0, y: 0.6, z: 0 }, 0)");
    await s.stage.rest(600);
    const p = await s.stage.empty(0.5, 0.6);
    const O = '(() => { const p = __park.to(0, 0, 0); return p; })()';
    const [v, o] = [await s.view(), await s.eval(O)];
    await s.stage.play({ hz: 60, ms: 700, hands: [{ ...hand, down: 20, up: 650, path: (ms) => ({ x: p.x + dir * 200 * reach(ms / 500), y: p.y }) }] });
    await s.stage.rest(900);
    const [w, q] = [await s.view(), await s.eval(O)];
    const aside = Math.abs(q.x - o.x);
    n++;
    const d = Math.max(apart(w.yaw, v.yaw), Math.abs(w.pitch - v.pitch)) + (aside < 100 ? 100 : 0);
    if (d > 0.05) notes.push(`${what}: turned ${apart(w.yaw, v.yaw).toFixed(1)}, aside ${aside.toFixed(0)} px`);
    bad = Math.max(bad, d);
  }
  say('pan.shift', bad, n, notes.join(', ') || 'right button and Shift, both ways');
});

/** the ground under somebody, on the screen and in the park @param {string} id */
const FOOT = (id) => `(() => { const a = __park.sim().actors.get(${JSON.stringify(id)}); if (!a) return null; const p = __park.to(a.x, a.y, a.z); return { x: p.x, y: p.y, gx: a.x, gz: a.z, v: a.v, yaw: __park.view().yaw }; })()`;

piece('near.middle', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(5);
  await s.skip(25_000);
  await s.until(SEATED, 20, 1000);
  let [far, metres] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  // close to somebody, and then they have a question and walk over to me
  const far_ = await s.eval("(() => { const m = __park.me(); return __park.actors().filter((a) => a.kind === 'agent' && a.spot).sort((a, b) => Math.hypot(b.x - m.x, b.z - m.z) - Math.hypot(a.x - m.x, a.z - m.z)).map((a) => a.id); })()");
  for (const id of far_.slice(0, 2)) {
    await s.click(await s.body(id), { n: 2 });
    await s.stage.rest(3000);
    need((await s.eval('__park.e().followId')) === id, 'a double click follows nobody');
    await s.watch(FOOT(id));
    await s.change(id, () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } }));
    /** @type {Row[]} */
    const r = [];
    for (let k = 0; k < 40; k++) {
      r.push(...(await s.stage.play({ hz: 60, ms: 500 })));
      if (last(r).w.v < 0.01 && k > 4) break;
    }
    // where the camera holds them: seen when both have come to rest
    await s.stage.rest(1500);
    const at = await s.eval(FOOT(id));
    await s.watch(null);
    const walk = r.filter((q) => q.w.v > 0.05);
    metres += walk.reduce((m, q, i) => (i ? m + Math.hypot(q.w.gx - /** @type {Row} */ (walk[i - 1]).w.gx, q.w.gz - /** @type {Row} */ (walk[i - 1]).w.gz) : m), 0);
    far = Math.max(far, max(walk.map((q) => gap(q.w, at))));
    await s.eval('__park.e().follow(null)');
    await s.stage.front();
  }
  say('near.middle', far, metres, `${metres.toFixed(1)} m`);
});

piece('near.around near.leave', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(6);
  await s.skip(25_000);
  await s.until(SEATED, 20, 1000);
  await s.stage.front();
  let [far, turns, rest, left] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  const home = await s.view();
  const mid = await s.eval('__park.to(0, 0, 0)');
  for (const id of ['a01', 'a04']) {
    const p = await s.body(id);
    await s.click(p, { n: 2 });
    await s.stage.rest(2500);
    need((await s.eval('__park.e().followId ?? null')) === id, 'a double click follows nobody');
    await s.watch(FOOT(id));
    /** @type {Row[]} */
    const r = [];
    let turned = 0;
    for (let k = 0; k < 6 && turned < 180; k++) {
      // where there is lawn to pull at, close to somebody
      const from = await s.stage.empty(0.08, 0.5);
      const q = await s.stage.play({ hz: 60, ms: 2600, hands: [{ down: 20, up: 1500, path: (ms) => ({ x: from.x + 620 * reach(ms / 1400), y: from.y }) }] });
      for (let i = 1; i < q.length; i++) turned += apart(/** @type {Row} */ (q[i]).w.yaw, /** @type {Row} */ (q[i - 1]).w.yaw);
      r.push(...q);
    }
    await s.watch(null);
    if (turned >= 180) turns++;
    else notes.push(`${id}: only ${turned.toFixed(0)} degrees`);
    far = Math.max(far, max(r.map((q) => gap(q.w, /** @type {Row} */ (r[0]).w))));

    // a double click on open ground: everything as it was
    const on = await s.stage.empty(0.12, 0.8);
    const zoom = (await s.view()).scale / home.scale;
    await s.click(on, { n: 2 });
    await s.stage.rest(4500);
    const v = await s.view();
    const o = await s.eval('__park.to(0, 0, 0)');
    const w = await s.stage.box();
    const id2 = await s.eval('__park.e().followId ?? null');
    const d = Math.max(Math.abs(v.scale / home.scale - 1) * 100, (apart(v.yaw, home.yaw) / 360) * 100, (Math.abs(v.pitch - home.pitch) / 54) * 100, (gap(o, mid) / w.w) * 100, id2 ? 100 : 0);
    if (zoom > 1.3) left++;
    if (d > 1) notes.push(`${id}: size ${(v.scale / home.scale).toFixed(2)}, yaw ${v.yaw.toFixed(1)}, ${gap(o, mid).toFixed(0)} px aside${id2 ? ', still followed' : ''}`);
    rest = Math.max(rest, d);
    await s.eval('__park.e().follow(null)');
    await s.stage.front();
  }
  say('near.around', far, turns, notes.join(', '));
  say('near.leave', rest, left, notes.join(', '));
});

// ---------------------------------------------------------------- heads at the edge

piece('edge.missing edge.false edge.click', async ({ open, say, map }) => {
  const hip = (await map()).P.hipY;
  const s = await open({ query: '&empty=1', fresh: true });
  // three wait for certain, one perhaps; one has delivered, one has failed, the others work
  await s.people((t) => Array.from({ length: 11 }, (_, i) => Park.agent(`a${String(i).padStart(2, '0')}`, t)));
  await s.skip(20_000);
  for (const id of ['a00', 'a01', 'a02']) await s.change(id, () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } }));
  await s.change('a03', () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: false, message: 'made up' } }));
  await s.change('a04', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 60, edits: 2, commands: 0, summary: 'made up' } }));
  await s.change('a05', () => ({ status: 'error', activity: 'none' }));
  await s.skip(25_000);
  const certain = ['a00', 'a01', 'a02'];
  let [missing, wrong, gone, right, blind, clicked] = [0, 0, 0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  const SEEN = `__park.faces(__park.actors().filter((a) => !a.outside && a.kind === 'agent'), ${hip})`;
  const box = await s.stage.box();
  for (const [x, z, yaw, zoom] of [[0, 0, 0, 'auto'], [-7, 3, 0, 5], [7, 3, 0, 5], [0, -6, 0, 5], [-4, 7, 90, 5], [6, -5, 90, 5], [-6, -5, 180, 5], [7, 4, 180, 5], [0, 7, 270, 5], [-8, 0, 270, 5], [0, 0, 135, 'auto'], [-3.7, -6.5, 200, 2]]) {
    await s.eval(`__park.e().setPose({ x: ${x}, y: 0.7, z: ${z}, yaw: ${(Number(yaw) * Math.PI) / 180}, scale: ${JSON.stringify(zoom)} }, 400)`);
    await s.until('!__park.e().orbit.busy', 8, 200);
    await s.stage.rest(500);
    const seen = new Map(/** @type {{ id: string, seen: number }[]} */ (await s.eval(SEEN)).map((f) => [f.id, f.seen]));
    const tags = /** @type {any[]} */ (await s.eval('__park.tags()'));
    const heads = tags.filter((t) => t.strong > 0.5);
    for (const id of certain) {
      const f = seen.get(id) ?? 0;
      const head = heads.find((h) => h.id === id);
      // a face that is cut in two may be told either way
      if (f < 0.1) {
        gone++;
        if (head) right++;
        else missing++, notes.push(`${id} at yaw ${yaw}`);
      } else if (f > 0.75 && head) wrong++, notes.push(`${id} is to be seen, yaw ${yaw}`);
    }
    for (const h of heads) if (!certain.includes(h.id)) wrong++, notes.push(`a head for ${h.id}`);
    // whoever has a head: that only the right ones have one is the row above
    const h = heads.find((q) => (seen.get(q.id) ?? 0) < 0.1 && q.head.x > box.x && q.head.y > box.y);
    if (h && clicked < 6) {
      clicked++;
      await s.click({ x: h.head.x, y: h.head.y });
      await s.stage.rest(3000);
      const f = /** @type {{ id: string, seen: number }[]} */ (await s.eval(SEEN)).find((q) => q.id === h.id);
      if (!f || f.seen < 0.5) blind++, notes.push(`${h.id} after the click ${((f?.seen ?? 0) * 100).toFixed(0)}%`);
      await s.stage.key('Escape');
      await s.eval('(() => { const e = __park.e(); e.follow(null); e.select(null); })()');
      await s.stage.rest(200);
    }
  }
  const said = notes.slice(0, 5).join(', ');
  say('edge.missing', missing, gone, said);
  say('edge.false', wrong, right, said);
  say('edge.click', blind, clicked, said);
});

// ---------------------------------------------------------------- the button for the way home

/** the buttons of the corner by their names, and how strong the one for the way home is to the eye. A mixed colour is told as color(srgb …), from 0 to 1 */
const HOME = `(() => {
  const all = [...document.querySelectorAll('.ao-office-controls button, .ao-office button')].filter((b, i, l) => l.indexOf(b) === i && b.getBoundingClientRect().width > 0);
  const name = (b) => (b.getAttribute('aria-label') ?? '') + '|' + b.title + '|' + b.innerText.trim();
  const now = all.filter((b) => /回到主视角|front view/i.test(name(b))), old = all.filter((b) => /适应窗口|fit to window/i.test(name(b)));
  const b = now[0];
  if (!b) return { now: 0, old: old.length };
  const lum = (c) => { const m = c.match(/[\\d.]+/g)?.map(Number) ?? [0, 0, 0]; if (c.startsWith('color(')) for (let i = 0; i < 3; i++) m[i] *= 255; return { l: 0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2], a: m[3] ?? 1 }; };
  let op = 1, back = null;
  for (let q = b; q && q !== document.body; q = q.parentElement) { const c = getComputedStyle(q); op *= Number(c.opacity); const g = lum(c.backgroundColor); if (!back && g.a > 0.5) back = g; }
  const i = b.querySelector('svg, img, canvas') ?? b, ink = lum(getComputedStyle(i).color), r = b.getBoundingClientRect();
  return { now: now.length, old: old.length, x: Math.round(r.x), y: Math.round(r.y), strength: op * Number(i === b ? 1 : getComputedStyle(i).opacity) * ink.a * Math.abs(ink.l - (back?.l ?? 255)) };
})()`;

piece('home.button home.faint home.state', async ({ open, say }) => {
  let [bad, states, faint, looks, wrong, changes] = [0, 0, 0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const lang of /** @type {const} */ (['zh-CN', 'en'])) {
    const s = await open({ query: '&empty=1', lang, fresh: true });
    await s.many(4);
    await s.skip(20_000);
    await s.stage.front();
    // the mouse on the button changes its look
    await s.stage.mouse('mouseMoved', { x: 300, y: 3 });
    await s.stage.rest(600);
    // here and below: its look fades on the browser's own clock (140 ms), which the rig does not move
    await sleep(300);
    const at = await s.eval(HOME);
    need(at.now || at.old, 'no button for the way home');
    const same = (/** @type {any} */ h, /** @type {string} */ what) => {
      states++;
      const n = Math.abs(h.now - 1) + h.old + (h.x !== at.x || h.y !== at.y ? 1 : 0);
      bad += n;
      if (n) notes.push(`${what}: ${h.now} of the new name, ${h.old} of the old${h.x !== at.x || h.y !== at.y ? ', elsewhere' : ''}`);
    };
    same(at, 'at home');
    looks++;
    const p = await s.stage.empty(0.06, 0.85);
    const drag = (/** @type {number} */ dx, /** @type {number} */ dy, /** @type {'left' | 'right'} */ button = 'left') => s.stage.play({ hz: 60, ms: 900, hands: [{ down: 20, up: 700, button, path: (ms) => ({ x: p.x + dx * reach(ms / 600), y: p.y + dy * reach(ms / 600) }) }] });
    /** @type {[string, () => Promise<unknown>][]} */
    const ways = [
      ['turned', () => drag(300, 0)],
      ['tilted', () => drag(0, -160)],
      ['closer', () => s.stage.play({ hz: 60, ms: 500, at: [{ ms: 50, do: () => s.stage.mouse('mouseWheel', { x: p.x + 200, y: p.y - 100 }, { deltaX: 0, deltaY: -360 }) }] })],
      ['aside', async () => (await s.eval('__probe.engine().setPose({ scale: 2.4 }, 0)'), await s.stage.rest(300), await drag(180, 0, 'right'))],
      ['with somebody', async () => s.click(await s.body('a01'), { n: 2 })]
    ];
    const back = [
      async () => (await s.stage.focus(), s.stage.key('Home')),
      async () => s.click(await s.eval("(() => { const r = (document.querySelector('.ao-home-btn') ?? [...document.querySelectorAll('button')].find((b) => /回到主视角|front view/i.test(b.title + b.ariaLabel))).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()")),
      async () => s.click(await s.stage.empty(0.12, 0.8), { n: 2 })
    ];
    for (const [i, [what, go]] of ways.entries()) {
      await go();
      await s.stage.mouse('mouseMoved', { x: 300, y: 3 });
      await s.eval('document.activeElement?.blur()');
      await s.stage.rest(1800);
      await sleep(300);
      const away = await s.eval(HOME);
      same(away, what);
      // under its old name there is nothing to compare: the button itself is the miss
      if (!at.now) continue;
      if (!(away.strength > 0)) wrong++;
      // strong = as strong as it gets; faint = clearly less
      changes++;
      const share = (100 * at.strength) / away.strength;
      faint = Math.max(faint, share);
      looks++;
      if (share > 70) wrong++, notes.push(`${what}: as faint as at home`);
      await back[i % 3]?.();
      await s.stage.mouse('mouseMoved', { x: 300, y: 3 });
      await s.eval('document.activeElement?.blur()');
      await s.stage.rest(4500);
      await sleep(300);
      const home = await s.eval(HOME);
      changes++;
      if (Math.abs(home.strength - at.strength) > 0.05 * at.strength) wrong++, notes.push(`home from ${what}: still strong`);
    }
  }
  const said = notes.slice(0, 4).join('; ');
  say('home.button', bad, states, said);
  if (!changes) return;
  say('home.faint', faint, looks, said);
  say('home.state', wrong, changes, said);
});

// ---------------------------------------------------------------- the system asks for less motion

/** what is played, and where everybody is */
const NOW = `(() => { const s = __park.sim(), l = __park.props(); return { shows: l.filter((p) => ['plane', 'leaf', 'bird', 'ripple', 'duckWalk'].includes(p.kind)).length + __park.actors().filter((a) => a.waveTill > s.t || a.way.length || a.play?.kind === 'stroll' || a.play?.kind === 'lap').length, on: Object.fromEntries(__park.actors().map((a) => [a.id, [a.x, a.z, a.y]])), files: l.filter((p) => p.kind === 'folder').length, me: __park.me()?.id, taps: __park.taps.length, group: !!s.gathered }; })()`;

piece('less.show less.late', async ({ open, say }) => {
  const s = await open({ less: true, fresh: true, query: '&empty=1' });
  need(await s.eval('__park.e().reduced === true'), 'the page does not know that less motion is wanted');
  await s.many(6);
  await s.stage.rest(3000);
  await s.eval('__park.spy(true, true)');
  // a drawing of the park that keeps things off the picture would hide what is still played
  let [shows, late, done] = [0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  const things = /** @type {any[]} */ (await s.eval("(() => { const out = []; __park.sim().touches(out); const c = __probe.pageCanvas(); return out.map((t) => { for (const r of [0, 0.3, 0.6]) for (let i = 0; i < 8; i++) { const p = __park.to(t.x + Math.cos(i) * r * t.r, t.y, t.z + Math.sin(i) * r * t.r); if (document.elementFromPoint(p.x, p.y) !== c) continue; const k = __park.e().pick?.(p.x, p.y); if (k?.kind === 'touch' && k.touch.kind === t.kind) return { kind: t.kind, ...p }; } return { kind: t.kind, x: null }; }); })()"));
  const thing = (/** @type {string} */ kind) => things.find((t) => t.kind === kind && t.x !== null);
  /**
   * Something happens; from the frames: what is played, and for how many pictures anybody is somewhere on
   * the way. "Directly" is one picture before, the next one after.
   * @param {string} name @param {(at: number) => { hands?: import('../lib.mjs').Hand[], at?: { ms: number, do: () => Promise<unknown> }[] }} act @param {(a: any, b: any) => boolean} came
   */
  const play = async (name, act, came) => {
    await s.watch(NOW);
    const r = await s.stage.play({ hz: 60, ms: 2200, ...act(50) });
    await s.watch(null);
    const [a, b] = [/** @type {Row} */ (r[0]).w, last(r).w];
    const ways = max(Object.keys(b.on).map((id) => r.filter((q) => { const p = q.w.on[id], [x, y] = [a.on[id], b.on[id]]; return p && x && y && Math.hypot(p[0] - x[0], p[1] - x[1]) > 0.01 && Math.hypot(p[0] - y[0], p[1] - y[1]) > 0.01; }).length));
    const n = max(r.map((q) => q.w.shows));
    if (n) shows += n, notes.push(`${name} is played`);
    let more = 0;
    // much too late is a number as well
    for (let c = came(a, b); !c; c = came(a, await s.eval(NOW))) {
      if (more >= 40) return void notes.push(`${name}: nothing comes of it`);
      more += 4;
      await s.skip(4000);
    }
    done++;
    late = Math.max(late, ways + 1 + more * 60);
    if (ways) notes.push(`${name}: ${ways} pictures on the way`);
  };
  const once = (/** @type {() => Promise<unknown>} */ go) => () => ({ at: [{ ms: 50, do: go }] });
  const tapped = (/** @type {any} */ a, /** @type {any} */ b) => b.taps > a.taps;
  const went = (/** @type {string} */ id) => (/** @type {any} */ a, /** @type {any} */ b) => Math.hypot(b.on[id]?.[0] - a.on[id]?.[0], b.on[id]?.[1] - a.on[id]?.[1]) > 0.3;
  const me = (await s.me())?.id;
  need(me, 'I am not in the park');
  const lawn = await s.lawn(0.3, 4.1);
  await play('I walk', () => ({ hands: Park.clicks(lawn) }), went(me));
  await play('a request', once(() => s.change('a01', () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } }))), went('a01'));
  await play('a delivery', once(() => s.change('a04', (t) => ({ status: 'done', activity: 'none', delivery: { at: t, durationSec: 60, edits: 2, commands: 0, summary: 'made up' } }))), (a, b) => b.files === a.files + 1);
  await play('a task', once(async () => { const t = await s.now(); await s.moments([{ agentId: 'a02', startAt: t, endAt: t }]); }), () => true);
  for (const kind of ['tree', 'pond', 'basket']) {
    const t = thing(kind);
    if (t) await play(`the ${kind}`, () => ({ hands: Park.clicks(t) }), tapped);
    else notes.push(`the ${kind} does not answer`);
  }
  const duck = thing('duck');
  if (duck) await play('the duck', () => ({ hands: Park.clicks(duck, { n: 3 }) }), tapped);
  else notes.push('the duck does not answer');
  await play('an error', once(() => s.change('a03', () => ({ status: 'error', activity: 'none' }))), () => true);
  if (await s.eval("typeof __park.e().gather === 'function'")) {
    await play('the photo', once(() => s.eval(`document.querySelector('[data-testid="open-photo"]').click()`)), (_, b) => b.group);
    await play('after the photo', once(() => s.eval(`document.querySelector('[data-testid="photo-cancel"]').click()`)), (a, b) => a.group && !b.group);
  } else notes.push('nobody comes together');
  await s.eval('__park.spy(false)');
  say('less.show', shows, done, notes.join(', '));
  say('less.late', late, done, notes.join(', ') || 'eleven plays, the result in the next picture');
});

piece('less.hand', async ({ open, say }) => {
  const s = await open({ less: true, fresh: true, query: '&empty=1' });
  await s.many(6);
  await s.stage.rest(3000);
  const id = 'a02';
  const p = await s.body(id);
  const path = (/** @type {number} */ ms) => ({ x: p.x + 90 * reach(ms / 600), y: p.y + 10 * reach(ms / 600) });
  await s.watch(`(() => { const a = __park.sim().actors.get('${id}'), q = __park.to(a.x, 0, a.z); return { x: q.x, y: q.y, up: a.y, v: a.pose[27] }; })()`);
  const r = await s.stage.play({ hz: 60, ms: 1600, hands: [{ down: 20, up: 900, path }] });
  await s.watch(null);
  const held = r.filter((q) => q.t > 100 && q.t < 890);
  const [up, was] = [max(held.map((q) => q.w.up)), /** @type {Row} */ (r[0]).w];
  need(up > 0.05, 'nobody can be lifted');
  // sideways only: the ground under somebody in the air is not under the pointer
  const off = max(held.filter((q) => q.w.up > 0.05).map((q) => Math.abs(q.w.x - was.x - (path(q.t - 20).x - p.x))));
  const k = r.filter((q) => q.t > 900 && q.w.up > 0).length;
  say('less.hand', off > 3 ? 100 + off : k, 1, `${off.toFixed(1)} px from the hand; pictures until the feet are down`);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  onehand: `(e) => { const o = e.orbit; const x = o.pan.bind(o); o.pan = (dx, dy) => { o.turnBy ? o.turnBy(dx * 0.003) : x(dx, dy); }; }`,
  loose: `(e) => { const o = e.orbit, go = o.follow.bind(o), late = []; let last = null; o.follow = (x, y, z) => { const t = e.now(); late.push([t, x, y, z]); while (late.length > 1 && late[1][0] <= t - 1000) late.shift(); last = late[0]; go(last[1], last[2], last[3]); }; e.letGo = () => undefined; }`,
  offcentre: `(e) => { const o = e.orbit, go = o.follow.bind(o); let who = null, y0 = 0; o.follow = (x, y, z) => { const a = e.getPose().yaw; if (who !== e.followId) (who = e.followId), (y0 = a); const [s, c] = [Math.sin(a - y0), Math.cos(a - y0)]; go(x * c + z * s, y, z * c - x * s); }; }`,
  blind: `(e) => { const swap = (f) => { const l = [...e.sim.actors.values()], was = l.map((a) => a.level); l.forEach((a) => { if (a.id === 'a00' && a.level === 'waiting') a.level = 'working'; }); try { return f(); } finally { l.forEach((a, i) => { a.level = was[i]; }); } }; const p = e.paint.bind(e); e.paint = (...q) => swap(() => p(...q)); e.fly = () => undefined; e.focus = () => undefined; const f = e.follow.bind(e); e.follow = (id) => { if (!id) f(id); }; }`,
  gallery: `(e) => { const go = e.hidden.bind(e), p = e.paint.bind(e); e.hidden = () => true; e.paint = (...q) => { const l = [...e.sim.actors.values()], was = l.map((a) => a.level); l.forEach((a, i) => { if (i % 2) a.level = 'waiting'; }); try { return p(...q); } finally { l.forEach((a, i) => { a.level = was[i]; }); } }; }`,
  plain: `() => { const s = document.createElement('style'); s.textContent = '.ao-home-btn, .ao-home-btn.is-home, .ao-home-btn.is-away { opacity: 1 !important; color: #555 !important; }'; document.head.append(s); }`,
  twobuttons: `(e) => { const b = document.querySelector('.ao-home-btn'); if (!b) return; const old = document.documentElement.lang.startsWith('en') || /front/i.test(b.title) ? 'Fit to window' : '适应窗口', name = b.getAttribute('aria-label'); b.title = old; b.setAttribute('aria-label', old); const put = (on) => { document.querySelector('#home2')?.remove(); if (!on) return; const c = b.cloneNode(true); c.id = 'home2'; c.title = name; c.setAttribute('aria-label', name); c.style.cssText = 'opacity:1'; b.after(c); }; e.on('view', (home) => put(!home)); }`
};
