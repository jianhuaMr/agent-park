#!/usr/bin/env node
/**
 * Proof that the rig can fail, and that its limits can be met. On the toy island (toy.js): the good one
 * passes every row; each spoilt one is caught by the rows that are there for it.
 *
 *   node scripts/turn-check/selftest.mjs               all (a quarter of an hour)
 *   node scripts/turn-check/selftest.mjs good light    some of them
 *
 *   node scripts/turn-check/selftest.mjs park          what lives in the park (park/rows.mjs), on the renderer as
 *                                                      it is built now: every spoilt version, simulation and page
 *   node scripts/turn-check/selftest.mjs park flags    those of one scene, of one row, or by name;
 *                                                      --dir=<folder>: a renderer that is built already
 *
 *   node scripts/turn-check/selftest.mjs held 42       the reading of time itself: twenty drags as they come and
 *                                                      twenty in which the thread is held for 42 ms, each time at
 *                                                      another moment. --dir=<folder>: the product instead of the toy
 *
 * Ends with 1 when a spoilt island got through, or the good one did not. In the park a row that the
 * good version does not pass yet proves nothing with a spoilt one: it is told as such, and is wrong too.
 */
import { join, resolve } from 'node:path';
import { browser, buildRenderer, HERE, OUT, ROOT, serve, sleep, Stage } from './lib.mjs';
import { caught as catches, judgePark, onPage } from './park/judge.mjs';
import { LIMITS as PARK, ROWS as PARK_SCENES, SPOILT as WORSE } from './park/rows.mjs';
import { longestWait, max, owed, tug } from './motion.mjs';
import { judge, ROWS, table } from './run.mjs';

