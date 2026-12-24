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
 *                                                      twenty in which the thread or the card is held for 42 ms,
 *                                                      each time at another moment, against what the browser says
 *                                                      was on the screen. --dir=<folder>: the product instead of
 *                                                      the toy
 *   node scripts/turn-check/selftest.mjs held 42 card  held in this way only (HOLDS)
 *   node scripts/turn-check/selftest.mjs hole 6        an image with an address of 6 MB is shown in the middle of
 *                                                      ten drags: the browser loses a part of its own record. Is
 *                                                      that told, and is no length read from it that nobody saw?
 *
 * Ends with 1 when a spoilt island got through, or the good one did not. In the park a row that the
 * good version does not pass yet proves nothing with a spoilt one: it is told as such, and is wrong too.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { browser, buildRenderer, HERE, OUT, ROOT, serve, sleep, Stage } from './lib.mjs';
import { caught as catches, judgePark, onPage } from './park/judge.mjs';
import { LIMITS as PARK, ROWS as PARK_SCENES, SPOILT as WORSE } from './park/rows.mjs';
import { longestWait, max, owed, tug } from './motion.mjs';
import { began, Incomplete, presented } from './trace.mjs';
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
  card: { what: 'the thread is free, but now and then the card is busy for 60 ms with something that is no picture of the page', scene: 'weight guests costs large', rows: ['gap.max', 'later.gap', 'busy.gap', 'big.fps', 'guests.gap', 'move.gap', 'big.move'] },
  trail: { what: 'what a frame goes on with in a promise takes 25 ms now and then', scene: 'guests costs', rows: ['guests.gap', 'move.gap'] },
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
 * What can keep a picture from the screen. The thread is held (`SPIN`): between two frames, in what a callback
 * goes on with in a promise, or while the page is laid out. Or the thread is free, and the card is busy with
 * something that is no picture of the page (burn.js)
 * @type {Record<string, string>}
 */
const HOLDS = {
  between: 'new Promise((done) => __probe.real.set(() => { SPIN; done(0); }, 0))',
  promise: 'new Promise((done) => requestAnimationFrame(() => void Promise.resolve().then(() => { SPIN; done(0); })))',
  layout: `new Promise((done) => {
    const d = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;left:0;top:0;width:1px;height:1px' }));
    const o = new ResizeObserver(() => { if (d.offsetWidth < 2) return void requestAnimationFrame(() => (d.style.width = '2px')); SPIN; o.disconnect(); d.remove(); done(0); });
    o.observe(d);
  })`,
  card: '__burn.now()'
};
/**
 * A drag of a second, in the middle of which something happens. Two answers that know nothing of each other: what
 * the rows read, and what the browser counts of its own pictures on their way to the screen (trace.mjs `presented`)
 * @param {Stage} s @param {string | undefined} js what happens @param {number} at ms: when
 * @returns {Promise<{ wait: number, screen: number, after: number }>} ms: the longest time between two pictures by the rows and on the screen, and how long after its beat a frame was finished at most
 */
async function drag(s, js, at) {
  const wide = (await s.box()).w * 0.5;
  const p = await s.empty(0.06, 0.88);
  const rows = await s.live({ ms: 1000, witness: true, hands: [{ down: 50, up: 900, path: (t) => ({ x: p.x + tug(t) + wide * (0.5 - Math.cos(t / 764) / 2), y: p.y }) }], at: js ? [{ ms: at, do: () => s.eval(js) }] : [] });
  // from 100 ms after the press on: pictures come all the time
  const zero = began(s.log);
  const on = presented(s.log).filter((t) => t > zero + 200 && t < zero + 850);
  return {
    wait: longestWait(rows, [{ after: owed(rows, 'px'), sure: 850 }]),
    screen: on.length > 20 ? max(on.slice(1).map((t, i) => t - /** @type {number} */ (on[i]))) : NaN,
    after: max(rows.map((r) => (r.done ?? r.t) - r.t))
  };
}
/** a page to drag on: of the toy, or of the product with 15 people @param {import('@playwright/test').Browser} b @param {string} url */
const island = (b, url) => Stage.open(b, built ? `${url}/index.html?e2e=1&freeze=1` : `${url}/toy.html?bad=`, { people: built ? 15 : 0 });
/**
 * The browser loses a part of its own record when one of its events is very large: an image whose address is the
 * image itself. The pictures of that time are not lost, only the news of them is. Then the rig has to say that it
 * does not know, or read what the screen showed. The same image with a short address hurts nobody, and is read.
 * @param {number} mb @returns {Promise<number>} how many were read wrongly
 */
