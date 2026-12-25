/**
 * The group photo: the button, the people under the tree as the picture shows them, the image itself
 * (its pixels, and what was written on it), the count of the day, the way into a file, the words.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { longestWait, max, owed, tug } from '../motion.mjs';
import { need, Park } from './park.mjs';
import { SEATED } from './steps.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * In the page: what is written on which canvas (also by way of another canvas, or handed to a
 * worker), which of them became an image, and how the finished image looks.
 */
const SHOT = `(() => {
  if (window.__shot) return;
  const on = new WeakMap();
  const S = (window.__shot = { made: 0, words: [], sent: [], encodes: 0 });
  const of = (c) => on.get(c) ?? (on.set(c, []), on.get(c));
  for (const K of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D].filter(Boolean)) {
    for (const n of ['fillText', 'strokeText']) { const go = K.prototype[n]; K.prototype[n] = function (t) { const l = of(this.canvas); if (l.length < 4000) l.push(String(t)); return go.apply(this, arguments); }; }
    const draw = K.prototype.drawImage;
    K.prototype.drawImage = function (from) { const l = on.get(from); if (l && from !== this.canvas) { const m = of(this.canvas); if (m.length < 4000) m.push(...l.slice(0, 400)); } return draw.apply(this, arguments); };
  }
  // what the page made, or what a spoilt version makes of it
  const got = (c) => { const q = window.__onCard && c.width > 1500 ? window.__onCard(c, c.getContext('2d'), () => on.delete(c)) : c; S.words = [...(on.get(q) ?? [])]; S.encodes++; return q; };
  const blob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function () { return blob.apply(got(this), arguments); };
  if (window.OffscreenCanvas) { const go = OffscreenCanvas.prototype.convertToBlob; OffscreenCanvas.prototype.convertToBlob = function () { return go.apply(got(this), arguments); }; }
  // the card goes to another thread as a picture: this is where it leaves the page
  const picture = window.createImageBitmap;
  window.createImageBitmap = function (c, ...o) { return picture.call(window, c instanceof HTMLCanvasElement ? got(c) : c, ...o); };
  const walk = (v, d = 0) => { if (typeof v === 'string') S.sent.push(v); else if (v && typeof v === 'object' && d < 5 && !ArrayBuffer.isView(v)) for (const q of Object.values(v)) walk(q, d + 1); };
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (m) { walk(m); return post.apply(this, arguments); };
  // … or it is made there altogether, and only the finished image comes back: a spoilt version gets at it here,
  // and on the thread of the page. Without one the answer goes through as it is
  const back = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
  const again = async (png) => { const i = await picture.call(window, png), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return new Promise((done) => blob.call(got(c), done, 'image/png')); };
  Object.defineProperty(Worker.prototype, 'onmessage', { ...back, set(f) { back.set.call(this, f && function (e) { if (!window.__onCard || !(e.data instanceof Blob)) return f.call(this, e); void again(e.data).then((data) => f.call(this, new MessageEvent('message', { data }))); }); } });
  S.img = () => document.querySelector('[data-testid="photo-preview"] img');
  /** the image: its size, how much of a ring around it is plain paper on each side, dark strokes in the foot left and right */
  S.look = () => {
    const i = S.img();
    if (!i || !i.complete || !i.naturalWidth) return null;
    const c = document.createElement('canvas'), w = (c.width = i.naturalWidth), h = (c.height = i.naturalHeight);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(i, 0, 0);
    const read = (x, y, a, b) => g.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(a)), Math.max(1, Math.round(b))).data;
    const plain = (d) => { let n = 0; for (let k = 0; k < d.length; k += 4) if (Math.min(d[k], d[k + 1], d[k + 2]) > 225) n++; return n / (d.length / 4); };
    const dark = (d) => { let n = 0; for (let k = 0; k < d.length; k += 4) if ((d[k] + d[k + 1] + d[k + 2]) / 3 < 170) n++; return n; };
    const [m, t] = [w * 0.004, w * 0.012];
    return { w, h, paper: [read(0 + m, m, w - 2 * m, t), read(m, m, t, h - 2 * m), read(w - m - t, m, t, h - 2 * m), read(m, h - m - t, w - 2 * m, t)].map(plain), left: dark(read(w * 0.04, h * 0.885, w * 0.42, h * 0.09)), right: dark(read(w * 0.54, h * 0.885, w * 0.42, h * 0.09)) };
  };
})()`;

const by = (/** @type {string} */ id) => `document.querySelector('[data-testid="${id}"]')`;
/** the middle of something of the page that the mouse can press @param {Park} s @param {string} js @returns {Promise<Pt | null>} */
const spot = (s, js) => s.eval(`(() => { const b = ${js}; if (!b) return null; const r = b.getBoundingClientRect(); const p = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; return r.width && b.contains(document.elementFromPoint(p.x, p.y)) ? p : null; })()`);
/** @param {Park} s @param {string} id */
async function press(s, id) {
  const p = await spot(s, by(id));
  need(p, `no ${id} to press`);
  await s.click(/** @type {Pt} */ (p));
}
/** the count of the day, as the main process sends it @param {Park} s @param {number | null | undefined} n */
const finished = (s, n) => s.eval(`(() => { const o = window.office, m = o.simulation, t = m.stats(); o.emit('agents:update', { seq: ++m.seq, full: m.list(), stats: { ...t, today: { ...t.today, finished: ${n ?? 'undefined'} } } }); })()`);
const READY = `${by('photo-take')}?.getAttribute('aria-disabled') === 'false'`;

/** the button is pressed, and all come together @param {Park} s @param {boolean} [must] without anybody who comes there is nothing to look at */
async function gather(s, must = true) {
  await s.eval(SHOT);
  await press(s, 'open-photo');
  await s.rest(200);
  need(await s.eval(`!!${by('photo-bar')}`), 'the button opens nothing');
  if (must) need(await s.eval("typeof __park.e().gather === 'function'"), 'nobody comes together');
  if (s.o.live) return void (await s.until(READY, 14));
  await s.skip(9000);
  need(await s.until(READY, 8) < 9, 'the shutter never opens');
  if (must) need(await s.eval("__park.actors().filter((a) => a.play?.kind === 'photo').length"), 'nobody comes together');
}
/** the shutter; the image, and what was written on it @param {Park} s @param {number | null} [n] the count of the day @returns {Promise<{ w: number, h: number, paper: number[], left: number, right: number, words: string }>} */
async function shoot(s, n) {
  await finished(s, n);
  await s.rest(60);
  await s.eval('void ((__shot.words = []), (__shot.sent = []))');
  await press(s, 'photo-take');
  /** @type {any} */
  let look = null;
  for (let k = 0; k < 80 && !look; k++) {
    // the image is made beside the clock of the page
    await sleep(40);
    if (!s.o.live) await s.stage.play({ hz: 60, ms: 50 });
    look = await s.eval('__shot.look()');
  }
  need(look, 'no image');
  return { ...look, words: [...(await s.eval('__shot.words')), '|', ...(await s.eval('__shot.sent'))].join('') };
}
/** the photo is over @param {Park} s @param {string} how testid, or a key */
async function leave(s, how) {
  if (how === 'Escape') await s.stage.key('Escape');
  else await press(s, how);
  await s.rest(300);
}