/** @typedef {import('./limits.mjs').Id} Id */
/** what is wrong with it, the scene (or scenes) that show it, the rows that must miss @type {Record<string, { what: string, scene: string, rows: Id[] }>} */
const SPOILT = {
  light: { what: 'a light camera that follows the hand 1:1', scene: 'pulls', rows: ['start.normal', 'yank.gain', 'top.max', 'first.amount', 'speed.jumps'] },
  fast: { what: 'a spin of 400 degrees a second', scene: 'pulls', rows: ['top.max'] },
  slow: { what: 'now and then a frame of 40 ms', scene: 'weight', rows: ['cost.max', 'gap.max'] },
  heavy: { what: 'a picture that is too much for the card', scene: 'weight', rows: ['cost.median', 'cost.p95'] },
  swim: { what: 'strokes that lie on the screen and swim over the island', scene: 'pictures', rows: ['strokes.slide', 'strokes.creep'] },
  flicker: { what: 'strokes that tremble', scene: 'pictures', rows: ['still.flicker'] },
  pop: { what: 'softer in motion, sharp again at rest', scene: 'pictures', rows: ['rest.pop', 'size.turning'] },
  steady: { what: 'held at 30 pictures a second', scene: 'pulls', rows: ['frames.turn'] },
  twice: { what: 'a picture for every mouse report as well', scene: 'pulls', rows: ['paints.frame'] },
  hardcap: { what: 'the top speed cut off', scene: 'pulls', rows: ['top.soft'] },
  bounce: { what: 'springs that swing', scene: 'pulls', rows: ['follow.back'] },
  late: { what: 'answers two reports late', scene: 'pulls', rows: ['first.frame'] },
  perframe: { what: 'moves by the frame, not by the time', scene: 'pulls', rows: ['rates.end'] },
  timed: { what: 'flights of a fixed length', scene: 'flights', rows: ['fly.timed', 'top.max'] },
  wall: { what: 'hard ends', scene: 'direct', rows: ['pitch.over', 'zoom.over'] },
  awake: { what: 'paints when nothing moves', scene: 'quiet', rows: ['idle.paints'] },
  upload: { what: 'makes a shader during the first drag', scene: 'weight', rows: ['first.uploads'] },
  stumble: { what: 'for a tenth of every second no picture is made, although the page is free', scene: 'weight guests costs large', rows: ['gap.max', 'later.gap', 'busy.gap', 'big.fps', 'guests.gap', 'move.gap', 'big.move'] },
  freeze: { what: 'the thread stands still for 42 ms now and then, between two pictures', scene: 'weight guests costs large', rows: ['gap.max', 'later.gap', 'busy.gap', 'big.fps', 'guests.gap', 'move.gap', 'big.move'] },
  once: { what: 'the thread stands still for 42 ms now and then on every third page only, the others are good', scene: 'weight', rows: ['gap.max', 'later.gap', 'big.fps', 'busy.gap'] },
  tardy: { what: 'Home, the wheel and a double click are answered after 300 ms', scene: 'costs large', rows: ['move.gap', 'big.move'] },
  // not later.gap: that hand takes hold of an island that still runs out, and its pictures go on
  grab: { what: 'the first 95 ms of a pull are lost', scene: 'weight guests costs large', rows: ['gap.max', 'busy.gap', 'big.fps', 'guests.gap', 'move.gap', 'big.move'] }
};
const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
/** --dir=<folder>: a renderer that is built already; --log: tell what the scenes do */
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
const built = [...flags].find((a) => a.startsWith('--dir='))?.slice(6);
/** the spoilt versions of the park @param {string[]} which scenes, rows, or names @returns {Promise<number>} how many got through */
async function park(which) {
  const names = Object.keys(WORSE).filter((n) => !which.length || which.includes(n) || WORSE[n]?.rows.some((id) => which.includes(id) || which.some((s) => PARK_SCENES[s]?.includes(id))));
  if (!names.length) throw new Error(`nothing called ${which.join(', ')} in park/rows.mjs`);
  const dir = built ? resolve(built) : join(OUT, 'build');
  if (!built) await buildRenderer(ROOT, dir);
  const at = await serve(dir);
  const window = await browser();
  let through = 0;
  /** @param {string} name */
  const rowsOf = (name) => /** @type {{ rows: string[] }} */ (WORSE[name]).rows.filter((id) => !which.length || which.includes(name) || which.includes(id) || which.some((s) => PARK_SCENES[s]?.includes(id)));
  const log = (/** @type {string} */ s) => void (flags.has('--log') && console.log(s));
  /** @param {string} id @param {import('./park/judge.mjs').Judged} r */
  const told = (id, r) => Object.entries(r.halves).map(([half, q]) => `${half} ${Number.isFinite(q.value) ? +q.value.toFixed(3) : 'none'}${q.seen >= (PARK[id]?.witness.min ?? 1) ? '' : q.seen ? ` (seen only ${q.seen} times)` : ' (nothing seen)'}${q.note ? ` (${q.note})` : ''}`).join('; ');
  try {
    // first the product as it is: a row it misses by itself is not shown to catch anything
    const good = await judgePark(window, { url: at.url, root: ROOT, rows: [...new Set(names.flatMap(rowsOf))], pictures: join(OUT, 'spoilt-not'), log });
    for (const name of names) {
      const rows = rowsOf(name);
      const found = await judgePark(window, { url: at.url, root: ROOT, rows, spoilt: name, pictures: join(OUT, `spoilt-${name}`), log });
      for (const [id, r] of found) {
        const as = /** @type {import('./park/judge.mjs').Judged} */ (good.get(id));
        const caught = catches(id, r) && (PARK[id]?.by === 'sim' || onPage(name));
        if (!caught || !as.ok) through++;
        const verdict = !as.ok ? 'proves NOTHING, the good version misses it too' : caught ? 'caught' : 'NOT caught';
        console.log(`${caught && as.ok ? ' ok ' : 'WRONG'} ${name}, ${WORSE[name]?.what}: ${id} ${verdict}: ${told(id, r)}; not spoilt: ${told(id, as)}`);
      }
    }
  } finally {
    await window.close();
    at.close();
  }
  return through;
}
/**
 * A hold-up of the thread from outside of every picture, in the middle of a drag: is it always seen, and is a
 * drag without one never taken for one? From about two beats of the screen on (34 ms at 60) it always costs a
 * picture; a shorter one does only when the next picture is not finished within its own beat any more.
 * @param {number} ms @returns {Promise<number>} how many were read wrongly
 */
