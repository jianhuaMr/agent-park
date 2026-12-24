/**
 * What section D asks for besides the single gestures of scenes.mjs: everything that moves is broken
 * off at every stage by everything that can break it off, the way home from anywhere, the whole way
 * at 60 and 144, the other window, and the cost of the gestures that do not turn.
 */
import { sleep, WINDOW } from './lib.mjs';
import { worst } from './limits.mjs';
import { atTime, between, jumps, kick, max, owed, part, reach, settled, shifted, shown, speeds, top, tug } from './motion.mjs';

/** @typedef {import('./lib.mjs').Stage} Stage */
/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {import('./lib.mjs').Pt} Pt */
/** @typedef {import('./lib.mjs').Hand} Hand */
/** @typedef {import('./scenes.mjs').Run} Run */

const NORMAL = 65 / 180; // windows per second
const HARD = 220 / 180;
/** @param {Row[]} r */
const last = (r) => /** @type {Row} */ (r[r.length - 1]);
/** @param {Row[]} r */
const first = (r) => /** @type {Row} */ (r[0]);
/** the way to the nearest front, degrees @param {number} yaw */
const near = (yaw) => Math.abs(yaw - Math.round(yaw / 360) * 360);
/** @param {Pt} from @param {number} v px a second */
const steady = (from, v, vy = 0) => /** @param {number} ms */ (ms) => ({ x: from.x + (v * ms) / 1000, y: from.y + (vy * ms) / 1000 });

/** @param {Stage} s @param {Pt} p @param {number} n @param {number} between ms from one click to the next: in real time a hand needs some, and a quick one 80 */
async function click(s, p, n = 1, between = 0) {
  await s.mouse('mouseMoved', p);
  for (let i = 1; i <= n; i++) {
    if (i > 1 && between) await sleep(between);
    await s.mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: i });
    await s.mouse('mouseReleased', p, { button: 'left', clickCount: i });
  }
}
/** where somebody is now, in the window @param {Stage} s @param {string} who @returns {Promise<Pt>} */
const place = (s, who) => s.eval(`(() => { const r = __probe.pageCanvas().getBoundingClientRect(), b = __probe.engine().agentScreenRect(${JSON.stringify(who)}); return { x: r.x + b.x + b.width / 2, y: r.y + b.y + b.height * 0.55 }; })()`);
/** @param {Stage} s @returns {Promise<Pt>} */
const button = (s) => s.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /主视角|front view|适应窗口|fit/i.test(x.getAttribute('aria-label') ?? '')); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
/** @param {Stage} s @returns {Promise<string>} somebody who sits still, not in the middle */
async function sitter(s) {
  await s.front();
  const read = '(() => { const e = __probe.engine(), r = __probe.pageCanvas().getBoundingClientRect(); return (window.office?.simulation?.list?.() ?? []).map((a) => { const b = e.agentScreenRect?.(a.id); return b && [a.id, b.x + b.width / 2, b.y + b.height, Math.hypot(b.x + b.width / 2 - r.width / 2, b.y + b.height / 2 - r.height / 2)]; }).filter(Boolean); })()';
  /** @type {[string, number, number, number][]} */
  const a = await s.eval(read);
  await s.rest(700);
  /** @type {[string, number, number, number][]} */
  const b = await s.eval(read);
  const still = b.filter((p) => a.some((q) => q[0] === p[0] && Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 0.5) && p[3] > 60).sort((p, q) => p[3] - q[3]);
  if (!still[0]) throw new Error('nobody sits still');
  return still[0][0];
}

/**
 * The same test as motion.mjs `jumps`, on a short piece around one moment at 480 and 1920 a second: a
 * push changes the speed a quarter as much in a quarter of the time, a jump of speed as much (100 %),
 * a jump of place four times as much (400 %). What is left when the push is taken off is the jump itself;
 * below what a screen can show (0.1 px or 0.01 degrees within a picture of 60) it is none.
 * @param {Row[]} a @param {Row[]} b @param {import('./motion.mjs').Key} key
 */
