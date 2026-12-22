/** A click on the ground, and me who walks there: the look on the press, the walk, the second press that takes it back. */
import { between, max, speeds } from '../motion.mjs';
import { need, Park } from './park.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const last = (/** @type {Row[]} */ r) => /** @type {Row} */ (r[r.length - 1]);

/** me, for every frame: place, where the face looks, how far the head is bent, on the way */
const ME = '(() => { const m = __park.me(); return m ? { x: m.x, z: m.z, face: m.yaw + m.pose[3] + m.pose[6], bent: m.pose[5], walks: m.way.length > 0, sits: !!m.spot && !m.way.length && m.pose[0] < 0.4 } : null; })()';
const RESTS = '(() => { const m = __park.me(); return m && !m.way.length && m.v === 0; })()';
const turn = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * (180 / Math.PI);
const gap = (/** @type {{ x: number, z: number }} */ a, /** @type {{ x: number, z: number }} */ b) => Math.hypot(a.x - b.x, a.z - b.z);

/** I am alone in the park @param {(o?: import('./park.mjs').Open) => Promise<Park>} open @param {boolean} [fresh] */
export async function alone(open, fresh = true) {
  const s = await open({ query: '&empty=1', fresh });
  await s.people(() => []);
  await s.wait(3000);
  need(await s.me(), 'I am not in the park');
  await s.watch(ME);
  return s;
}
/** a click on the ground, and time after it @param {Park} s @param {Pt} p @param {{ ms: number, hz?: number, second?: number, from?: Pt }} o `second`: ms from letting go to a second press, which the system calls a double click */
export function step(s, p, o) {
  const hands = [{ down: 20, up: 80, path: () => p }];
  if (o.second) hands.push(/** @type {never} */ ({ down: 80 + o.second, up: 140 + o.second, count: 2, path: () => p }));
  return s.stage.play({ hz: o.hz ?? 60, ms: o.ms, hands });
}
/** I sent myself somewhere and stand there @param {Park} s @param {number} x @param {number} z */
async function standAt(s, x, z) {
  await s.eval(`(() => { __park.sim().walkMe(${x}, ${z}); __park.e().select(null); })()`);
  await s.wait(500);
  for (let i = 0; i < 40 && !(await s.eval(RESTS)); i++) await s.wait(500);
  await s.wait(700);
}

/** a row that asks that I stay proves nothing before a click can send me at all @param {Park} s */
async function goes(s) {
  await s.stage.front();
  await s.eval('__park.e().select(null)');
  await s.until(RESTS, 60, 500);
  await s.stage.rest(600);
  await s.watch(ME);
  const from = await s.me();
  const p = await s.lawn(from.x > 2 ? -3.9 : 3.6, from.x > 2 ? 6.2 : 0.9);
  need((await step(s, p, { ms: 900 })).some((q) => q.w.walks), 'a click on the ground sends me nowhere');
}

piece('me.first', async ({ open, say }) => {
  const s = await alone(open);
  let [worst, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const how of ['sitting', 'standing']) {
    if (how === 'standing') await standAt(s, 0.3, 2.6);
    for (const hz of [60, 144]) for (const [x, z] of /** @type {[number, number][]} */ ([[7.2, 0.7], [-3.9, 6.2], [4, 4.5]])) {
      await s.stage.rest(1500);
      const p = await s.lawn(x, z);
      // held, and then drawn away: a look, and no walk after it
      const r = await s.stage.play({ hz, ms: 1000, hands: [{ down: 20, up: 900, path: (ms) => ({ x: p.x + (ms > 700 ? 30 : 0), y: p.y }) }] });
      const on = r.filter((q) => q.t > 20 && q.painted);
      const was = r.filter((q) => q.t <= 20).pop()?.w ?? r[0]?.w;
      const to = Math.atan2(p.gx - was.x, p.gz - was.z);
      const off = turn(was.face, to);
      if (off > 20) n++;
      const k = on.findIndex((q) => off - turn(q.w.face, to) >= 1 && (how === 'standing' || was.bent - q.w.bent > (0.25 * Math.PI) / 180));
      worst = Math.max(worst, off > 20 ? (k < 0 ? 60 : k + 1) : 0);
      if (k !== 0 && off > 20) notes.push(`${how} ${hz}/s: ${k < 0 ? 'never' : k + 1}`);
      await s.stage.front();
    }
  }
  say('me.first', worst, n, notes.join(', ') || 'sitting and standing');
});