async function held(ms) {
  const site = await serve(built ? resolve(built) : HERE);
  const b = await browser();
  let wrong = 0;
  try {
    const s = await Stage.open(b, built ? `${site.url}/index.html?e2e=1&freeze=1` : `${site.url}/toy.html?bad=`, { people: built ? 15 : 0 });
    const wide = (await s.box()).w * 0.5;
    /** @type {{ wait: number, told: number, lost: boolean }[][]} */
    const all = [[], []];
    for (let k = 0; k < 40; k++) {
      const hold = k % 2 === 1;
      const p = await s.empty(0.06, 0.88);
      const rows = await s.live({
        ms: 1300,
        hands: [{ down: 50, up: 1200, path: (t) => ({ x: p.x + tug(t) + wide * (0.5 - Math.cos(t / 764) / 2), y: p.y }) }],
        // a timer of the browser's own, which no row weighs as page code
        at: hold ? [{ ms: 600 + (k >> 1) * 5.3, do: () => s.eval(`new Promise((done) => __probe.real.set(() => { const t = __probe.realNow(); while (__probe.realNow() - t < ${ms}); done(0); }, 0))`) }] : []
      });
      const mine = rows.filter((r) => r.t > 100 && r.t < 1150);
      // a picture is lost when a frame was finished after the next beat, or left out
      const lost = mine.some((r) => /** @type {number} */ (r.done) - r.t > 16.8 || r.gap > 20);
      const wait = longestWait(rows, [{ after: owed(rows, 'px'), sure: 1150 }]);
      all[hold ? 1 : 0]?.push({ wait, told: max(mine.map((r) => r.gap)), lost });
      // more than the hold-up explains: say what it was, the machine may have been busy with something else
      if (!(wait <= (hold ? ms + 25 : 20))) console.log(`     drag ${k}${hold ? ', held' : ''}: ${wait} ms; frames ${rows.length}, longest between them ${max(rows.map((r) => r.gap)).toFixed(1)} ms, latest after its beat ${max(rows.map((r) => (r.done ?? r.t) - r.t)).toFixed(1)} ms, longest of the page's own ${max(rows.map((r) => r.cpu)).toFixed(1)} ms, first px owed at ${owed(rows, 'px').toFixed(0)} ms, turned ${((rows[rows.length - 1]?.yaw ?? 0) - (rows[0]?.yaw ?? 0)).toFixed(1)} degrees`);
      await sleep(700);
    }
    const [good = [], bad = []] = all;
    const read = (/** @type {typeof good} */ v) => [...new Set(v.map((x) => x.wait))].sort((p, q) => p - q).map((w) => `${v.filter((x) => x.wait === w).length} x ${w}`).join(', ');
    const taken = good.filter((x) => !(x.wait <= 20)).length;
    const caught = bad.filter((x) => x.wait > 20).length;
    wrong = taken + bad.filter((x) => (ms >= 34 || x.lost) && !(x.wait > 20)).length;
    console.log(`${wrong ? 'WRONG' : ' ok '} held ${ms} ms on ${built ? 'the product' : 'the toy island'}: ${caught} of ${bad.length} caught (${read(bad)} ms), ${bad.filter((x) => x.lost).length} lost a picture; by the time told with the frames ${bad.filter((x) => x.told > 20).length} of ${bad.length}; ${taken} of ${good.length} drags without it taken for one (${read(good)} ms)`);
  } finally {
    await b.close();
    site.close();
  }
  return wrong;
}
if (asked[0] === 'held') process.exit((await held(Number(asked[1] ?? 42))) ? 1 : 0);
if (asked[0] === 'park') process.exit((await park(asked.slice(1))) ? 1 : 0);
const names = asked.length ? asked : ['good', ...Object.keys(SPOILT)];
const site = await serve(HERE);
const b = await browser();
let wrong = 0;
try {
  for (const name of names) {
    const s = SPOILT[name];
    if (!s && name !== 'good') throw new Error(`no island ${name}: good, ${Object.keys(SPOILT).join(', ')}`);
    const scenes = s ? s.scene.split(' ') : Object.keys(ROWS).filter((x) => x !== 'widget' && !(x in PARK_SCENES));
    const found = await judge(b, { main: `${site.url}/toy.html?bad=${s ? name : ''}`, scenes, pictures: join(OUT, `toy-${name}`) });
    const missed = found.filter((f) => !f.ok);
    if (!s) {
      const ok = !missed.length;
      if (!ok) wrong++;
      console.log(`${ok ? ' ok ' : 'WRONG'} good: ${found.length - missed.length} of ${found.length} rows passed${ok ? '' : `\n${table(missed)}`}`);
      continue;
    }
    // only a number counts as caught: a scene that broke off proves nothing
    const caught = s.rows.filter((id) => missed.some((f) => f.id === id && !Number.isNaN(f.value)));
    const ok = caught.length === s.rows.length;
    if (!ok) wrong++;
    console.log(`${ok ? ' ok ' : 'WRONG'} ${name}: ${s.what}; ${ok ? 'caught' : `NOT caught by ${s.rows.filter((r) => !caught.includes(r)).join(', ')}`}\n${table(found.filter((f) => s.rows.some((r) => r === f.id)))}${missed.length > caught.length ? `\n      also: ${missed.filter((f) => !s.rows.some((r) => caught.includes(r) && r === f.id)).map((f) => f.id).join(', ')}` : ''}`);
  }
} finally {
  await b.close();
  site.close();
}
process.exit(wrong ? 1 : 0);