function sharp(a, b, key) {
  const [p, q] = [kick(a, key), kick(b, key)];
  const size = /** @type {number} */ (first(a).scale) || 1;
  // per second: 0.6 degrees; 6 px; as much of the size as moves the rim of the window by 6 px
  const least = key === 'yaw' || key === 'pitch' ? 0.6 : key === 'scale' ? (size * 6) / 500 : 6;
  return (4 * q - p) / 3 < least ? 0 : (100 * q) / p;
}

/** everything that moves, broken off early, in the middle and late, by everything that can @param {Run} run */
export async function breaks(run) {
  const { say, log } = run;
  const s = await run.open();
  try {
    const who = await sitter(s);
    const other = await s.eval(`(() => { const l = window.office.simulation.list().map((a) => a.id); return l.find((x) => x !== ${JSON.stringify(who)} && __probe.engine().agentScreenRect(x)) ?? null; })()`);
    const from = await s.empty(0.06, 0.88);
    const low = await s.empty(0.05, 0.94);
    const high = await s.empty(0.05, 0.06);
    const box = await s.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const LEAD = 40;
    const AFTER = 110;
    /** what moves, and how long after its start it is broken off @type {{ name: string, yaw: number, at: number[], go: () => Promise<Hand[]>, held?: boolean }[]} */
    const movers = [
      { name: 'pull', yaw: 0, at: [60, 200, 600], held: true, go: async () => [{ down: 0, path: steady(from, NORMAL * WINDOW.w) }] },
      { name: 'hard pull', yaw: 0, at: [500], held: true, go: async () => [{ down: 0, path: steady(from, HARD * WINDOW.w) }] },
      { name: 'slide', yaw: 0, at: [470, 650, 950], go: async () => [{ down: 0, up: 450, path: steady(from, HARD * WINDOW.w) }] },
      { name: 'key', yaw: 0, at: [30, 200, 550], go: async () => (await s.focus(), await s.key('ArrowRight'), []) },
      { name: 'home', yaw: 170, at: [40, 700, 1700, 2100], go: async () => (await s.focus(), await s.key('0'), []) },
      { name: 'to a person', yaw: 40, at: [40, 200, 500], go: async () => (await click(s, await place(s, who), 2), []) },
      { name: 'wheel', yaw: 0, at: [44, 70, 120, 190], go: async () => (await s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }), []) },
      // the wheel goes on beyond the closest view; and moved aside further than it may go, from the whole and from close by
      { name: 'wheel beyond the end', yaw: 0, at: [60, 150, 240], go: async () => { for (let i = 0; i < 14; i++) await s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }); return []; } },
      { name: 'aside, let go', yaw: 0, at: [360, 420, 560], go: async () => [{ down: 0, up: 300, button: 'right', path: (/** @type {number} */ ms) => ({ x: low.x + 0.9 * ms, y: low.y - 1.2 * ms }) }] },
      { name: 'aside close by, let go', yaw: 60, at: [360, 460], go: async () => (await s.eval('__probe.engine().setPose({ scale: __probe.engine().getScale() * 2.5 }, 0)'), await s.rest(300), [{ down: 0, up: 300, button: 'right', path: (/** @type {number} */ ms) => ({ x: low.x + 2 * ms, y: low.y - 2 * ms }) }]) },
      { name: 'back from an end', yaw: 0, at: [660, 720, 850], go: async () => [{ down: 0, up: 650, path: (/** @type {number} */ ms) => ({ x: high.x, y: high.y + (box.h - 110) * reach(ms / 600) }) }] }
    ];
    /** what breaks it off @type {Record<string, () => { hands?: Hand[], at?: { ms: number, do: () => Promise<unknown> }[] }>} */
    const breakers = {
      'a hand, still': () => ({ hands: [{ down: LEAD, path: () => low }] }),
      'a hand the other way': () => ({ hands: [{ down: LEAD, path: (ms) => ({ x: low.x + 1.1 * ms, y: low.y - 0.5 * ms }) }] }),
      'the other key': () => ({ at: [{ ms: LEAD, do: () => s.key('ArrowLeft') }] }),
      home: () => ({ at: [{ ms: LEAD, do: () => s.key('Home') }] }),
      wheel: () => ({ at: [{ ms: LEAD, do: () => s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }) }] }),
      'a person': () => ({ at: [{ ms: LEAD, do: async () => (other ? click(s, await place(s, other), 2) : undefined) }] }),
      'letting go': () => ({ at: [{ ms: LEAD, do: () => s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 }) }] })
    };
    /** @type {{ what: string, turn: number, rest: number }[]} */
    const all = [];
    for (const m of movers) {
      const by = m.held ? ['the other key', 'home', 'wheel', 'letting go'] : Object.keys(breakers).filter((x) => x !== 'letting go');
      for (const at of m.at) for (const b of by) {
        /** @param {number} hz */
        const go = async (hz) => {
          await s.front(m.yaw);
          await s.rest(200);
          const hands = await m.go();
          await s.play({ hz: 120, ms: Math.max(17, at - LEAD), hands });
          const h = /** @type {typeof breakers[string]} */ (breakers[b])();
          // the hand that holds it goes on as it was
          const t = at - LEAD;
          const hand = hands[0] && (hands[0].up ?? Infinity) > t ? hands[0] : null;
          /** @type {{ ms: number, do: () => Promise<unknown> }[]} */
          const on = [];
          if (hand) {
            const up = (hand.up ?? Infinity) - t;
            for (let ms = 1000 / hz; ms < Math.min(up, b === 'letting go' ? LEAD : AFTER); ms += 1000 / hz) on.push({ ms, do: () => s.mouse('mouseMoved', hand.path(t + ms), { button: 'left', buttons: 1 }) });
            if (up < AFTER) on.push({ ms: up, do: () => s.mouse('mouseReleased', hand.path(t + up), { button: 'left', clickCount: 1 }) });
          }
          const r = await s.play({ hz, ms: AFTER, track: who, hands: h.hands ?? [], at: [...on, ...(h.at ?? [])] });
          await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
          return r;
        };
        const [a, f] = [await go(480), await go(1920)];
        all.push({ what: `${m.name} at ${at} ms, ${b}`, turn: Math.max(sharp(a, f, 'yaw'), sharp(a, f, 'pitch')), rest: Math.max(sharp(a, f, 'x'), sharp(a, f, 'y'), sharp(a, f, 'scale')) });
      }
    }
    for (const [id, k] of /** @type {const} */ ([['break.turn', 'turn'], ['break.place', 'rest']])) {
      const v = [...all].sort((p, q) => q[k] - p[k]);
      const w = /** @type {typeof all[number]} */ (v[0]);
      say(id, w[k], `${all.length} ways; worst: ${w.what}`);
      log(`  ${id}: ${v.slice(0, 5).map((x) => `${x[k].toFixed(0)}% ${x.what}`).join('; ')}`);
    }
  } finally {
    await s.close();
  }
}