// ---------------------------------------------------------------- the button

piece('photo.button', async ({ open, say }) => {
  const s = await open({ fresh: true });
  const count = () => s.eval(`(() => { const all = [...document.querySelectorAll('button, [role="button"]')].filter((b) => /合影|拍照|group photo|take photo/i.test((b.getAttribute('aria-label') ?? '') + ' ' + b.innerText + ' ' + b.title) && b.getBoundingClientRect().width > 0); return { by: all.filter((b) => b.closest('.ao-office-corner')?.querySelector('.ao-office-controls')).length, n: all.length }; })()`);
  const park = await count();
  let bad = Math.abs(park.by - 1) + (park.n - park.by);
  // the pixel office, chosen in the settings
  const was = await s.eval('__park.e().constructor.name');
  await s.eval("(async () => { const o = window.office; const have = (await o.getSettings?.()) ?? {}; await (o.updateSettings ?? o.setSettings)?.call(o, { ...(o.updateSettings ? {} : have), place: 'office' }); })()");
  await sleep(300);
  await s.stage.rest(1500);
  const other = await s.eval("(() => { const e = __probe.engine(); return !(e.gpu && e.orbit); })()");
  const office = await count();
  bad += office.n;
  say('photo.button', bad, (was ? 1 : 0) + (other ? 1 : 0), `park ${park.by} beside the camera controls, ${park.n} in all; pixel office ${other ? office.n : 'did not open'}`);
  await s.eval("(async () => { await window.office.updateSettings?.({ place: 'park' }); })()");
});

// ---------------------------------------------------------------- the people

/** the faces of the group, as the picture shows them @param {number} hip where a pose keeps the height of the hips */
const FACES = (hip) => `__park.faces(__park.actors().filter((a) => a.play?.kind === 'photo'), ${hip})`;

/** the view goes there and comes to rest, as when a hand lets go @param {Park} s @param {number} yaw @param {number} pitch degrees */
async function rest(s, yaw, pitch) {
  await s.eval(`__park.e().setPose({ yaw: ${(yaw * Math.PI) / 180}, pitch: ${(pitch * Math.PI) / 180} }, 500)`);
  await s.stage.play({ hz: 30, ms: 300 });
  await s.until('!__park.e().orbit.around.busy && !__park.e().orbit.tilt.busy', 6, 300);
  await s.stage.play({ hz: 30, ms: 200 });
  // whoever has to take another place gets there
  await s.skip(5000);
}

piece('photo.faces', async ({ open, say, map }) => {
  const hip = (await map()).P.hipY;
  let [worst, n, least] = [0, 0, 1];
  /** @type {string[]} */
  const notes = [];
  for (const work of [15, 24]) {
    const s = await open({ query: '&empty=1', fresh: true });
    await s.many(work);
    await s.skip(25_000);
    await gather(s);
    const views = work === 15 ? [21, 34].flatMap((p) => [0, 60, 90, 180, 270].map((y) => [y, p])) : Array.from({ length: 18 }, (_, i) => [i * 20, 20.5]);
    for (const [yaw, pitch] of /** @type {[number, number][]} */ (views)) {
      await rest(s, yaw, pitch);
      // the row is about people who stand: the engine says when. Not within the 8 s after which the shutter opens anyway is a miss of its own
      if ((await s.until(STAND, 2.5)) > 2.5) worst = Math.max(worst, 1), notes.push(`${work} at work, yaw ${yaw}: they do not stand after 8 s`);
      const faces = /** @type {{ id: string, seen: number }[]} */ (await s.eval(FACES(hip)));
      n += faces.length;
      least = Math.min(least, ...faces.map((f) => f.seen));
      const bad = faces.filter((f) => f.seen < 0.5);
      worst = Math.max(worst, bad.length);
      if (bad.length) notes.push(`${work} at work, yaw ${yaw}: ${bad.map((f) => `${f.id} ${(f.seen * 100).toFixed(0)}%`).join(' ')}`);
    }
  }
  say('photo.faces', worst, n, `${notes.slice(0, 4).join('; ')}${notes.length ? '; ' : ''}of the least seen face ${(least * 100).toFixed(0)}%`);
});

/** which place everybody of the group has */
const PLACES = "Object.fromEntries(__park.actors().filter((a) => a.play?.kind === 'photo').map((a) => [a.id, (a.play.spot ?? a.goal)?.x.toFixed(2) + ' ' + (a.play.spot ?? a.goal)?.z.toFixed(2)]))";
/** … and where they really are */
const WHERE = "Object.fromEntries(__park.actors().filter((a) => a.play?.kind === 'photo').map((a) => [a.id, [a.x, a.z]]))";
/** who is in one of the two groups only @param {object} a @param {object} b */
const away = (a, b) => Object.keys({ ...a, ...b }).filter((id) => !(id in a && id in b)).length;
/** who has another place @param {Record<string, string>} a @param {Record<string, string>} b */
const other = (a, b) => Object.keys(a).filter((id) => id in b && a[id] !== b[id]).length;
/** who has moved, by more than 5 cm @param {Record<string, Two>} a @param {Record<string, Two>} b @typedef {[x: number, z: number]} Two */
const strayed = (a, b) => Object.entries(a).filter(([id, [x, z]]) => b[id] && Math.hypot(b[id][0] - x, b[id][1] - z) > 0.05).length;

/**
 * The same faces from the places where they stand, once all of them have turned to where the camera is now. The
 * product decides about new places in the picture in which the island has come to rest, for a group that looks
 * here; on the screen they still look to where the camera was, and an arm or the hair of somebody turned
 * otherwise hides another part. Within one moment they are turned, painted and turned back: nothing goes on
 * @param {number} hip
 */
const TURNED = (hip) => `(() => { const who = __park.actors().filter((a) => a.play?.kind === 'photo'), to = __park.e().getPose().yaw + Math.PI / 4, was = who.map((a) => a.yaw); for (const a of who) a.yaw = to; try { return __park.faces(who, ${hip}); } finally { who.forEach((a, i) => (a.yaw = was[i])); __park.paint(); } })()`;
/** the engine says that all of them stand and look here: it tells the page with this, and the shutter opens */
const STAND = "__park.heard.findLast(([n]) => n === 'gathered')?.[1] === true";
/** how far each of them looks past the viewer, body, shoulders and head, degrees @param {{ torsoY: number, headY: number }} P */
const PAST = (P) => `(() => { const to = __park.e().getPose().yaw + Math.PI / 4; return __park.actors().filter((a) => a.play?.kind === 'photo').map((a) => { const d = a.yaw + a.pose[${P.torsoY}] + a.pose[${P.headY}] - to; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; }); })()`;
/** a face that shows less than that may be read either way: the product goes by the round of an average head, this rig by the pixels */
const CLEAR = 0.6;
/** degrees from above, for the turns in which nobody hides anybody */
const STEEP = 60;