piece('me.delay me.there me.mark', async ({ open, say }) => {
  const s = await alone(open);
  let [far, walks, late, clicks, more] = [0, 0, 0, 0, 0];
  let early = Infinity;
  /** @type {string[]} */
  const notes = [];
  const to = [[0.3, 4.1], [7.2, 0.7], [-3.9, 6.2], [3.6, 0.6], [0.3, -4], [4, 4.5], [7.4, 4.6], [-0.5, 0.05], [-3.4, 0.5]];
  for (const [i, [yaw, close]] of [[0, 0], [90, 0], [200, 0], [0, 1], [90, 1], [200, 1], [0, 0], [90, 0], [200, 0]].entries()) {
    const [x, z] = /** @type {[number, number]} */ (to[i]);
    if (close) {
      await s.eval(`__probe.engine().setPose({ yaw: ${(Number(yaw) * Math.PI) / 180}, scale: 2, x: ${x}, y: 0.3, z: ${z} }, 0)`);
      await s.stage.rest(500);
    } else await s.stage.front(yaw);
    const p = await s.lawn(x, z);
    const from = await s.me();
    // what lies around the point while I am still far from it: nothing but grass, before and after
    await s.eval(`void (window.__was = __park.pixels(__park.around(${JSON.stringify({ x: p.x, y: p.y })}, 16)))`);
    const look = async () => s.eval(`(() => { const m = __park.me(), q = __park.to(m.x, 0.6, m.z), k = __park.e().orbit.view.scale / __park.e().orbit.view.dpr; if (Math.hypot(q.x - ${p.x}, q.y - ${p.y}) < 22 + 1.4 * k) return -1; return __park.changed(window.__was, __park.pixels(__park.around(${JSON.stringify({ x: p.x, y: p.y })}, 16)), 24).n; })()`);
    /** @type {number[]} */
    const px = [];
    const r = await s.stage.play({ hz: 60, ms: 700, hands: [{ down: 20, up: 80, path: () => p }], at: [60, 200, 330, 450, 650].map((ms) => ({ ms, do: async () => void px.push(await look()) })) });
    const first = r.find((q) => gap(q.w, from) > 5e-4);
    if (first) {
      clicks++;
      late = Math.max(late, first.t - 80);
      early = Math.min(early, first.t - 80);
    } else notes.push(`click ${i + 1}: I stay where I am`);
    for (let k = 0; k < 40 && !(await s.eval(RESTS)); k++) {
      await s.wait(500);
      px.push(await look());
    }
    await s.wait(700);
    const seen = px.filter((q) => q >= 0);
    if (seen.some((q) => q > 6)) more++;
    const me = await s.me();
    if (gap(me, from) > 0.5) walks++;
    const off = gap(me, { x: p.gx, z: p.gz });
    if (off > far) far = off;
    if (seen.length < 3) notes.push(`click ${i + 1}: hardly looked at the ground`);
  }
  need(clicks, 'a click on the ground sends me nowhere');
  // the one that is further from what is allowed
  say('me.delay', early < 240 ? early : late, clicks, `${early.toFixed(0)} to ${late.toFixed(0)} ms`);
  say('me.there', far, walks, notes.join(', ') || 'yaw 0, 90, 200, whole and close');
  say('me.mark', more, walks, 'pixels of the grass around the point, until I am near');
});

