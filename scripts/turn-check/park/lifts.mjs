/** Somebody in the hand: under the pointer in every picture, the island and the camera at rest, always down again. */
import { between, longestWait, max, owed, part, reach, shown } from '../motion.mjs';
import { pages, worst } from '../limits.mjs';
import { need, Park } from './park.mjs';
import { SEATED, WAITS } from './steps.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });
const last = (/** @type {Row[]} */ r) => /** @type {Row} */ (r[r.length - 1]);
const gap = (/** @type {{ x: number, y: number }} */ a, /** @type {{ x: number, y: number }} */ b) => Math.hypot(a.x - b.x, a.y - b.y);

/** for every frame: the person (place in the park and on the screen) and a point of the ground on the screen */
const WHO = (/** @type {string} */ id) => `(() => { const a = __park.sim().actors.get(${JSON.stringify(id)}); if (!a) return null; const p = __park.to(a.x, a.y, a.z), o = __park.to(0, 0, 0), v = __park.view(); return { gx: a.x, gz: a.z, up: a.y, x: p.x, y: p.y, v: a.v, out: a.leaving, o, yaw: v.yaw, pitch: v.pitch, scale: v.scale }; })()`;
/** this many at work, all of them seated @param {Park} s @param {number} n */
async function seated(s, n) {
  await s.many(n);
  await s.until(SEATED, 40, 1000);
  await s.wait(1500);
}
/** who sits nearest to the middle of the picture and can be reached, the first `n` @param {Park} s @param {number} n @param {{ left?: number, right?: number, up?: number, down?: number }} [room] px that have to be free on the island @returns {Promise<{ id: string, p: Pt }[]>} */
async function near(s, n, room = {}) {
  /** @type {{ id: string, p: Pt }[]} */
  const all = await s.eval(`(() => {
    const m = __park.to(0, 0, 0), map = __park.sim().map;
    const land = (x, y) => { const k = __park.e().onIsland; return k ? k.call(__park.e(), { clientX: x, clientY: y }) : true; };
    return __park.actors().filter((a) => a.kind === 'agent' && !a.outside && !a.leaving).map((a) => ({ id: a.id, p: __park.body(a.id) })).filter((q) => q.p && land(q.p.x - ${room.left ?? 0}, q.p.y) && land(q.p.x + ${room.right ?? 0}, q.p.y) && land(q.p.x, q.p.y - ${room.up ?? 0}) && land(q.p.x, q.p.y + ${room.down ?? 0})).sort((a, b) => Math.hypot(a.p.x - m.x, a.p.y - m.y) - Math.hypot(b.p.x - m.x, b.p.y - m.y));
  })()`);
  return all.slice(0, n);
}
const downAgain = (/** @type {Park} */ s) => s.until(`__park.actors().every((a) => a.y < 0.005) && (${SEATED})`, 25, 1000);

/** a hand that can lift at all: otherwise nothing is proven by nobody being lifted @param {Park} s */
async function lifts(s) {
  await s.stage.front();
  await s.eval('__park.e().select(null)');
  await s.stage.rest(300);
  const p = (await near(s, 1))[0]?.p;
  need(p, 'nobody within reach');
  await s.stage.play({ hz: 60, ms: 500, hands: [{ down: 20, path: (ms) => ({ x: p.x + Math.min(40, ms / 5), y: p.y }) }] });
  const up = await s.eval('__park.actors().filter((a) => a.y > 0.02).length');
  await s.stage.mouse('mouseReleased', s.stage.at, { button: 'left', clickCount: 1 });
  need(up, 'nobody can be lifted at all');
}

