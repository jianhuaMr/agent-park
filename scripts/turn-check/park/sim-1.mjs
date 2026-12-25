// @ts-nocheck: sums over lists of numbers that are never empty; what counts is run, not typed
/**
 * How the rows of rows.mjs are read in the simulation alone: me, walking, greetings, the
 * hand, habits. A piece brings the rows it names; `say(row, value, seen, note)`: `seen` = how many
 * times the thing really took place (the row's witness). "Never came" is a number (the time waited),
 * so that a spoilt version is caught by a number.
 */
import { dist, kick, turn } from './world.mjs';

/** @typedef {{ park: any, m: any, World: any, say: (id: string, value: number, seen: number, note?: string) => void }} Ctx */
/** @type {{ rows: string[], run: (c: Ctx) => void }[]} */
export const PIECES_1 = [];
/** @param {string} rows @param {(c: Ctx) => void} run */
const piece = (rows, run) => PIECES_1.push({ rows: rows.split(' '), run });

/** px of the whole view at 1424x861 for a metre: the row's pixels are read as metres here */
export const PX = 50;
const LAWN = [[-0.5, 0.05], [-3.4, 0.5], [3.6, 0.6], [7.2, 0.7], [0.3, 4.1], [-3.9, 6.2], [8.0, -0.9], [0.3, -4.0], [4.0, 4.5], [7.4, 4.6]];
/** @param {any} a */
const at = (a) => ({ x: a.x, z: a.z });
/** @param {any} w */
const stands = (w) => w.me.spot !== null && !w.me.way.length;
/** four who keep the park alive without coming in the way @param {any} m */
const waiters = (m, n = 5) => m.many(n, m.waiting, 'w');

// ---- B1, E1: me

/** where the face looks: the body, the shoulders and the head together @param {any} a */
export const face = (a) => a.yaw + a.pose[3] + a.pose[6];

piece('me.first me.look', ({ m, World, say }) => {
  let [worst, n, left] = [0, 0, 0];
  const notes = new Set();
  const DEG = 180 / Math.PI;
  for (const hz of [60, 144]) for (const how of ['sitting', 'standing']) for (const p of [[-0.5, 0.05], [7.2, 0.7], [8, -0.9], [-3.9, 6.2]]) {
    const [w, twin] = [new World(), new World()];
    for (const q of [w, twin]) {
      q.run(1);
      if (how === 'standing') q.sim.walkMe(0.3, 2), q.until(() => stands(q), 30), q.run(1);
    }
    const off = (/** @type {any} */ q) => Math.abs(turn(face(q.me), Math.atan2(p[0] - q.me.x, p[1] - q.me.z))) * DEG;
    if (off(w) > 20) n++;
    w.sim.lookMe(p[0], p[1]);
    // nearer to the point than the twin who was not clicked at, and the eyes off the laptop
    const looks = () => off(twin) - off(w) >= 1 && (how === 'standing' || twin.me.pose[5] - w.me.pose[5] > 0.25 / DEG);
    let k = 0;
    do {
      for (const q of [w, twin]) q.step(1 / hz);
      k++;
    } while (!looks() && k < 60);
    if (k > worst) worst = k;
    if (k >= 60) notes.add(`${how}: never`);
    const v = new World();
    v.run(1);
    if (how === 'standing') v.sim.walkMe(0.3, 2), v.until(() => stands(v), 30), v.run(1);
    v.sim.lookMe(p[0], p[1]);
    v.run(0.4, undefined, hz);
    left = Math.max(left, off(v));
  }
  say('me.first', worst, n, [...notes].join(', ') || 'against a twin who was not clicked at');
  say('me.look', left, n, 'four points, sitting and standing');
});

piece('me.there me.mark', ({ m, World, say }) => {
  let [far, n, more, walked] = [0, 0, 0, 0];
  const w = new World();
  const twin = new World();
  for (const q of [w, twin]) q.run(1);
  /** @param {any} q */
  const kinds = (q) => q.props().map((/** @type {any} */ p) => p.kind).filter((/** @type {string} */ k) => !k.startsWith('duck'));
  for (const [x, z] of LAWN) {
    const from = at(w.me);
    w.sim.lookMe(x, z);
    for (let i = 0; i < 8; i++) {
      w.step(1 / 30);
      twin.step(1 / 30);
      more = Math.max(more, kinds(w).length - kinds(twin).length);
    }
    w.sim.walkMe(x, z);
    w.until(() => {
      twin.step(1 / 30);
      more = Math.max(more, kinds(w).length - kinds(twin).length);
      return stands(w);
    }, 30);
    if (dist(from, w.me) > 0.5) n++;
    walked += dist(from, w.me);
    far = Math.max(far, dist(w.me, { x, z }));
  }
  say('me.there', far, n, `${LAWN.length} clicks on open lawn`);
  say('me.mark', more, walked > 5 ? n : 0, 'things drawn that a twin without the clicks does not have');
});

piece('me.blocked', ({ park, World, say }) => {
  const { POND, TABLE, ROUND, TREE, PARK_MAP, edge } = park;
  const w = new World();
  w.run(1);
  let [bad, n] = [0, 0];
  /** @type {[number, number][]} */
  const on = [[POND.x, POND.z], [POND.x - 1, POND.z + 0.5], [TABLE.x, TABLE.z], [TABLE.x - 2, TABLE.z], [2.7, -4.5], [ROUND[0].x, ROUND[0].z], [TREE.x, TREE.z], [-8.9, 2.0], [40, 0], [0, -30], [-5.0, 0.2], [ROUND[1].x, ROUND[1].z]];
  for (const [x, z] of on) {
    if (!w.sim.walkMe(x, z)) continue;
    let steps = 0;
    w.until(() => {
      const a = w.me;
      if (a.v > 0) steps++;
      if (Math.hypot((a.x - POND.x) / POND.rx, (a.z - POND.z) / POND.rz) < 1 || (Math.abs(a.x - TABLE.x) < TABLE.len / 2 && Math.abs(a.z - TABLE.z) < TABLE.w / 2) || ROUND.some((/** @type {any} */ c) => dist(a, c) < c.r) || dist(a, TREE) < 0.34 || edge(PARK_MAP, a.x, a.z) > 1) bad++;
      return stands(w);
    }, 40);
    if (steps > 10) n++;
  }
  say('me.blocked', bad, n, `${on.length} clicks on and behind water, tables, trunk and edge`);
});