piece('me.back me.camera', async ({ open, say }) => {
  const s = await alone(open);
  let [far, n, off, turned] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  /** @type {[string, number][]} */
  const tries = [['sat', 260], ['sat', 660], ['stood', 260], ['stood', 660], ['walked', 260], ['walked', 660], ['led the duck', 260], ['led the duck', 660], ['stood', 400]];
  for (const [how, ms] of tries) {
    let goal = null;
    if (how === 'stood') await standAt(s, 0.3, 4.1);
    await s.eval('void __probe.engine().setPose({ yaw: 0.7 }, 0)');
    await s.stage.rest(300);
    if (how === 'walked') {
      // from one side of the park to the other
      goal = (await s.me()).x < 2 ? { x: 7.2, z: 0.7 } : { x: -3.9, z: 6.2 };
      await s.eval(`__park.sim().walkMe(${goal.x}, ${goal.z})`);
      await s.stage.rest(900);
    } else if (how === 'led the duck') {
      await s.eval("(() => { const s = __park.sim(), d = __park.props('duck')[0]; for (let i = 0; i < 3; i++) s.touch('duck', 0, d.x, d.z); })()");
      for (let i = 0; i < 30 && !(await s.props('duckWalk')).length; i++) await s.wait(500);
      if (!(await s.props('duckWalk')).length) {
        notes.push('no duck came out');
        continue;
      }
      await s.stage.rest(600);
    }
    const from = await s.me();
    const p = await s.lawn(3.6, 0.9);
    const r = await step(s, p, { ms: 1400 + ms, second: 240 + ms });
    // was I on that other way when the second press came?
    const at = between(r, 80 + 240 + ms - 60, 80 + 240 + ms).pop();
    const went = at && at.w.walks && gap(at.w, how === 'walked' || how === 'led the duck' ? /** @type {Row} */ (r[0]).w : from) > 0.03;
    await s.stage.rest(1500);
    const y = (await s.stage.pose()).yaw;
    if (went) turned++;
    off = Math.max(off, Math.abs(((((y + 180) % 360) + 360) % 360) - 180));
    if (how === 'led the duck') {
      // the round goes on: the duck is still out, and I walk before it
      const on = (await s.props('duckWalk')).length && (await s.me()).play === 'lap';
      if (went) n++;
      if (!on) far = Math.max(far, 1), notes.push(`${ms} ms: the round with the duck is over (${(await s.me()).play}, ${(await s.props('duckWalk')).length} on land)`);
      for (let i = 0; i < 90 && (await s.props('duckWalk')).length; i++) await s.wait(1000);
      continue;
    }
    for (let k = 0; k < 50 && !(await s.eval(RESTS)); k++) await s.wait(500);
    await s.wait(1200);
    const me = await s.me();
    if (went) n++;
    const d = gap(me, goal ?? from);
    if (d > 0.02) notes.push(`${how}, ${ms} ms: ${d.toFixed(2)} m`);
    if (went) far = Math.max(far, d);
  }
  need(n, 'I was never on the way when the second press came');
  await goes(s);
  say('me.back', far, n, notes.join(', '));
  say('me.camera', off, turned);
});

piece('me.double', async ({ open, say }) => {
  const s = await alone(open);
  let [far, n] = [0, 0];
  for (const [x, z] of /** @type {[number, number][]} */ ([[0.3, 4.1], [7.2, 0.7], [-3.9, 6.2], [4, 4.5]])) {
    await s.eval('void __probe.engine().setPose({ yaw: 0.8 }, 0)');
    await s.stage.rest(400);
    const p = await s.lawn(x, z);
    const from = await s.me();
    const r = await s.stage.play({ hz: 60, ms: 3500, hands: Park.clicks(p, { n: 2, gap: 180 }) });
    far = Math.max(far, max(r.map((q) => gap(q.w, from))));
    if (Math.abs(last(r).yaw) < 1) n++;
  }
  await goes(s);
  say('me.double', far, n);
});

piece('me.deselect', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await s.many(4);
  await s.wait(20_000);
  await s.watch(ME);
  need(await s.me(), 'I am not in the park');
  let [bad, n] = [0, 0];
  for (const id of ['a00', 'a01', 'a02', 'a03']) {
    const p = await s.eval(`(() => { const r = __park.e().agentScreenRect('${id}'), b = __park.box(); return { x: b.x + r.x + r.width / 2, y: b.y + r.y + r.height * 0.35 }; })()`);
    await s.click(p);
    await s.stage.rest(500);
    if ((await s.eval('__park.e().selected')) !== id) continue;
    n++;
    const from = await s.me();
    const q = await s.lawn(0.3, 4.1);
    const r = await step(s, q, { ms: 1200 });
    if (gap(last(r).w, from) > 0.01 || r.some((x) => x.w.walks) || (await s.eval('__park.e().selected')) !== null) bad++;
    await s.stage.rest(300);
  }
  await goes(s);
  say('me.deselect', bad, n);
});