piece('photo.steady', async ({ open, say, map, log }) => {
  const { P } = await map();
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(15);
  await s.skip(25_000);
  await gather(s);
  await s.stage.rest(1500);
  let [bad, turns, hid, clear] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  /** @param {number} n @param {string} what */
  const count = (n, what) => void (n && ((bad += n), notes.push(`${n} ${what}`)));
  /** @typedef {{ id: string, seen: number }[]} Faces @param {Faces} f */
  const least = (f) => Math.min(...f.map((q) => q.seen));
  const hidden = (/** @type {Faces} */ f) => f.filter((q) => q.seen < 0.5).length;
  const told = (/** @type {Faces} */ f) => `the least seen face ${(least(f) * 100).toFixed(1)}%, ${hidden(f)} hidden`;
  /** the group on the screen, faces and where they look */
  const look = async () => {
    const faces = /** @type {Faces} */ (await s.eval(FACES(P.hipY)));
    const past = /** @type {number[]} */ (await s.eval(PAST(P)));
    return { faces, past: past.filter((d) => d > 20).length, most: Math.max(...past) };
  };
  /** a hand turns the island and lets go, and the group is left alone for a while */
  const turn = async () => {
    const from = await s.stage.empty(0.06, 0.9);
    // the old places are read in the very first picture that stands, before anybody can have left them
    await s.eval(`void (window.__rest = { was: null, moved: false, faces: null })`);
    await s.watch(`(() => { const R = __rest, y = __park.e().getPose().yaw, on = ${PLACES}; const goes = R.was !== null && Math.abs(y - R.was) > 1e-6; R.was = y; if (goes) R.moved = true; else if (R.moved && !R.faces && !__park.e().orbit.around.busy) { const w = __probe.S.watch; __probe.S.watch = null; R.faces = ${TURNED(P.hipY)}; __probe.S.watch = w; } return { on, goes, done: !!R.faces }; })()`);
    const a = await s.stage.play({ hz: 60, ms: 4200, hands: [{ down: 20, up: 1500, path: (ms) => ({ x: from.x + 560 * (0.5 - Math.cos((Math.PI * Math.min(ms, 1400)) / 1400) / 2), y: from.y }) }] });
    await s.watch(null);
    const turned = Math.abs(/** @type {Row} */ (a[a.length - 1]).yaw - /** @type {Row} */ (a[0]).yaw);
    const stood = a.findIndex((r) => r.w.done);
    need(stood > 0, 'the view never comes to rest');
    const before = /** @type {Faces} */ (await s.eval('__rest.faces'));
    const first = /** @type {Row} */ (a[0]).w.on;
    count(max(a.slice(0, stood).map((r) => other(first, r.w.on))), 'on the way');
    // whether they went to other places or only turned: the next look is at a group that is done
    const took = await s.until(STAND, 12);
    count(took > 12 ? 1 : 0, 'time they never stand and look here');
    const now = await s.eval(PLACES);
    const after = other(first, now);
    const one = await look();
    // from then on they stay as they are: whoever looks for the right moment has a group that keeps still
    const at = await s.eval(WHERE);
    await s.watch(WHERE);
    const still = (await s.stage.play({ hz: 30, ms: 6000 })).map((r) => r.w);
    await s.watch(null);
    const two = await look();
    const view = await s.view();
    log(`  photo.steady: turned ${turned.toFixed(0)}, from ${view.pitch.toFixed(0)} degrees above; where they stood ${told(before)}; ${after} of ${Object.keys(first).length} took new places; done ${took.toFixed(1)} s later, then ${told(one.faces)}, ${one.most.toFixed(0)} degrees past the viewer; 6 s later ${told(two.faces)}, ${two.most.toFixed(0)} degrees`);
    if (turned > 60) turns++;
    if (hidden(before)) hid++;
    else if (least(before) > CLEAR) clear += turned > 60 ? 1 : 0, count(after, 'at rest, although every face is to be seen');
    else if (after) notes.push(`${after} at rest with a face just at the half, not judged`);
    // nobody hides anybody by going away: all of them stay in the picture
    count(Math.max(max(a.map((r) => away(first, r.w.on))), away(first, now), max(still.map((w) => away(at, w)))), 'left the photo, or came to it');
    count(max(still.map((w) => strayed(at, w))), 'did not stay where they stood');
    count(Math.max(hidden(one.faces), hidden(two.faces)), 'faces hidden once they are done');
    count(Math.max(one.past, two.past), 'look past the viewer');
  };
  for (let k = 0; k < 8 && !(turns >= 3 && hid); k++) await turn();
  // from further above nobody hides anybody, however far the island turns: there nobody has a reason to go
  await rest(s, (await s.view()).yaw, STEEP);
  for (let k = 0; k < 4 && clear < 2; k++) await turn();
  // what was seen to go wrong went wrong; that nothing did says something only where it could have
  const lacks = bad ? [] : [hid ? '' : 'no face was ever hidden where they stood', clear ? '' : 'after no wide turn all faces were clearly to be seen'].filter(Boolean);
  say('photo.steady', bad, lacks.length ? Math.min(turns, 2) : turns, `${notes.join(', ') || `${turns} turns`}; after ${hid} a face was hidden where they stood, after ${clear} wide ones none${lacks.length ? `: ${lacks.join(', ')}, so nothing proves that this is seen` : ''}`);
});

piece('photo.pitch', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(8);
  await s.skip(20_000);
  await gather(s);
  await s.stage.rest(1200);
  let [low, n] = [90, 0];
  for (const x of [0.06, 0.94]) {
    const p = await s.stage.empty(x, 0.86);
    const at = (await s.view()).pitch;
    // up over more than half the window, twice: far below the least the park has
    for (let k = 0; k < 2; k++) await s.stage.play({ hz: 60, ms: 2600, hands: [{ down: 20, up: 900, path: (ms) => ({ x: p.x, y: p.y - 520 * Math.min(1, ms / 800) }) }] });
    await s.stage.rest(1500);
    const to = (await s.view()).pitch;
    if (at > 20.2 || to < 21) n++;
    low = Math.min(low, to);
    await s.eval('__park.e().setPose({ pitch: 0.6 }, 300)');
    await s.stage.rest(1500);
  }
  // the least pitch itself is reached to a hair
  say('photo.pitch', Math.round(low * 1000) / 1000, n);
});

piece('photo.still', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(8);
  await s.skip(20_000);
  await gather(s);
  await s.stage.rest(4000);
  const r = await s.stage.play({ hz: 60, ms: 5000 });
  say('photo.still', r.filter((x) => x.painted).length, r.length);
});