piece('lift.first lift.under lift.up lift.island', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  let [late, off, ground, runs, people, still, carried] = [0, 0, Infinity, 0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  const saw = (/** @type {number} */ u) => 1 - 4 * Math.abs(((u + 0.75) % 1) - 0.5);
  /** to and fro with sudden turns, sideways or up and down; `v` px a second @type {[number, number, 'x' | 'y', number][]} */
  const tries = [[0, 34, 'x', 400], [0, 34, 'y', 1200], [135, 34, 'y', 400], [135, 34, 'x', 1200], [0, 14, 'x', 1200], [135, 14, 'y', 400], [0, 68, 'y', 1200], [135, 68, 'x', 400]];
  for (const [i, [yaw, pitch, axis, v]] of tries.entries()) {
    await s.stage.front();
    await s.eval(`__probe.engine().setPose({ yaw: ${(yaw * Math.PI) / 180}, pitch: ${(pitch * Math.PI) / 180} }, 0)`);
    await s.stage.rest(300);
    const far = pitch === 14 && axis === 'y' ? 30 : 60;
    const who = (await near(s, 1, axis === 'x' ? { left: far + 20, right: far + 20 } : { up: far + 20, down: far + 20 }))[0];
    if (!who) {
      notes.push(`yaw ${yaw} pitch ${pitch}: nobody within reach`);
      continue;
    }
    await s.watch(WHO(who.id));
    const { p } = who;
    const d = 20;
    const path = (/** @type {number} */ ms) => ({ x: p.x + (axis === 'x' ? far * saw((ms * v) / 1000 / (4 * far)) : 0), y: p.y + (axis === 'y' ? far * saw((ms * v) / 1000 / (4 * far)) : 0) });
    const hz = i % 2 ? 144 : 60;
    const r = await s.stage.play({ hz, ms: 1700, hands: [{ down: d, up: 1500, path }] });
    await s.watch(null);
    const was = /** @type {Row} */ (r[0]).w;
    const moves = r.filter((q) => q.t > d && q.t < 1500);
    // the pictures from the one in which the hand has gone 4 px until they are elsewhere: up in the air alone is not with the hand
    const from = moves.findIndex((q) => gap(path(q.t - d), p) > 4);
    const first = moves.findIndex((q, k) => k >= from && q.painted && Math.hypot(q.w.gx - was.gx, q.w.gz - was.gz) > 1e-3);
    const n = first < 0 ? 60 : moves.slice(from, first + 1).filter((q) => q.painted).length;
    if (first < 0) {
      notes.push(`yaw ${yaw} pitch ${pitch}: stays where they are`);
      late = 60;
      continue;
    }
    people++;
    if (n > late) late = n;
    const held = moves.slice(first);
    const away = max(held.map((q) => gap({ x: q.w.x - was.x, y: q.w.y - was.y }, { x: path(q.t - d).x - p.x, y: path(q.t - d).y - p.y })));
    if (away > 3) notes.push(`yaw ${yaw} pitch ${pitch} ${axis} ${v}: ${away.toFixed(1)} px`);
    off = Math.max(off, away);
    // how far they went in the picture, there and back
    if (held.reduce((n, q, k) => n + (k ? gap(q.w, /** @type {Row} */ (held[k - 1]).w) : 0), 0) > 100) runs++;
    const late1 = moves.find((q) => q.t >= 1000 + d);
    if (late1) ground = Math.min(ground, late1.w.up);
    // the island: how far it has turned, moved and grown, whatever is most
    still = Math.max(still, ...held.map((q) => Math.max(Math.abs(q.w.yaw - was.yaw), Math.abs(q.w.pitch - was.pitch), gap(q.w.o, was.o), 100 * Math.abs(q.w.scale / was.scale - 1))));
    if (2 * far >= 60) carried++;
    await downAgain(s);
  }
  need(people, 'nobody can be lifted');
  say('lift.first', late, people, notes.join('; '));
  say('lift.under', off, runs, notes.join('; ') || 'yaw 0 and 135, pitch 14, 34, 68');
  say('lift.up', ground, people);
  say('lift.island', still, carried);
});