piece('me.keep me.join me.beside', ({ m, World, say }) => {
  const w = new World(waiters(m));
  w.run(25);
  const people = w.all.filter((/** @type {any} */ a) => a.kind === 'agent');
  const from = new Map(people.map((/** @type {any} */ a) => [a.id, at(a)]));
  let [moved, walked] = [0, 0];
  w.sim.walkMe(0.3, 4.1);
  w.until(() => {
    if (stands(w)) return true;
    walked++;
    for (const a of people) moved = Math.max(moved, dist(a, /** @type {any} */ (from.get(a.id))));
    return false;
  }, 30);
  say('me.keep', moved, walked >= 60 ? people.length : 0, `${walked} steps of mine`);
  const t = w.until(() => people.some((/** @type {any} */ a) => a.v > 0 && a.to && dist(a.to, w.me) < 1.9), 30);
  say('me.join', t, people.length);
  w.run(15 - t);
  say('me.beside', Math.max(...people.map((/** @type {any} */ a) => dist(a, w.me))), people.filter((/** @type {any} */ a) => a.level === 'waiting').length, 'the one furthest away, 15 s after I stopped');
});

piece('me.home', ({ m, World, say }) => {
  let [worst, n] = [60, 0];
  /** @type {string[]} */
  const notes = [];
  for (const walks of [1, 2]) {
    const w = new World([m.agent('a')]);
    w.run(1);
    for (const p of [{ x: 0.3, z: 4.1 }, { x: -0.5, z: 0.05 }].slice(0, walks)) {
      // the second one begins 40 s after I stopped
      if (p.x < 0) w.run(40);
      w.sim.walkMe(p.x, p.z);
      w.until(() => stands(w), 30);
      if (dist(w.me, p) < 0.5) n++;
    }
    const t = w.until(() => w.me.v > 0, 90);
    w.run(20);
    const home = w.me.spot === w.sim.map.me;
    notes.push(`after ${walks} ${walks > 1 ? 'walks' : 'walk'} ${t.toFixed(1)} s, ${home ? 'and at my seat' : 'NOT at my seat 20 s later'}`);
    const v = home ? t : 90;
    if (Math.abs(v - 60) > Math.abs(worst - 60)) worst = v;
  }
  say('me.home', worst, n, notes.join('; '));
});

piece('me.back', ({ World, say }) => {
  let [worst, n] = [0, 0];
  const notes = [];
  for (const late of [0.02, 0.26, 0.66]) for (const what of ['seat', 'stands', 'walks', 'round']) {
    const w = new World();
    w.run(1);
    let goal = at(w.sim.map.me);
    if (what === 'stands') w.sim.walkMe(0.3, 4.1), w.until(() => stands(w), 30), (goal = at(w.me));
    if (what === 'walks') w.sim.walkMe(0.3, 4.1), w.run(1), (goal = { x: 0.3, z: 4.1 });
    if (what === 'round') {
      for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0), w.run(0.3);
      w.run(6);
    }
    const from = at(w.me);
    w.sim.lookMe(-3.9, 6.2);
    w.run(0.24);
    w.sim.walkMe(-3.9, 6.2);
    w.run(late, undefined, 60);
    if (late < 0.1 || dist(from, w.me) > 0.05) n++;
    w.sim.recallMe();
    let off;
    if (what === 'round') off = w.me.play?.kind === 'lap' ? 0 : 9;
    else {
      w.until(() => stands(w) && dist(w.me, goal) < 1e-3, 15);
      off = dist(w.me, goal);
    }
    if (off > 0.02) notes.push(`${what} after ${late} s: ${off.toFixed(2)} m`);
    worst = Math.max(worst, off);
  }
  say('me.back', worst, n, notes.join(', ') || 'seat, standing, on the way elsewhere, on the round with the duck');
});

// ---- D7, E8: how everybody walks

/** people on their way for five reasons, each of them alone in the park; `each` in every step @param {any} m @param {any} World @param {number} hz @param {(who: string, w: any, a: any) => void} each */
function walkers(m, World, hz, each) {
  /** @type {[string, () => [any, any]][]} */
  const all = [
    ['me', () => { const w = new World(); w.run(1); w.sim.walkMe(-3.9, 6.2); return [w, w.me]; }],
    ['courier', () => { const w = new World([m.agent('a')]); w.run(5); w.change('a', m.delivered(w.now)); return [w, w.a('a')]; }],
    ['waiter', () => { const w = new World([...m.many(6), m.agent('z')]); w.run(5); w.change('z', { ...m.waiting }); return [w, w.a('z')]; }],
    ['to the photo', () => { const w = new World([m.agent('a')]); w.run(5); w.sim.gather(true); return [w, w.a('a')]; }],
    ['newcomer', () => { const w = new World([m.agent('b')]); w.run(6); w.set([m.agent('b'), m.agent('n', { staffId: 'n' })]); return [w, w.a('n')]; }]
  ];
  for (const [who, make] of all) {
    const [w, a] = make();
    w.until(() => a.way.length > 0, 5, hz);
    each(who, w, a);
  }
}

piece('walk.soft walk.brisk', ({ m, World, say }) => {
  let [least, most, n] = [Infinity, 0, 0];
  const notes = [];
  for (const hz of [60, 144]) walkers(m, World, hz, (who, w, a) => {
    /** @type {number[]} */
    const v = [];
    let p = at(a);
    // the first step is taken already: its speed is what the sum of the rest says
    v.push(a.v);
    w.until(() => {
      v.push(dist(p, a) * hz);
      p = at(a);
      return !a.way.length;
    }, 30, hz);
    const top = Math.max(...v);
    const up = v.findIndex((x) => x >= 0.9 * top) / hz;
    let k = v.length - 1;
    while (v[k] < 0.9 * top) k--;
    const down = (v.length - 1 - k) / hz;
    if (v.length > hz) n++;
    least = Math.min(least, up, down);
    most = Math.max(most, up, down);
    notes.push(`${who} ${hz}: ${up.toFixed(2)} up, ${down.toFixed(2)} down`);
  });
  say('walk.soft', least, n, notes.slice(0, 3).join('; '));
  say('walk.brisk', most, n);
});