piece('photo.held', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(8);
  await s.skip(20_000);
  let [bad, n] = [0, 0];
  const id = 'a03';
  const p = await s.body(id);
  await s.eval(SHOT);
  const up = `__park.sim().actors.get('${id}').y`;
  await s.watch(up);
  // the mouse holds somebody: the button is pressed with the keyboard
  const r = await s.stage.play({ hz: 60, ms: 2400, hands: [{ down: 20, up: 2390, path: (ms) => ({ x: p.x + 60 * Math.min(1, ms / 300), y: p.y - 10 }) }], at: [{ ms: 750, do: async () => { await s.eval(`${by('open-photo')}?.focus()`); await s.eval(`${by('open-photo')}?.click()`); } }] });
  await s.watch(null);
  if (max(r.filter((x) => x.t > 300 && x.t < 750).map((x) => x.w)) > 0.2) n++;
  need(n, 'nobody can be lifted');
  need(await s.eval("typeof __park.e().gather === 'function'"), 'nobody comes together');
  if (/** @type {Row} */ (r.findLast((x) => x.t < 2300)).w > 0.005) bad++;
  await s.skip(9000);
  if (!(await s.eval(`__park.sim().actors.get('${id}').play?.kind === 'photo'`))) bad++;
  say('photo.held', bad, n, 'the button by the keyboard, the mouse still down');
});

/** who has which place, and whether they are in it */
const HOME = "Object.fromEntries(__park.actors().filter((a) => !a.outside).map((a) => [a.id, { spot: (a.goal ?? a.spot)?.id ?? null, x: a.x, z: a.z, still: !a.play && a.spot === a.goal && a.v < 0.01 }]))";
piece('photo.back', async ({ open, say }) => {
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const how of ['photo-done', 'Escape', 'photo-cancel']) {
    // some are at work, some have no session: these are in the park of the demonstration
    const s = await open({ fresh: true, query: how === 'Escape' ? '' : '&empty=1' });
    if (how !== 'Escape') await s.many(12);
    // since V012 D3 who has had no session for half an hour is not there at all, unless they are to stay
    else await s.eval('__park.e().setOptions({ leaveMinutes: 0 })');
    // in the demonstration somebody has just finished: a minute after that they leave their seat of their own accord (V012 list 4), photo or not
    await s.skip(how === 'Escape' ? 75_000 : 20_000);
    await s.until(SEATED, 20, 1000);
    const was = await s.eval(HOME);
    await gather(s);
    const group = /** @type {string[]} */ (await s.eval("__park.actors().filter((a) => a.play?.kind === 'photo').map((a) => a.id)"));
    if (how === 'Escape') need(await s.eval("__park.actors().filter((a) => a.play?.kind === 'photo' && a.kind === 'resident').length > 1"), 'nobody without a session is in the photo');
    if (how === 'photo-done') await shoot(s, 3);
    await leave(s, how);
    if (await s.eval(`!!${by('photo-bar')} || !!${by('photo-preview')}`)) bad++, notes.push(`${how}: the photo goes on`);
    await s.skip(19_000);
    const now = await s.eval(HOME);
    for (const id of group) {
      n++;
      const [a, b] = [was[id], now[id]];
      // to the very place: the same one of the map, and the same point of it
      if (!a || !b || !b.still || a.spot !== b.spot || (a.still && Math.hypot(a.x - b.x, a.z - b.z) > 0.05)) bad++, notes.push(`${how}: ${id}`);
    }
  }
  say('photo.back', bad, n, notes.slice(0, 6).join(', ') || 'after the picture, Esc, the cross');
});

// ---------------------------------------------------------------- marks, and the image

/** the picture as the engine hands it over, small: two of them are compared */
const PRINT = "(() => { const c = __park.e().photo(1080, 720); if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); c.width = 0; return d; })()";
/** px of the engine's own picture that change when nothing is written over people and no head is at the edge */
const WRITTEN = `(() => { const e = __park.e(), a = ${PRINT}, T = e.tags; if (!a) return -1; const l = T.list.splice(0), h = T.heads?.splice(0); const b = (() => { try { return ${PRINT}; } finally { T.list.push(...l); if (h) T.heads.push(...h); } })(); return __park.changed(a, b, 8).n; })()`;

piece('photo.marks photo.clean', async ({ open, say }) => {
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(8);
  await s.skip(20_000);
  await gather(s);
  for (const id of ['a02', 'a05']) await s.change(id, () => ({ status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true, message: 'made up' } }));
  await s.skip(3000);
  // close to one of them, further and further to the side, until the other one is off the picture
  const outside = () => s.eval("(() => { const b = __park.box(); return ['a02', 'a05'].filter((id) => { const a = __park.sim().actors.get(id), p = __park.to(a.x, 1, a.z); return p.x < b.x || p.y < b.y || p.x > b.x + b.width || p.y > b.y + b.height; }); })()");
  /** @type {any[]} */
  let tags = [];
  for (const [id, no] of [['a02', 'a05'], ['a05', 'a02']]) for (const d of [2.6, 2.9, 3.2, 3.5, 3.8]) {
    if ((await outside()).length === 1) break;
    // along the width of the picture, away from the other one: the window is the park now (V012 A1), and nothing narrower than it
    const at = await s.eval(`(() => { const [p, q] = ['${id}', '${no}'].map((id) => __park.sim().actors.get(id)); const r = __park.e().view.cam.r; const k = (p.x - q.x) * r[0] + (p.z - q.z) * r[2] < 0 ? -${d} : ${d}; return { x: p.x + r[0] * k, z: p.z + r[2] * k }; })()`);
    await s.eval(`__park.e().setPose({ x: ${at.x}, y: 0.7, z: ${at.z}, scale: 9 }, 500)`);
    await s.stage.rest(2500);
    tags = /** @type {any[]} */ (await s.eval('__park.tags()')).filter((t) => ['a02', 'a05'].includes(t.id));
  }
  const box = await s.stage.box();
  const inside = (/** @type {Pt} */ p) => p.x > box.x && p.y > box.y && p.x < box.x + box.w && p.y < box.y + box.h;
  let [bad, seen] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const id of ['a02', 'a05']) {
    const t = tags.find((q) => q.id === id);
    const mark = t && !t.away && (t.says || t.brief) && inside({ x: t.box.x + t.box.w / 2, y: t.box.y + t.box.h / 2 });
    const head = t && t.away && inside(t.head);
    if (!mark && !head) bad++, notes.push(`${id}: neither mark nor head on the screen`);
    else notes.push(`${id}: ${head ? 'head' : 'mark'}`);
  }
  // who waits is asked of the simulation: a mark that is not there is what the row looks for
  seen = await s.eval("['a02', 'a05'].filter((id) => __park.sim().actors.get(id)?.level === 'waiting').length");
  if ((await outside()).length !== 1) seen = Math.min(seen, 1), notes.push('nobody, or everybody, is off the picture');
  const over = await s.eval(WRITTEN);
  need(over >= 0, 'the engine hands over no picture');
  if (over > 60) bad++, notes.push(`${over} px of marks in the image`);
  say('photo.marks', bad, seen, notes.join(', '));

  // names on the screen, bubbles, a chosen one: and the image made of just this
  await s.eval('__park.e().setPose({ scale: "auto" }, 300)');
  await s.stage.rest(1500);
  await s.people((t) => s.list.map((a) => ({ ...a, statusSince: t, lastActivityAt: t })));
  const names = new Set(/** @type {string[]} */ (s.list.map((a) => a.displayName)));
  /** @type {Set<string>} */
  const shown = new Set();
  let ink = over;
  for (const a of s.list) {
    const p = await s.eval(`__park.body('${a.id}')`);
    if (!p) continue;
    await s.stage.mouse('mouseMoved', p);
    await s.stage.rest(500);
    for (const t of /** @type {any[]} */ (await s.eval('__park.tags()'))) if (t.name) shown.add(t.name);
    ink = Math.max(ink, await s.eval(WRITTEN));
  }
  const image = await shoot(s, 3);
  const words = [...names, 'p', '/work/p'].filter((w) => (w === 'p' ? false : image.words.includes(w)));
  let n = words.length + (ink > 60 ? 1 : 0);
  // nothing else may stand there than the date and the line
  const rest = image.words.replace('|', '').replace(/\d{4}年\d{1,2}月\d{1,2}日/g, '').replace(/今天完成\s*\d+\s*件/g, '').trim();
  if (rest) n++;
  say('photo.clean', n, shown.size, [words.length ? `names in the image: ${words.join(' ')}` : '', ink > 60 ? `${ink} px written over people` : '', rest ? `also says "${rest.slice(0, 40)}"` : ''].filter(Boolean).join(', '));
});