/** one steady pull through the whole range, up and around: the island must not lurch on the way @param {Run} run */
export async function sweeps(run) {
  const { say, log } = run;
  let worst = 0;
  let note = '';
  for (const o of [{}, { w: 2560, h: 1400 }, { w: 1000, h: 861 }]) {
    const s = await run.open(o);
    try {
      const who = await sitter(s);
      const box = await s.box();
      const top = await s.empty(0.05, 0.05);
      const low = await s.empty(0.05, 0.95);
      const across = Math.max(640, o.w ?? WINDOW.w) / 180;
      for (const [name, yaw, from, vx, vy] of /** @type {[string, number, Pt, number, number][]} */ ([['up', 0, top, 0, 1], ['up', 120, top, 0, 1], ['down', 0, low, 0, -1], ['around', 0, low, 1, 0], ['both', 0, top, 1, 0.6]])) {
        /** @type {Row[][]} */
        const r = [];
        for (const hz of [120, 480]) {
          await s.front(yaw);
          const v = 60 * across;
          const ms = Math.min(1400, ((vy ? box.h * 0.9 : box.w * 0.9) / v) * 1000);
          r.push(await s.play({ hz, ms, track: who, hands: [{ down: 0, path: steady(from, vx * v, vy * v) }] }));
          await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
        }
        const [a, b] = /** @type {[Row[], Row[]]} */ (r);
        for (const k of /** @type {const} */ (['yaw', 'pitch', 'x', 'y', 'scale'])) {
          const j = jumps(a, b, k);
          const v = speeds(b, k);
          let at = 3;
          for (let i = 3; i < v.length; i++) if (Math.abs(/** @type {number} */ (v[i]) - /** @type {number} */ (v[i - 1])) > Math.abs(/** @type {number} */ (v[at]) - /** @type {number} */ (v[at - 1]))) at = i;
          const x = /** @type {Row} */ (b[at]);
          const text = `${name} from ${yaw} at ${o.w ?? WINDOW.w} px, ${k}: ${/** @type {number} */ (v[at - 2]).toFixed(0)} → ${/** @type {number} */ (v[Math.min(v.length - 1, at + 1)]).toFixed(0)} a second at ${x.yaw.toFixed(0)} / ${x.pitch.toFixed(1)} deg`;
          if (j > 40) log(`  ${j.toFixed(0)}% ${text}`);
          if (j > worst) [worst, note] = [j, text];
        }
      }
    } finally {
      await s.close();
    }
  }
  say('sweep.jumps', worst, note);
}