piece('walk.rates', ({ m, World, say }) => {
  let [worst, n] = [0, 0];
  const run = (/** @type {number} */ hz) => {
    /** @type {{x: number, z: number}[][]} */
    const out = [];
    for (const [x, z] of [[-3.9, 6.2], [7.4, 4.6]]) {
      const w = new World([m.agent('a')]);
      w.run(5);
      w.sim.walkMe(x, z);
      w.change('a', m.delivered(w.now));
      const mine = [];
      const his = [];
      for (let i = 0; i < 48; i++) {
        w.run(1 / 12, undefined, hz);
        mine.push(at(w.me));
        his.push(at(w.a('a')));
      }
      out.push(mine, his);
    }
    return out;
  };
  const [a, b] = [run(60), run(144)];
  a.forEach((r, i) => {
    if (dist(r[0], r[r.length - 1]) > 1) n++;
    r.forEach((p, k) => (worst = Math.max(worst, dist(p, b[i][k]))));
  });
  say('walk.rates', worst, n, 'me and a courier, two ways each, 4 s');
});

piece('walk.slide', ({ m, World, say }) => {
  /** @type {number[]} */
  const slid = [];
  /** @type {number[]} */
  const later = [];
  let who1 = '';
  let metres = 0;
  for (const hz of [60, 144]) walkers(m, World, hz, (who, w, a) => {
    let p = at(a);
    /** the foot that is down: left or right, where it was put down, how far it came from there */
    let down = '';
    let from = { x: 0, z: 0 };
    let far = 0;
    let steps = 0;
    const began = w.now;
    const foot = (/** @type {number} */ i) => {
      const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
      const [x, z] = [a.pose[i] * a.scale, a.pose[i + 2] * a.scale];
      return { x: a.x + x * c + z * s, y: a.pose[i + 1], z: a.z - x * s + z * c };
    };
    w.until(() => {
      metres += dist(p, a);
      p = at(a);
      const [l, r] = [foot(14), foot(17)];
      const side = l.y < r.y ? 'l' : 'r';
      const f = side === 'l' ? l : r;
      if (side !== down) {
        // the first and the last one of a walk are half steps out of and into standing
        if (steps > 1) {
          if (far > Math.max(0, ...slid)) who1 = `${who} at ${hz}`;
          slid.push(far);
          if (w.now - began > 1300) later.push(far);
        }
        steps++;
        [down, from, far] = [side, f, 0];
      } else far = Math.max(far, dist(f, from));
      return !a.way.length;
    }, 30, hz);
    // the same foot all the way: legs that do not move
    if (steps < 2 && far > 1) slid.push(far);
  });
  const s = [...slid].sort((p, q) => p - q);
  say('walk.slide', s[s.length - 1] ?? NaN, Math.floor(metres), `${slid.length} steps, ${who1}; middle of all ${(s[s.length >> 1] ?? NaN).toFixed(3)}, 80% below ${(s[Math.floor(s.length * 0.8)] ?? NaN).toFixed(3)}, worst after the first second ${Math.max(...later).toFixed(3)}`);
});

piece('walk.pose walk.turn', ({ m, World, say }) => {
  let [move, spin, changes, turns] = [0, 0, 0, 0];
  let note = '';
  const parts = [[8, 9, 10], [11, 12, 13], [14, 15, 16], [17, 18, 19]];
  const follow = (/** @type {any} */ w, /** @type {any} */ a, /** @type {string} */ who, /** @type {number} */ sec, /** @type {() => void} */ act) => {
    let was = Float32Array.from(a.pose);
    let [yaw, w0] = [a.yaw, 0];
    act();
    let [seen, most] = [0, 0];
    w.run(sec, () => {
      for (const p of [...parts, [0]]) {
        // hands against the hips, feet and hips against the ground
        const d = Math.hypot(...p.map((i) => a.pose[i] - was[i] - (i === 9 || i === 12 ? a.pose[0] - was[0] : 0)));
        if (d > move) [move, note] = [d, who];
        seen += d;
      }
      was = Float32Array.from(a.pose);
      const v = turn(yaw, a.yaw) * 144;
      yaw = a.yaw;
      // against the fastest a body turns at all here: 90 degrees out of standing
      most = Math.max(most, Math.abs(v));
      spin = Math.max(spin, Math.abs(v - w0));
      w0 = v;
    }, 144);
    if (seen > 0.3) changes++;
    if (most > 1) turns++;
  };
  const w = new World([m.agent('a'), m.agent('b')]);
  w.run(5);
  const [a, b] = [w.a('a'), w.a('b')];
  follow(w, w.me, 'I set out', 4, () => w.sim.walkMe(0.3, 4.1));
  follow(w, w.me, 'I look behind me', 1.5, () => w.sim.lookMe(8, 4));
  follow(w, a, 'to an error', 2, () => w.change('a', m.failed));
  follow(w, a, 'to working again', 2, () => w.change('a', {}));
  follow(w, a, 'the plane', 5, () => w.sim.play('handover', 'a'));
  follow(w, a, 'brings a folder', 16, () => w.change('a', m.delivered(w.now)));
  follow(w, b, 'waits', 12, () => w.change('b', m.waiting));
  follow(w, b, 'lowers the hand and follows me when I go home', 62, () => undefined);
  follow(w, b, 'answered', 12, () => w.change('b', {}));
  follow(w, b, 'to the photo', 8, () => w.sim.gather(true));
  follow(w, b, 'and back', 12, () => w.sim.gather(false));
  say('walk.pose', move, changes, note);
  // the top of a critically damped turn of 180 degrees at the park's own rate is what 100% means
  say('walk.turn', (spin / ((14 * Math.PI) / Math.E)) * 100, turns, `${spin.toFixed(2)} rad/s in one picture`);
});