async function hole(mb) {
  const site = await serve(built ? resolve(built) : HERE);
  const b = await browser();
  let [wrong, told] = [0, 0];
  try {
    for (let k = 0; k < 10; k++) {
      const s = await island(b, site.url);
      // noise, which no image gets smaller
      await s.eval(`(async () => { const c = document.createElement('canvas'), n = (c.width = c.height = Math.round(Math.sqrt(${mb} * 1e6 / 4))), g = c.getContext('2d'), d = g.createImageData(n, n); for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, i + 65536)); for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255; g.putImageData(d, 0, 0); window.__address = { short: URL.createObjectURL(await new Promise((r) => c.toBlob(r))), long: c.toDataURL('image/png') }; })()`);
      await sleep(400);
      for (const how of ['short', 'long']) {
        const js = `(() => { const i = new Image(); i.style.cssText = 'position:fixed;right:10px;top:60px;width:300px'; i.src = __address.${how}; document.body.append(i); })()`;
        /** @type {string} */
        let said;
        let bad = false;
        try {
          const { wait, screen } = await drag(s, js, 400 + k * 5.3);
          // a beat more than the screen is allowed: a page can have a picture in reserve, and nobody can count on that
          bad = !(wait > screen - 2 && wait < screen + 19);
          said = `the rows ${wait} ms, the screen ${screen.toFixed(1)} ms`;
        } catch (err) {
          if (!(err instanceof Incomplete)) throw err;
          said = err.message;
          if (how === 'long') told++;
          else bad = true;
        }
        if (bad) wrong++;
        console.log(`${bad ? 'WRONG' : ' ok '} ${how} address: ${said}`);
        await sleep(400);
      }
      await s.close();
    }
    if (!told) wrong++, console.log('WRONG the browser lost nothing of its record: this shows nothing');
    else console.log(`     told as incomplete: ${told} of 10`);
  } finally {
    await b.close();
    site.close();
  }
  return wrong;
}
/**
 * A hold-up in the middle of a drag, each time at another moment and in another place: is it always seen, and is
 * a drag without one never taken for one? The rows may be the stricter ones where the thread is held: a page can
 * have a picture in reserve, and nobody can count on that.
 * Never the other way round. Work on the card is a loss only when the screen stood still: the thread was free,
 * so there is nothing else the rows could go by, and a loss that the screen does not know is a false alarm.
 * Twenty pages, on each of them first a drag as it comes, then one with a hold-up.
 * @param {number} ms @param {string[]} kinds of HOLDS @returns {Promise<number>} how many were read wrongly
 */
async function held(ms, kinds) {
  for (const k of kinds) if (!HOLDS[k]) throw new Error(`nothing is held in "${k}": ${Object.keys(HOLDS).join(', ')}`);
  const site = await serve(built ? resolve(built) : HERE);
  const b = await browser();
  let wrong = 0;
  try {
    /** @type {{ how: string, wait: number, screen: number }[]} */
    const all = [];
    for (let k = 0; k < 20; k++) {
      const s = await island(b, site.url);
      const kind = /** @type {string} */ (kinds[k % kinds.length]);
      let card = 0;
      if (kind === 'card') {
        await s.eval(readFileSync(join(HERE, 'burn.js'), 'utf8'));
        card = await s.eval(`__burn.ready(${ms})`);
        await sleep(400);
      }
      for (const how of ['', kind]) {
        const x = { how, ...(await drag(s, HOLDS[how]?.replace('SPIN', `const t = __probe.realNow(); while (__probe.realNow() - t < ${ms})`), 400 + k * 5.3)) };
        all.push(x);
        if (flags.has('--log')) console.log(`     ${how || 'as it comes'}${how && card ? ` (${card.toFixed(0)} ms)` : ''}: the rows ${x.wait} ms, the screen ${x.screen.toFixed(1)} ms; finished after its beat by at most ${x.after.toFixed(1)} ms`);
        await sleep(400);
      }
      await s.close();
    }
    const over = (/** @type {number} */ v) => !(v <= 20);
    const good = all.filter((x) => !x.how);
    const bad = all.filter((x) => x.how);
    const read = (/** @type {typeof all} */ v, /** @type {'wait' | 'screen'} */ k) => [...new Set(v.map((x) => Math.round(x[k])))].sort((p, q) => p - q).map((w) => `${v.filter((x) => Math.round(x[k]) === w).length} x ${w}`).join(', ');
    const missed = bad.filter((x) => over(x.screen) && !over(x.wait));
    // the thread was free all the time: only the screen can have lost something
    const alarms = bad.filter((x) => x.how === 'card' && over(x.wait) && !over(x.screen));
    // … and when the screen never stood still nothing was shown of the card
    const lost = bad.filter((x) => x.how === 'card' && over(x.screen)).length;
    wrong = good.filter((x) => over(x.wait)).length + missed.length + alarms.length + (ms >= 34 ? bad.filter((x) => x.how !== 'card' && !over(x.wait)).length : 0) + (kinds.includes('card') && !lost ? 1 : 0);
    console.log(`${wrong ? 'WRONG' : ' ok '} held ${ms} ms on ${built ? 'the product' : 'the toy island'}`);
    for (const how of kinds) {
      const v = bad.filter((x) => x.how === how);
      console.log(`     ${how}: ${v.filter((x) => over(x.wait)).length} of ${v.length} caught (${read(v, 'wait')} ms); the screen stood longer than a beat in ${v.filter((x) => over(x.screen)).length} (${read(v, 'screen')} ms), ${v.filter((x) => missed.includes(x)).length} of them not caught${how === 'card' ? `; ${alarms.length} taken for a loss although the screen lost nothing` : ''}`);
    }
    console.log(`     as they come: ${good.filter((x) => over(x.wait)).length} of ${good.length} taken for one (${read(good, 'wait')} ms; the screen ${read(good, 'screen')} ms)`);
  } finally {
    await b.close();
    site.close();
  }
  return wrong;
}
if (asked[0] === 'held') process.exit((await held(Number(asked[1] ?? 42), asked.length > 2 ? asked.slice(2) : Object.keys(HOLDS))) ? 1 : 0);
if (asked[0] === 'hole') process.exit((await hole(Number(asked[1] ?? 6))) ? 1 : 0);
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
