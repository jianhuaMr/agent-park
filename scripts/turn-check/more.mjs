/**
 * What the other scenes leave out of section D: tilt, place and size at 60 and 144, the very first px
 * of a slow hand, a painted head at the edge of the picture, pictures that come late, the rest of
 * less motion, and the other gestures in the large window.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, sleep, WINDOW } from './lib.mjs';
import { worst } from './limits.mjs';
import { atTime, jumps, max, owed, reach, shifted, shown, top, tug } from './motion.mjs';

/** @typedef {import('./lib.mjs').Stage} Stage */
/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {import('./lib.mjs').Pt} Pt */
/** @typedef {import('./scenes.mjs').Run} Run */

const NORMAL = 65 / 180; // windows per second
/** @param {Row[]} r */
const last = (r) => /** @type {Row} */ (r[r.length - 1]);
/** @param {Row[]} r */
const first = (r) => /** @type {Row} */ (r[0]);
/** @param {Stage} s @param {Pt} p @param {number} n @param {number} between ms from one click to the next: in real time a hand needs some, and a quick one 80 */
async function click(s, p, n = 1, between = 0) {
  await s.mouse('mouseMoved', p);
  for (let i = 1; i <= n; i++) {
    if (i > 1 && between) await sleep(between);
    await s.mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: i });
    await s.mouse('mouseReleased', p, { button: 'left', clickCount: i });
  }
}
/** somebody who does not walk, not in the middle @param {Stage} s @returns {Promise<string>} */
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
/** where somebody is now, in the window @param {Stage} s @param {string} who @returns {Promise<Pt>} */
const place = (s, who) => s.eval(`(() => { const r = __probe.pageCanvas().getBoundingClientRect(), b = __probe.engine().agentScreenRect(${JSON.stringify(who)}); return { x: r.x + b.x + b.width / 2, y: r.y + b.y + b.height * 0.55 }; })()`);