piece('lift.rim', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await s.many(30);
  await s.until(SEATED, 40, 1000);
  let [off, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const pitch of [14, 18, 24, 34]) {
    let [worst, who] = [0, ''];
    await s.until(SEATED, 25, 1000);
    const pose = async () => {
      await s.stage.front();
      await s.eval(`__probe.engine().setPose({ pitch: ${(pitch * Math.PI) / 180} }, 0)`);
      await s.stage.rest(300);
    };
    await pose();
    // in the air somebody has to come toward the eye to stay under the hand, the more so the lower it looks:
    // where the island ends there, whoever has to stay on it slides away
    /** @type {string[]} */
    const front = await s.eval("__park.actors().filter((a) => a.kind === 'agent' && !a.outside && !a.leaving).map((a) => [a.id, __park.to(a.x, 0, a.z).y]).sort((a, b) => b[1] - a[1]).map(([id]) => id)");
    let tried = 0;
    for (const id of front) {
      if (tried === 4) break;
      await pose();
      const p = await s.eval(`__park.body('${id}')`);
      if (!p) continue;
      tried++;
      await s.watch(WHO(id));
      // aside and back within 16 px: the pointer is over the island all the time
      const path = (/** @type {number} */ ms) => ({ x: p.x + 16 * Math.sin(ms / 180), y: p.y });
      const r = await s.stage.play({ hz: 60, ms: 1000, hands: [{ down: 20, up: 900, path }] });
      await s.watch(null);
      await s.until(`__park.sim().actors.get('${id}').y < 0.005`, 4, 100);
      if (max(r.map((q) => q.w?.up ?? 0)) < 0.2) continue;
      n++;
      const d = astray(r, path, 20, 900);
      if (d > worst) [worst, who] = [d, id];
    }
    notes.push(`${pitch} degrees ${worst.toFixed(1)} px${worst > 3 ? ` (${who})` : ''}`);
    off = Math.max(off, worst);
  }
  need(n, 'nobody at the front rim can be lifted');
  say('lift.rim', off, n, notes.join(', '));
});

/** where to press to take hold of something that is not a body @param {Park} s @param {'bubble' | 'head' | 'me'} what @returns {Promise<Pt | null>} */
const other = (s, what) => s.eval(`(() => {
  const c = __probe.pageCanvas(), e = __park.e();
  const ok = (x, y) => document.elementFromPoint(x, y) === c;
  if (${JSON.stringify(what)} === 'me') {
    const m = __park.me();
    for (const up of [0.5, 0.7, 0.3, 0.9]) for (const side of [0, 5, -5]) { const p = __park.to(m.x, m.y + up, m.z); p.x += side; const k = e.pick(p.x, p.y); if (ok(p.x, p.y) && k?.kind !== 'person') return p; }
    return null;
  }
  for (const t of __park.tags() ?? []) {
    if (${JSON.stringify(what)} === 'head') { if (t.away && ok(t.head.x, t.head.y)) return { x: t.head.x, y: t.head.y }; continue; }
    // whoever waits has only the mark over the head, no words (V012 B2)
    const over = t.brief && t.mark ? t.mark : t.says ? t.box : null;
    if (!over || t.away) continue;
    const p = { x: over.x + over.w / 2, y: over.y + over.h / 2 }, k = e.pick(p.x, p.y);
    if (ok(p.x, p.y) && k?.kind === 'person' && k.bubble) return p;
  }
  return null;
})()`);

piece('lift.others', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await s.many(6);
  await s.change('a02', () => ({ ...WAITS, waiting: { reason: 'permission', certain: true, message: 'made up' } }));
  await s.until(SEATED, 40, 1000);
  await s.wait(2000);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.watch('[__park.actors().filter((a) => a.y > 0.02).length, __park.view().yaw]');
  for (const what of /** @type {const} */ (['bubble', 'me', 'head'])) for (const way of [1, -1]) {
    await s.stage.front();
    if (what === 'head') {
      // from close by, on the other side of the park than the one who waits
      const a = await s.who('a02');
      await s.eval(`__probe.engine().setPose({ scale: 5, x: ${a.x > 0 ? -5 : 5}, y: 0.4, z: ${a.z > 0 ? -3 : 3} }, 0)`);
      await s.stage.rest(1500);
    }
    let p = await other(s, what);
    // words come and go: something new to say
    for (let k = 0; k < 4 && !p && what === 'bubble'; k++) {
      await s.change('a02', () => ({ ...WAITS, waiting: { ...WAITS.waiting, message: `made up ${way} ${k}` } }));
      await s.stage.rest(1500);
      p = await other(s, what);
    }
    if (!p) {
      notes.push(`no ${what} to take hold of`);
      continue;
    }
    const r = await s.stage.play({ hz: 60, ms: 700, hands: [{ down: 20, up: 520, path: (ms) => ({ x: p.x + way * 100 * reach(ms / 400), y: p.y }) }] });
    n++;
    const turned = Math.abs(last(r).yaw - /** @type {Row} */ (r[0]).yaw);
    const up = max(r.map((q) => q.w[0]));
    if (up || turned < 3) bad++, notes.push(`${what}: ${up ? 'somebody is lifted' : `turned ${turned.toFixed(1)} deg`}`);
    await s.stage.rest(1500);
  }
  await s.watch(null);
  await lifts(s);
  say('lift.others', bad, n, notes.join(', '));
});