piece('me.brake', async ({ open, say }) => {
  const s = await alone(open);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const way of [1, -1, 1, -1]) {
    await s.stage.front();
    const p = await s.lawn(0.3, 4.1);
    const from = await s.me();
    const r = await s.stage.play({ hz: 60, ms: 2400, hands: [
      { down: 20, up: 420, path: (ms) => ({ x: p.x + way * ms * 0.8, y: p.y }) },
      { down: 560, up: 620, path: () => ({ x: p.x + way * 90, y: p.y }) }
    ] });
    const v = speeds(r);
    const before = Math.abs(v[r.findIndex((q) => q.t >= 545)] ?? 0);
    if (before > 5) n++;
    // it stands within the time a brake takes (brake.time), and I stay
    const glides = Math.abs(last(r).yaw - Number(r.find((q) => q.t >= 1100)?.yaw)) > 0.3;
    const walks = gap(last(r).w, from) > 0.01;
    if (glides || walks) bad++, notes.push(walks ? 'I walk' : 'it glides on');
  }
  await goes(s);
  say('me.brake', bad, n, notes.join(', '));
});

piece('select.quiet', async ({ open, say }) => {
  let [bad, least] = [0, Infinity];
  /** @type {string[]} */
  const notes = [];
  for (const page of /** @type {const} */ (['main', 'widget'])) {
    const s = await open({ page, fresh: true });
    await s.stage.rest(500);
    await s.heard();
    let n = 0;
    for (let i = 0; i < 3; i++) {
      const p = await s.stage.empty(0.3 + i * 0.15, 0.75);
      need(await s.eval(`document.elementFromPoint(${p.x}, ${p.y}) === __probe.pageCanvas()`), 'no empty ground');
      await s.click(p);
      await s.stage.rest(700);
      n++;
      const sent = (await s.heard()).filter(([k, v]) => k === 'select' && v === null).length;
      if (page === 'main' ? sent > 0 : sent === 0) bad++, notes.push(`${page}: ${sent} sent`);
    }
    least = Math.min(least, n);
  }
  say('select.quiet', bad, least, notes.join(', '));
});

/** @type {Record<string, string>} */
export const SPOILS = {
  hasty: `(e) => { addEventListener('pointerdown', (q) => { const k = q.target === __probe.pageCanvas() && q.button === 0 && e.pick(q.clientX, q.clientY); if (k && k.kind === 'ground') { e.sim.walkMe(k.x, k.z); e.wake?.(); } }, true); }`,
  onlyme: `(e) => { e.resetView = () => undefined; }`,
  greedy: `(e) => { let p = null; addEventListener('pointerdown', (q) => { p = { x: q.clientX, y: q.clientY }; }, true); addEventListener('pointerup', (q) => { const k = p && Math.hypot(q.clientX - p.x, q.clientY - p.y) < 4 && q.target === __probe.pageCanvas() && e.pick(q.clientX, q.clientY); if (k && k.kind === 'ground') { e.sim.walkMe(k.x, k.z); e.wake?.(); } }); }`,
  chatty: `(e) => { const go = e.emit; if (window.__aoWidgetEngine) { e.emit = function (n, v) { if (n !== 'select' || v !== null) return go.apply(this, arguments); }; return; } let p = null; addEventListener('pointerdown', (q) => { p = q; }, true); addEventListener('pointerup', (q) => { const k = p && Math.hypot(q.clientX - p.clientX, q.clientY - p.clientY) < 4 && q.target === __probe.pageCanvas() && e.pick(q.clientX, q.clientY); if (!k || k.kind === 'ground') Object.getPrototypeOf(e).emit.call(e, 'select', null); }); }`
};