/** @param {Run} run */
export async function more(run) {
  const { say, log } = run;
  const s = await run.open();
  try {
    const who = await sitter(s);
    const box = await s.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const toy = await s.eval("location.pathname.endsWith('toy.html')");

    // a slow hand: the island feels its first px, not the fourth
    {
      let late = 0;
      const from = await s.empty(0.06, 0.88);
      for (const hz of [60, 144]) {
        await s.front();
        const r = await s.play({ hz, ms: 200, hands: [{ down: 0, path: (ms) => ({ x: from.x + 60 * (ms / 1000), y: from.y }) }] });
        await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
        const moved = r.findIndex((x) => x.yaw !== first(r).yaw);
        late = Math.max(late, moved < 0 ? 99 : moved - 1);
      }
      say('first.px', late, '60 px a second, at 60 and 144 frames');
    }

    // the same gestures at 60 and at 144, whatever they move; begun and ended on a frame of both
    {
      const T = 1000 / 12;
      const e = 0.01;
      const q = await s.empty(0.05, 0.06);
      const c = await s.empty(0.5, 0.92);
      // the few px that make a press aside a drag are not caught up on: the same few for both rates
      /** @type {Record<string, { yaw: number, near?: boolean, ms: number, hands?: import('./lib.mjs').Hand[], at?: { ms: number, do: () => Promise<unknown> }[] }>} */
      const ways = {
        'pulled down beyond the end, let go': { yaw: 0, ms: 2500, hands: [{ down: T + e, up: 8 * T + e, path: (ms) => ({ x: q.x + 0.1 * ms, y: q.y + 1.1 * ms }) }] },
        'tilted a little, let go': { yaw: 0, ms: 2000, hands: [{ down: T + e, up: 6 * T + e, path: (ms) => ({ x: q.x, y: q.y + 0.3 * ms }) }] },
        wheel: { yaw: 0, ms: 1500, at: [1, 2, 3].map((i) => ({ ms: i * T + e, do: () => s.mouse('mouseWheel', { x: mid.x + 120, y: mid.y }, { deltaX: 0, deltaY: -120 }) })) },
        'to a person': { yaw: 0, ms: 2500, at: [{ ms: T + e, do: async () => click(s, await place(s, who), 2) }] },
        'home from there': { yaw: 0, near: true, ms: 2500, at: [{ ms: T + e, do: async () => (await s.focus(), s.key('Home')) }] },
        'aside beyond the end, let go': { yaw: 0, near: true, ms: 2500, hands: [{ down: T + e, up: 7 * T + e, button: 'right', path: (ms) => ({ x: c.x, y: c.y - (ms > 0 ? 6 + 1.4 * Math.max(0, ms - T) : 0) }) }] }
      };
      let tilt = 0;
      let where = 0;
      /** @type {string[]} */
      const notes = [];
      for (const [name, w] of Object.entries(ways)) {
        /** @type {Row[][]} */
        const r = [];
        for (const hz of [60, 144]) {
          await s.front(w.yaw);
          if (w.near) {
            await click(s, await place(s, who), 2);
            await s.rest(2500);
          }
          r.push(await s.play({ hz, ms: w.ms, track: who, hands: w.hands ?? [], at: w.at ?? [] }));
        }
        const [a, b] = /** @type {[Row[], Row[]]} */ (r);
        const d = max(a.map((x) => Math.max(Math.abs(x.pitch - atTime(b, x.t, 'pitch')), Math.abs(x.yaw - atTime(b, x.t)))));
        // under a hand that moves the island directly the two rates see the hand at different moments: judged once it is gone
        const up = w.hands?.[0]?.button === 'right' ? (w.hands[0].up ?? 0) : 0;
        const p = max(a.filter((x) => x.t > up).map((x) => Math.hypot(/** @type {number} */ (x.x) - atTime(b, x.t, 'x'), /** @type {number} */ (x.y) - atTime(b, x.t, 'y'))));
        const went = Math.max(Math.abs(last(a).yaw - first(a).yaw), max(a.map((x) => Math.abs(x.pitch - first(a).pitch))), max(a.map((x) => Math.abs(/** @type {number} */ (x.y) - /** @type {number} */ (first(a).y)))));
        if (went < 2) throw new Error(`${name}: nothing moved`);
        tilt = Math.max(tilt, d);
        where = Math.max(where, p);
        notes.push(`${name} ${d.toFixed(3)} deg ${p.toFixed(2)} px`);
      }
      log(`  60 against 144: ${notes.join('; ')}`);
      say('rates.tilt', tilt);
      say('rates.place', where);
    }

    // somebody waits out of sight: their head at the edge is clicked, and the island turns to them
    if (toy) {
      say('head.jumps', 0, 'the toy has no heads');
      say('head.turn', 0, 'the toy has no heads');
    } else {
      // everybody waits; then the view is so close that some are out of it
      await s.eval(`(() => { const o = window.office; const l = o.simulation.list(); o.setAgents(l.map((a) => (a.kind === 'main' ? { ...a, status: 'waiting', statusSince: Date.now(), waiting: { reason: 'permission', certain: true, message: 'x' } } : a))); })()`);
      await s.rest(9000);
      const find = `(() => { const e = __probe.engine(), r = __probe.pageCanvas().getBoundingClientRect(); const d = e.orbit.view.dpr; for (let y = 24; y < r.height - 20; y += 12) for (const x of [30, r.width - 34]) { const h = e.tags.at(x * d, y * d); if (h?.away) return { x: r.x + x, y: r.y + y, id: h.id }; } for (let x = 30; x < r.width - 30; x += 12) for (const y of [30, 76, r.height - 76, r.height - 34]) { const h = e.tags.at(x * d, y * d); if (h?.away) return { x: r.x + x, y: r.y + y, id: h.id }; } return null; })()`;
      let turned = 0;
      let worst = 0;
      let n = 0;
      /** @type {string[]} */
      const notes = [];
      // from here somebody who waits is behind the trunk of the big tree: the island must turn to show them. Looked at from low down: from above the head is over the trunk
      /** @type {number | null} */
      const found = await s.eval(`(() => { const e = __probe.engine(); for (let y = 0; y < 360; y++) { e.setPose({ yaw: (y * Math.PI) / 180, pitch: 0.28, scale: 'auto', x: 0, y: null, z: 0 }, 0); for (const a of e.sim.actors.values()) if (a.level === 'waiting' && e.hidden(a)) return y; } return null; })()`);
      const behind = found ?? NaN;
      /** @type {[number, number][]} */
      const views = [[0, 5], [120, -5], [250, 5]];
      if (Number.isNaN(behind)) log('  nobody who waits is behind the trunk from any side: the turn to them was not seen');
      else views.push([behind, 0]);
      for (const [yaw, dx] of views) {
        /** @type {Row[][]} */
        const r = [];
        /** @type {{ x: number, y: number, id: string } | null} */
        let head = null;
        for (const hz of [120, 480]) {
          await s.front(yaw);
          if (dx) await s.eval(`__probe.engine().setPose({ scale: __probe.engine().getScale() * 3, x: ${dx}, y: 0.8, z: ${dx} }, 0)`);
          else await s.eval('__probe.engine().setPose({ pitch: 0.28 }, 0)');
          await s.rest(1500);
          head = await s.eval(find);
          if (!head) break;
          const h = head;
          r.push(await s.play({ hz, ms: hz === 120 ? 4000 : 800, track: h.id, at: [{ ms: 100, do: () => click(s, h) }] }));
        }
        const [a, b] = r;
        if (!a || !b || !head) continue;
        n++;
        // up to 0.7 s after the click, as for the keys: the last step into place (0.004 degrees, a thirtieth
        // of a px) is a step by itself and reads as 1.8 degrees a second at 480
        const j = /** @type {const} */ (['yaw', 'x', 'y', 'scale']).map((k) => jumps(a.filter((x) => x.t <= 800), b, k));
        worst = Math.max(worst, ...j);
        const way = a.reduce((m, x, i) => m + (i ? Math.abs(x.yaw - /** @type {Row} */ (a[i - 1]).yaw) : 0), 0);
        turned = Math.max(turned, way);
        say('top.max', top(a), 'to a head at the edge');
        const e = last(a);
        const seen = /** @type {number} */ (e.x) > 0 && /** @type {number} */ (e.x) < box.w && /** @type {number} */ (e.y) > 0 && /** @type {number} */ (e.y) < box.h;
        if (!seen) worst = NaN;
        notes.push(`${way.toFixed(0)} deg, fastest ${top(a).toFixed(0)}, ${seen ? 'in' : 'NOT in'} the picture, jumps ${j.map((x) => x.toFixed(0)).join('/')}`);
      }
      say('head.jumps', n ? worst : NaN, n ? notes.join('; ') : 'no head was found at the edge');
      say('head.turn', n ? turned : NaN);
    }
  } finally {
    await s.close();
  }

  // pictures come late: fewer pixels, by steps too small to see, and sharp again softly
  const l = await run.open();
  try {
    await l.eval(readFileSync(join(HERE, 'eyes.js'), 'utf8'));
    const from = await l.empty(0.06, 0.88);
    await l.front();
    const size = '(() => { const e = __probe.main()?.canvas ?? __probe.pageCanvas(); const g = __probe.main()?.gl; const v = g ? g.getParameter(g.VIEWPORT) : [0, 0, e.width, e.height]; return [e.width, e.height, v[2], v[3]]; })()';
    /** @type {string[]} */
    const sizes = [];
    await l.eval(`void (__probe.S.after = () => (window.__sizes ??= []).push(${size}))`);
    // 40 pictures a second on a screen that shows 60
    await l.play({ hz: 40, ms: 2000, hands: [{ down: 50, up: 1950, path: (ms) => ({ x: from.x + (NORMAL * WINDOW.w * ms) / 1000, y: from.y }) }] });
    const all = /** @type {number[][]} */ (await l.eval('window.__sizes'));
    for (const v of all) if (sizes[sizes.length - 1] !== v.join('x')) sizes.push(v.join('x'));
    await l.eval("__eyes.watch('page')");
    const r = await l.play({ hz: 60, ms: 1700 });
    /** @type {number[]} */
    const d = await l.eval('__eyes.changes()');
    await l.eval('__eyes.take(), 0');
    let stands = r.length - 1;
    while (stands > 0 && /** @type {Row} */ (r[stands - 1]).yaw === last(r).yaw) stands--;
    // change k lies between picture k and k + 1; the last step of the camera may bring one along
    const after = d.slice(Math.max(0, stands - 1));
    const whole = after.reduce((n, x) => n + x, 0);
    say('late.pop', whole > 0.3 ? (100 * max(after)) / whole : 0, `${max(after).toFixed(2)} of ${whole.toFixed(2)} grey levels; stands at ${/** @type {Row} */ (r[stands]).t.toFixed(0)} ms`);
    // px of the picture, against the picture before
    const px = all.map((v) => /** @type {number} */ (v[2]) * /** @type {number} */ (v[3]));
    say('late.step', max(px.map((x, i) => (i ? 100 * Math.abs(x / /** @type {number} */ (px[i - 1]) - 1) : 0))), `down to ${((100 * Math.min(...px)) / /** @type {number} */ (px[0])).toFixed(0)}% of the px`);
    log(`  late pictures: sizes ${sizes.length}, ${sizes[0]} … ${sizes[sizes.length - 1]}`);
    log(`  changes after letting go (60 a second): ${d.map((x) => x.toFixed(2)).join(' ')}`);
  } finally {
    await l.close();
  }

  // less motion: the ways home that the other scenes leave out
  const q = await run.open();
  try {
    await q.eval('__probe.engine().setOptions({ reducedMotion: true })');
    const button = await q.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /主视角|front view|适应窗口|fit/i.test(x.getAttribute('aria-label') ?? '')); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const clear = await q.empty(0.04, 0.06);
    /** @type {number[]} */
    const n = [];
    for (const go of [() => click(q, /** @type {Pt} */ (button)), () => click(q, clear, 2), async () => (await q.focus(), q.key('Home'))]) {
      await q.front(200);
      const r = await q.play({ hz: 60, ms: 900, at: [{ ms: 90, do: go }] });
      const start = r.findIndex((x) => x.t >= 90);
      n.push(Math.abs(last(r).yaw - 360) < 0.01 ? r.findIndex((x, i) => i >= start && x.yaw === last(r).yaw) - start + 1 : NaN);
    }
    say('less.frames', n.some(Number.isNaN) ? NaN : max(n), `home by button, double click, Home: ${n.join(', ')}`);
  } finally {
    await q.close();
  }
}