piece('lift.click', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  await s.watch('__park.actors().filter((a) => a.y > 0.005 || a.air).length');
  const shake = (/** @type {Pt} */ p) => (/** @type {number} */ ms) => ({ x: p.x + 2.9 * Math.sin(ms / 9), y: p.y + 0.6 * Math.cos(ms / 7) });
  for (let i = 0; i < 13; i++) {
    const id = `a0${i % 8}`;
    const b = await s.eval(`__park.body('${id}')`);
    if (!b) continue;
    const twice = i >= 10;
    const hands = [{ down: 20, up: 140, count: 1, path: shake(b) }, ...(twice ? [{ down: 230, up: 330, count: 2, path: shake(b) }] : [])];
    const r = await s.stage.play({ hz: 60, ms: twice ? 700 : 400, hands });
    const up = max(r.map((q) => q.w));
    const chosen = await s.eval('__park.e().selected');
    if (chosen === id) n++;
    if (up || chosen !== id) bad++, notes.push(`${id}: ${up ? 'lifted' : `selected: ${chosen}`}`);
    await s.stage.key('Escape');
    await s.eval('__park.e().select(null)');
    if (twice) await s.stage.front();
    else await s.stage.rest(200);
  }
  await s.watch(null);
  await lifts(s);
  say('lift.click', bad, n, notes.join(', '));
});

piece('lift.lost', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  let [bad, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const how of ['let go outside the window', 'the window loses the focus', 'the pointer is taken away', 'the right button meanwhile', 'the button went up unseen']) {
    await s.stage.front();
    const who = (await near(s, 1, { left: 60 }))[0];
    need(who, 'nobody within reach');
    const { p } = who;
    await s.stage.play({ hz: 60, ms: 700, hands: [{ down: 20, path: (ms) => ({ x: p.x - 50 * reach(ms / 500), y: p.y }) }] });
    const at = s.stage.at;
    if ((await s.who(who.id)).y > 0.1) n++;
    const up = { button: 'left', buttons: 0, clickCount: 1 };
    if (how.startsWith('let go')) {
      await s.stage.mouse('mouseMoved', { x: -80, y: at.y }, { button: 'left', buttons: 1 });
      await s.stage.mouse('mouseReleased', { x: -80, y: at.y }, up);
    } else if (how.startsWith('the window')) await s.eval("window.dispatchEvent(new Event('blur'))");
    else if (how.startsWith('the pointer')) await s.eval("__probe.pageCanvas().dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'mouse' }))");
    else if (how.startsWith('the right')) {
      await s.stage.mouse('mousePressed', at, { button: 'right', buttons: 3, clickCount: 1 });
      await s.stage.mouse('mouseReleased', at, { button: 'right', buttons: 1, clickCount: 1 });
      await s.stage.mouse('mouseReleased', at, up);
    } else await s.eval(`__probe.pageCanvas().dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX: ${at.x}, clientY: ${at.y}, buttons: 0 }))`);
    await s.stage.rest(1000);
    const left = (await s.all()).filter((a) => a.y > 0.01);
    if (left.length) bad++, notes.push(how);
    await s.stage.mouse('mouseReleased', at, up);
    await s.stage.key('Escape');
    await s.wait(1000);
    await s.eval('__park.sim().drop()');
    await downAgain(s);
  }
  need(n, 'nobody can be lifted');
  say('lift.lost', bad, n, notes.join(', '));
});