piece('walk.through', ({ m, World, say }) => {
  // the busy quarter of an hour: 15 at work, three colleagues, somebody has news every 10 s
  const w = new World(m.many(15), { rest: ['r0', 'r1', 'r2'] });
  let s = 5;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const on = new Set();
  let [met, walks, n] = [0, 0, 0];
  const was = new Map();
  w.run(900, () => {
    if (++n % 300 === 0) {
      const id = `a${String(Math.floor(rnd() * 15)).padStart(2, '0')}`;
      w.change(id, [{}, m.waiting, m.delivered(w.now), { ...m.idle, statusSince: w.now - 30_000 }][Math.floor(rnd() * 4)]);
    }
    const all = w.all;
    for (const a of all) {
      if (a.outside) continue;
      if (a.v > 0 && !was.get(a.id)) walks++;
      was.set(a.id, a.v > 0);
      if (!(a.v > 0)) continue;
      for (const b of all) {
        if (b === a || b.outside || !b.spot || b.spot.seat === 'stand') continue;
        const k = `${a.id} ${b.id}`;
        if (dist(a, b) >= 0.25) on.delete(k);
        else if (!on.has(k)) on.add(k), met++;
      }
    }
  });
  say('walk.through', met, walks, 'a quarter of an hour, 15 at work and 3 free');
});

piece('gate.apart gate.prompt gate.arch gate.helpers', ({ park, m, World, say }) => {
  let [stay, looked] = [0, 0];
  let [least, most, n, known4, outside, unknown] = [Infinity, 0, 0, 0, 0, 0];
  /** @type {string[]} */
  const notes = [];
  for (const kind of ['people', 'helpers', 'helpers who are known']) {
    const w = new World([m.agent('boss', { staffId: 'boss' })]);
    w.run(8);
    // the park remembers who was here before; to it all of these are new, they stop the longest
    w.sim.newcomer = () => true;
    const known = (/** @type {any} */ a) => ({ ...a, staffId: `s-${a.id}` });
    const helpers = m.many(4, { kind: 'subagent', parentId: 'boss' }, 'h');
    const news = kind === 'people' ? m.many(8, {}, 'n').map(known) : kind === 'helpers' ? helpers : helpers.map(known);
    w.set([...w.agents, ...news]);
    const came = w.now;
    const inside = new Map();
    /** when somebody is under the arch or on the way to it @type {number[]} */
    const under = [];
    /** how long each of them stands there, s @type {Map<string, number>} */
    const stood = new Map();
    w.run(40, () => {
      const here = news.map((a) => w.a(a.id)).filter((a) => a && !a.outside);
      if (here.some((a) => a.play?.kind === 'arrive' || a.to?.id === 'arch')) under.push(w.now);
      for (const a of here) if (a.v < 0.05 && Math.hypot(a.x - park.ARCH[0], a.z - park.ARCH[1]) < 0.3) stood.set(a.id, (stood.get(a.id) ?? 0) + 1 / 60);
      for (const a of news) if (!inside.has(a.id) && w.a(a.id) && !w.a(a.id).outside) inside.set(a.id, w.now);
    }, 60);
    const t = [...inside.values()].sort((a, b) => a - b);
    const gaps = t.slice(1).map((x, i) => (x - t[i]) / 1000);
    if (kind !== 'helpers who are known') n += t.length, (least = Math.min(least, ...gaps));
    if (kind !== 'helpers') known4 += t.length, (most = Math.max(most, ...t.slice(1).map((x, i) => (x - Math.max(t[i], ...under.filter((u) => u < x))) / 1000)));
    else {
      unknown = t.length;
      // who comes in right after somebody else had to wait for them as well, that is the turn at the gate
      let queue = 0;
      t.forEach((x, i) => {
        queue = i > 0 && x - Number(t[i - 1]) <= 660 ? queue + 1 : 0;
        outside = Math.max(outside, Math.round(x - came) / 1000 - 0.66 * queue);
      });
    }
    // one at a time under the arch (V012 D2): the next one is due when the one before has gone on from there
    for (const s of stood.values()) if (s > 0.1) looked++, (stay = Math.max(stay, s));
    notes.push(`${t.length} ${kind}: ${gaps.map((g) => g.toFixed(2)).join(' ')}`);
  }
  say('gate.apart', least, n, '8 people at once, then 4 helpers at once');
  say('gate.prompt', most, known4, `${notes[0]}; ${notes[2]}`);
  say('gate.arch', stay, looked, 'here for the first time');
  say('gate.helpers', outside, unknown, notes[1]);
});

piece('people.twice', ({ park, m, World, say }) => {
  let [twice, n] = [0, 0];
  for (const late of [0.3, 2, 6]) {
    const w = new World([m.agent('x')], { rest: ['r0', 'r1'] });
    w.run(8);
    // r0 opens a session; whose it is comes a moment later
    w.set([...w.agents, m.agent('s')]);
    const look = () => {
      // also on the way out: a colleague who walks out while they sit at work are two
      const ids = w.all.filter((/** @type {any} */ a) => !a.outside).map((/** @type {any} */ a) => park.staffIdOfResident(a.id) ?? a.snap.staffId).filter(Boolean);
      if (new Set(ids).size < ids.length || !ids.includes('r0')) twice++;
    };
    w.run(late, look);
    w.set([m.agent('x'), m.agent('s', { staffId: 'r0' })]);
    let bodies = 0;
    w.run(10, () => {
      look();
      // who came in for them walks out: a second one that still belongs here is one too many
      bodies = Math.max(bodies, w.all.filter((/** @type {any} */ a) => !a.outside && !a.leaving && (a.id === 's' || a.id === park.residentId('r0'))).length);
    });
    if (bodies > 1) twice += bodies - 1;
    const s = w.a('s');
    if (s && !s.outside) n++;
  }
  say('people.twice', twice, n, 'a colleague’s session is known by name 0.3, 2 and 6 s late');
});

// ---- B2: greetings