/** real time: every gesture but the turn, in the large window; three pages, the worst @param {Run} run */
export async function large(run) {
  const { say, log, atEnd } = run;
  for (let i = 0; i < 3; i++) {
    const s = await run.open({ w: 2560, h: 1400, live: true });
    try {
      const box = await s.box();
      const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      const who = await s.eval('window.office.simulation.list()[0].id');
      /** pictures a second, of every gesture @type {number[]} */
      const each = [];
      /** @type {string[]} */
      const notes = [];
      // a record with a hole in one gesture does not take away what an earlier one of this page has lost
      atEnd(() => void (each.length && say('big.move', worst('big.move', each), notes.join('; '))));
      /** @param {string} name @param {Row[]} rows @param {string} what sets it going: the first picture is owed to that @param {number} [sure] until then the hand moves */
      const note = (name, rows, what, sure) => {
        const r = rows.filter((x, k) => k && shifted(x, /** @type {Row} */ (rows[k - 1]))).slice(1);
        const p = shown(rows, [{ after: owed(rows, what), sure }], shifted);
        each.push(p.worst);
        notes.push(`${name} ${p.worst.toFixed(1)}/s, longest ${p.longest.toFixed(0)} ms`);
        const late = r.filter((x) => (x.wait ?? x.gap) > 20);
        if (late.length) log(`  late, ${name}: ${late.slice(0, 12).map((x) => `at ${x.t.toFixed(0)} after ${(x.wait ?? x.gap).toFixed(0)} ms (page ${x.cpu.toFixed(1)}, card ${(x.gpu ?? NaN).toFixed(1)})`).join('; ')}`);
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
      log(`  2560x1400: ${notes.join('; ')}`);
      say('big.move', worst('big.move', each), notes.join('; '));
    } finally {
      await s.close();
    }
    // for whoever reads a miss; it excuses nothing
    const { late } = await run.machine();
    if (late) log(`  right after it the machine itself lost ${late} of 90 frames of an empty page`);
  }
}