/** the camera goes along with somebody: two quick clicks on them @param {Park} s @param {string} id */
export async function followed(s, id) {
  await s.stage.front();
  await s.click(await s.body(id), { n: 2, gap: 160 });
  await s.stage.rest(2500);
  need((await s.eval('__park.e().followId ?? null')) === id, 'the camera follows nobody');
  await s.heard();
}

piece('lift.follow lift.resume', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  let [moved, n, rest, back] = [0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const { id } of await near(s, 2, { right: 120 })) {
    await followed(s, id);
    await s.watch(WHO(id));
    const p = await s.body(id);
    const r = await s.stage.play({ hz: 60, ms: 1300, hands: [{ down: 20, up: 1200, path: (ms) => ({ x: p.x + 300 * reach(ms / 1000), y: p.y + 20 * reach(ms / 1000) }) }] });
    const was = /** @type {Row} */ (r[0]).w;
    const told = (await s.heard()).filter(([k]) => k === 'follow').length;
    if (last(between(r, 0, 1190)).w.up > 0.2) n++;
    moved = Math.max(moved, max(between(r, 0, 1190).map((q) => gap(q.w.o, was.o))) + 100 * told);
    if (told) notes.push(`${told} events of following`);
    // three seconds after they are down the camera has them again where it held them before
    await s.until(`__park.sim().actors.get('${id}').y < 0.005`, 4, 100);
    await s.stage.rest(3000);
    const now = await s.eval(WHO(id));
    const on = (await s.eval('__park.e().followId ?? null')) === id;
    const d = gap(now, was);
    rest = Math.max(rest, on ? d : 100 + d);
    back++;
    await s.watch(null);
    await s.eval('__park.e().follow(null)');
    await downAgain(s);
  }
  need(n, 'nobody who is followed can be carried');
  say('lift.follow', moved, n, notes.join(', '));
  say('lift.resume', rest, n ? back : 0);
});

/**
 * How far the point that was pressed is from the pointer, px in the picture, nothing subtracted: the worst
 * from the picture in which the hand has gone 4 px until it lets go. The first row is the moment of the press.
 * @param {Row[]} r @param {(ms: number) => Pt} path @param {number} down @param {number} up
 */
function astray(r, path, down, up) {
  const [was, p] = [/** @type {Row} */ (r[0]).w, path(0)];
  const held = r.filter((q) => q.t > down && q.t < up);
  const from = held.findIndex((q) => gap(path(q.t - down), p) > 4);
  return max(held.slice(from).map((q) => gap({ x: q.w.x - was.x, y: q.w.y - was.y }, { x: path(q.t - down).x - p.x, y: path(q.t - down).y - p.y })));
}

