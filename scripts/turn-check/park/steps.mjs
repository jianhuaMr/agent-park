/** People on their way: through the gate, out of a rest, on every screen; what those who are free and those who wait look like. */
import { max } from '../motion.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
/** certainly waiting for me */
export const WAITS = { status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } };
/** nothing to do for ten minutes @param {number} t */
export const free = (t) => ({ status: 'idle', activity: 'none', statusSince: t - 600_000 });
export const SEATED = "__park.actors().filter((a) => a.kind === 'agent' && !a.leaving).every((a) => !a.outside && a.spot && a.spot === a.goal)";

piece('gate.apart gate.prompt gate.arch gate.hidden', async ({ open, say, map }) => {
  const { ARCH } = await map();
  let [stay, looked] = [0, 0];
  let [least, most, n, hidden, outside] = [Infinity, 0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const who of ['people', 'helpers']) {
    const s = await open({ fresh: true });
    await s.people((t) => [Park.agent('boss', t)]);
    await s.wait(12_000);
    // the park remembers who was here before; to it all of these are new, they stop the longest
    await s.eval('void (__park.sim().newcomer = () => true)');
    const t = await s.now();
    const news = who === 'people'
      ? Array.from({ length: 8 }, (_, i) => Park.agent(`n${i}`, t, { createdAt: t, ...(i % 2 ? WAITS : {}) }))
      : Array.from({ length: 4 }, (_, i) => Park.agent(`n${i}`, t, { kind: 'subagent', parentId: 'boss', createdAt: t }));
    s.list = [...s.list, ...news];
    await s.send();
    await s.watch(`__park.actors().filter((a) => a.id[0] === 'n').map((a) => [a.id, a.outside, !a.outside && (a.play?.kind === 'arrive' || a.to?.id === 'arch'), !a.outside && a.v < 0.05 && Math.hypot(a.x - ${ARCH[0]}, a.z - ${ARCH[1]}) < 0.3])`);
    /** @type {Row[]} */
    const r = [];
    // until all are in, and a little longer
    for (let k = 0, left = 4; k < 40 && left; k++) {
      if (r.length && /** @type {[string, boolean][]} */ (/** @type {Row} */ (r[r.length - 1]).w).filter((q) => !q[1]).length === news.length) left--;
      r.push(...(await s.stage.play({ hz: 60, ms: 500 })).map((x) => ({ ...x, t: x.t + k * 500 })));
      // in this very picture: is anybody of those outside drawn, named, marked, or there for the pointer?
      /** @type {[string, number, string, boolean, boolean][]} */
      const out = await s.eval(`__park.actors().filter((a) => a.id[0] === 'n' && a.outside).map((a) => {
        const q = __park.to(a.x, 0.7 * a.scale, a.z);
        const d = __park.person(a.id, __park.around(q, 45), 24);
        const t = (__park.tags() ?? []).find((x) => x.id === a.id);
        const h = __park.e().pick(q.x, q.y);
        return [a.id, d.n, (t?.name ?? '') + (t?.says ?? ''), !!t?.away, h?.kind === 'person' && h.id === a.id];
      })`);
      outside += out.length;
      for (const [id, px, words, away, hit] of out) if (px > 8 || words || away || hit) hidden++, notes.length < 4 && notes.push(`${id}: ${px} px${words ? `, "${words}"` : ''}${away ? ', a head at the edge' : ''}${hit ? ', can be clicked' : ''}`);
    }
    await s.watch(null);
    /** @type {Map<string, number>} */
    const inside = new Map();
    for (const x of r) for (const [id, out] of /** @type {[string, boolean][]} */ (x.w)) if (!out && !inside.has(id)) inside.set(id, x.t);
    const t1 = [...inside.values()].sort((a, b) => a - b);
    const gaps = t1.slice(1).map((x, i) => (x - Number(t1[i])) / 1000);
    n += t1.length;
    least = Math.min(least, ...gaps);
    // one at a time under the arch (V012 D2): the next one is due when the one before has gone on from there
    const under = r.filter((x) => /** @type {[string, boolean, boolean][]} */ (x.w).some((q) => q[2])).map((x) => x.t);
    most = Math.max(most, ...t1.slice(1).map((x, i) => (x - Math.max(Number(t1[i]), ...under.filter((u) => u < x))) / 1000));
    // … and how long each of them stands there
    for (const id of inside.keys()) {
      const on = r.filter((x) => /** @type {[string, boolean, boolean, boolean][]} */ (x.w).some((q) => q[0] === id && q[3])).length;
      if (on > 6) looked++, (stay = Math.max(stay, on / 60));
    }
    // who came in is in the picture
    const seen = await s.eval("__park.actors().filter((a) => a.id[0] === 'n' && !a.outside && __park.person(a.id).n > 20).length");
    if (seen < t1.length) most = Math.max(most, 7), notes.push(`${t1.length - seen} came in and are not drawn`);
  }
  say('gate.apart', least, n);
  say('gate.prompt', most, n);
  say('gate.arch', stay, looked);
  say('gate.hidden', hidden, outside, notes.join('; '));
});