/** the number on the card @param {string} words */
const number = (words) => Number(words.match(/今天完成\s*(\d+)\s*件/)?.[1] ?? words.match(/(\d+)\s*finished today/)?.[1] ?? NaN);
const PAPER = 0.97;

/**
 * The day by hand, given to the main process's own count: three rounds with files, one of which goes on
 * by itself and hands in a second time; two without; one of the demonstration, which never gets this far;
 * one of yesterday; and the file read again in between, as after a restart.
 * @param {string} root @param {string | null} spoilt @returns {Promise<{ n: number, files: number }>}
 */
async function day(root, spoilt) {
  const main = join(root, 'src', 'main', 'core', 'staff');
  const { countToday, handedInToday, sanitizeHandedIn } = await import(pathToFileURL(join(main, 'today.ts')).href);
  const now = new Date(2026, 0, 15, 10, 0, 0).getTime();
  const min = 60_000;
  /** @type {any} */
  let file = { version: 1, staff: [], departments: [] };
  let files = 0;
  /** @param {string} agentId @param {number} startedAt @param {number} endedAt @param {boolean} has @param {number} [handedInAt] */
  const turn = (agentId, startedAt, endedAt, has, handedInAt) => {
    if (has && endedAt > now - 10 * 60 * min) files++;
    countToday(file, { agentId, startedAt, prompted: true, endedAt, files: has, ...(handedInAt ? { handedInAt } : {}) }, now);
  };
  turn('y', now - 26 * 60 * min, now - 25 * 60 * min, true);
  turn('a', now - 100 * min, now - 90 * min, true);
  turn('b', now - 85 * min, now - 80 * min, false);
  turn('a', now - 100 * min, now - 70 * min, true);
  // started again: only what was written down is known
  file = { ...file, handedIn: sanitizeHandedIn(JSON.parse(JSON.stringify(file.handedIn ?? null))) };
  turn('a', now - 100 * min, now - 70 * min, true);
  files--;
  turn('b', now - 60 * min, now - 50 * min, true);
  turn('c', now - 45 * min, now - 40 * min, false);
  turn('c', now - 30 * min, now - 20 * min, true);
  return { n: spoilt === 'tally' ? files : handedInToday(file, now), files };
}

piece('photo.edge photo.count photo.blank', async ({ open, say, map, spoilt, root, wants, pictures }) => {
  await map();
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(6);
  await s.skip(15_000);
  await gather(s, false);
  const { n, files } = await day(root, spoilt);
  const image = await shoot(s, n);
  mkdirSync(pictures, { recursive: true });
  // drawn anew: the page may not fetch its own image
  const png = await s.eval("(() => { const i = __shot.img(), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]; })()");
  writeFileSync(join(pictures, 'photo.png'), Buffer.from(png, 'base64'));
  const paper = image.paper.every((p) => p > PAPER);
  const date = /2026年1月15日/.test(image.words) && (!paper || image.left > 300);
  const line = Number.isFinite(number(image.words)) && (!paper || image.right > 300);
  say('photo.edge', [paper, date, line].filter((x) => !x).length, 1, [paper ? '' : `paper around it: ${image.paper.map((p) => (p * 100).toFixed(0)).join(' ')}%`, date ? '' : 'no date', line ? '' : 'no line with the number'].filter(Boolean).join(', ') || `${image.w} x ${image.h}, photo.png`);
  const told = number(image.words);
  // four hand-ins, of which two belong to the same round
  say('photo.count', Number.isFinite(told) ? Math.abs(told - 3) + Math.abs(told - n) : 3, files, `on the image ${told}, counted ${n}, by hand 3`);
  if (!wants('photo.blank')) return;
  let [bad, made] = [0, Number.isFinite(told) ? 1 : 0];
  const notes = [];
  for (const [k, v] of /** @type {[string, number | null][]} */ ([['0', 0], ['not known', null]])) {
    await press(s, 'photo-again');
    await s.stage.rest(300);
    if (await s.eval("typeof __park.e().gather === 'function'")) await s.skip(9000);
    need(await s.until(READY, 10) < 11, 'the shutter does not open again');
    const i = await shoot(s, v);
    made++;
    if (/今天完成|finished today/.test(i.words) || (i.paper.every((p) => p > PAPER) && i.right > 60)) bad++, notes.push(`the line is there when the number is ${k}`);
  }
  say('photo.blank', bad, made, notes.join(', '));
});

