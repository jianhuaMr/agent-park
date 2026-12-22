/**
 * The gestures and what is read from them. Each scene opens on a park at the front and at rest, and
 * hands its numbers to `say(id, value)`; limits.mjs decides. Nothing here knows how the camera works.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, WINDOW } from './lib.mjs';
import { breaks, costs as moves, homes, still as rests, sweeps } from './stages.mjs';
import { large, more } from './more.mjs';
import { atTime, between, jumps, kick, max, painted, part, reach, rise, settled, speeds, top, wayBack } from './motion.mjs';

/** @typedef {import('./lib.mjs').Stage} Stage */
/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {import('./lib.mjs').Pt} Pt */
/** @typedef {import('./limits.mjs').Id} Id */
/**
 * @typedef {object} Run
 * @property {(o?: { w?: number, h?: number, live?: boolean, empty?: boolean, widget?: boolean }) => Promise<Stage>} open a fresh page
 * @property {(id: Id, value: number, note?: string) => void} say
 * @property {string} pictures folder @property {(text: string) => void} log
 */

const EYES = readFileSync(join(HERE, 'eyes.js'), 'utf8');
const NORMAL = 65 / 180; // windows per second: 65 degrees a second when a window is half a turn
const HARD = 220 / 180;
/** pictures a second for the jump test (motion.mjs `jumps`) */
const COARSE = 120;
const FINE = 480;
/** a straight pull at a steady speed; `v` in px per second @param {Pt} from @param {number} v */
const steady = (from, v, vy = 0) => /** @param {number} ms */ (ms) => ({ x: from.x + (v * ms) / 1000, y: from.y + (vy * ms) / 1000 });
/** … that stops after `stop` ms @param {Pt} from @param {number} v @param {number} stop */
const stops = (from, v, stop, vy = 0) => /** @param {number} ms */ (ms) => steady(from, v, vy)(Math.min(ms, stop));
/** @param {Row[]} rows */
const last = (rows) => /** @type {Row} */ (rows[rows.length - 1]);
/** @param {Row[]} rows */
const first = (rows) => /** @type {Row} */ (rows[0]);

/**
 * Another picture for the card after each of ours, outside of the clock that weighs ours: a card that
 * works much less than it could slows itself down, and then our picture seems to cost two or three times
 * what it does. For the log only: the judgement stays with the reading the document asks for.
 */
const LOAD = `(() => {
  const g = Object.assign(document.createElement('canvas'), { width: 1024, height: 1024 }).getContext('webgl2');
  const p = g.createProgram();
  for (const [t, s] of [[g.VERTEX_SHADER, 'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'], [g.FRAGMENT_SHADER, 'precision highp float;out vec4 o;void main(){float a=gl_FragCoord.x;for(int i=0;i<1200;i++)a=sin(a*1.3+gl_FragCoord.y);o=vec4(a);}']]) {
    const x = g.createShader(t);
    g.shaderSource(x, '#version 300 es\\n' + s);
    g.compileShader(x);
    g.attachShader(p, x);
  }
  g.linkProgram(p);
  g.useProgram(p);
  __probe.S.after = () => (g.drawArrays(g.TRIANGLES, 0, 3), g.flush());
})()`;

/** somebody who sits still, near the middle of the window but off the axis: the eye rests on them */
/** @param {Stage} s @returns {Promise<string | null>} */
async function sitter(s) {
  await s.front();
  const read = '(() => { const e = __probe.engine(), r = __probe.pageCanvas().getBoundingClientRect(); return (window.office?.simulation?.list?.() ?? []).map((a) => { const b = e.agentScreenRect?.(a.id); return b && [a.id, b.x + b.width / 2, b.y + b.height, Math.hypot(b.x + b.width / 2 - r.width / 2, b.y + b.height / 2 - r.height / 2)]; }).filter(Boolean); })()';
  /** @type {[string, number, number, number][]} */
  const a = await s.eval(read);
  await s.rest(700);
  /** @type {[string, number, number, number][]} */
  const b = await s.eval(read);
  const still = b.filter((p) => a.some((q) => q[0] === p[0] && Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 0.5) && p[3] > 60);
  still.sort((p, q) => p[3] - q[3]);
  return still[0]?.[0] ?? null;
}