piece('play.step', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.people((t) => [Park.agent('s', t, { status: 'resting', activity: 'none', statusSince: t - 600_000 })]);
  await s.wait(20_000);
  let [worst, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  const step = "(() => { const m = __park.me(); return m && [m.x, m.z, m.v]; })()";
  need((await s.eval(step)) !== null, 'I am not in the park');
  for (const [x, z] of [[0.3, 4.1], [7.2, 0.7], [-3.9, 6.2]]) {
    // nothing moves for ten seconds: no picture, no step
    await s.until('!__park.sim().moving', 80, 1000);
    await s.stage.play({ hz: 60, ms: 10_000 });
    await s.watch(step);
    const r = await s.stage.play({ hz: 60, ms: 2500, at: [{ ms: 100, do: () => s.eval(`(() => { __park.sim().walkMe(${x}, ${z}); __park.e().select(null); })()`) }] });
    await s.watch(null);
    const d = r.slice(1).map((q, i) => (q.w && r[i]?.w ? Math.hypot(q.w[0] - r[i].w[0], q.w[1] - r[i].w[1]) : 0));
    const on = d.filter((q) => q > 1e-4);
    if (on.length < 60) continue;
    n++;
    // the usual step: in the middle of the way
    const usual = [...on].sort((a, b) => a - b)[Math.floor(on.length * 0.6)] ?? NaN;
    const first = Number(on[0]) / usual;
    // the first ones begin softly: compared with the one after, so that a jump shows before full speed is reached
    const leap = Math.max(first, ...on.slice(0, 3).map((q, i) => (i ? q / usual : 0)));
    worst = Math.max(worst, leap, first > 0.02 && Number(on[1]) < Number(on[0]) * 0.8 ? 2 * (Number(on[0]) / Number(on[1])) : 0);
    notes.push(on.slice(0, 4).map((q) => (q / usual).toFixed(2)).join(' '));
  }
  say('play.step', worst, n, `the first steps against the usual one: ${notes.join('; ')}`);
});

piece('frames.walk', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.people((t) => [Park.agent('s', t, { status: 'resting', activity: 'none', statusSince: t - 600_000 })]);
  await s.wait(20_000);
  let [least, sec] = [100, 0];
  /** @type {string[]} */
  const notes = [];
  const to = [[0.3, 4.1], [7.2, 0.7], [-3.9, 6.2]];
  for (const [i, hz] of [60, 120, 144].entries()) {
    await s.watch('(() => { const m = __park.me(); return m && m.way.length ? [m.x, m.z] : null; })()');
    const r = await s.stage.play({ hz, ms: 2600, at: [{ ms: 50, do: () => s.eval(`(() => { __park.sim().walkMe(${to[i]}); __park.e().select(null); })()`) }] });
    await s.watch(null);
    const on = r.filter((x) => x.w && x.t > 150);
    if (!on.length) continue;
    // a picture that shows the same place again is not new
    const p = (100 * on.filter((x, k) => x.painted && (!k || x.w[0] !== on[k - 1]?.w[0] || x.w[1] !== on[k - 1]?.w[1])).length) / on.length;
    least = Math.min(least, p);
    sec += on.length / hz;
    notes.push(`${hz}: ${p.toFixed(0)}%`);
    await s.wait(4000);
  }
  say('frames.walk', least, sec, notes.join(', '));
});