piece('greet.near greet.nap greet.far greet.look greet.hand', ({ park, m, World, say }) => {
  let [silent, passed, naps, disturbed, far, look, waves] = [0, 0, 0, 0, 0, 0, 0];
  /** how high a hand came in each wave, over the hips @type {Map<string, number>} */
  const hands = new Map();
  for (const seed of [1, 2]) {
    const rest = Array.from({ length: 11 }, (_, i) => `p${seed}${i}`);
    const w = new World([], { rest, seed });
    w.run(6);
    const near = new Set();
    const waved = new Set();
    /** asleep when I come near, and those of them who do not stay so @type {Set<string>} */
    const [nap, woke] = [new Set(), new Set()];
    // I pass everybody: to a free point beside each of them
    for (const a of w.all.filter((/** @type {any} */ q) => q.kind === 'resident')) {
      w.sim.walkMe(a.x + 0.4, a.z + 0.4);
      const before = new Map();
      w.until(() => {
        for (const b of w.all) {
          if (b.kind === 'me') continue;
          const d = dist(b, w.me);
          // who is in a group, lies looking at the sky, squats or throws has no hand for it (docs/PARK.md)
          const busy = b.play?.kind === 'pastime' && (b.play.doing?.group || (b.spot && ['sky', 'crouch', 'toss'].includes(w.sim.poseNow(b)[0])));
          if (w.me.v > 0 && d < 1.25 && !busy) {
            const asleep = b.spot && w.sim.poseNow(b)[0] === 'nap';
            if (!near.has(b.id) && b.spot && b.habit === 'nap' && b.spot.seat !== 'stand') nap.add(b.id);
            near.add(b.id);
            if (nap.has(b.id) && !asleep) woke.add(b.id);
          }
          if (b.waved > (before.get(b.id) ?? -Infinity) && b.waved > 0) {
            if (before.has(b.id) || b.waved === w.now) waved.add(b.id), waves++, (far = Math.max(far, d));
            before.set(b.id, b.waved);
          }
          const left = b.waveTill - w.sim.t;
          const one = `${seed} ${b.id} ${b.waved}`;
          if (left > 0) hands.set(one, Math.max(hands.get(one) ?? 0, b.pose[9] - b.pose[0], b.pose[12] - b.pose[0]));
          // the middle of a wave
          if (left > 0.7 && left < 0.8) {
            look = Math.max(look, (Math.abs(turn(face(b), Math.atan2(w.me.x - b.x, w.me.z - b.z))) * 180) / Math.PI);
          }
        }
        return stands(w);
      }, 40, 60);
      w.run(1.2, undefined, 60);
    }
    for (const id of near) {
      if (nap.has(id)) naps++, (disturbed += waved.has(id) || woke.has(id) ? 1 : 0);
      else passed++, (silent += waved.has(id) ? 0 : 1);
    }
  }
  say('greet.near', silent, passed, `${passed} free people passed who do not sleep`);
  say('greet.nap', disturbed, naps, `${naps} sleepers passed`);
  say('greet.far', far, waves);
  say('greet.look', look, waves);
  say('greet.hand', Math.min(...hands.values()), hands.size, 'the wave whose hand stays lowest');
});

piece('greet.again', ({ World, say }) => {
  const w = new World([], { rest: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] });
  w.run(6);
  let [least, n] = [Infinity, 0];
  const last = new Map();
  let k = 0;
  const to = w.all.filter((/** @type {any} */ a) => a.kind === 'resident').map(at);
  w.run(200, () => {
    if (stands(w)) w.sim.walkMe(to[k % to.length].x + 0.4, to[k++ % to.length].z + 0.4);
    for (const a of w.all) {
      if (!(a.waved > 0) || last.get(a.id) === a.waved) continue;
      if (last.has(a.id)) least = Math.min(least, (a.waved - last.get(a.id)) / 1000), n++;
      last.set(a.id, a.waved);
    }
  });
  say('greet.again', least, n, 'to and fro for 200 s');
});

piece('greet.wrong', ({ m, World, say }) => {
  const w = new World([m.agent('work'), m.agent('err', m.failed), m.agent('del', m.delivered(m.start - 60_000)), m.agent('rest', { status: 'resting', activity: 'none', statusSince: m.start - 600_000 }), m.agent('just', { ...m.idle, statusSince: m.start }), m.agent('ask', m.waiting)], { rest: ['p1'] });
  w.run(1);
  const [near, wrong] = [new Set(), new Set()];
  const since = w.now;
  for (const id of ['work', 'err', 'del', 'rest', 'ask', 'just']) {
    // "just" stopped less than 20 s ago while I pass
    if (id === 'just') w.change('just', { ...m.idle, statusSince: w.now });
    w.sim.walkMe(w.a(id).x + 0.6, w.a(id).z + 0.6);
    w.until(() => {
      for (const a of w.all) {
        if (a.kind !== 'agent') continue;
        if (w.me.v > 0 && dist(a, w.me) < 1.3) near.add(a.id);
        if (a.waved > since) wrong.add(a.id);
      }
      return stands(w);
    }, 18);
  }
  say('greet.wrong', wrong.size, near.size, [...near].join(' '));
});

// ---- B3, E5 to E7: in the hand (what of it is the simulation's)

/** somebody hangs over the open lawn @param {any} m @param {any} World @param {number} hz */
const lifted = (m, World, hz = 60, x = 0, z = 4) => {
  const w = new World([m.agent('a')]);
  w.run(1);
  w.sim.lift('a');
  w.sim.carry(x, z);
  w.run(1, undefined, hz);
  return w;
};

piece('lift.first lift.up lift.kick', ({ m, World, say }) => {
  let [k, up, n] = [0, Infinity, 0];
  for (const hz of [60, 144]) {
    const w = new World([m.agent('a')]);
    w.run(1);
    const a = w.a('a');
    const from = at(a);
    w.sim.lift('a');
    let i = 0;
    do {
      w.sim.carry(from.x + 0.1, from.z + 0.1);
      w.step(1 / hz);
      i++;
    } while (dist(a, from) < 0.05 && i < 60);
    k = Math.max(k, i);
    w.run(1, undefined, hz);
    up = Math.min(up, a.y);
    if (dist(a, from) > 0.05) n++;
  }
  say('lift.first', k, n);
  const w = lifted(m, World);
  const a = w.a('a');
  let [lo, hi] = [Infinity, -Infinity];
  w.run(1, () => {
    const d = a.pose[16] - a.pose[19];
    [lo, hi] = [Math.min(lo, d), Math.max(hi, d)];
  }, 60);
  say('lift.up', up, n);
  say('lift.kick', hi - lo, n);
});