piece('lift.along lift.halt lift.soft', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  let [far, n, off, sat] = [0, 0, 0, 0];
  /** @type {number[]} */
  const times = [];
  /** @type {string[]} */
  const away = [];
  /** @type {string[]} */
  const notes = [];
  for (const { id } of await near(s, 3, { left: 200 })) {
    if (n >= 2) break;
    // carried away and put down: they walk back, and the camera goes along
    await s.stage.front();
    const b = await s.body(id);
    await s.stage.play({ hz: 60, ms: 900, hands: [{ down: 20, up: 800, path: (ms) => ({ x: b.x - 200 * reach(ms / 700), y: b.y }) }] });
    await s.until(`__park.sim().actors.get('${id}').y < 0.005`, 4, 100);
    // two quick clicks: close to them, and along with them
    await s.stage.rest(300);
    await s.click(await s.body(id), { n: 2, gap: 160 });
    await s.stage.rest(600);
    await s.watch(WHO(id));
    let r = await s.stage.play({ hz: 60, ms: 500 });
    for (let k = 0; k < 24 && !(last(r).w.v > 0.9); k++) r = await s.stage.play({ hz: 60, ms: 250 });
    r = await s.stage.play({ hz: 60, ms: 300 });
    const walked = last(r).w.v > 0.5 && gap(last(r).w.o, /** @type {Row} */ (r[0]).w.o) > 3;
    const p = await s.eval(`__park.body('${id}')`);
    if (!p || !walked) {
      notes.push(`${id}: ${p ? `the camera did not go along (${(await s.eval('__park.e().followId ?? null')) === id ? 'followed' : 'not followed'}, ${last(r).w.v.toFixed(1)} m/s)` : 'out of reach'}`);
      await s.eval('__park.e().follow(null)');
      await downAgain(s);
      continue;
    }
    const path = (/** @type {number} */ ms) => ({ x: p.x + Math.min(30, ms / 3), y: p.y });
    const q = await s.stage.play({ hz: 60, ms: 1400, hands: [{ down: 8, up: 1390, path }] });
    await s.watch(null);
    const i = q.findIndex((x) => x.w.up > 1e-3);
    if (i < 1) {
      notes.push(`${id}: not lifted`);
      await s.eval('__park.e().follow(null)');
      continue;
    }
    n++;
    const d = astray(q, path, 8, 1390);
    off = Math.max(off, d);
    away.push(`walking ${d.toFixed(1)}`);
    // the last picture before the lift is where the island was "from that moment on"
    const held = q.slice(i - 1, -1);
    const o = /** @type {Row} */ (held[0]).w.o;
    far = Math.max(far, max(held.map((x) => gap(x.w.o, o))));
    // it stands when it is within a third of a px of where it stays
    const end = last(held).w.o;
    const k = held.findIndex((x, m) => held.slice(m).every((y) => gap(y.w.o, end) < 0.34));
    times.push((/** @type {Row} */ (held[Math.max(0, k)]).t - /** @type {Row} */ (held[0]).t) / 1000);
    await s.eval('__park.e().follow(null)');
    await downAgain(s);
  }
  // somebody who sits, close by, the camera on them
  const seat = (await near(s, 1, { right: 120 }))[0];
  if (seat) {
    await followed(s, seat.id);
    await s.watch(WHO(seat.id));
    const p = await s.body(seat.id);
    const path = (/** @type {number} */ ms) => ({ x: p.x + 200 * reach(ms / 700), y: p.y + 20 * reach(ms / 700) });
    const r = await s.stage.play({ hz: 60, ms: 1000, hands: [{ down: 20, up: 900, path }] });
    await s.watch(null);
    if (last(between(r, 0, 890)).w.up > 0.2) {
      sat++;
      const d = astray(r, path, 20, 900);
      off = Math.max(off, d);
      away.push(`from a seat ${d.toFixed(1)}`);
    }
  }
  need(n, `nobody whom the camera goes along with can be lifted (${notes.join(', ')})`);
  say('lift.along', off, Math.min(n, 2) + sat, [...away, ...notes].join(', '));
  say('lift.halt', far, n, notes.join(', '));
  // both ends count: a hard stop is as wrong as a long one
  say('lift.soft', Math.min(...times) < 0.03 ? Math.min(...times) : max(times), n, times.map((t) => t.toFixed(3)).join(' / '));
});

piece('lift.react', async ({ open, say }) => {
  const s = await open({ fresh: true });
  await seated(s, 8);
  const who = (await near(s, 1, { right: 120 }))[0];
  need(who, 'nobody within reach');
  const click = await s.stage.play({ hz: 60, ms: 700, hands: Park.clicks(who.p) });
  const seen = click.reduce((n, x) => n + x.commits, 0);
  await s.stage.key('Escape');
  await s.eval('__park.e().select(null)');
  await s.stage.rest(800);
  // the hand is there already: that it came is no part of the gesture
  const p = await s.body(who.id);
  await s.stage.mouse('mouseMoved', p);
  await s.stage.rest(700);
  await s.watch(WHO(who.id));
  const r = await s.stage.play({ hz: 60, ms: 2200, hands: [{ down: 100, up: 1500, path: (ms) => ({ x: p.x + 110 * Math.sin(ms / 220), y: p.y }) }] });
  await s.watch(null);
  need(max(r.map((x) => x.w.up)) > 0.1, 'nobody can be lifted');
  const down = r.find((x) => x.t > 1500 && x.w.up < 0.005)?.t ?? 2200;
  say('lift.react', between(r, 100, down).reduce((n, x) => n + x.commits, 0), seen, `${seen} for one click`);
});