// ---------------------------------------------------------------- habits

/** people who are free with one habit: the ids tell which @param {Park} s @param {string} habit @param {number} n @param {number} t @returns {Promise<import('./park.mjs').Snap[]>} */
async function withHabit(s, habit, n, t) {
  const all = Array.from({ length: 40 }, (_, i) => `h${String(i).padStart(2, '0')}`);
  await s.people(() => all.slice(0, 16).map((id) => Park.agent(id, t, free(t))));
  await s.stage.rest(200);
  /** @type {string[]} */
  let ids = await s.eval(`__park.actors().filter((a) => a.kind === 'agent' && a.habit === ${JSON.stringify(habit)}).map((a) => a.id)`);
  if (ids.length < n) {
    await s.people(() => all.slice(16).map((id) => Park.agent(id, t, free(t))));
    await s.stage.rest(200);
    ids = [...ids, .../** @type {string[]} */ (await s.eval(`__park.actors().filter((a) => a.kind === 'agent' && a.habit === ${JSON.stringify(habit)}).map((a) => a.id)`))];
  }
  return ids.slice(0, n).map((id) => Park.agent(id, t, free(t)));
}

piece('habit.words', async ({ open, say }) => {
  let [bad, rests, naps] = [0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const lang of /** @type {const} */ (['zh-CN', 'en'])) {
    const s = await open({ lang, fresh: true });
    const WORDS = lang === 'en' ? /\bz+Z*\b|\bresting\b|\basleep\b|napping/i : /z+Z*|休息|打盹|睡/;
    const t = await s.now();
    const nap = await withHabit(s, 'nap', 3, t);
    need(nap.length, 'nobody whose habit is a nap');
    // at rest, but not for so long that they have gone home (V012 D3: 30 minutes)
    await s.people(() => [...nap, Park.agent('rest', t, { status: 'resting', activity: 'none', statusSince: t - 600_000 }), Park.agent('work', t)]);
    await s.until(SEATED, 40, 1000);
    await s.wait(1500);
    for (const a of [...nap, { id: 'rest', displayName: 'Nrest' }]) {
      // the hand on them: what is said over the head, and on the card
      const p = await s.eval(`(() => { const r = __park.e().agentScreenRect(${JSON.stringify(a.id)}), b = __park.box(); return { x: b.x + r.x + r.width / 2, y: b.y + r.y + r.height * 0.35 }; })()`);
      await s.stage.mouse('mouseMoved', p);
      await s.stage.rest(900);
      const said = await s.eval(`(__park.tags() ?? []).find((q) => q.id === ${JSON.stringify(a.id)})?.says ?? ''`);
      await s.click(p);
      await new Promise((r) => setTimeout(r, 350));
      await s.stage.rest(300);
      // everything the page writes about them: the smallest pieces that hold the name, with what is around it
      const page = await s.eval(`[...document.querySelectorAll('li, [role="row"], [role="listitem"], [role="option"], button, aside, section, [data-testid]')].filter((q) => q.innerText?.includes(${JSON.stringify(a.displayName)}) && !['N'].includes(q.innerText)).filter((q, _, all) => !all.some((o) => o !== q && q.contains(o))).map((q) => q.innerText + ' ' + (q.title ?? '') + ' ' + (q.getAttribute('aria-label') ?? '')).join(' | ')`);
      const text = `${said} | ${page}`;
      const hit = WORDS.test(text);
      if (a.id === 'rest') rests += hit ? 1 : 0;
      else {
        naps += /** @type {number} */ ((await s.who(a.id))?.how ? 1 : 0);
        if (hit) bad++, notes.push(`${lang} ${a.id}: ${text.match(WORDS)?.[0]}`);
      }
      await s.stage.key('Escape');
      await s.eval('__park.e().select(null)');
    }
  }
  say('habit.words', bad, naps >= 2 ? rests : 0, notes.join('; ') || `${naps} who nap, ${rests} who really rest`);
});