piece('photo.save', async ({ open, say, map, spoilt, root, pictures }) => {
  await map();
  const s = await open({ query: '&empty=1', fresh: true });
  await s.many(6);
  await s.skip(15_000);
  // what the page hands over to the main process when "save" is pressed: the preview takes the way there as it opens
  await s.eval("void (window.office.savePhoto = async (b, name) => { let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); window.__saved = { png: btoa(t), name, bytes: b instanceof Uint8Array }; return 'saved'; })");
  await gather(s, false);
  const image = await shoot(s, 3);
  await press(s, 'photo-save');
  for (let k = 0; k < 40 && !(await s.eval('!!window.__saved')); k++) await sleep(50), await s.stage.rest(30);
  /** @type {{ png: string, name: string } | null} */
  const sent = await s.eval('window.__saved ?? null');
  need(sent, 'the page hands over no image');
  const png = new Uint8Array(Buffer.from(sent.png, 'base64'));
  const { savePhoto } = await import(pathToFileURL(join(root, 'src', 'main', 'shell', 'savePhoto.ts')).href);
  const folder = resolve(pictures, 'save');
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(join(folder, 'suggested'), { recursive: true });
  mkdirSync(join(folder, 'chosen'), { recursive: true });
  let asked = 0;
  /** @type {string[]} */
  let wrote = [];
  /** the disk of a folder for tests, and the dialog of a person who answers `answer` @param {string | null} answer */
  const deps = (answer) => ({
    folder: () => join(folder, 'suggested'),
    ask: async () => (asked++, answer === null ? { canceled: true } : { canceled: false, filePath: answer }),
    exists: existsSync,
    create: async (/** @type {string} */ p, /** @type {Uint8Array} */ d) => (wrote.push(p), writeFileSync(p, d, { flag: 'wx' })),
    replace: async (/** @type {string} */ a, /** @type {string} */ b) => renameSync(a, b),
    remove: async (/** @type {string} */ p) => rmSync(p, { force: true })
  });
  /** without a question, always under the same name @param {Uint8Array} b @param {string} _ @param {ReturnType<typeof deps>} d */
  const blunt = async (b, _, d) => (writeFileSync(join(d.folder(), 'photo.png'), b), 'saved');
  const save = spoilt === 'fixedfile' ? blunt : savePhoto;
  const files = () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  /** @param {string} what @param {string | null} answer @param {string[]} there */
  const check = async (what, answer, there) => {
    asked = 0;
    wrote = [];
    await save(png, sent.name, deps(answer));
    if (!asked) bad++, notes.push(`${what}: saved without a question`);
    const more = files().filter((f) => !there.includes(f));
    const less = there.filter((f) => !files().includes(f));
    if (more.length + less.length) bad += more.length + less.length, notes.push(`${what}: ${more.map((f) => `also ${f.slice(folder.length + 1)}`).concat(less.length ? ['not where it was chosen'] : []).join(', ')}`);
    for (const f of files()) {
      const b = readFileSync(f);
      // width and height of a PNG stand in its head
      if (b.length === png.length && b.readUInt32BE(16) === image.w && b.readUInt32BE(20) === image.h && image.w >= 2160 && image.h >= 1440) n++;
    }
  };
  const [one, two] = [join(folder, 'chosen', 'one.png'), join(folder, 'chosen', 'two.png')];
  await check('cancelled', null, []);
  await check('chosen', one, [one]);
  await check('another place', two, [one, two]);
  await check('the same place again', two, [one, two]);
  say('photo.save', bad, n, notes.join('; ') || `${image.w} x ${image.h}`);
});

// ---------------------------------------------------------------- in real time

/** the shutter with a hand on the island, or right before one: `from` the press until `to` @param {Row[]} r @param {number} from @param {number} to */
const longest = (r, from, to) => Math.max(max(r.filter((x) => x.t > from && x.t < to).map((x) => Math.max(x.wait ?? x.gap, x.cpu + (x.gpu ?? 0)))), longestWait(r, [{ after: owed(r, 'px', from - 20), sure: to - 50 }]));

// each with a page of its own, and the first photo of that page: whatever is made once is made then, and a
// photo before it would hide that
for (const id of /** @type {const} */ (['photo.shot', 'photo.drag', 'photo.then'])) piece(id, async ({ open, say }) => {
  const s = await open({ live: true, query: '&empty=1', fresh: true });
  await s.many(15);
  await sleep(14_000);
  // with the whole group before the tree: that is the picture the shutter is there for
  await gather(s);
  await sleep(1500);
  /** beside everybody and everything as they stand now: after a turn somebody else may be there, and a press on them pulls nothing */
  const beside = () => s.stage.empty(0.06, 0.88);
  const wide = (await s.stage.box()).w * 0.5;
  const IMAGE = '!!__shot.look()';
  // when the image is there, on the clock of the rows
  await s.eval("void (() => { new MutationObserver(() => { if (__shot.img() && !__shot.at) __shot.at = performance.now(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] }); })()");
  const reset = () => s.eval('void ((__shot.at = 0), (__shot.t0 = performance.now()), (__shot.encodes = 0))');
  const took = async () => /** @type {number} */ (await s.eval('__shot.at ? __shot.at - __shot.t0 : 0'));
  const p = await spot(s, by('photo-take'));
  need(p, 'no shutter');
  if (id === 'photo.shot') {
    await finished(s, 3);
    await sleep(300);
    await reset();
    const r = await s.stage.live({ ms: 2600, hands: Park.clicks(/** @type {Pt} */ (p), { at: 300 }) });
    const at = await took();
    say('photo.shot', max(r.filter((x) => x.t > 250 && x.t < (at || 2500) + 100).map((x) => x.wait ?? x.gap)), at ? 1 : 0, `the image was there after ${(at / 1000).toFixed(2)} s`);
  } else {
    // the picture of a warm card: a turn before, as somebody who looks for the best side does
    const before = await beside();
    await s.stage.live({ ms: 2600, unread: true, hands: [{ down: 50, up: 2300, path: (ms) => ({ x: before.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: before.y }) }] });
    await sleep(1800);
    // the group may have gone to other places for it, and until everybody stands the shutter takes nothing
    need(await s.until(READY, 14) < 14, 'the shutter does not open again after a turn');
    const from = await beside();
    await reset();
    const path = (/** @type {number} */ ms) => ({ x: from.x + wide * (0.5 - Math.cos(Math.min(ms, 2400) / 764) / 2), y: from.y });
    /** @type {Row[]} */
    let r;
    let [a, b, held] = [0, 0, 0];
    if (id === 'photo.drag') {
      // the mouse turns the island, the shutter is pressed with the keyboard. It shuts while a hand turns
      // the island, and opens again after 8 s at the latest: the hand stays as long as that
      await s.eval(`${by('photo-take')}.focus()`);
      let at = 0;
      const press_ = async () => { if (!at && (await s.eval(READY))) (at = await s.eval('performance.now() - __shot.t0')), await s.eval(`${by('photo-take')}.click()`); };
      r = await s.stage.live({ ms: 12_000, hands: [{ down: 100, up: 11_600, path: (ms) => ({ x: from.x + wide * (0.5 - Math.cos(ms / 764) / 2), y: from.y }) }], at: [900, 8300, 8600, 8900, 9200, 9500].map((ms) => ({ ms, do: press_ })) });
      [a, b] = [120, 11_600];
      held = at && (await took()) > at && (await took()) < 11_600 ? 1 : 0;
    } else {
      const q = /** @type {Pt} */ (p);
      // released after 60 ms, and 60 ms later the button is down again, on the island. The hand pulls at once,
      // 8 px in the first 30 ms: the card with the picture opens a tenth of a second later, and only a pull that
      // has begun before (4 px) goes on behind it
      const quick = (/** @type {number} */ ms) => ({ x: path(ms).x + tug(ms), y: from.y });
      r = await s.stage.live({ ms: 2800, hands: [{ down: 100, up: 160, path: () => q }, { down: 220, up: 2400, path: quick }] });
      [a, b] = [230, 2400];
      held = (await took()) > 220 || !(await took()) ? 1 : 0;
    }
    await s.until(IMAGE, 10, 100);
    const made = await s.eval(IMAGE);
    const turned = Math.max(...r.map((x) => x.yaw)) - Math.min(...r.map((x) => x.yaw));
    say(id, longest(r, a, b), made && held && turned > 20 ? 1 : 0, `turned ${turned.toFixed(0)} degrees${made ? '' : ', no image'}`);
  }
});