piece('lift.under', ({ m, World, say }) => {
  let [worst, n] = [0, 0];
  let note = '';
  for (const hz of [60, 144]) for (const v of [400, 1200]) for (const [dx, dz, way] of [[Math.SQRT1_2, -Math.SQRT1_2, 'sideways'], [Math.SQRT1_2, Math.SQRT1_2, 'up and down']]) {
    const w = lifted(m, World, hz);
    const a = w.a('a');
    let [s, dir, far] = [0, 1, 0];
    w.run(1.5, () => undefined, hz);
    for (let i = 0; i < hz * 1.5; i++) {
      s += (dir * v) / PX / hz;
      if (Math.abs(s) > 2.5) dir = -dir;
      const [x, z] = [0 + s * Number(dx), 4 + s * Number(dz) * 0.9];
      w.sim.carry(x, z);
      // both before the step (what is drawn when the hand moved last) and after it
      const p = Math.hypot(a.x - x, a.z - z) * PX;
      w.step(1 / hz);
      const q = Math.max(p, Math.hypot(a.x - x, a.z - z) * PX);
      if (q > worst) [worst, note] = [q, `${way} at ${v} px/s, ${hz} a second`];
      far = Math.max(far, Math.abs(s));
    }
    if (far > 2) n++;
  }
  say('lift.under', worst, n, note || 'place on the ground against the point asked for; the picture is the page’s part');
});

piece('lift.jumps lift.bounce lift.rates', ({ m, World, say }) => {
  let [jump, bounce, rate, n] = [0, 0, 0, 0];
  /** up, away at 2 m/s, let go in the movement, caught again in the fall, let go again @param {number} hz */
  const play = (hz) => {
    const w = new World([m.agent('a')]);
    w.run(1);
    const a = w.a('a');
    /** @type {{ up: number[], fall: number[], x: number[][], all: { y: number, x: number }[] }} */
    const r = { up: [], fall: [], x: [], all: [] };
    /** @type {number[]} */
    let side = [];
    const go = (/** @type {number} */ sec, /** @type {number[]} */ y, /** @type {number | null} */ v) => {
      for (let i = 0; i < Math.round(sec * hz); i++) {
        if (v !== null) w.sim.carry(a.x + v / hz, 4);
        w.step(1 / hz);
        y.push(a.y);
        r.all.push({ y: a.y, x: a.x });
        if (v === null) side.push(a.x);
      }
    };
    w.sim.lift('a');
    w.sim.carry(-1, 4);
    go(0.8, r.up, 0);
    // from the last half second in the hand on: letting go is part of it
    go(0.5, r.fall, 2);
    w.sim.drop();
    go(0.1, r.fall, null);
    r.x.push(side);
    side = [];
    // caught in the fall: height and its speed go on
    w.sim.lift('a');
    go(0.5, r.fall, 0);
    w.sim.drop();
    go(1, r.fall, null);
    r.x.push(side);
    return r;
  };
  const [slow, fast] = [play(120), play(480)];
  // the last fifth of a pixel to the ground nobody sees
  for (const q of [slow, fast]) while (q.fall.length && q.fall[q.fall.length - 1] < 0.2 / PX) q.fall.pop();
  const share = (/** @type {number[]} */ p, /** @type {number[]} */ q) => (kick(q, 480) / Math.max(1e-9, kick(p, 120))) * 100;
  for (const [p, q] of [[slow.up, fast.up], [slow.fall, fast.fall], [slow.x[0], fast.x[0]], [slow.x[1], fast.x[1]]]) if (kick(p, 120) > 0.05) jump = Math.max(jump, share(p, q)), n++;
  for (let i = 1; i < fast.up.length; i++) bounce = Math.max(bounce, fast.up[i - 1] - fast.up[i]);
  const down = fast.all.slice(-480).map((p) => p.y);
  const tail = down.slice(12);
  for (let i = 1; i < tail.length; i++) bounce = Math.max(bounce, tail[i] - tail[i - 1], -tail[i]);
  const [a, b] = [play(60), play(144)];
  // every twelfth of a second is a step of both
  for (let t = 1; t * 5 <= a.all.length && t * 12 <= b.all.length; t++) {
    const [p, q] = [a.all[t * 5 - 1], b.all[t * 12 - 1]];
    rate = Math.max(rate, Math.abs(p.y - q.y));
    if (t < 9) rate = Math.max(rate, Math.abs(p.x - q.x));
  }
  say('lift.jumps', jump, n);
  say('lift.bounce', bounce, Math.max(...fast.up) > 0.4 ? 2 : 0);
  say('lift.rates', rate, Math.max(...a.all.map((p) => p.y)) > 0.4 ? 1 : 0, 'height all the way, place until it is let go');
});

piece('lift.speed lift.timed', ({ m, World, say }) => {
  let [share, n] = [Infinity, 0];
  for (const hz of [60, 144]) for (const v of [2, 5]) {
    const w = lifted(m, World, hz, -2.5, 4);
    const a = w.a('a');
    let x = -2.5;
    for (let i = 0; i < hz * 0.4; i++) w.sim.carry((x += v / hz), 4), w.step(1 / hz);
    w.sim.drop();
    const from = a.x;
    w.step(1 / hz);
    share = Math.min(share, ((a.x - from) * hz) / v);
    n++;
  }
  say('lift.speed', share * 100, n, 'first picture after letting go, 2 and 5 m/s');
  /** @type {number[]} */
  const t = [];
  for (const [up, x, z] of [[0.08, 0, 4], [1, 0, 4], [1, -6.3, 2.0]]) {
    const w = new World([m.agent('a')]);
    w.run(1);
    w.sim.lift('a');
    w.sim.carry(x, z);
    w.run(up, undefined, 240);
    const y = w.a('a').y;
    w.sim.drop();
    t.push(w.until(() => w.a('a').y <= 0 && !w.a('a').air, 5, 240));
    if (y > 0.01) n++;
  }
  say('lift.timed', Math.max(...t) - Math.min(...t), n - 4, `from low ${t[0].toFixed(2)}, from high ${t[1].toFixed(2)}, from over the water ${t[2].toFixed(2)} s`);
});