piece('habit.still', async ({ open, say }) => {
  // the second screen: in the main window there may always be something to do (V012)
  const s = await open({ page: 'board', fresh: true });
  // nobody works, some are free: ten minutes, ten pictures a second are enough to see which seconds are quiet
  await s.people((t) => Array.from({ length: 6 }, (_, i) => Park.agent(`f0${i}`, t, free(t))));
  await s.wait(30_000);
  await s.watch("__park.actors().filter((a) => a.play?.kind === 'stroll').length");
  let [quiet, all, strolls] = [0, 0, 0];
  for (let k = 0; k < 20; k++) {
    const r = await s.stage.play({ hz: 10, ms: 30_000 });
    // a second is still when not one picture was made in it; the words that count the minutes cost one of sixty
    for (let i = 1; i + 9 < r.length; i += 10) {
      const sec = r.slice(i, i + 10);
      all++;
      if (!sec.some((x) => x.painted)) quiet++;
    }
    strolls += r.filter((x) => x.w > 0).length * 3;
  }
  await s.watch(null);
  say('habit.still', (100 * quiet) / all, strolls, `${all} s, one park`);
});

// who leaves their place or turns, and what goes through the air or over the water by itself: read from where they are, not from what the engine calls moving. (The ducks drift on the pond all the time: that is no reason for more pictures)
const GOES = `(() => {
  const now = [...__park.actors().filter((a) => !a.outside).map((a) => [a.id, a.x, a.z, a.yaw, a.air ? 1 : 0]), ...__park.props().filter((p) => ['plane', 'leaf', 'bird', 'ripple', 'duckWalk', 'paper', 'stone', 'boat', 'frog', 'squirrel', 'acorn', 'butterfly', 'smoke'].includes(p.kind)).map((p) => [p.kind, p.x, p.y, p.z, p.yaw])].map((q) => q.map((v) => (typeof v === 'number' ? v.toFixed(3) : v)).join(' ')).join();
  const goes = window.__went !== undefined && window.__went !== now;
  window.__went = now;
  // from one pose into another is a movement too (docs/PARK.md)
  const poses = __park.actors().map((a) => a.id + ' ' + __park.sim().poseNow(a)[0]).join();
  const other = window.__posed !== undefined && window.__posed !== poses;
  window.__posed = poses;
  return [goes, __park.actors().some((a) => a.play?.kind === 'pastime' && a.spot), other];
})()`;
piece('free.paints', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await s.people((t) => Array.from({ length: 8 }, (_, i) => Park.agent(`f0${i}`, t, free(t))));
  await s.wait(30_000);
  await s.watch(GOES);
  let [most, n, all] = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const r = await s.stage.play({ hz: 60, ms: 30_000 });
    for (let i = 1; i + 59 < r.length; i += 60) {
      const sec = r.slice(i, i + 60);
      all++;
      const w = sec.map((x) => /** @type {[boolean, boolean, boolean]} */ (x.w));
      // a pose begun in the two seconds before is still on its way: to lie down takes the longest, 1.5 s
      const turns = r.slice(Math.max(0, i - 120), i + 60).some((x) => /** @type {boolean[]} */ (x.w)[2]);
      if (turns || w.some((q) => q[0]) || !w.every((q) => q[1])) continue;
      n++;
      most = Math.max(most, sec.filter((x) => x.painted).length);
    }
  }
  await s.watch(null);
  say('free.paints', most, n, `${n} of ${all} seconds`);
});

// ---------------------------------------------------------------- waiting, smoke