/** frames in which somebody was in the hand and moved, and what they cost @param {Row[]} r */
const carried = (r) => r.filter((x, i) => i && along(x, /** @type {Row} */ (r[i - 1])));
/** somebody is in the hand and has moved with it since @param {Row} now @param {Row} was */
const along = (now, was) => !!now.w && !!was.w && now.w.up > 0.05 && (now.w.x !== was.w.x || now.w.y !== was.w.y);
/** the same from the very first px off the ground: a picture that is owed to the hand @param {Row} now @param {Row} was */
const held = (now, was) => !!now.w && !!was.w && now.w.up > 0 && (now.w.x !== was.w.x || now.w.y !== was.w.y);
/** how long somebody was carried, in sixtieths of a second: a slow page has fewer pictures and the same time @param {Row[]} r */
const sixtieths = (r) => Math.round(r.reduce((t, x) => t + x.gap, 0) / (1000 / 60));
const costs = (/** @type {Row[]} */ r) => r.map((x) => x.cpu + (x.gpu ?? 0));
const swing = (/** @type {Pt} */ p, /** @type {number} */ far) => (/** @type {number} */ ms) => ({ x: p.x + far * Math.sin(ms / 260), y: p.y + 0.3 * far * Math.sin(ms / 410) });

piece('lift.median lift.p95 lift.max lift.gap', async ({ open, say, log, atEnd }) => {
  /** @type {{ mid: number, p95: number, max: number, gap: number, n: number }[]} */
  const all = [];
  atEnd(() => {
    const seen = all.length ? Math.min(...all.map((x) => x.n)) : 0;
    for (const [id, k] of /** @type {const} */ ([['lift.median', 'mid'], ['lift.p95', 'p95'], ['lift.max', 'max'], ['lift.gap', 'gap']])) {
      const v = all.map((x) => x[k]);
      say(id, worst(id, v), seen, `${pages(v.length)}: ${v.map((x) => x.toFixed(1)).join(' / ')}`);
    }
  });
  for (let i = 0; i < 3; i++) {
    const s = await open({ live: true, fresh: true });
    await seated(s, 15);
    const who = (await near(s, 1, { left: 100, right: 100 }))[0];
    need(who, 'nobody within reach');
    await s.watch(WHO(who.id));
    // the very first lift of this page
    const first = await s.stage.live({ ms: 3400, hands: [{ down: 200, up: 3300, path: swing(who.p, 90) }] });
    const cold = carried(first);
    if (!cold.length) need(false, 'nobody can be lifted');
    const known = (/** @type {Row[]} */ r) => r.length > 60 && r.filter((x) => x.gpu === null).length < r.length * 0.1;
    const page = { mid: NaN, p95: known(cold) ? part(costs(cold), 0.95) : NaN, max: known(cold) ? max(costs(cold)) : NaN, gap: cold.length > 60 ? longestWait(first, [{ after: owed(first, 'drag'), sure: 3250, end: 3300 }], held) : NaN, n: sixtieths(cold) };
    all.push(page);
    await s.until(SEATED, 20, 500);
    // three seconds of turning, then to and fro once more: the usual cost
    const from = await s.stage.empty(0.06, 0.88);
    const wide = (await s.stage.box()).w * 0.6;
    await s.stage.live({ ms: 3200, unread: true, hands: [{ down: 50, up: 3100, path: (ms) => ({ x: from.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: from.y }) }] });
    await s.eval('(() => { __probe.engine().resetView(); })()');
    await s.wait(1200);
    const b = (await near(s, 1, { left: 100, right: 100 }))[0];
    if (b) await s.watch(WHO(b.id));
    const warm = b ? carried(await s.stage.live({ ms: 3300, hands: [{ down: 20, up: 3200, path: swing(b.p, 90) }] })) : [];
    await s.watch(null);
    if (known(warm)) page.mid = part(costs(warm), 0.5);
    page.n = Math.min(page.n, sixtieths(warm));
    log(`  ${cold.length} + ${warm.length} frames with somebody in the hand`);
    await s.close();
  }
});