piece('lift.aside lift.land', ({ park, m, World, say }) => {
  const { POND, TABLE, ROUND, PARK_MAP, edge, TREE } = park;
  let [aside, n, bad, over] = [0, 0, 0, 0];
  const drop = (/** @type {number} */ x, /** @type {number} */ z) => {
    const w = new World([m.agent('a'), m.agent('b')]);
    w.run(1);
    if (Number.isNaN(x)) [x, z] = [w.a('b').x, w.a('b').z];
    w.sim.lift('a');
    w.sim.carry(x, z);
    w.run(0.6);
    const a = w.a('a');
    const high = a.y > 0.3;
    w.sim.drop();
    w.until(() => !a.air && a.y <= 0, 5);
    return { a, w, high };
  };
  for (const [x, z] of [[0, 4], [3.6, 0.6], [-3.9, 6.2], [7.4, 4.6]]) {
    const { a, high } = drop(x, z);
    aside = Math.max(aside, dist(a, { x, z }));
    if (high) n++;
  }
  for (const [x, z] of [[POND.x, POND.z], [POND.x + 1.1, POND.z], [POND.x - 0.9, POND.z + 1.2], [TABLE.x, TABLE.z], [ROUND[0].x, ROUND[0].z], [TREE.x, TREE.z], [40, 0], [NaN, 0], [6.9, 4.2]]) {
    const { a, w, high } = drop(x, z);
    if (high) over++;
    if (Math.hypot((a.x - POND.x) / POND.rx, (a.z - POND.z) / POND.rz) < 1 || (Math.abs(a.x - TABLE.x) < TABLE.len / 2 && Math.abs(a.z - TABLE.z) < TABLE.w / 2) || ROUND.some((/** @type {any} */ c) => dist(a, c) < c.r) || dist(a, TREE) < 0.34 || edge(PARK_MAP, a.x, a.z) > 1 || dist(a, w.a('b')) < 0.3) bad++;
  }
  say('lift.aside', aside, n);
  say('lift.land', bad, over, 'water, tables, trunk, edge, another person');
});

piece('lift.dust', ({ m, World, say }) => {
  let [lo, hi, n] = [Infinity, 0, 0];
  for (const hz of [30, 144]) {
    const w = lifted(m, World, hz);
    const a = w.a('a');
    w.sim.drop();
    w.until(() => a.y <= 0, 5, hz);
    const t = w.until(() => a.v > 0, 20, hz);
    [lo, hi] = [Math.min(lo, t), Math.max(hi, t)];
    if (w.a('a').home) n++;
  }
  // one row with a lower and an upper end: the one that is further off
  say('lift.dust', hi > 2.5 ? hi : lo, n, `${lo.toFixed(2)} to ${hi.toFixed(2)} s`);
});

piece('lift.back', ({ m, World, say }) => {
  const cases = [{}, m.waiting, m.failed, { ...m.idle, statusSince: m.start - 100_000 }, 'delivered'];
  let [bad, n] = [0, 0];
  const notes = [];
  for (const c of cases) {
    const w = lifted(m, World);
    const a = w.a('a');
    w.change('a', c === 'delivered' ? m.delivered(w.now) : c);
    w.run(0.5);
    if (a.y > 0.3) n++;
    w.sim.drop();
    w.run(c === 'delivered' ? 35 : 20);
    if (!a.spot || a.spot !== a.goal || a.play || a.y > 0) bad++, notes.push(String(c === 'delivered' ? c : (/** @type {any} */ (c).status ?? 'works')));
  }
  say('lift.back', bad, n, notes.join(', ') || 'works, waits, error, free, delivered (its folder first)');
});

piece('air.none', ({ m, World, say }) => {
  let [hangs, n] = [0, 0];
  const notes = new Set();
  /** @param {string} name @param {(w: any) => void} end */
  const lose = (name, end) => {
    const w = lifted(m, World);
    const was = new Map();
    end(w);
    for (const a of w.all) was.set(a, a.y);
    let high = 0;
    w.run(3, () => {
      for (const a of w.all) {
        const y = was.get(a) ?? 0;
        high = Math.max(high, a.y);
        // still sinking, or a last bit of the way up that the hand gave them
        if (a.y > 0 && a.y >= y - 1e-6) hangs++, notes.add(name);
        if (a.y > 0 && !w.sim.moving) hangs++, notes.add(`${name}: not moving`);
        was.set(a, a.y);
      }
    }, 60);
    if (high > 0.1) n++;
  };
  lose('let go', (w) => w.sim.drop());
  lose('let go, then the session ends', (w) => { w.sim.drop(); w.run(0.1); w.set([]); });
  lose('the session ends in the hand', (w) => w.set([]));
  lose('let go, the photo', (w) => { w.sim.drop(); w.run(0.1); w.sim.gather(true); });
  lose('the photo while in the hand', (w) => w.sim.gather(true));
  lose('let go, ends, comes back', (w) => { const l = w.agents; w.sim.drop(); w.run(0.05); w.set([]); w.run(0.05); w.set(l); });
  say('air.none', hangs, n, [...notes].join('; ') || 'six ways to lose the hand');
});

// ---- B4, E9, E10: habits

piece('habit.same', ({ m, World, say }) => {
  const staff = Array.from({ length: 12 }, (_, i) => `staff${i}`);
  /** @type {Map<string, Set<string>>} */
  const seen = new Map(staff.map((s) => [s, new Set()]));
  for (let k = 0; k < 5; k++) {
    // five sessions, each in a park that was just opened; then without one
    const w = new World(staff.map((s, i) => m.agent(`s${k}${i}`, { staffId: s, ...m.idle })), { seed: k + 1 });
    w.run(0.2);
    for (const a of w.all) if (a.snap.staffId) seen.get(a.snap.staffId)?.add(a.habit);
  }
  const w = new World([], { rest: staff });
  w.run(3);
  let n = 0;
  for (const a of w.all) if (a.kind === 'resident') n++, seen.get(a.snap.staffId)?.add(a.habit);
  say('habit.same', [...seen.values()].filter((s) => s.size !== 1).length, n);
});