piece('wait.guess', async ({ open, say }) => {
  const s = await open();
  await s.many(3);
  await s.until(SEATED, 40, 1000);
  await s.wait(1000);
  const a = await s.who('a00');
  await s.change('a00', () => ({ ...WAITS, waiting: { reason: 'permission', certain: false } }));
  let far = 0;
  for (let i = 0; i < 10; i++) {
    await s.stage.play({ hz: 30, ms: 1500 });
    const b = await s.who('a00');
    far = Math.max(far, Math.hypot(b.x - a.x, b.z - a.z));
  }
  const t = await s.eval("(__park.tags() ?? []).find((q) => q.id === 'a00') ?? null");
  need(t, 'no words over anybody');
  // the sign of a guess: its own level, and no word of certainty
  // … and after three seconds only the mark is left, which has to be in the picture (V012 B2, B3)
  const mark = await s.eval("__park.e().tags.drawn.some((q) => q.a.id === 'a00' && q.level === 'maybeWaiting' && q.brief && q.form.at > 0.5 && q.talk.at > 0.5)");
  const wrong = t.level !== 'maybeWaiting' || !!t.says || !mark;
  say('wait.guess', wrong ? Math.max(far, 1) : far, 1, `"${t.says}", ${t.level}${mark ? ', the mark' : ', no mark'}`);
});

piece('smoke.on smoke.place', async ({ open, say }) => {
  let [on, puffs, far, n] = [0, 0, 0, 0];
  const s = await open();
  await s.many(8);
  await s.until(SEATED, 40, 1000);
  await s.wait(1500);
  for (const id of ['a00', 'a03', 'a05', 'a07']) {
    await s.change(id, () => ({ status: 'error', activity: 'none', lastError: 'made up' }));
    let t = 0;
    let there = { n: 0 };
    /** @type {{ x: number, y: number, z: number } | undefined} */
    let p;
    const near = `(() => { const a = __park.sim().actors.get('${id}'); const s = __park.props('smoke').filter((p) => Math.hypot(p.x - a.x, p.z - a.z) < 1.1); return s[0] ?? null; })()`;
    for (; t < 4 && !there.n; t += 0.1) {
      await s.stage.play({ hz: 60, ms: 100 });
      const q = await s.eval(near);
      p ??= q ?? undefined;
      if (q) there = await s.drawn('smoke', await s.to(q.x, q.y, q.z), 30);
    }
    on = Math.max(on, there.n ? t : 4);
    if (there.n) puffs++;
    const a = await s.who(id);
    if (!p || a.pose[22] < 0.5) continue;
    // a point 0.12 m over the laptop, in the axes of the person
    const [c, q, k] = [Math.cos(a.yaw), Math.sin(a.yaw), a.scale];
    n++;
    far = Math.max(far, there.n ? Math.hypot(p.x - (a.x + a.pose[24] * q * k), p.y - (a.y + (a.pose[23] + 0.12) * k), p.z - (a.z + a.pose[24] * c * k)) : 4);
  }
  need(puffs, 'no smoke is drawn over a laptop');
  say('smoke.on', on, puffs);
  say('smoke.place', far, n);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  hurried: `(e) => { const again = () => { if (e.sim.life(e.now()) === 'work') e.flow(); requestAnimationFrame(again); }; requestAnimationFrame(again); }`,
  haunted: `(e) => { const all = e.sim.actors; let real = new Set(); const mask = (f) => function (...a) { real = new Set([...all.values()].filter((q) => q.outside)); for (const q of real) q.outside = false; try { return f.apply(this, a); } finally { for (const q of real) q.outside = true; } }; for (const k of ['things', 'pick', 'hit']) if (typeof e[k] === 'function') e[k] = mask(e[k]); for (const k of ['step', 'draw', 'at']) e.tags[k] = mask(e.tags[k]); }`,
  lurch: `(e) => { const go = e.sim.step.bind(e.sim); let last = 0; e.sim.step = (dt, now, calm) => { const t = performance.now(); go(t - last > 1500 && last ? 0.1 : Math.min(dt, 0.05), now, calm); if (e.sim.moving || !last) last = t; }; }`,
  snore: `(e) => { const go = window.office.setAgents.bind(window.office); window.office.setAgents = (l) => go(l.map((a) => (a.status === 'idle' ? { ...a, status: 'resting' } : a))); }`
};
