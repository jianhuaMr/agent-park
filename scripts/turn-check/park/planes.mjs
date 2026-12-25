/** What the records bring into the park: a task as a paper plane, a delivery as a folder that its own person puts on my table. */
import { SEATED } from './steps.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });

/** a delivery as a snapshot tells it @param {number} at @param {number} [edits] */
export const delivered = (at, edits = 2) => ({ status: 'done', activity: 'none', statusSince: at, delivery: { at, durationSec: 60, edits, commands: 0, summary: 'made up' } });
/** the park at work @param {(o?: import('./park.mjs').Open) => Promise<Park>} open @param {number} n @param {string} [query] */
async function office(open, n, query = '&empty=1') {
  const s = await open({ query, fresh: true });
  await s.many(n);
  await s.skip(25_000);
  await s.until(SEATED, 20, 1000);
  need(await s.me(), 'I am not in the park');
  return s;
}
/** a task that was typed just now @param {Park} s @param {string} agentId @param {Record<string, unknown>} [more] */
async function task(s, agentId, more = {}) {
  const t = await s.now();
  await s.moments([{ agentId, startAt: t, endAt: t, ...more }]);
}
/** where the planes are, and the middle between the two hands of `id` @param {string} id */
const AIR = (id) => `(() => { const a = __park.sim().actors.get(${JSON.stringify(id)}), m = __park.me(); const [q, c, k] = [Math.sin(a.yaw), Math.cos(a.yaw), a.scale]; const [x, y, z] = [8, 9, 10].map((i) => (a.pose[i] + a.pose[i + 3]) / 2); return { planes: __park.props('plane').map((p) => ({ x: p.x, y: p.y, z: p.z, fade: p.fade })), hand: { x: a.x + (x * c + z * q) * k, y: a.y + y * k, z: a.z + (z * c - x * q) * k }, me: m && { x: m.x, z: m.z } }; })()`;

piece('plane.from plane.hand', async ({ open, say, map }) => {
  const { GATE } = await map();
  const s = await office(open, 13);
  let [from, hand, n, px] = [0, 0, 0, 0];
  for (const here of [true, false]) {
    if (!here) await s.presence(false);
    for (const id of ['a00', 'a02', 'a04', 'a08', 'a11']) {
      await s.watch(AIR(id));
      const r = await s.stage.play({ hz: 60, ms: 1000, at: [{ ms: 40, do: () => task(s, id) }] });
      if (r.some((q) => q.w.planes.length)) px += (await s.drawn('plane')).n;
      r.push(...(await s.stage.play({ hz: 60, ms: 3500 })));
      await s.watch(null);
      const air = r.filter((q) => q.w.planes.length);
      const [a, b] = [air[0]?.w, air[air.length - 1]?.w];
      if (!a || !b) continue;
      n++;
      from = Math.max(from, here ? Math.hypot(a.planes[0].x - a.me.x, a.planes[0].z - a.me.z) : Math.hypot(a.planes[0].x - GATE.x, a.planes[0].z - GATE.z));
      hand = Math.max(hand, Math.hypot(b.planes[0].x - b.hand.x, b.planes[0].y - b.hand.y, b.planes[0].z - b.hand.z));
      await s.skip(3000);
    }
  }
  need(n && px, 'no plane for a task');
  say('plane.from', from, n, 'from me, and from the arch when I am away');
  say('plane.hand', hand, n);
});

/** how many planes set out, and how many were in the air at once, from the frames @param {Row[]} r */
function count(r) {
  let [n, was, most] = [0, 0, 0];
  for (const q of r) {
    if (q.w > was) n += q.w - was;
    was = q.w;
    most = Math.max(most, was);
  }
  return { n, most };
}
const PLANES = "__park.props('plane').length";