piece('habit.busy free.who', ({ m, World, say }) => {
  const w = new World([m.agent('work'), m.agent('think', { activity: 'thinking' }), m.agent('err', m.failed), m.agent('ask', m.waiting), m.agent('lead', m.idle), m.agent('help', { kind: 'subagent', parentId: 'lead' }), m.agent('sleeps', { status: 'resting', activity: 'none', statusSince: m.start - 600_000 }), m.agent('free', m.idle)], { rest: ['p1', 'p2', 'p3'] });
  let [wrong, habits] = [0, 0];
  const notes = new Set();
  // … or at rest: they nap for a while, get up and do something (V012 list 4)
  const free = new Set(['free', 'sleeps']);
  w.run(600, () => {
    for (const a of w.all) {
      if (a.kind === 'me') continue;
      const [pose] = w.sim.poseNow(a);
      const shows = a.play?.kind === 'stroll' || a.play?.kind === 'picnic' || ['bookRead', 'mug', 'nap'].includes(pose);
      if (!shows || !a.spot && !a.play) continue;
      if (a.kind === 'resident' || free.has(a.id)) habits++;
      else if (!(a.id === 'lead' && pose === 'mug')) wrong++, notes.add(`${a.id} ${a.play?.kind ?? pose}`);
    }
  }, 10);
  say('habit.busy', wrong, habits, [...notes].join(', '));
  // who is free, in one table
  let [bad, n] = [0, 0];
  const names = [];
  const w2 = new World([m.agent('since19', { ...m.idle, statusSince: m.start - 19_000 }), m.agent('since21', { ...m.idle, statusSince: m.start - 21_000 }), ...w.agents.filter((/** @type {any} */ a) => a.id !== 'free')], { rest: ['p1'] });
  w2.step(0.03);
  /** @type {[string, boolean][]} */
  const want = [['since19', false], ['since21', true], ['work', false], ['err', false], ['ask', false], ['lead', false], ['help', false], ['sleeps', true], [m.resident('p1').id, true]];
  for (const [id, yes] of want) {
    n++;
    if (w2.a(id)?.free !== yes) bad++, names.push(id);
  }
  // the second screen has nothing but strolls for them: there they rest
  w2.sim.leisure?.(false);
  w2.set(w2.agents);
  w2.step(0.03);
  for (const [id, yes] of want) {
    n++;
    if (w2.a(id)?.free !== (yes && id !== 'sleeps')) bad++, names.push(`${id} on the second screen`);
  }
  w2.run(1.5);
  if (!w2.a('since19').free) bad++, names.push('since19 after 20.5 s');
  say('free.who', bad, n, names.join(', ') || 'idle for 19 and 21 s, in a team, at rest, without a session');
});

piece('habit.kinds habit.crowd habit.quiet habit.still', ({ m, World, say }) => {
  const kinds = new Set();
  const w0 = new World([], { rest: Array.from({ length: 30 }, (_, i) => `k${i}`) });
  w0.run(4);
  // somebody looks on (V012: every 20 to 40 s somebody finds something else to do)
  w0.run(3600, () => {
    w0.sim.attend?.(w0.now);
    for (const a of w0.all) {
      if (a.kind !== 'resident') continue;
      const [pose] = w0.sim.poseNow(a);
      if (a.spot?.id.startsWith('pond') && a.habit === 'ducks') kinds.add('ducks');
      if (pose === 'nap') kinds.add('nap');
      if (pose === 'mug') kinds.add('drink');
      if (pose === 'bookRead') kinds.add('book');
      if (a.play?.kind === 'stroll' && a.habit === 'stroll') kinds.add('stroll');
    }
  }, 10);
  say('habit.kinds', kinds.size, w0.all.filter((/** @type {any} */ a) => a.kind === 'resident').length, [...kinds].join(' '));
  let [crowd, quiet, still, strolls, on2] = [0, Infinity, Infinity, 0, 0];
  let under = 0;
  const shares = [];
  for (let seed = 1; seed <= 6; seed++) {
    const rest = Array.from({ length: 10 }, (_, i) => `q${seed}${i}`);
    // the main window: a stroll, or the way to or from any other pastime (V012)
    const main = new World([], { rest, seed });
    main.run(6);
    main.run(600, () => {
      const n = main.all.filter((/** @type {any} */ a) => a.play?.kind === 'stroll' || (a.play?.kind === 'pastime' && a.v > 0)).length;
      crowd = Math.max(crowd, n);
      if (n) under++;
    }, 15);
    // the second screen: there V011 E9 holds as it was
    const w = new World([], { rest, seed });
    w.sim.leisure?.(false);
    w.run(6);
    // by the second, as on the page: one picture in it, and it is not still
    let [none, all, on, since, step, asked] = [0, 0, 0, -Infinity, 0, false];
    w.run(600, () => {
      const n = w.all.filter((/** @type {any} */ a) => a.play?.kind === 'stroll').length;
      if (n && !on) strolls++, since > 0 && (quiet = Math.min(quiet, (w.now - since) / 1000));
      if (!n && on) since = w.now;
      on = n;
      if (n) on2++;
      if (w.sim.moving || w.sim.life(w.now) !== 'none') asked = true;
      if (++step % 15) return;
      all++;
      if (!asked) none++;
      asked = false;
    }, 15);
    shares.push((none / all) * 100);
    still = Math.min(still, (none / all) * 100);
  }
  say('habit.crowd', crowd, under, 'strolls, and the ways to and from every other pastime');
  say('habit.quiet', quiet === Infinity ? 0 : quiet, on2, `${strolls} strolls in an hour`);
  say('habit.still', still, on2, `six parks: ${shares.map((s) => s.toFixed(0)).join(' ')}`);
});