/** the way home from anywhere, by every entrance; and the same way at 60 and at 144 @param {Run} run */
export async function homes(run) {
  const { say, log } = run;
  const s = await run.open();
  try {
    const who = await sitter(s);
    await s.front();
    await s.rest(500);
    /** @type {{ x: number, y: number, s: number }} */
    const was = await s.eval(`(() => { const b = __probe.engine().agentScreenRect(${JSON.stringify(who)}); return { x: b.x + b.width / 2, y: b.y + b.height, s: b.width }; })()`);
    const btn = await button(s);
    /** @type {Record<string, () => Promise<unknown>>} */
    const how = {
      Home: async () => (await s.focus(), s.key('Home')),
      0: async () => (await s.focus(), s.key('0')),
      button: () => click(s, btn),
      // beside the island: over it somebody close by may be under the pointer
      'double click': async () => click(s, await s.empty(0.04, 0.06), 2)
    };
    let excess = 0;
    let off = 0;
    let tops = 0;
    let long = 0;
    /** @type {string[]} */
    const notes = [];
    // turned any way, also more than once around; tilted; close to somebody who is followed
    for (const [name, yaw] of /** @type {[string, number][]} */ ([['Home', 200], ['0', -200], ['button', 190], ['double click', 170], ['Home', 545], ['0', -350], ['button', -175], ['double click', 200], ['button', 200], ['Home', -190]])) {
      await s.front(yaw);
      await click(s, await place(s, who), 2);
      await s.rest(1500);
      // tilted, and pushed aside on top of it
      const p = await s.empty(0.05, 0.9);
      await s.play({ hz: 60, ms: 1500, hands: [{ down: 0, up: 500, path: (ms) => ({ x: p.x, y: p.y - 260 * reach(ms / 450) }) }] });
      const start = (await s.pose()).yaw;
      const r = await s.play({ hz: 60, ms: 4800, track: who, at: [{ ms: 100, do: /** @type {() => Promise<unknown>} */ (how[name]) }] });
      const e = last(r);
      const way = r.reduce((n, x, i) => n + (i ? Math.abs(x.yaw - /** @type {Row} */ (r[i - 1]).yaw) : 0), 0);
      const d = Math.max(Math.hypot(/** @type {number} */ (e.x) - was.x, /** @type {number} */ (e.y) - was.y), 100 * Math.abs(/** @type {number} */ (e.scale) / was.s - 1), near(e.yaw), Math.abs(e.pitch - 34));
      excess = Math.max(excess, way - near(start));
      off = Math.max(off, d);
      tops = Math.max(tops, top(r));
      long = Math.max(long, settled(r, 100, { near: 0.5, slow: 2 }));
      notes.push(`${name} from ${start.toFixed(0)}: ${way.toFixed(0)} deg, off ${d.toFixed(2)}`);
    }
    log(`  ${notes.join('; ')}; longest ${long.toFixed(1)} s`);
    say('home.near', excess, `10 ways, longest ${long.toFixed(1)} s`);
    say('home.whole', off);
    say('top.max', tops, 'the way home');
    // keys pressed again and again, and one that is held down
    for (const n of [12, 60]) {
      await s.front();
      await s.focus();
      const r = await s.play({ hz: 120, ms: 2500, at: Array.from({ length: n }, (_, i) => ({ ms: 50 + i * (n === 12 ? 90 : 33), do: () => (n === 12 || i === 0 ? s.key('ArrowRight') : s.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, autoRepeat: true })) })) });
      say('top.max', top(r), n === 12 ? 'twelve presses' : 'a key held down');
    }

    // the same way at every rate: keys and home, begun on a moment that is a frame at all of them
    {
      const T = 1000 / 12;
      let way = 0;
      let end = 0;
      for (const [yaw, key] of /** @type {[number, string][]} */ ([[0, 'ArrowRight'], [170, '0'], [40, 'Home']])) {
        /** @type {Row[][]} */
        const r = [];
        for (const hz of [60, 144]) {
          await s.front(yaw);
          await s.focus();
          r.push(await s.play({ hz, ms: 3000, at: [{ ms: T + 0.01, do: () => s.key(key) }] }));
        }
        const [a, b] = /** @type {[Row[], Row[]]} */ (r);
        const d = max(a.map((x) => Math.abs(x.yaw - atTime(b, x.t))));
        way = Math.max(way, d);
        end = Math.max(end, Math.abs(last(a).yaw - last(b).yaw));
        log(`  60 against 144, ${key} from ${yaw}: on the way ${d.toFixed(2)} deg`);
      }
      say('rates.fly', way);
      say('rates.end', end, 'keys and home');
    }

    // stopped by a hand at the highest speed, and a hard pull that stops with the hand on it
    {
      const from = await s.empty(0.06, 0.88);
      const p = await s.empty(0.5, 0.92);
      await s.front();
      const r = await s.play({ hz: 144, ms: 1700, hands: [{ down: 50, up: 650, path: steady(from, HARD * WINDOW.w) }, { down: 670, path: () => p }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      say('brake.time', settled(between(r, 670, 9e9), 670, { slow: 1.5 }), `from ${Math.abs(/** @type {number} */ (speeds(r)[r.findIndex((x) => x.t >= 668)])).toFixed(0)} deg/s`);
      await s.front();
      const h = await s.play({ hz: 144, ms: 1900, hands: [{ down: 50, path: (ms) => steady(from, HARD * WINDOW.w)(Math.min(ms, 650)) }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      say('follow.time', settled(h, 700, { near: 0.5, slow: 3 }), 'after a hard pull');
    }
  } finally {
    await s.close();
  }

  // the large window
  const w = await run.open({ w: 2560, h: 1400 });
  try {
    const from = await w.empty(0.06, 0.88);
    await w.front();
    const px = 1500;
    const r = await w.play({ hz: 60, ms: (px / (0.3 * 2560)) * 1000 + 900, hands: [{ down: 0, path: (ms) => ({ x: from.x + Math.min(px, (0.3 * 2560 * ms) / 1000), y: from.y }) }] });
    await w.mouse('mouseReleased', w.at, { button: 'left', clickCount: 1 });
    say('width.turn', (Math.abs(last(r).yaw - first(r).yaw) * 2560) / px, 'at 2560 px');
    await w.front();
    const h = await w.play({ hz: 144, ms: 2600, hands: [{ down: 50, up: 700, path: steady(from, HARD * 2560) }] });
    say('top.max', top(h), 'at 2560 px');
  } finally {
    await w.close();
  }
}

/** nothing moves any more: also right after everything has moved; and less motion, the rest of it @param {Run} run */
export async function still(run) {
  const { say } = run;
  const e = await run.open({ empty: true });
  try {
    await e.rest(3000);
    const from = await e.empty(0.06, 0.88);
    const box = await e.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    await e.play({ hz: 60, ms: 3000, hands: [{ down: 50, up: 600, path: steady(from, HARD * WINDOW.w, 300) }] });
    await e.play({ hz: 60, ms: 1500, at: [0, 1, 2].map((i) => ({ ms: 50 + i * 60, do: () => e.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }) })) });
    await e.play({ hz: 60, ms: 1500, hands: [{ down: 50, up: 600, button: 'right', path: steady(from, 300) }] });
    const away = (await e.play({ hz: 60, ms: 4000 })).filter((x) => x.painted).length;
    await e.focus();
    await e.play({ hz: 60, ms: 5000, at: [{ ms: 50, do: () => e.key('0') }] });
    const home = (await e.play({ hz: 60, ms: 4000 })).filter((x) => x.painted).length;
    // a hand rests on it and does nothing
    await e.play({ hz: 60, ms: 3000, hands: [{ down: 50, path: (ms) => ({ x: from.x + Math.min(60, ms * 0.2), y: from.y }) }] });
    const held = (await e.play({ hz: 60, ms: 4000 })).filter((x) => x.painted).length;
    await e.mouse('mouseReleased', e.at, { button: 'left', clickCount: 1 });
    say('idle.after', Math.max(away, home, held), `turned, closer and aside ${away}; home ${home}; a still hand on it ${held}`);
  } finally {
    await e.close();
  }

  const s = await run.open();
  try {
    const who = await sitter(s);
    const box = await s.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    await s.eval('__probe.engine().setOptions({ reducedMotion: true })');
    /** frames until it is there @param {() => Promise<unknown>} act @param {import('./motion.mjs').Key[]} keys */
    const frames = async (act, keys) => {
      const r = await s.play({ hz: 60, ms: 1200, track: who, at: [{ ms: 90, do: act }] });
      const start = r.findIndex((x) => x.t >= 90);
      const end = last(r);
      const moved = keys.some((k) => Math.abs(/** @type {number} */ (end[k]) - /** @type {number} */ (first(r)[k])) > 1);
      return moved ? r.findIndex((x, i) => i >= start && keys.every((k) => Math.abs(/** @type {number} */ (x[k]) - /** @type {number} */ (end[k])) < 0.02)) - start + 1 : NaN;
    };
    await s.front(40);
    await s.rest(400);
    /** @type {[string, number][]} */
    const n = [];
    const at = await place(s, who);
    n.push(['to a person', await frames(() => click(s, at, 2), ['scale'])]);
    await s.focus();
    n.push(['home from there', await frames(() => s.key('Home'), ['yaw', 'scale'])]);
    n.push(['wheel', await frames(() => s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: -240 }), ['scale'])]);
    say('less.frames', n.some((x) => Number.isNaN(x[1])) ? NaN : max(n.map((x) => x[1])), n.map((x) => `${x[0]} ${x[1]}`).join(', '));
  } finally {
    await s.close();
  }

  // the switch of the system itself, not the one in the settings of the product
  const o = await run.open();
  try {
    await o.page.emulateMedia({ reducedMotion: 'reduce' });
    await o.front();
    await o.rest(500);
    await o.focus();
    const r = await o.play({ hz: 60, ms: 1200, at: [{ ms: 90, do: () => o.key('ArrowRight') }] });
    const start = r.findIndex((x) => x.t >= 90);
    const there = r.findIndex((x, i) => i >= start && Math.abs(x.yaw - last(r).yaw) < 1e-3);
    say('less.system', Math.abs(last(r).yaw - first(r).yaw) > 20 ? there - start + 1 : NaN);
  } finally {
    await o.close();
  }
}