piece('plane.one plane.many plane.focus', async ({ open, say }) => {
  const s = await office(open, 13);
  await s.watch(PLANES);
  // the record comes twice, with the same moment under two numbers: one task, told twice
  const one = count(await s.stage.play({ hz: 60, ms: 7000, at: [{ ms: 40, do: async () => { const t = await s.now(); await s.moments([{ agentId: 'a03', startAt: t, endAt: t }]); await s.moments([{ agentId: 'a03', startAt: t, endAt: t }]); } }] }));
  need(one.n, 'no plane for a task');
  say('plane.one', Math.abs(one.n - 1), one.n, 'one task, told twice in the same moment');
  await s.skip(6000);
  await s.watch(PLANES);
  const many = count(await s.stage.play({ hz: 60, ms: 9000, at: Array.from({ length: 13 }, (_, i) => ({ ms: 40 + i * 75, do: () => task(s, `a${String(i).padStart(2, '0')}`) })) }));
  say('plane.many', many.most, many.n, 'thirteen tasks in one second');
  await s.skip(8000);
  await s.eval('__park.e().setOptions({ focusMode: true })');
  await s.stage.rest(400);
  await s.watch(PLANES);
  const calm = count(await s.stage.play({ hz: 60, ms: 4000, at: [{ ms: 40, do: () => task(s, 'a03') }] }));
  await s.watch(null);
  await s.eval('__park.e().setOptions({ focusMode: false })');
  say('plane.focus', calm.most, one.n);
});

piece('plane.false', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(6);
  await s.skip(25_000);
  let bad = 0;
  /** @type {string[]} */
  const notes = [];
  /** @param {string} what @param {() => Promise<unknown>} act @param {number} [ms] */
  const planes = async (what, act, ms = 1800) => {
    await s.watch(PLANES);
    const n = count(await s.stage.play({ hz: 30, ms, at: [{ ms: 40, do: act }] })).n;
    await s.watch(null);
    if (what) bad += n;
    if (what && n) notes.push(`${what}: ${n}`);
    return n;
  };
  // the page hears of the record for the first time: what is in it is history, however fresh
  await planes('history on opening', () => task(s, 'a00'));
  await planes('a replay', async () => { const t = await s.now(); await s.moments([{ agentId: 'a01', startAt: t, endAt: t, live: false }]); });
  await planes('older than 30 s', async () => { const t = await s.now(); await s.moments([{ agentId: 'a02', startAt: t - 41_000, endAt: t - 40_000 }]); });
  // an automation and a helper begin to work: the record has no moment of mine for them
  await planes('an automation', async () => { const t = await s.now(); s.list = [...s.list, Park.agent('auto', t, { createdAt: t, turnStartedAt: t, origin: 'automation' })]; await s.send(); }, 6000);
  await planes('a helper', async () => { const t = await s.now(); s.list = [...s.list, Park.agent('sub', t, { createdAt: t, turnStartedAt: t, kind: 'subagent', parentId: 'a03' })]; await s.send(); }, 6000);
  await planes('a helper, by a moment of another kind', async () => { const t = await s.now(); await s.moments([{ agentId: 'a04', startAt: t, endAt: t, kind: 'approved' }]); });
  const live = await planes('', () => task(s, 'a05'));
  need(live, 'no plane for a live task either');
  say('plane.false', bad, live, notes.join(', '));
});

// ---------------------------------------------------------------- folders

const LIES = "__park.props('folder').filter((p) => p.fade < 0.5 && p.y > 0.5).sort((a, b) => a.y - b.y)";
/** the folders on the pile, for every step: how many, where the last one is, whose; and how far the two are, with what in their hands */
const PUT = (/** @type {string[]} */ ids) => `(() => { const l = ${LIES}, f = l[l.length - 1]; return { n: l.length, top: __park.sim().topFolder, f: f && { x: f.x, y: f.y, z: f.z }, who: ${JSON.stringify(ids)}.map((id) => { const a = __park.sim().actors.get(id); return { id, x: a.x, z: a.z, carries: a.v > 0 && a.pose[27] > 0.5 }; }) }; })()`;