/** the weight of the island: pulls of every kind @param {Run} run */
async function pulls(run) {
  const { say, log } = run;
  const s = await run.open();
  try {
    const box = await s.box();
    const W = WINDOW.w;
    const from = await s.empty(0.06, 0.88);
    const back = await s.empty(0.94, 0.88);
    const D = 100;
    /** @type {number[]} */
    const tops = [];
    /** @param {number} hz @param {number} v windows per second @param {number} ms of the pull @param {number} hold */
    const pull = async (hz, v, ms, hold, every = 1) => {
      await s.front();
      const r = await s.play({ hz, ms: D + ms + hold, hands: [{ down: D, path: stops(from, v * W, ms), every }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      tops.push(top(r));
      return r;
    };

    // a steady pull that stops with the hand still on it
    const normal = await pull(144, NORMAL, 1100, 900);
    say('start.normal', rise(between(normal, 0, D + 1100), D), `full speed ${top(between(normal, 0, D + 1100)).toFixed(0)} deg/s`);
    say('follow.time', settled(normal, D + 1100, { near: 0.5, slow: 3 }), `hand stops at ${Math.abs(atTime(normal, D + 1100)).toFixed(1)}, ends at ${Math.abs(last(normal).yaw).toFixed(1)} deg`);
    say('follow.back', wayBack(between(normal, D + 1100, 9e9)));

    const hard = await pull(144, HARD, 700, 1300);
    say('start.hard', rise(between(hard, 0, D + 700), D));
    const pullTop = top(between(hard, 0, D + 700));
    say('top.reached', pullTop);
    // loss of push near the top, against the strongest push: a cut-off speed loses all of it at once
    {
      const r = between(hard, D, D + 700);
      const v = speeds(r).map(Math.abs);
      const a = v.map((x, i) => (i > 1 ? x - /** @type {number} */ (v[i - 1]) : 0));
      const strongest = max(a);
      let worst = 0;
      for (let i = 2; i < a.length; i++) if (/** @type {number} */ (v[i]) > pullTop * 0.6) worst = Math.max(worst, /** @type {number} */ (a[i - 1]) - /** @type {number} */ (a[i]));
      say('top.soft', (100 * worst) / strongest);
    }
    const yank = await pull(144, HARD * 3, 230, 900);
    say('yank.gain', top(yank) / pullTop, `${pullTop.toFixed(0)} → ${top(yank).toFixed(0)} deg/s`);

    // across the window, slowly
    {
      const w = box.x + box.w - 24 - from.x;
      const r = await pull(60, 0.3, (w / (0.3 * W)) * 1000, 900);
      const turn = Math.abs(last(r).yaw - first(r).yaw);
      say('width.turn', (turn * W) / w, `${turn.toFixed(1)} deg over ${w.toFixed(0)} px; over the canvas (${box.w.toFixed(0)} px) that is ${((turn * box.w) / w).toFixed(0)}`);
    }
    // as somebody turns it to have a look
    {
      await s.front();
      const r = await s.play({ hz: 60, ms: D + 1900, hands: [{ down: D, path: (ms) => ({ x: from.x + W * 0.4 * reach(ms / 1000), y: from.y }) }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      const [a, b] = [first(r).yaw, last(r).yaw];
      const share = r.map((x) => (x.yaw - a) / (b - a));
      const [i, j] = [share.findIndex((x) => x >= 0.1), share.findIndex((x) => x >= 0.9)];
      say('normal.speed', Math.abs((/** @type {Row} */ (r[j]).yaw - /** @type {Row} */ (r[i]).yaw) / ((/** @type {Row} */ (r[j]).t - /** @type {Row} */ (r[i]).t) / 1000)), `${Math.abs(b - a).toFixed(0)} deg, fastest ${top(r).toFixed(0)}`);
      tops.push(top(r));
    }

    // the first frame, at every rate; past the few px that make it more than a click
    {
      let late = 0;
      /** @type {number[]} */
      const shares = [];
      for (const hz of [60, 120, 144]) {
        await s.front();
        const v = 700;
        const r = await s.play({ hz, ms: 300, hands: [{ down: 0, path: steady(from, v) }] });
        await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
        const step = 1000 / hz;
        const start = r.findIndex((x) => (v * x.t) / 1000 > 4);
        const moved = r.findIndex((x) => Math.abs(x.yaw - first(r).yaw) > 1e-3);
        late = Math.max(late, moved < 0 ? 99 : moved - start);
        const a = moved < 0 ? 0 : Math.abs(/** @type {Row} */ (r[moved]).yaw - first(r).yaw);
        shares.push((100 * a) / ((v * step * (moved || 1)) / 1000 / W * 180));
      }
      say('first.frame', Math.max(0, late), '60, 120, 144 frames');
      say('first.amount', shares.reduce((p, q) => (Math.abs(q - 25) > Math.abs(p - 25) ? q : p)), shares.map((x) => x.toFixed(1)).join(' / '));
    }

    // the same at 60 and 144, let go in the middle; several mouse reports per frame. The hand comes and
    // goes right after a moment that is a frame at both rates, so that both know the same of it
    {
      /** @param {number} hz @param {number} every */
      const go = async (hz, every) => {
        await s.front();
        return s.play({ hz, ms: 2600, hands: [{ down: 1000 / 12 + 0.01, up: 11000 / 12 + 0.01, path: steady(from, NORMAL * W), every }] });
      };
      const [a, b, c] = [await go(60, 1), await go(144, 1), await go(60, 4)];
      say('rates.end', Math.abs(last(a).yaw - last(b).yaw));
      say('rates.way', max(a.map((r) => Math.abs(r.yaw - atTime(b, r.t)))));
      say('newest.point', max(a.map((r, i) => Math.abs(r.yaw - /** @type {Row} */ (c[i]).yaw))));
      say('paints.frame', max([...a, ...b, ...c].map((r) => r.presents)));
    }

    // a steady pull must look steady, and bring a picture every frame
    {
      let uneven = 0;
      let made = 100;
      /** @type {string[]} */
      const each = [];
      for (const hz of [60, 120, 144]) {
        const r = await pull(hz, NORMAL, 1300, 0);
        const v = speeds(between(r, D + 800, D + 1290)).slice(1);
        const mean = v.reduce((p, q) => p + q, 0) / v.length;
        uneven = Math.max(uneven, (100 * max(v.map((x, i) => (i ? Math.abs(x - /** @type {number} */ (v[i - 1])) : 0)))) / Math.abs(mean));
        const p = painted(r);
        made = Math.min(made, p);
        each.push(`${hz}: ${p.toFixed(0)}%`);
      }
      say('speed.even', uneven);
      say('frames.turn', made, each.join(', '));
    }

    // let go: from a normal and from a hard pull
    {
      /** @type {number[]} */
      const times = [];
      /** @type {number[]} */
      const turns = [];
      let swing = 0;
      for (const v of [NORMAL, HARD]) {
        await s.front();
        const up = D + 700;
        const r = await s.play({ hz: 144, ms: up + 2600, hands: [{ down: D, up, path: steady(from, v * W) }] });
        tops.push(top(r));
        const g = between(r, up, 9e9);
        times.push(settled(g, up, { slow: 1 }));
        turns.push(Math.abs(last(g).yaw - first(g).yaw));
        swing = Math.max(swing, wayBack(g));
      }
      const middle = 0.75;
      say('glide.time', times.reduce((p, q) => (Number.isNaN(q) || Math.abs(q - middle) > Math.abs(p - middle) ? q : p)), times.map((x) => x.toFixed(2)).join(' / '));
      say('glide.turn', max(turns), turns.map((x) => x.toFixed(1)).join(' / '));
      say('glide.back', swing);
    }

    // pull, let go, take hold of it while it slides, hold, pull on the other way
    {
      /** @param {number} hz */
      const go = async (hz) => {
        await s.front();
        const p = await s.empty(0.5, 0.92);
        return s.play({ hz, ms: 2100, hands: [{ down: D, up: 700, path: steady(from, NORMAL * W) }, { down: 850, up: 1900, path: (ms) => ({ x: p.x - Math.max(0, ms - 550) * 0.4, y: p.y }) }] });
      };
      const [a, b] = [await go(COARSE), await go(FINE)];
      tops.push(top(a), top(b));
      say('speed.jumps', jumps(a, b), `${kick(a).toFixed(2)} → ${kick(b).toFixed(2)} deg/s per frame`);
      const held = between(b, 850, 1395);
      say('brake.time', settled(held, 850, { slow: 1.5 }), `from ${Math.abs(/** @type {number} */ (speeds(b)[b.findIndex((r) => r.t >= 848)])).toFixed(0)} deg/s`);
      say('brake.back', wayBack(held));
    }

    // up against around: the same pull for a fifth of a second
    {
      /** @param {number} vx @param {number} vy */
      const go = async (vx, vy) => {
        await s.front();
        const p = await s.empty(0.06, 0.2);
        const r = await s.play({ hz: 144, ms: D + 220, hands: [{ down: D, path: stops(p, vx, 1e9, vy) }] });
        await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
        return r;
      };
      const [a, p] = [await go(500, 0), await go(0, 500)];
      const [y, u] = [Math.abs(atTime(a, D + 200) - first(a).yaw), Math.abs(atTime(p, D + 200, 'pitch') - first(p).pitch)];
      say('pitch.heavier', u < 1e-3 ? NaN : u / y, `${u.toFixed(2)} against ${y.toFixed(2)} deg`);
    }
    // the wrong way round as well: both sides pull alike
    {
      await s.front();
      const r = await s.play({ hz: 60, ms: 900, hands: [{ down: D, path: steady(back, -HARD * W) }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      tops.push(top(r));
    }
    say('top.max', max(tops));
    log(`  tops: ${tops.map((x) => x.toFixed(0)).join(' ')}`);
  } finally {
    await s.close();
  }
}

/** keys, the way home, people @param {Run} run */
async function flights(run) {
  const { say } = run;
  const s = await run.open();
  try {
    /** @type {number[]} */
    const tops = [];
    const from = await s.empty(0.06, 0.88);
    const clear = await s.empty(0.5, 0.94);
    const button = await s.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => /主视角|front view|适应窗口|fit/i.test(x.getAttribute('aria-label') ?? '')); const r = b?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`);
    /** @param {Pt} p @param {number} n */
    const click = async (p, n = 1) => {
      await s.mouse('mouseMoved', p);
      for (let i = 1; i <= n; i++) {
        await s.mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: i });
        await s.mouse('mouseReleased', p, { button: 'left', clickCount: i });
      }
    };

    // arrow keys
    {
      /** @param {string} key @param {number} hz @param {number} [ms] */
      const press = async (key, hz, ms = 1900) => {
        await s.front();
        await s.focus();
        const r = await s.play({ hz, ms, at: [{ ms: 100, do: () => s.key(key) }] });
        tops.push(top(r));
        return r;
      };
      const [l, r] = [await press('ArrowLeft', 60), await press('ArrowRight', COARSE)];
      const f = await press('ArrowRight', FINE, 1000);
      const turns = [Math.abs(last(l).yaw - first(l).yaw), Math.abs(last(r).yaw - first(r).yaw)];
      const one = Math.sign(last(l).yaw - first(l).yaw) === -Math.sign(last(r).yaw - first(r).yaw);
      say('key.turn', one ? turns.reduce((p, q) => (Math.abs(q - 30) > Math.abs(p - 30) ? q : p)) : NaN, turns.map((x) => x.toFixed(2)).join(' / '));
      say('key.jumps', jumps(between(r, 0, 1000), f));
    }

    // home, from 200 degrees and by every entrance
    {
      /** @param {string} how */
      const go = (how) => async () => {
        if (how === 'button') return button ? click(/** @type {Pt} */ (button)) : undefined;
        if (how === 'double click') return click(clear, 2);
        await s.focus();
        return s.key(how);
      };
      /** @type {string[]} */
      const notes = [];
      let worst = 0;
      for (const how of ['Home', '0', 'button', 'double click']) {
        await s.front(200);
        const r = await s.play({ hz: 60, ms: 4600, at: [{ ms: 100, do: go(how) }] });
        const e = last(r);
        const off = Math.max(Math.abs(e.yaw - Math.round(e.yaw / 360) * 360), Math.abs(e.pitch - 34));
        worst = Math.max(worst, off);
        notes.push(`${how} ${off.toFixed(2)}`);
        tops.push(top(r));
        if (how === '0') {
          say('home.short', Math.abs(e.yaw - first(r).yaw));
          say('fly.back', wayBack(r));
          await s.front(200);
          const f = await s.play({ hz: FINE, ms: 1200, at: [{ ms: 100, do: go(how) }] });
          await s.front(200);
          say('home.jumps', jumps(await s.play({ hz: COARSE, ms: 1200, at: [{ ms: 100, do: go(how) }] }), f));
          await s.front(200);
          say('frames.fly', painted(await s.play({ hz: 144, ms: 2600, at: [{ ms: 100, do: go(how) }] })));
        }
      }
      say('home.front', worst, notes.join(', '));
      // 170 and 40 degrees: a flight of a fixed length takes the same time
      /** @type {number[]} */
      const t = [];
      for (const yaw of [170, 40]) {
        await s.front(yaw);
        t.push(settled(await s.play({ hz: 60, ms: 4600, at: [{ ms: 0, do: go('0') }] }), 0, { near: 0.5, slow: 2 }));
      }
      say('fly.timed', /** @type {number} */ (t[0]) / /** @type {number} */ (t[1]), `${t.map((x) => x.toFixed(2)).join(' s, ')} s`);
    }
    // typed into a field: nothing happens
    {
      await s.front(40);
      const has = await s.eval(`(() => { const i = document.querySelector('input:not([type=checkbox]):not([type=range])'); i?.focus(); return !!i; })()`);
      const r = await s.play({ hz: 60, ms: 700, at: [{ ms: 50, do: () => s.key('0') }, { ms: 150, do: () => s.key('Home') }] });
      say('home.typing', has ? Math.abs(last(r).yaw - first(r).yaw) : NaN);
      await s.eval('document.activeElement?.blur()');
    }
    // a hand takes hold on the way home, and pulls the other way
    {
      /** @param {number} hz */
      const go = async (hz) => {
        await s.front(170);
        await s.focus();
        const r = await s.play({ hz, ms: 1700, at: [{ ms: 50, do: () => s.key('0') }], hands: [{ down: 500, up: 1300, path: (ms) => ({ x: from.x + Math.max(0, ms - 200) * 0.4, y: from.y }) }] });
        tops.push(top(r));
        return r;
      };
      say('fly.break', jumps(await go(COARSE), await go(FINE)));
    }
    // close to a person by a double click
    {
      const who = await sitter(s);
      if (!who) say('fly.jumps', NaN, 'nobody sits still');
      else {
        /** @param {number} hz */
        const go = async (hz) => {
          await s.front();
          /** @type {{ x: number, y: number, width: number, height: number }} */
          const r = await s.eval(`__probe.engine().agentScreenRect(${JSON.stringify(who)})`);
          const box = await s.box();
          return s.play({ hz, ms: 1300, track: who, at: [{ ms: 100, do: () => click({ x: box.x + r.x + r.width / 2, y: box.y + r.y + r.height * 0.55 }, 2) }] });
        };
        const [a, b] = [await go(COARSE), await go(FINE)];
        const grown = /** @type {number} */ (last(a).scale) / /** @type {number} */ (first(a).scale);
        const j = /** @type {const} */ (['yaw', 'x', 'y', 'scale']).map((k) => jumps(a, b, k));
        say('fly.jumps', grown > 1.1 ? max(j) : NaN, `turn, x, y, size: ${j.map((x) => x.toFixed(0)).join(' / ')}; ${grown.toFixed(1)}x closer`);
      }
    }
    say('top.max', max(tops), 'keys and the way home');
  } finally {
    await s.close();
  }
}

/** what follows the hand directly, and the ends @param {Run} run */
async function direct(run) {
  const { say } = run;
  const s = await run.open();
  try {
    const who = await sitter(s);
    const box = await s.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    /** @param {number} dy @param {Pt} p */
    const wheel = (dy, p) => s.mouse('mouseWheel', p, { deltaX: 0, deltaY: dy });
    const out = async () => {
      await s.eval('(() => { const e = __probe.engine(); e.setOptions({ scale: e.getScale() * 2.2 }); })()');
      await s.rest(1500);
    };

    // aside: right button, from close by
    await s.front();
    await out();
    {
      const p = await s.empty(0.5, 0.5);
      const v = 0.35;
      const r = await s.play({ hz: 144, ms: 700, track: who, hands: [{ down: 50, button: 'right', path: (ms) => ({ x: p.x + v * ms, y: p.y - v * 0.5 * ms }) }] });
      await s.mouse('mouseReleased', s.at, { button: 'right', clickCount: 1 });
      const m = between(r, 120, 9e9);
      const a = first(m);
      say('pan.direct', who ? max(m.map((x) => Math.hypot(/** @type {number} */ (x.x) - /** @type {number} */ (a.x) - v * (x.t - a.t), /** @type {number} */ (x.y) - /** @type {number} */ (a.y) + v * 0.5 * (x.t - a.t)))) : NaN);
      say('frames.pan', painted(m, ['x', 'y']));
    }
    // closer: one notch
    await s.front();
    {
      const r = await s.play({ hz: 144, ms: 1100, track: who, at: [{ ms: 100, do: () => wheel(-240, mid) }] });
      const [a, b] = [/** @type {number} */ (first(r).scale), /** @type {number} */ (last(r).scale)];
      const done = r.find((x) => (/** @type {number} */ (x.scale) - a) / (b - a) >= 0.95);
      say('zoom.direct', done && b > a * 1.02 ? Math.max(0, done.t - 100) / 1000 : NaN, `${(b / a).toFixed(2)}x`);
      const many = await s.play({ hz: 144, ms: 900, track: who, at: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ ms: i * 60, do: () => wheel(-60, mid) })) });
      say('frames.zoom', painted(many, ['scale']));
    }
    // to the ends: the wheel goes on when there is no more
    {
      /** @type {number[]} */
      const over = [];
      /** @type {number[]} */
      const left = [];
      for (const dir of [-1, 1]) {
        await s.front();
        await s.play({ hz: 60, ms: 1700, track: who, at: Array.from({ length: 26 }, (_, i) => ({ ms: 20 + i * 55, do: () => wheel(dir * 240, mid) })) });
        const r = await s.play({ hz: 60, ms: 2200, track: who, at: [0, 1, 2, 3].map((i) => ({ ms: 20 + i * 40, do: () => wheel(dir * 240, mid) })) });
        const end = /** @type {number} */ (last(r).scale);
        const far = dir < 0 ? max(r.map((x) => /** @type {number} */ (x.scale) / end)) - 1 : max(r.map((x) => end / /** @type {number} */ (x.scale))) - 1;
        over.push(100 * far);
        left.push(100 * Math.abs(atTime(r, 1400, 'scale') / end - 1));
      }
      say('zoom.over', Math.min(...over), over.map((x) => x.toFixed(1)).join(' / '));
      say('zoom.returns', max(left));
    }
    // pitch: far beyond both ends
    {
      /** @type {number[]} */
      const over = [];
      /** @type {number[]} */
      const left = [];
      /** @type {number[]} */
      const tighter = [];
      for (const [end, dir] of [[68, 1], [14, -1]]) {
        const [E, d] = [/** @type {number} */ (end), /** @type {number} */ (dir)];
        await s.front();
        // which way lifts the view is the product's own choice: try, then pull that way
        const p = await s.empty(0.05, 0.5);
        const probe = await s.play({ hz: 60, ms: 400, hands: [{ down: 0, up: 250, path: steady(p, 0, 300) }] });
        const way = Math.sign(last(probe).pitch - first(probe).pitch) * d || 1;
        await s.front();
        // to the end, let go; then from there 100 px at a time, waiting each time
        const q = await s.empty(0.03, way > 0 ? 0.03 : 0.97);
        const PX = 100;
        const steps = Math.min(6, Math.floor((way > 0 ? box.y + box.h - q.y : q.y - box.y) / PX) - 1);
        const each = 700;
        await s.play({ hz: 60, ms: 4000, hands: [{ down: 0, up: 1800, path: (ms) => ({ x: q.x, y: q.y + way * (steps + 0.9) * PX * reach(ms / 900) }) }, { down: 1900, up: 2700, path: (ms) => ({ x: q.x, y: q.y + way * (steps + 0.9) * PX * reach(ms / 700) }) }] });
        const r = await s.play({ hz: 60, ms: steps * each + 2000, hands: [{ down: 0, up: steps * each, path: (ms) => ({ x: q.x, y: q.y + way * PX * (Math.floor(ms / each) + reach(((ms % each) / each) * 3.5)) }) }] });
        const at = Array.from({ length: steps }, (_, i) => d * (atTime(r, (i + 1) * each - 20, 'pitch') - E));
        over.push(max(r.map((x) => d * (x.pitch - E))));
        // … and it must not have been short of the end before it was pulled again
        left.push(Math.max(Math.abs(d * (atTime(r, steps * each + 1200, 'pitch') - E)), Math.abs(d * (first(r).pitch - E))));
        const [one, two, three] = [/** @type {number} */ (at[0]), /** @type {number} */ (at[1]), /** @type {number} */ (at[2])];
        tighter.push(one > 0.02 ? (three - two) / one : NaN);
      }
      say('pitch.over', Math.min(...over), over.map((x) => x.toFixed(1)).join(' / '));
      say('pitch.returns', max(left));
      say('pitch.tighter', tighter.some(Number.isNaN) ? NaN : max(tighter), tighter.map((x) => x.toFixed(2)).join(' / '));
    }
    // somebody is picked up
    await s.front();
    if (!who) say('lift.direct', NaN, 'nobody sits still');
    else {
      /** @type {{ x: number, y: number, width: number, height: number }} */
      const b = await s.eval(`__probe.engine().agentScreenRect(${JSON.stringify(who)})`);
      const p = { x: box.x + b.x + b.width / 2, y: box.y + b.y + b.height * 0.5 };
      const v = p.x > mid.x ? -0.12 : 0.12;
      const r = await s.play({ hz: 144, ms: 1500, track: who, hands: [{ down: 50, path: (ms) => ({ x: p.x + v * ms, y: p.y }) }] });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      const m = between(r, 700, 9e9);
      const a = first(m);
      say('lift.direct', max(m.map((x) => Math.abs(/** @type {number} */ (x.x) - /** @type {number} */ (a.x) - v * (x.t - a.t)))), `the park turned ${Math.abs(last(r).yaw - first(r).yaw).toFixed(1)} deg meanwhile`);
      say('frames.lift', Math.abs(last(r).yaw - first(r).yaw) > 0.5 ? NaN : painted(m, ['x', 'y']));
    }
  } finally {
    await s.close();
  }
}

/** the small island @param {Run} run */
async function widget(run) {
  const { say } = run;
  const s = await run.open({ widget: true });
  const m = await run.open();
  try {
    const box = await s.box();
    const mid = { x: box.x + box.w / 2, y: box.y + box.h * 0.55 };
    /** @param {number} hz @param {number} n notches @param {number} [ms] */
    const go = async (hz, n, ms = 2600) => {
      await s.front();
      return s.play({ hz, ms, at: Array.from({ length: n }, (_, i) => ({ ms: 100 + i * 50, do: () => s.mouse('mouseWheel', mid, { deltaX: 0, deltaY: 120 }) })) });
    };
    const [a, b, many] = [await go(COARSE, 2), await go(FINE, 2, 1300), await go(60, 24)];
    const turned = Math.abs(last(a).yaw - first(a).yaw);
    say('widget.top', turned > 0.5 ? top(many) : NaN, `two notches turn ${turned.toFixed(1)} deg`);
    say('widget.jumps', turned > 0.5 ? jumps(a, b) : NaN);
    // the large one, turned as far by its arrow key
    await m.front();
    await m.focus();
    const key = await m.play({ hz: 60, ms: 2600, at: [{ ms: 100, do: () => m.key('ArrowRight') }] });
    /** @param {Row[]} r time from 10% to 95% of the way */
    const taken = (r) => {
      const [p, q] = [first(r).yaw, last(r).yaw];
      const t = (/** @type {number} */ k) => (r.find((x) => (x.yaw - p) / (q - p) >= k) ?? last(r)).t;
      return t(0.95) - 100;
    };
    const one = await go(60, 1);
    say('widget.lighter', turned > 0.5 ? taken(one) / taken(key) : NaN, `${taken(one).toFixed(0)} against ${taken(key).toFixed(0)} ms`);
    // turned away, then a double click on open ground
    await s.front(100);
    const p = await s.empty(0.5, 0.75);
    const was = (await s.pose()).yaw;
    await s.mouse('mouseMoved', p);
    for (const clickCount of [1, 2]) {
      await s.mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount });
      await s.mouse('mouseReleased', p, { button: 'left', clickCount });
    }
    await s.rest(4000);
    const is = (await s.pose()).yaw;
    say('widget.home', Math.abs(was) > 50 ? Math.abs(is - Math.round(is / 360) * 360) : NaN);
  } finally {
    await Promise.all([s.close(), m.close()]);
  }
}

/** the picture itself: dabs, flicker, coming to rest; and a run of pictures for the eye @param {Run} run */
async function pictures(run) {
  const { say, log } = run;
  const s = await run.open();
  try {
    await s.eval(EYES);
    const from = await s.empty(0.06, 0.88);
    const W = WINDOW.w;
    mkdirSync(run.pictures, { recursive: true });
    // the picture is judged at the speed the document gives a normal pull, whatever this camera makes
    // of a hand: a camera that is too fast is told so in `pulls`, and must not blur this test
    await s.front();
    const made = top(between(await s.play({ hz: 60, ms: 1000, hands: [{ down: 50, up: 950, path: steady(from, NORMAL * W) }] }), 700, 950));
    const pace = NORMAL * W * Math.min(2, Math.max(0.1, 65 / made));
    /** @param {string} how @param {number} n frames in the middle of a steady turn */
    const watch = async (how, n) => {
      await s.front();
      const at = 1000;
      await s.play({ hz: 60, ms: at + 700, hands: [{ down: 50, up: at + 200, path: steady(from, pace) }], at: [{ ms: at - 0.5, do: () => s.eval(`__eyes.watch('${how}')`) }, { ms: at + (n - 0.5) * (1000 / 60), do: () => s.eval('(() => { __eyes.stopped = true; __probe.S.after = null; })()') }] });
    };
    await watch('drawn', 9);
    /** @typedef {{ slide: number, same: number, motion: number, off: number, places: number } | null} Strokes */
    const near = /** @type {Strokes} */ (await s.eval('__eyes.strokes(1)'));
    const far = /** @type {Strokes} */ (await s.eval('__eyes.strokes(8)'));
    const enough = near && far && near.places >= 40 && near.off < 1;
    if (near && far) log(`  strokes: ${near.places} places, the ground moves ${near.motion.toFixed(1)} px a frame, map exact to ${near.off.toFixed(2)} px; eight frames ${far.motion.toFixed(1)} px, alike ${far.same.toFixed(0)}%`);
    say('strokes.slide', enough ? near.slide : NaN, near ? `the ground moves ${near.motion.toFixed(1)} px meanwhile` : 'the engine has no pick()');
    say('strokes.creep', enough ? far.slide : NaN, far ? `the ground moves ${far.motion.toFixed(1)} px meanwhile` : '');
    say('strokes.same', enough ? near.same : NaN);
    await s.eval('__eyes.take(), 0');

    // for the eye: neighbouring frames as they are seen
    await watch('png', 8);
    /** @type {string[]} */
    const png = await s.eval('__eyes.take()');
    png.forEach((d, i) => writeFileSync(join(run.pictures, `turn-${i}.png`), Buffer.from(d.slice(d.indexOf(',') + 1), 'base64')));

    // A camera that hardly moves, while time stands still: what trembles then is the picture's own.
    // The way must be this short. A line of ink that slides right over a pixel darkens it and leaves
    // again: with steps of 0.01 degrees even a park drawn at four times its size shows 0.35 % to and
    // fro, with 0.001 it shows 0.0004 %
    if (await s.eval(`typeof __probe.engine().setPose === 'function'`)) {
      /** @type {number[]} */
      const shares = [];
      for (const yaw of [20, 130]) {
        await s.front(yaw);
        await s.eval(`(async () => { const e = __probe.engine(); const t = __probe.now; __eyes.watch('drawn'); for (let i = 0; i < 12; i++) { e.setPose({ yaw: (${yaw} + i * 0.001) * Math.PI / 180 }, 0); await __probe.frames([t + 17 + i * 0.002]); await __probe.frames([t + 17 + i * 0.002 + 0.001]); } })()`);
        shares.push((await s.eval('__eyes.toAndFro(20)')) ?? NaN);
        await s.eval('__eyes.take(), 0');
      }
      if (shares.some(Number.isNaN)) say('still.flicker', NaN, 'the picture did not follow the camera');
      else say('still.flicker', max(shares), shares.map((x) => x.toFixed(3)).join(' / '));
    } else say('still.flicker', NaN, 'the engine has no setPose()');

    // it comes to rest: watch from just before the last frame that moved (the change may come with it)
    {
      await s.front();
      const up = 700;
      const plan = { hz: 60, ms: 3000, hands: [{ down: 50, up, path: steady(from, pace) }] };
      const dry = await s.play(plan);
      const v = speeds(dry).map(Math.abs);
      let still = v.length - 1;
      while (still > 0 && /** @type {number} */ (v[still]) < 0.01) still--;
      const t = /** @type {Row} */ (dry[Math.max(0, still - 2)]).t;
      await s.front();
      await s.play({ ...plan, ms: t + 900, at: [{ ms: t - 0.5, do: () => s.eval(`__eyes.watch('page')`) }] });
      /** @type {number[]} */
      const d = await s.eval('__eyes.changes()');
      await s.eval('__eyes.take(), 0');
      say('rest.pop', max(d), `stands at ${(t - up).toFixed(0)} ms, all changes together ${d.reduce((p, q) => p + q, 0).toFixed(2)}`);
      // as large in motion as at rest
      const sizes = '(() => { const c = __probe.main()?.canvas ?? __probe.pageCanvas(); return c.width * c.height; })()';
      const rest = Number(await s.eval(sizes));
      let small = rest;
      await s.front();
      await s.play({ hz: 60, ms: 1200, hands: [{ down: 50, path: steady(from, pace) }], at: [500, 700, 900, 1100].map((ms) => ({ ms, do: async () => void (small = Math.min(small, Number(await s.eval(sizes)))) })) });
      await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
      say('size.turning', (100 * small) / rest);
    }
  } finally {
    await s.close();
  }
}

/** names, people walking, React @param {Run} run */
async function life(run) {
  const { say } = run;
  const s = await run.open();
  try {
    const from = await s.empty(0.06, 0.88);
    await s.front();
    const r = await s.play({ hz: 60, ms: 2300, words: true, hands: [{ down: 100, path: steady(from, NORMAL * WINDOW.w * 0.9) }] });
    await s.mouse('mouseReleased', s.at, { button: 'left', clickCount: 1 });
    say('react.commits', between(r, 0, 9e9).reduce((a, x) => a + x.commits, 0));
    {
      const m = between(r, 700, 9e9);
      /** @type {Map<string, ([number, number] | null)[]>} */
      const names = new Map();
      m.forEach((x, i) => {
        /** @type {Map<string, number>} */
        const seen = new Map();
        for (const [text, px, py] of x.said ?? []) {
          // the same words twice in a picture: told apart by their order
          const n = seen.get(text) ?? 0;
          seen.set(text, n + 1);
          const key = `${text}#${n}`;
          if (!names.has(key)) names.set(key, m.map(() => null));
          /** @type {([number, number] | null)[]} */ (names.get(key))[i] = [px, py];
        }
      });
      let jump = 0;
      let where = '';
      let blinks = 0;
      for (const [text, p] of names) {
        if (text.includes('#') && names.has(text.replace(/#\d+$/, '#1'))) continue;
        for (let i = 2; i < p.length; i++) {
          const [a, b, c] = [p[i - 2], p[i - 1], p[i]];
          if (!a || !b || !c) continue;
          const d = Math.hypot(c[0] - 2 * b[0] + a[0], c[1] - 2 * b[1] + a[1]);
          if (d > jump) [jump, where] = [d, text.slice(0, 12)];
        }
        let gone = -1;
        for (let i = 1; i < p.length; i++) {
          if (p[i - 1] && !p[i]) gone = i;
          if (!p[i - 1] && p[i] && gone >= 0 && i - gone < 30) blinks++;
        }
      }
      say('labels.jump', names.size ? jump : NaN, names.size ? `"${where}", ${names.size} texts` : 'no text was drawn');
      say('labels.blink', names.size ? blinks : NaN);
    }

    // somebody walks: asked to sit elsewhere (a new prompt, a rest), or the toy's walker
    await s.front();
    const walks = '(() => { const e = __probe.engine(); return Object.fromEntries((window.office?.simulation?.list?.() ?? []).map((a) => { const b = e.agentScreenRect?.(a.id); return b ? [a.id, [b.x + b.width / 2, b.y + b.height]] : null; }).filter(Boolean)); })()';
    await s.eval(`(() => { const e = __probe.engine(); if (e.walk) return e.walk(); const o = window.office; const l = o.simulation.list(); let n = 0; o.setAgents(l.map((a) => (a.status === 'working' && a.kind === 'main' && n++ < 4 ? { ...a, status: 'waiting', waiting: { reason: 'permission', certain: true, message: 'x' } } : a))); })()`);
    await s.rest(500);
    /** @type {Record<string, [number, number]>} */
    const a = await s.eval(walks);
    await s.rest(250);
    /** @type {Record<string, [number, number]>} */
    const b = await s.eval(walks);
    const far = Object.keys(b).map((id) => ({ id, d: a[id] ? Math.hypot(/** @type {[number, number]} */ (a[id])[0] - /** @type {[number, number]} */ (b[id])[0], /** @type {[number, number]} */ (a[id])[1] - /** @type {[number, number]} */ (b[id])[1]) : 0 })).sort((p, q) => q.d - p.d)[0];
    if (!far || far.d < 3) {
      say('walk.even', NaN, 'nobody walks');
      say('walk.stall', NaN, 'nobody walks');
    } else {
      // while the island turns slowly: then every frame counts; the turn itself is taken off by a second person
      const w = await s.play({ hz: 120, ms: 700, track: far.id });
      /** @type {number[]} */
      const steps = [];
      for (let i = 1; i < w.length; i++) steps.push(Math.hypot(/** @type {number} */ (/** @type {Row} */ (w[i]).x) - /** @type {number} */ (/** @type {Row} */ (w[i - 1]).x), /** @type {number} */ (/** @type {Row} */ (w[i]).y) - /** @type {number} */ (/** @type {Row} */ (w[i - 1]).y)));
      // only while it walks, not when it has arrived
      let n = steps.length;
      while (n && /** @type {number} */ (steps[n - 1]) < 1e-3) n--;
      const on = steps.slice(0, n);
      const usual = part(on, 0.5);
      say('walk.even', usual > 0 ? max(on) / usual : NaN, `${usual.toFixed(2)} px a frame`);
      say('walk.stall', (100 * on.filter((x) => x < 1e-3).length) / Math.max(1, on.length));
    }
  } finally {
    await s.close();
  }
}

/** nothing moves, less motion @param {Run} run */
async function quiet(run) {
  const { say } = run;
  const e = await run.open({ empty: true });
  try {
    await e.freeze();
    await e.rest(3000);
    const r = await e.play({ hz: 60, ms: 5000 });
    say('idle.paints', r.filter((x) => x.painted).length);
  } finally {
    await e.close();
  }
  const s = await run.open();
  try {
    await s.front();
    await s.eval('__probe.engine().setOptions({ reducedMotion: true })');
    await s.rest(500);
    /** @type {number[]} */
    const frames = [];
    for (const key of ['ArrowRight', '0']) {
      await s.focus();
      const r = await s.play({ hz: 60, ms: 900, at: [{ ms: 90, do: () => s.key(key) }] });
      const end = last(r).yaw;
      const start = r.findIndex((x) => x.t >= 90);
      const there = r.findIndex((x, i) => i >= start && Math.abs(x.yaw - end) < 1e-3);
      frames.push(Math.abs(end - first(r).yaw) > 20 ? there - start + 1 : NaN);
    }
    say('less.frames', frames.some(Number.isNaN) ? NaN : max(frames));
    const from = await s.empty(0.06, 0.88);
    const r = await s.play({ hz: 60, ms: 1500, hands: [{ down: 50, up: 600, path: steady(from, NORMAL * WINDOW.w) }] });
    say('less.glide', Math.abs(last(r).yaw - atTime(r, 620)));
  } finally {
    await s.close();
  }
}

/**
 * Real time, the real graphics card. The machine itself is weighed before and after with an empty
 * loop: when it stumbles without us, the numbers say nothing and the drag is done again.
 * @param {Run} run
 */
async function weight(run) {
  const { say, log } = run;
  /** @param {Pt} from @param {number} w there and back, with a pause, let go twice @returns {import('./lib.mjs').Hand[]} */
  const drag = (from, w) => [
    { down: 300, up: 1900, path: (ms) => ({ x: from.x + w * reach(ms / 1500), y: from.y - 60 * reach(ms / 1500) }) },
    { down: 2500, up: 4200, path: (ms) => ({ x: from.x + w * (1 - reach(ms / 1500)), y: from.y - 60 + 90 * reach(ms / 1500) }) }
  ];
  /** @param {Row[]} r frames in which it turned */
  const turning = (r) => r.filter((x, i) => i && x.yaw !== /** @type {Row} */ (r[i - 1]).yaw);
  /** @param {Stage} s frames of the machine that are late although nothing is asked of it */
  const noise = async (s) => {
    /** @type {{ late: number, longest: number }} */
    const n = await s.eval(`new Promise((done) => { let last = 0, n = 0, late = 0, longest = 0; const go = (t) => { if (last) { const g = t - last; longest = Math.max(longest, g); if (g > 20) late++; } last = t; if (++n < 90) __probe.real.raf(go); else done({ late, longest }); }; __probe.real.raf(go); })`);
    return n;
  };
  /**
   * @param {{ w?: number, h?: number, busy?: boolean }} o
   * @returns {Promise<{ rows: Row[], clean: boolean, s: Stage }>}
   */
  const attempt = async (o) => {
    const s = await run.open({ ...o, live: true });
    const before = await noise(s);
    const from = await s.empty(0.06, 0.88);
    const box = await s.box();
    const at = o.busy
      ? Array.from({ length: 14 }, (_, i) => ({
          ms: 400 + i * 270,
          do: () => s.eval(`(() => { const o = window.office; if (!o?.setAgents) return; const l = o.simulation.list(); const st = ['working', 'idle', 'waiting', 'done', 'error']; const next = l.map((a, k) => ((k + ${i}) % 4 ? a : { ...a, status: st[(k + ${i}) % 5], statusSince: Date.now(), lastActivityAt: Date.now(), activity: 'thinking', waiting: (k + ${i}) % 5 === 2 ? { reason: 'permission', certain: true, message: 'x' } : undefined })); const last = l.find((a) => a.kind === 'main'); if (${i} % 2 && last) next.push({ ...last, id: last.id + '-new${i}', sessionId: last.sessionId + '-new${i}', displayName: 'N${i}', avatarSeed: ${i} * 104729, staffId: undefined }); o.setAgents(next); })()`)
        }))
      : [];
    const rows = await s.live({ ms: 5600, hands: drag(from, box.w * 0.62), at });
    const after = await noise(s);
    const clean = before.late + after.late === 0;
    if (!clean) log(`  the machine itself lost ${before.late + after.late} of 180 frames with nothing to do (longest ${Math.max(before.longest, after.longest).toFixed(0)} ms)`);
    return { rows, clean, s };
  };
  /** @param {{ w?: number, h?: number, busy?: boolean }} o @param {(r: Row[]) => boolean} good */
  const best = async (o, good) => {
    for (let i = 1; ; i++) {
      const a = await attempt(o);
      const ok = good(turning(a.rows));
      if (ok || a.clean || i === 4) return { ...a, note: a.clean || ok ? '' : ' [the machine was busy: measure again on a quiet one]' };
      await a.s.close();
    }
  };
  /** @param {Row[]} r */
  const costs = (r) => r.map((x) => x.cpu + (x.gpu ?? 0));

  // Three pages, the worst one stands. The very first drag after opening is read as it comes, cold: 95%,
  // the longest frame and the waits decide whether it stutters. The usual cost is read afterwards, when
  // 3 s of turning have brought the card to its working clock: an integrated card that saves power reads
  // up to twice as much, and that is not the work (docs/tasks/V011.md, the last part of D)
  {
    /** @type {{ rows: Row[], later: Row[], clean: boolean }[]} */
    const tries = [];
    let who = '';
    for (let i = 0; i < 3; i++) {
      const a = await attempt({});
      const p = await a.s.empty(0.06, 0.88);
      const wide = (await a.s.box()).w * 0.62;
      const WARM = 3000;
      const all = await a.s.live({ ms: WARM + 5600, hands: [{ down: 0, up: WARM, path: (ms) => ({ x: p.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: p.y }) }, ...drag(p, wide).map((h) => ({ ...h, down: (h.down ?? 0) + WARM, up: (h.up ?? 0) + WARM }))] });
      const quiet = await noise(a.s);
      await a.s.eval(LOAD);
      const busyCard = turning(await a.s.live({ ms: 5000, hands: [{ down: 0, up: 4900, path: (ms) => ({ x: p.x + (wide * (1 - Math.cos(ms / 480))) / 2, y: p.y }) }] })).filter((x) => x.t > 2500);
      await a.s.eval('void (__probe.S.after = null)');
      log(`  with the card held at its working clock by other work: ${part(costs(busyCard), 0.5).toFixed(1)} ms in the middle`);
      tries.push({ rows: a.rows, later: all.filter((x) => x.t > WARM + 250), clean: a.clean && quiet.late === 0 });
      const people = await a.s.eval(`(() => { const e = __probe.engine(); return e.sim?.actors?.size ?? (window.office?.simulation?.list?.() ?? []).length; })()`);
      who = `${people} people, ${await a.s.eval('__probe.S.timer')}`;
      await a.s.close();
    }
    const of = tries.map((a) => {
      const r = turning(a.rows);
      const l = turning(a.later);
      const warm = costs(l);
      const card = r.map((x) => x.gpu ?? 0);
      const known = r.filter((x) => x.gpu === null).length < r.length * 0.1;
      const c = costs(r);
      return { mid: l.filter((x) => x.gpu === null).length < l.length * 0.1 ? part(warm, 0.5) : NaN, cold: part(c, 0.5), warm95: part(warm, 0.95), warmMax: max(warm), warmGap: max(l.map((x) => x.gap)), most: known ? part(c, 0.95) : NaN, max: known ? max(c) : NaN, gap: max(r.map((x) => x.gap)), code: part(r.map((x) => x.cpu), 0.5), slow: max(r.map((x) => x.cpu)), card: part(card, 0.5), n: r.length, clean: a.clean };
    });
    for (const x of of) log(`  ${x.n} frames, ${who}: page code ${x.code.toFixed(1)} + card ${x.card.toFixed(1)} ms, 95% ${x.most.toFixed(1)}, longest ${x.max.toFixed(1)}`);
    /** @param {(x: typeof of[number]) => number} f */
    const each = (f) => of.map((x) => f(x).toFixed(1)).join(' / ');
    /** @param {number[]} v the worst one; nothing when one of them is not known */
    const worst = (v) => (v.some(Number.isNaN) ? NaN : max(v));
    say('cost.median', worst(of.map((x) => x.mid)), `three pages: ${each((x) => x.mid)}; cold: ${each((x) => x.cold)}`);
    say('cost.p95', worst(of.map((x) => x.most)), `three pages: ${each((x) => x.most)}`);
    // a frame the machine lost without us is no frame of ours; when it always loses some, say so
    const fair = of.filter((x) => x.clean);
    const busy = fair.length ? '' : ' [the machine was busy: measure again on a quiet one]';
    const judged = fair.length ? fair : of;
    say('cost.max', judged.some((x) => Number.isNaN(x.max)) ? NaN : max(judged.map((x) => x.max)), `three pages: ${each((x) => x.max)}; in page code ${max(of.map((x) => x.slow)).toFixed(1)}${busy}`);
    say('gap.max', max(judged.map((x) => x.gap)), `three pages: ${each((x) => x.gap)}${busy}`);
    say('later.p95', worst(of.map((x) => x.warm95)), `three pages: ${each((x) => x.warm95)}`);
    say('later.max', max(judged.map((x) => x.warmMax)), `three pages: ${each((x) => x.warmMax)}${busy}`);
    say('later.gap', max(judged.map((x) => x.warmGap)), `three pages: ${each((x) => x.warmGap)}${busy}`);
    say('top.max', max(tries.map((a) => top(a.rows.filter((x) => x.gap > 10)))), 'real time');
    const made = tries.flatMap((a) => a.rows.filter((x) => x.heavy));
    say('first.uploads', max(tries.map((a) => a.rows.reduce((n, x) => n + Object.values(x.heavy ?? {}).reduce((p, q) => p + q, 0), 0))), made.slice(0, 3).map((x) => `${x.t.toFixed(0)} ms ${JSON.stringify(x.heavy)}`).join(' '));
    writeFileSync(join(run.pictures, 'frames.json'), JSON.stringify(tries.map((a) => a.rows.map((x) => ({ t: +x.t.toFixed(1), gap: +x.gap.toFixed(1), cpu: +x.cpu.toFixed(2), gpu: x.gpu === null ? null : +x.gpu.toFixed(2), yaw: +x.yaw.toFixed(3), pitch: +x.pitch.toFixed(3), scale: x.scale, painted: x.painted })))));
  }
  for (let i = 0; i < 3; i++) {
    const a = await best({ w: 2560, h: 1400 }, (r) => (1000 * (r.length - 1)) / r.reduce((n, x) => n + x.gap, 0) >= 59.4);
    // pictures that came, over the time it turned
    const r = turning(a.rows);
    say('big.fps', (1000 * r.filter((x) => x.painted).length) / r.reduce((n, x) => n + x.gap, 0), `card ${part(r.map((x) => x.gpu ?? 0), 0.5).toFixed(1)} ms, 95% ${part(r.map((x) => x.gpu ?? 0), 0.95).toFixed(1)}${a.note}`);
    await a.s.close();
  }
  for (let i = 0; i < 3; i++) {
    const a = await best({ busy: true }, (r) => max(costs(r)) <= 20 && max(r.map((x) => x.gap)) <= 20);
    const r = turning(a.rows);
    say('busy.cost', max(costs(r)), `in page code ${max(r.map((x) => x.cpu)).toFixed(1)}${a.note}`);
    say('busy.gap', max(r.map((x) => x.gap)), a.note.trim());
    await a.s.close();
  }
}

/**
 * Somebody new needs a model and a painted head, in the park and in the lists beside it: that is the
 * most work the page ever gets at once, and it must not show in a turn. Read from the browser's own
 * record of its main thread, so it also counts what runs between two pictures.
 * @param {Run} run
 */
async function guests(run) {
  const { say, log } = run;
  /** @type {{ task: number, what: string, gap: number }[]} */
  const tries = [];
  for (let i = 0; i < 3; i++) {
    const s = await run.open({ live: true });
    const from = await s.empty(0.06, 0.88);
    const box = await s.box();
    // five come, one after the other, and the first ones leave again; nobody has been here before
    await s.eval(`(() => {
      const o = window.office;
      if (!o?.setAgents) return;
      const all = o.simulation.list();
      const some = all.filter((a) => a.kind === 'main' && !a.parentId);
      const made = Array.from({ length: 5 }, (_, k) => ({ ...some[k % some.length], id: 'guest-' + k, sessionId: 'guest-' + k, staffId: undefined, displayName: 'Guest ' + k, avatarSeed: (104729 * (k + 3 + ${i} * 7)) >>> 0, status: 'working', statusSince: Date.now() }));
      window.__guests = (n) => o.setAgents([...all, ...made.slice(Math.max(0, n - 3), n)]);
    })()`);
    /** @type {{ name: string, ph: string, ts: number, dur?: number, pid: number, tid: number, args?: { name?: string } }[]} */
    const seen = [];
    const take = (/** @type {{ value: any[] }} */ d) => void seen.push(...d.value);
    s.cdp.on('Tracing.dataCollected', take);
    await s.cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'toplevel,devtools.timeline,blink.user_timing' });
    await s.eval("performance.mark('guests:from')");
    const rows = await s.live({
      ms: 3700,
      hands: [{ down: 200, up: 3200, path: (ms) => ({ x: from.x + box.w * 0.7 * reach(ms / 2900), y: from.y }) }],
      at: [
        ...Array.from({ length: 7 }, (_, n) => ({ ms: 500 + n * 380, do: () => s.eval(`window.__guests?.(${n + 1})`) })),
        { ms: 3190, do: () => s.eval("performance.mark('guests:to')") }
      ]
    });
    const over = new Promise((done) => s.cdp.once('Tracing.tracingComplete', () => done(0)));
    await s.cdp.send('Tracing.end');
    await over;
    s.cdp.off('Tracing.dataCollected', take);
    const a = seen.find((e) => e.name === 'guests:from');
    const b = seen.find((e) => e.name === 'guests:to');
    const mine = a && b ? seen.filter((e) => e.pid === a.pid && e.tid === a.tid && e.ph === 'X' && e.ts > a.ts + 2e5 && e.ts < b.ts) : [];
    // The piece of work that makes a picture ends with a wait: the browser takes the finished page over at
    // the next beat of the screen, and until then the thread stands still. That is counted neither here
    // nor by the eye (16.9 ms with nobody coming in at all, 1.6 of them work): of that piece only what
    // happens in it counts. Page code that waits for the card (a picture read back) is inside and stays in
    const inner = mine.filter((e) => !/RunTask$/.test(e.name)).sort((p, q) => p.ts - q.ts);
    /** @param {typeof mine[number]} t ms */
    const worked = (t) => {
      const end = t.ts + (t.dur ?? 0);
      if (!/BeginMainFrame/.test(JSON.stringify(t.args ?? {}))) return (t.dur ?? 0) / 1000;
      let sum = 0;
      let to = t.ts;
      for (const e of inner) {
        if (e.ts < t.ts || e.ts > end) continue;
        const stop = Math.min(end, e.ts + (e.dur ?? 0));
        if (stop > to) sum += stop - Math.max(to, e.ts);
        to = Math.max(to, stop);
      }
      return sum / 1000;
    };
    // one and the same piece is written down under two names, only one of them says where it comes from
    const tasks = mine.filter((e) => e.name === 'ThreadControllerImpl::RunTask').map((e) => ({ e, ms: worked(e) })).sort((p, q) => q.ms - p.ms);
    const work = tasks[0]?.e;
    const waited = max(tasks.map((x) => (x.e.dur ?? 0) / 1000 - x.ms));
    const inside = work && inner.filter((e) => e.ts >= work.ts && e.ts <= work.ts + (work.dur ?? 0)).sort((p, q) => (q.dur ?? 0) - (p.dur ?? 0))[0];
    const turned = rows.filter((x, k) => k && x.yaw !== /** @type {Row} */ (rows[k - 1]).yaw);
    tries.push({ task: tasks[0]?.ms ?? NaN, what: inside?.name ?? '', gap: max(turned.map((x) => x.gap)) });
    log(`  longest piece of work ${tries[i]?.task.toFixed(1)} ms (${tries[i]?.what}), longest wait for a picture ${tries[i]?.gap.toFixed(1)} ms; the thread stood still for up to ${waited.toFixed(1)}`);
    await s.close();
  }
  const all = tries.some((x) => Number.isNaN(x.task));
  say('guests.task', all ? NaN : max(tries.map((x) => x.task)), `three pages: ${tries.map((x) => x.task.toFixed(1)).join(' / ')}`);
  say('guests.gap', max(tries.map((x) => x.gap)), `three pages: ${tries.map((x) => x.gap.toFixed(1)).join(' / ')}`);
}

/** @type {Record<string, (run: Run) => Promise<void>>} */
export const SCENES = { pulls, flights, direct, widget, pictures, life, quiet, weight, guests, sweeps, breaks, homes, still: rests, costs: moves, more, large };