/** real time: what the other gestures cost, right after opening; three pages, the worst @param {Run} run */
export async function costs(run) {
  const { say, log, atEnd } = run;
  /** @type {Record<string, { p95: number, longest: number, gap: number }[]>} */
  const seen = {};
  atEnd(() => {
    for (const [name, v] of Object.entries(seen)) log(`  ${name}: 95% ${v.map((x) => x.p95.toFixed(1)).join(' / ')}, longest ${v.map((x) => x.longest.toFixed(1)).join(' / ')}, gap ${v.map((x) => x.gap.toFixed(1)).join(' / ')}`);
    for (const [id, k] of /** @type {const} */ ([['move.p95', 'p95'], ['move.max', 'longest'], ['move.gap', 'gap']])) {
      const w = Object.entries(seen).map(([name, v]) => ({ name, v: worst(id, v.map((x) => x[k])) })).sort((a, b) => b.v - a.v);
      say(id, worst(id, w.map((x) => x.v)), w.map((x) => `${x.name} ${x.v.toFixed(1)}`).join(', '));
    }
  });
  for (let i = 0; i < 3; i++) {
    const s = await run.open({ live: true });
    try {
      const box = await s.box();
      const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      const who = await s.eval('(window.office.simulation.list().find((a) => a.status === "idle" || a.status === "working") ?? window.office.simulation.list()[0]).id');
      /** @param {string} name @param {Row[]} rows @param {string} what sets it going: the first picture is owed to that @param {number} [sure] until then the hand moves */
      const note = (name, rows, what, sure) => {
        const r = rows.filter((x, k) => k && shifted(x, /** @type {Row} */ (rows[k - 1])) && x.painted);
        const c = r.map((x) => x.cpu + (x.gpu ?? 0));
        (seen[name] ??= []).push({ p95: part(c, 0.95), longest: max(c), gap: Math.max(max(r.slice(1).map((x) => x.wait ?? x.gap)), shown(rows, [{ after: owed(rows, what), sure }], shifted).longest) });
      };
      await s.eval(`void (__probe.S.track = ${JSON.stringify(who)})`);
      note('closer', await s.live({ ms: 2600, at: Array.from({ length: 24 }, (_, k) => ({ ms: 200 + k * 80, do: () => s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: k < 12 ? -100 : 100 }) })) }), 'wheel');
      await s.eval('__probe.engine().setOptions({ scale: __probe.engine().getScale() * 2.2 })');
      await s.live({ ms: 900, unread: true });
      const p = await s.empty(0.5, 0.5);
      note('aside', await s.live({ ms: 2200, hands: [{ down: 200, up: 2000, button: 'right', path: (ms) => ({ x: p.x + 220 * Math.sin(ms / 280), y: p.y + 120 * Math.sin(ms / 400) }) }] }), 'along', 1950);
      const q = await s.empty(0.1, 0.9);
      note('turned close by', await s.live({ ms: 2400, hands: [{ down: 200, up: 1700, path: (ms) => ({ x: q.x + tug(ms) + box.w * 0.6 * reach(ms / 1400), y: q.y }) }] }), 'px', 1470);
      // the island has to stand: what is left of the turn, hundredths of a px, would pass for the answer to the key
      await s.live({ ms: 1500, unread: true });
      await s.focus();
      note('home', await s.live({ ms: 3000, at: [{ ms: 200, do: () => s.key('Home') }] }), 'Home');
      const at = await place(s, who);
      note('to a person', await s.live({ ms: 2000, at: [{ ms: 200, do: () => click(s, at, 2, 80) }] }), 'dblclick');
    } finally {
      await s.close();
    }
  }
}