piece('folder.first folder.brought', async ({ open, say }) => {
  let [far, alone, n, px] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  const s = await office(open, 6);
  for (const [here, edits, two] of /** @type {[boolean, number, string[]][]} */ ([[true, 2, ['a00', 'a01']], [true, 0, ['a02', 'a03']], [false, 2, ['a04', 'a05']], [false, 0, ['a00', 'a02']]])) {
    if (!here && s.here) await s.presence(false);
    if (two.includes('a02') && !here) {
      // they work again, and what they had brought was looked at
      await s.people((t) => Array.from({ length: 6 }, (_, i) => Park.agent(`a0${i}`, t)));
      await s.skip(25_000);
    }
    const before = (await s.eval(PUT(two))).n;
    const t = await s.now();
    s.list = s.list.map((a) => (two.includes(a.id) ? Park.agent(a.id, t, delivered(t - 1000 + 1000 * two.indexOf(a.id), edits)) : a));
    await s.send();
    await s.stage.rest(100);
    const r = await s.skip(75_000, PUT(two));
    let was = before;
    const [carried, put] = [new Set(), new Set()];
    for (const q of r) {
      for (const a of q.who) if (a.carries) carried.add(a.id);
      for (; was < q.n; was++) {
        const id = put.has(q.top) || !two.includes(q.top) ? two.find((x) => !put.has(x)) : q.top;
        put.add(id);
        const a = q.who.find((/** @type {any} */ x) => x.id === id);
        const d = a ? Math.hypot(a.x - q.f.x, a.z - q.f.z) : 99;
        far = Math.max(far, d);
        if (d > 1 || !carried.has(id)) alone++, notes.push(`${id}: ${carried.has(id) ? `${d.toFixed(1)} m away` : 'nobody carried it'}`);
        n++;
      }
    }
    if (was !== before + 2) alone += before + 2 - was, notes.push(`${before + 2 - was} never came`);
    px += (await s.drawn('folder')).n;
  }
  need(px, 'no folder is drawn');
  say('folder.first', far, n, notes.join(', '));
  say('folder.brought', alone, n, notes.join(', ') || 'me here and away, with files and without');
});

piece('folder.place folder.old', async ({ open, say, map }) => {
  const { TABLE, PARK_MAP } = await map();
  let [far, n, bad, old] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const here of [true, false]) {
    const s = await open({ query: '&empty=1', fresh: true });
    // those from before: there with the very next step, and nobody carries them
    const t0 = await s.now();
    await s.people((t) => [...Array.from({ length: 3 }, (_, i) => Park.agent(`o${i}`, t, delivered(t - 90_000 + i * 1000 - (i ? 0 : 86_400_000)))), ...Array.from({ length: 3 }, (_, i) => Park.agent(`a0${i}`, t))]);
    await s.stage.rest(100);
    const at = (await s.eval(LIES)).length;
    if (at !== 3) bad += Math.abs(3 - at), notes.push(`${at} of 3 there at once`);
    const r = await s.skip(20_000, "__park.actors().filter((a) => a.id[0] === 'o' && (a.play?.kind === 'deliver' || a.pose[27] > 0.5)).length");
    if (r.some((q) => q > 0)) bad++, notes.push('an old one is carried');
    // history that is read only now
    await s.people((t) => [.../** @type {any[]} */ (s.list), Park.agent('p0', t, delivered(t0 - 5000))]);
    await s.stage.rest(100);
    const k = (await s.eval(LIES)).length;
    if (k !== 4) bad += Math.abs(4 - k), notes.push(`${k} of 4 when more is read`);
    old += (await s.drawn('folder')).n ? k : 0;
    if (!here) await s.presence(false);
    // and two that are brought
    for (const id of ['a00', 'a02']) await s.change(id, (t) => delivered(t));
    await s.skip(60_000);
    const px = (await s.drawn('folder')).n;
    for (const f of await s.eval(LIES)) {
      if (px) n++;
      const on = Math.abs(f.x - TABLE.x) < TABLE.len / 2 && Math.abs(f.z - TABLE.z) < TABLE.w / 2 && f.y > 0.75 && f.y < 1.01;
      const d = Math.hypot(f.x - PARK_MAP.me.x, f.z - PARK_MAP.me.z) + (on ? 0 : 10);
      far = Math.max(far, d);
    }
  }
  need(n || old, 'no folder is drawn');
  say('folder.place', far, n, 'me here and away, four old ones and two new ones');
  say('folder.old', bad, old, notes.join(', ') || 'there at opening, a day old, read late');
});