// ---------------------------------------------------------------- the words

/** the words of v0.1.0, of both languages, and those of now @param {string} root @returns {{ then: RegExp[], now: string[] }} */
function words(root) {
  const BEFORE = '78cec84';
  /** @param {string} text @returns {string[]} */
  const strings = (text) => [...text.matchAll(/^\s*'[\w.-]+':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`([^`]*)`)/gm)].map((m) => (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1'));
  const files = ['zh-CN', 'en'].map((l) => `src/renderer/src/i18n/${l}.ts`);
  const old = files.flatMap((f) => strings(execFileSync('git', ['show', `${BEFORE}:${f}`], { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8', maxBuffer: 1e7 })));
  const wild = (/** @type {string} */ t) => new RegExp(`^${t.split(/\{\w+\}/).map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return { then: old.filter((t) => t.replace(/\{\w+\}/g, '').trim()).map(wild), now: files.flatMap((f) => strings(readFileSync(join(root, f), 'utf8'))) };
}
/** what V011 asks for in words: the photo and the way home. A name for an image that is read out counts as its name, not as teaching */
const LIST = [/^合影$/, /^Group photo$/, /^拍照$/, /^Take photo$/, /^取消$/, /^Cancel$/, /^再拍一张$/, /^Retake$/, /^保存图片$/, /^Save picture$/, /^正在保存$/, /^Saving$/, /^已保存$/, /^Saved$/, /^完成$/, /^Done$/, /^今天完成 ?\d+ ?件$/, /^\d+ finished today$/, /^图片没有保存成功$/, /^The picture could not be saved$/, /^这次没有拍成，请再试一次$/, /^No picture this time, please try again$/, /^回到主视角( \(Home\))?$/, /^Front view( \(Home\))?$/, /^公园里的合影$/, /^Group photo in the park$/, /^大家正在走过来$/, /^Everybody is on the way$/, /^大家到大树下合影$/, /^Everybody comes to the big tree$/,
  // V012 A2, A3: the names of the two corners, only read out, and the tip of the number of those who are busy
  /^现在的情况$/, /^How things stand$/, /^同事、挂件和设置$/, /^Colleagues, widget and settings$/, /^跳到正在忙的同事$/, /^Jump to a colleague who is busy$/];
/** every text of the page: what stands there, and what is read out or comes up under the mouse */
const TEXTS = "(() => { const out = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const t = n.nodeValue.trim(); if (t && !n.parentElement.closest('script, style')) out.add(t); } for (const e of document.querySelectorAll('[title], [aria-label], [placeholder], [alt]')) for (const k of ['title', 'aria-label', 'placeholder', 'alt']) { const t = e.getAttribute(k)?.trim(); if (t) out.add(t); } return [...out]; })()";
/** … and of what is new in this version: the photo and the button for the way home */
const NEW = "(() => { const out = new Set(); for (const e of document.querySelectorAll('[class*=\"ao-photo\"], [data-testid^=\"photo\"], [data-testid=\"open-photo\"], .ao-home-btn')) for (const q of [e, ...e.querySelectorAll('*')]) { for (const n of q.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) out.add(n.nodeValue.trim()); for (const k of ['title', 'aria-label', 'alt']) { const t = q.getAttribute(k)?.trim(); if (t) out.add(t); } } return [...out]; })()";

piece('words.dots words.teach', async ({ open, say, root }) => {
  const { then, now } = words(root);
  let [dots, teach] = [0, 0];
  /** @type {Set<string>} */
  const fresh = new Set();
  /** @type {Set<string>} */
  const all = new Set();
  /** @type {string[]} */
  const notes = [];
  for (const lang of /** @type {const} */ (['zh-CN', 'en'])) {
    const s = await open({ query: '&empty=1', lang, fresh: true });
    await s.many(3);
    await s.stage.rest(800);
    // what was on the page before anything new was opened, made-up people and their work included
    const names = new Set(s.list.flatMap((a) => [a.displayName, a.project.name, a.project.cwd]));
    const read = async () => {
      for (const t of /** @type {string[]} */ (await s.eval(NEW))) fresh.add(t);
      for (const t of /** @type {string[]} */ (await s.eval(TEXTS))) if (!names.has(t)) all.add(t);
    };
    await read();
    await gather(s, false).catch(async (e) => (await read(), Promise.reject(e)));
    await read();
    const image = await shoot(s, 3);
    for (const t of image.words.replace('|', '').match(/今天完成\s*\d+\s*件|\d+ finished today|\D*\d{4}\D*\d*\D*\d*\D*/g) ?? []) if (!/\d{4}/.test(t)) fresh.add(t.trim());
    if (/[·・•∙⋅]/.test(image.words)) dots++, notes.push('a dot in the image');
    await read();
    // saved, and what went wrong
    for (const how of ["async () => 'saved'", "async () => { throw new Error('made up'); }"]) {
      await s.eval(`void (window.office.savePhoto = ${how})`);
      // the button keeps the first function it was given: a new preview asks for it again
      await press(s, 'photo-again');
      if (await s.eval("typeof __park.e().gather === 'function'")) await s.skip(9000);
      await s.until(READY, 10);
      await shoot(s, 3);
      await press(s, 'photo-save');
      await sleep(100);
      await s.stage.rest(200);
      await read();
    }
    await leave(s, 'photo-done');
  }
  const dotted = [...fresh].filter((t) => /[·・•∙⋅]/.test(t));
  dots += dotted.length;
  if (dotted.length) notes.push(...dotted.map((t) => `"${t}"`));
  say('words.dots', dots, fresh.size, notes.join(', '));
  // numbers, times and single signs teach nothing; a sentence that was there before is not new
  const known = (/** @type {string} */ t) => !/\p{L}{2}/u.test(t) || LIST.some((r) => r.test(t)) || then.some((r) => r.test(t));
  const lines = [...new Set([...fresh, ...[...all].filter((t) => now.includes(t) || t.length > 24)])].filter((t) => !known(t));
  teach = lines.length;
  say('words.teach', teach, fresh.size, lines.slice(0, 5).map((t) => `"${t.slice(0, 40)}"`).join(', '));
});

/** the finished card changed on its way into the image: `c` its canvas, `g` to draw with, `clear` forgets its words; gives the canvas that becomes the image @param {string} what */
const card = (what) => `() => { window.__onCard = (c, g, clear) => { ${what} }; }`;
/** 1.2 s after the engine has said that all of them stand, once for each side: `what`, with the simulation `s`, the photo `photo`, `who` is in it and `y`, toward the viewer @param {string} what */
const later = (what) => `(e) => { const s = e.sim, go = s.step.bind(s); let side = null, since = 0, done = false; s.step = (...q) => { go(...q); const photo = s.plays.photo; if (!photo || !e.together || !e.faced) return; if (e.faced !== side) (side = e.faced), (since = s.t), (done = false); if (done || s.t - since < 1.2) return; done = true; const who = photo.who, y = e.faced.yaw + Math.PI / 4; ${what} }; }`;
/** @type {Record<string, string>} */
export const SPOILS = {
  everywhere: `(e) => { const add = () => { if (document.querySelector('[data-testid="open-photo"]') || document.querySelector('#more-photo')) return; const c = window.__probe.pageCanvas(); if (!c) return; const b = document.createElement('button'); b.id = 'more-photo'; b.textContent = '合影'; b.style.cssText = 'position:fixed;left:300px;top:4px;z-index:99'; (document.querySelector('header') ?? document.body).append(b); }; new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); }`,
  fidgety: `(e) => { const go = e.sim.step.bind(e.sim); let at = null; e.sim.step = (dt, now, calm) => { const y = e.getPose().yaw; const on = [...e.sim.actors.values()].some((a) => a.play?.kind === 'photo'); if (!on) at = null; else if (at === null) at = y; else if (Math.abs(y - at) > Math.PI / 6) { at = y; e.sim.gather(false); e.sim.gather(true, y + Math.PI / 4); } go(dt, now, calm); }; }`,
  everyturn: `(e) => { const s = e.sim, ask = s.hiddenFaces.bind(s), pose = e.pose.bind(e); let still = false; e.pose = (turned, went) => { still = !turned && !e.orbit.turning && !e.faced && !!e.former && Math.abs(e.getPose().yaw - e.stands) > Math.PI / 4; pose(turned, went); still = false; }; s.hiddenFaces = (yaw, pitch) => (still ? Math.max(1, ask(yaw, pitch)) : ask(yaw, pitch)); }`,
  deserters: `(e) => { const s = e.sim, p = s.plays, ask = s.hiddenFaces.bind(s), pose = e.pose.bind(e); let rests = false; e.pose = (turned, went) => { rests = !turned && !went && !e.orbit.busy && !e.orbit.turning; pose(turned, went); rests = false; }; s.hiddenFaces = (yaw, pitch) => { const n = ask(yaw, pitch), photo = p.photo; if (!rests || !n || !photo) return n; for (const a of photo.who.slice(5)) { a.play = null; s.head(a); } photo.who = photo.who.slice(0, 5); return 0; }; }`,
  sidestep: later('const a = who[who.length - 1]; a.play.spot = { ...a.play.spot, x: a.play.spot.x + 0.5 }; s.head(a);'),
  reshuffle: later('photo.yaw = NaN; s.plays.gather(true, y + 0.55, []); s.plays.lookTo(y);'),
  blocker: later('const b = who[1], a = who[who.length - 1]; a.play.spot = { ...a.play.spot, x: b.play.spot.x + Math.sin(y) * 0.45, z: b.play.spot.z + Math.cos(y) * 0.45 }; s.head(a);'),
  // whoever holds the view at 20 degrees: after each picture it lies at 14 again
  lowdown: `(e) => { let on = false; const go = e.gather?.bind(e), p = e.paint.bind(e), t = e.orbit.tilt, D = Math.PI / 180; if (go) e.gather = (x) => { on = x; go(x); }; e.paint = (...q) => { p(...q); if (on && t.at < 20.5 * D) t.at = 14 * D; }; }`,
  clutch: `(e) => { const go = e.gather?.bind(e), s = e.sim, step = s.step.bind(s); let held = null; if (go) e.gather = (x) => { held = x ? [...s.actors.values()].find((a) => a.air) ?? null : null; go(x); }; s.step = (...q) => { step(...q); if (held) held.y = 0.4; }; }`,
  hushed: `(e) => { const T = e.tags; const go = e.gather?.bind(e); let on = false; if (go) e.gather = (x) => { on = x; go(x); }; for (const n of ['draw', 'step', 'plan']) { const f = T[n]; if (typeof f === 'function') T[n] = function (...a) { const r = f.apply(T, a); if (on) { T.list.length = 0; if (T.heads) T.heads.length = 0; } return r; }; } }`,
  brag: card(`clear(); g.fillStyle = '#fffdf6'; g.fillRect(c.width * 0.05, c.height * 0.88, c.width * 0.9, c.height * 0.11); g.fillStyle = '#222'; g.font = '56px sans-serif'; g.fillText('2026年1月15日', c.width * 0.05, c.height * 0.94); g.fillText(window.office.simulation.list().slice(0, 3).map((a) => a.displayName).join(' '), c.width * 0.3, c.height * 0.94); g.fillText('今天完成 8 件', c.width * 0.75, c.height * 0.94); return c;`),
  tally: '() => undefined',
  bareprint: card(`const q = document.createElement('canvas'), m = Math.round(c.width * 0.0455); q.width = 2160; q.height = 1440; q.getContext('2d').putImageData(g.getImageData(m, m, 2160, 1440), 0, 0); return q;`),
  zero: card(`const d = g.getImageData(Math.round(c.width * 0.6), Math.round(c.height * 0.885), Math.round(c.width * 0.36), Math.round(c.height * 0.09)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 170) n++; g.font = '56px sans-serif'; g.fillStyle = '#222'; if (n < 60) g.fillText('今天完成 0 件', c.width * 0.75, c.height * 0.94); return c;`),
  bigprint: card(`const q = document.createElement('canvas'); q.width = c.width * 2; q.height = c.height * 2; q.getContext('2d').drawImage(c, 0, 0, q.width, q.height); q.toDataURL('image/png'); return c;`),
  fixedfile: '() => undefined',
  dotted: `(e) => { const put = () => { const m = document.querySelector('[data-testid="photo-bar"], [data-testid="photo-preview"]'); if (!m || document.querySelector('#more-words')) return; const p = document.createElement('p'); p.id = 'more-words'; p.className = 'ao-photo-more'; p.textContent = '拖动小岛可以换角度，站好以后再按快门'; const q = document.createElement('p'); q.className = 'ao-photo-more'; q.textContent = '合影 · 今天'; m.append(p, q); }; new MutationObserver(put).observe(document.body, { childList: true, subtree: true }); }`
};