piece('lift.big', async ({ open, say }) => {
  const s = await open({ live: true, fresh: true, w: 2560, h: 1400 });
  await seated(s, 15);
  const who = (await near(s, 1, { left: 160, right: 160 }))[0];
  need(who, 'nobody within reach');
  await s.watch(WHO(who.id));
  const all = await s.stage.live({ ms: 5200, hands: [{ down: 200, up: 5100, path: swing(who.p, 150) }] });
  const r = carried(all);
  await s.watch(null);
  need(r.length, 'nobody can be lifted');
  const p = shown(all, [{ after: owed(all, 'drag'), sure: 5050, end: 5100 }], held);
  say('lift.big', p.worst, r.length, `longest wait ${p.longest.toFixed(1)} ms, card ${part(r.map((x) => x.gpu ?? 0), 0.5).toFixed(1)} ms`);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  both: `(e) => { const go = e.sim.carry.bind(e.sim); let was = null; e.sim.carry = (x, z) => { if (was !== null) e.orbit.around.set(e.orbit.around.at + (x - was) * 0.05); was = x; go(x, z); }; const drop = e.sim.drop.bind(e.sim); e.sim.drop = () => { was = null; drop(); }; }`,
  grabby: `(e) => { let p = null; addEventListener('pointerdown', (q) => { const k = e.pick(q.clientX, q.clientY); const [x, z] = e.orbit.ground(...e.at(q.clientX, q.clientY)); const near = [...e.sim.actors.values()].filter((a) => a.kind === 'agent' && !a.leaving).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]; p = { x: q.clientX, id: k?.id && e.sim.actors.get(k.id)?.kind === 'agent' ? k.id : near?.id, on: false }; }, true); addEventListener('pointermove', (q) => { if (p && !p.on && Math.abs(q.clientX - p.x) > 5) { p.on = true; e.sim.lift(p.id); e.wake?.(); } }, true); addEventListener('pointerup', () => { if (p?.on) e.sim.drop(); p = null; }, true); }`,
  jumpy: `(e) => { let on = false; addEventListener('pointerdown', (q) => { const k = e.pick(q.clientX, q.clientY); if (k?.kind === 'person' && !k.bubble && e.sim.lift(k.id)) { on = true; const a = e.sim.actors.get(k.id); e.sim.carry(a.x, a.z); e.wake?.(); } }, true); addEventListener('pointerup', () => { if (on) e.sim.drop(); on = false; }, true); }`,
  chase: `(e) => { const go = e.sim.step.bind(e.sim); let was = false; e.sim.step = (dt, now, calm) => { go(dt, now, calm); const a = e.followId && e.sim.actors.get(e.followId); if (a && a.air) { if (!was) e.emit('follow', e.followId); was = true; for (const [k, v] of [['x', a.x], ['z', a.z]]) if (typeof e.orbit[k] === 'number') e.orbit[k] += (v - e.orbit[k]) * Math.min(1, dt * 6); e.orbit.look?.(); } else was = false; }; }`,
  aside: `(e) => { const go = e.sim.carry.bind(e.sim); e.sim.carry = (x, z) => go(x + (e.followId ? 0.9 : 0), z); }`,
  slam: `(e) => { const step = e.orbit.step.bind(e.orbit); let at = null; e.orbit.step = (dt) => { const a = e.followId && e.sim.actors.get(e.followId); if (a && a.air) { at ??= { ...e.view, cam: e.view.cam }; Object.assign(e.view, at); return; } at = null; step(dt); }; }`,
  dropout: `(e) => { const go = e.sim.drop.bind(e.sim); e.sim.drop = () => { go(); e.follow(null); }; }`,
  noisy: `(e) => { const go = e.sim.carry.bind(e.sim); e.sim.carry = (x, z) => { go(x, z); const s = window.office.simulation; window.office.emit('agents:update', { seq: ++s.seq, full: s.list().map((a) => ({ ...a })), stats: s.stats() }); }; }`
};