/** the panel of a delivery that is open, by the name on it; null: none @param {Park} s @returns {Promise<string | null>} */
async function panel(s) {
  await new Promise((r) => setTimeout(r, 120));
  await s.stage.rest(200);
  return s.eval(`(() => { const d = document.querySelector('[data-testid="delivery-title"]')?.closest('[role="dialog"], .ao-modal, [data-testid]') ?? document.querySelector('[role="dialog"]'); let p = d; while (p && !/\\bNd\\d\\b/.test(p.innerText) && p.parentElement !== document.body) p = p.parentElement; return p ? (p.innerText.match(/\\bNd\\d\\b/)?.[0] ?? '?') : null; })()`);
}
/** a place on the pile that the hand can press @param {Park} s @returns {Promise<Pt | null>} */
const pile = (s) => s.eval(`(() => { const l = ${LIES}, c = __probe.pageCanvas(); for (const f of [...l].reverse()) for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [6, 2], [-6, 2]]) { const p = __park.to(f.x, f.y, f.z); p.x += dx; p.y += dy; if (document.elementFromPoint(p.x, p.y) !== c) continue; const h = __park.e().pick(p.x, p.y); if (h?.kind === 'touch' && h.touch.kind === 'folders') return p; } return null; })()`);

piece('folder.count folder.open', async ({ open, say }) => {
  let [diff, wrong, most, n] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const here of [true, false]) {
    const s = await open({ query: '&empty=1', fresh: true });
    if (!here) await s.presence(false);
    let bare = 0;
    for (const k of here ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 6, 3, 1, 0] : [0, 3, 6, 9, 2, 0]) {
      await s.people((t) => [Park.agent('x', t), ...Array.from({ length: k }, (_, i) => Park.agent(`d${i}`, t, delivered(t - 3_600_000 + (i % 2 ? -i : i) * 1000)))]);
      await s.skip(4000);
      const l = (await s.eval(LIES)).length;
      const px = l ? (await s.drawn('folder')).n : 0;
      const d = Math.abs((px ? l : 0) - Math.min(6, k));
      diff += d;
      if (d) notes.push(`${k} unread: ${px ? l : 0}`);
      if (px) most = Math.max(most, l);
      n++;
      const p = await pile(s);
      if (!k) {
        // nothing lies there: nothing answers at the place of the pile
        bare = await s.eval("(() => { const t = []; __park.sim().touches(t); return t.filter((q) => q.kind === 'folders').length; })()");
        if (p || bare) wrong++, notes.push('an empty table can be clicked');
        continue;
      }
      if (![1, 3, 6, 7, 9].includes(k) || (!here && k > 6)) continue;
      const newest = `Nd${Array.from({ length: k }, (_, i) => i).sort((a, b) => (b % 2 ? -b : b) - (a % 2 ? -a : a))[0]}`;
      if (!p) {
        wrong++;
        notes.push(`${k} unread: the pile does not answer`);
        continue;
      }
      await s.click(p);
      const shown = await panel(s);
      if (shown !== newest) wrong++, notes.push(`${k} unread: opens ${shown}, the newest is ${newest}`);
      await s.stage.key('Escape');
      await panel(s);
    }
  }
  need(most, 'no folder is drawn');
  say('folder.count', diff, most, notes.slice(0, 4).join('; ') || `${n} states, 0 to 9 unread`);
  say('folder.open', wrong, most, notes.slice(0, 4).join('; '));
});

piece('folder.less', async ({ open, say }) => {
  let [late, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const how of ['the pile', 'the bubble', 'the side panel']) {
    const s = await open({ query: '&empty=1', fresh: true });
    await s.people((t) => [Park.agent('x', t), ...Array.from({ length: 3 }, (_, i) => Park.agent(`d${i}`, t, delivered(t - 90_000 + i * 1000)))]);
    await s.skip(25_000);
    const had = (await s.eval(LIES)).length;
    if (had !== 3 || !(await s.drawn('folder')).n) {
      notes.push(`${how}: ${had} folders before`);
      continue;
    }
    /** @type {Pt | null} */
    let p = null;
    if (how === 'the pile') p = await pile(s);
    else if (how === 'the bubble') {
      const words = "(() => { for (const t of __park.tags() ?? []) { if (!t.says || t.id[0] !== 'd') continue; const q = { x: t.box.x + t.box.w / 2, y: t.box.y + t.box.h / 2 }, k = __park.e().pick(q.x, q.y); if (document.elementFromPoint(q.x, q.y) === __probe.pageCanvas() && k?.kind === 'person' && k.bubble && k.delivered) return q; } return null; })()";
      // the words come to the pointer that rests on somebody (V012 B4)
      for (const id of ['d0', 'd1', 'd2']) {
        const at = await s.eval(`__park.body('${id}')`);
        if (!at) continue;
        await s.stage.mouse('mouseMoved', at);
        await s.stage.rest(600);
        p = await s.eval(words);
        if (p) break;
      }
    } else {
      // the colleague is chosen, and their delivery opened from what the panel shows
      await s.eval("(() => { __park.e().emit('select', 'd1'); })()");
      await new Promise((r) => setTimeout(r, 300));
      await s.stage.rest(300);
      // first the name card, the panel is behind its button (V012 C1, C2)
      await s.eval(`document.querySelector('[data-testid="card-detail"]')?.click()`);
      await new Promise((r) => setTimeout(r, 300));
      await s.stage.rest(300);
      p = await s.eval("(() => { const b = document.querySelector('[data-testid=\"detail-delivery-open\"]') ?? document.querySelector('[data-testid=\"detail-delivery\"] button'); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    }
    if (!p) {
      late = 5;
      notes.push(`${how}: nothing to click`);
      continue;
    }
    n++;
    await s.click(p);
    const t = await s.until(`(${LIES}).length === 2`, 5, 50);
    if (!Number.isFinite(t)) notes.push(`${how}: the pile stays`);
    late = Math.max(late, Number.isFinite(t) ? t : 5);
  }
  say('folder.less', late, n, notes.join(', ') || 'from the pile, the bubble, the side panel');
});

/** @type {Record<string, string>} */
export const SPOILS = {
  gossip: `(e) => { const p = e.sim.plays, go = p.handover.bind(p); p.handover = (id) => { const had = p.planes.splice(0), r = go(id); p.planes.unshift(...had); return r; }; const o = window.office, had = new Set(), on = o.emit.bind(o); o.emit = (n, u) => { on(n, u); if (n === 'agents:update') for (const m of u.collab?.moments ?? []) if (!had.has(m.id) && m.agentId) { had.add(m.id); e.sim.play('handover', m.agentId); e.wake?.(); } }; }`,
  retold: `(e) => { let had = new Set(); const o = window.office; o.on?.('agents:update', (u) => { for (const m of u.collab?.moments ?? []) if (!had.has(m.id) && m.agentId) { had.add(m.id); e.sim.play('handover', m.agentId); e.wake?.(); } }); const go = o.emit.bind(o); o.emit = (n, u) => { go(n, u); if (n !== 'agents:update') return; for (const m of u.collab?.moments ?? []) if (!had.has(m.id) && m.agentId) { had.add(m.id); setTimeout(() => (e.sim.play('handover', m.agentId), e.wake?.()), 0); } }; }`
};
