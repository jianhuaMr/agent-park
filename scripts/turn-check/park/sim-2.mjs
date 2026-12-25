// @ts-nocheck: sums over lists of numbers that are never empty; what counts is run, not typed
/** How the rows are read in the simulation alone: things, planes, flags, waiting, folders, the photo, the widget, reduced motion. */
import { dist, kick, turn } from './world.mjs';
import { face, PX } from './sim-1.mjs';

/** @typedef {import('./sim-1.mjs').Ctx} Ctx */
/** @type {{ rows: string[], run: (c: Ctx) => void }[]} */
export const PIECES_2 = [];
/** @param {string} rows @param {(c: Ctx) => void} run */
const piece = (rows, run) => PIECES_2.push({ rows: rows.split(' '), run });
/** @param {any} w */
const stands = (w) => w.me.spot !== null && !w.me.way.length;
const DEG = 180 / Math.PI;
/** @param {any} w */
const free = (w) => w.all.filter((/** @type {any} */ a) => a.free);

// ---- B5 to B7, E16: things

piece('thing.first', ({ World, say }) => {
  let [worst, n] = [0, 0];
  let note = '';
  for (const hz of [60, 144]) for (const [kind, i] of [['basket', 1], ['tree', 0], ['tree', 4], ['pond', 0], ['duck', 0]]) {
    const [w, twin] = [new World(), new World()];
    for (const q of [w, twin]) q.run(1);
    const d = w.props('duck')[0];
    w.sim.touch(kind, i, kind === 'duck' ? d.x : -6, kind === 'duck' ? d.z : 2.4);
    const sum = (/** @type {any} */ q) => JSON.stringify(q.props().map((/** @type {any} */ p) => [p.kind, +p.x.toFixed(3), +p.z.toFixed(3), +p.pitch.toFixed(3), p.scale > 0.05]));
    let k = 0;
    do {
      for (const q of [w, twin]) q.step(1 / hz);
      k++;
    } while (sum(w) === sum(twin) && k < hz * 3);
    if (k < hz * 3) n++;
    if (k > worst) [worst, note] = [k, `${kind} at ${hz}`];
  }
  say('thing.first', worst, n, note);
});

/** what a basket gives: one of five (V012 list 5) */
const FOODS = ['sandwich', 'apple', 'riceBall', 'cookie', 'melon'];
piece('basket.lid basket.guests basket.sit basket.shut', ({ World, say }) => {
  let [lid, wrong, sit, shut, n, guests] = [0, 0, Infinity, 0, 0, 0];
  for (const seed of [1, 2, 3]) for (const k of [0, 2]) {
    const w = new World([], { rest: Array.from({ length: 7 }, (_, i) => `g${seed}${i}`), seed });
    w.run(6);
    const lids = w.props('lid');
    const from = new Map(free(w).map((/** @type {any} */ a) => [a.id, Math.hypot(a.x - lids[k].x, a.z - lids[k].z)]));
    const way = new Map(free(w).map((/** @type {any} */ a) => {
      let [px, pz, sum] = [a.x, a.z, 0];
      for (const [x, z] of w.sim.paths.find([a.x, a.z], [lids[k].x, lids[k].z])) sum += Math.hypot(x - px, z - pz), ([px, pz] = [x, z]);
      return [a.id, sum];
    }));
    const rest0 = lids[k].pitch;
    w.sim.touch('basket', k, 0, 0);
    lid = Math.max(lid, w.until(() => w.props('lid')[k].pitch < rest0 - 1 && w.props().some((/** @type {any} */ p) => FOODS.includes(p.kind) && Math.hypot(p.x - lids[k].x, p.z - lids[k].z) < 1.6), 10));
    const come = w.all.filter((/** @type {any} */ a) => a.play?.kind === 'picnic').map((/** @type {any} */ a) => a.id);
    guests += come.length;
    if (come.length !== 2) wrong += 2 - come.length;
    // wrong = somebody else was nearer, whichever way the distance is taken
    for (const id of come) if ([...from.keys()].filter((o) => !come.includes(o)).some((o) => Number(from.get(o)) < Number(from.get(id)) - 1e-6 && Number(way.get(o)) < Number(way.get(id)) - 1e-6)) wrong++;
    const sat = new Map();
    const t = w.until(() => {
      for (const id of come) if (w.a(id).spot && w.a(id).play?.kind === 'picnic') sat.set(id, (sat.get(id) ?? 0) + 1 / 30);
      return w.props('lid')[k].pitch > rest0 - 0.02 && come.every((/** @type {string} */ id) => w.a(id).play === null && w.a(id).spot && w.a(id).spot === w.a(id).goal);
    }, 90);
    shut = Math.max(shut, t + 0.4);
    for (const id of come) sit = Math.min(sit, sat.get(id) ?? 0);
    n++;
  }
  say('basket.lid', lid, n);
  say('basket.guests', wrong, guests, `${guests} guests in ${n} picnics`);
  say('basket.sit', sit, guests);
  say('basket.shut', shut, n);
});

piece('basket.busy', ({ m, World, say }) => {
  const w = new World([...m.many(4), m.agent('err', m.failed), m.agent('ask', m.waiting)]);
  w.run(12);
  const from = new Map(w.all.map((/** @type {any} */ a) => [a.id, { x: a.x, z: a.z }]));
  let open = 0;
  const left = new Set();
  w.sim.touch('basket', 1, 0, 0);
  w.run(20, () => {
    if (w.props('lid')[1].pitch < -1) open++;
    for (const a of w.all) if (dist(a, /** @type {any} */ (from.get(a.id))) > 0.3) left.add(a.id);
  });
  say('basket.busy', left.size, open > 10 ? 1 : 0, 'the basket opens, six people are busy');
});

piece('duck.three duck.two', ({ World, say }) => {
  let [three, two, n] = [0, 0, 0];
  for (let seed = 1; seed <= 5; seed++) {
    const w = new World([], { seed });
    w.run(1 + seed * 7);
    for (let i = 0; i < 3; i++) w.sim.touch('duck', seed % 2, 0, 0), w.run(0.3);
    if (w.until(() => w.props('duckWalk').length > 0, 12) < 12) three++;
    for (const taps of [[0.3, 0.3], [3, 3, 0.3]]) {
      const v = new World([], { seed });
      v.run(1 + seed * 7);
      let answered = 0;
      for (const s of taps) v.sim.touch('duck', seed % 2, 0, 0), v.run(0.05), (answered += v.props('ripple').length ? 1 : 0), v.run(s);
      if (v.until(() => v.props('duckWalk').length > 0, 10) < 10) two++;
      if (answered) n++;
    }
  }
  say('duck.three', three, 5, 'five tries');
  say('duck.two', two, n, 'two quick ones, and three that take 6 s');
});

piece('duck.round duck.behind duck.lap duck.home', ({ park, m, World, say }) => {
  const { POND } = park;
  const round = (/** @type {any} */ w, /** @type {() => any} */ who, /** @type {number} */ sec) => {
    let [sum, last, sumD, n, land, mine] = [0, NaN, 0, 0, 0, 0];
    w.run(sec, () => {
      const p = who();
      if (!p) return land > 0 && w.props('duckWalk').length === 0;
      land++;
      const a = Math.atan2(p.x - POND.x, p.z - POND.z);
      const d = Number.isNaN(last) ? 0 : turn(last, a);
      sum += d;
      last = a;
      if (w.me?.play?.kind === 'lap') mine += d;
      if (w.me?.play?.kind === 'lap' && w.me.v > 0) sumD += dist(p, w.me), n++;
      return false;
    });
    return { deg: Math.abs(sum) * DEG, away: n ? sumD / n : NaN, land, mine: Math.abs(mine) * DEG };
  };
  const tap = (/** @type {any} */ w) => {
    for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0), w.run(0.3);
  };
  const w = new World([m.agent('a')], { me: false });
  w.run(1);
  tap(w);
  const alone = round(w, () => w.props('duckWalk')[0], 90);
  say('duck.round', alone.deg, alone.land > 100 ? 1 : 0, 'I am away');
  const v = new World([m.agent('a')]);
  v.run(1);
  tap(v);
  // it waits on the shore until I am there: the round begins when I come by
  v.until(() => v.props('duckWalk').length > 0 && dist(v.props('duckWalk')[0], v.me) < 1.3, 25);
  const mine = round(v, () => v.props('duckWalk')[0], 90);
  say('duck.behind', mine.away, mine.land > 100 ? 1 : 0);
  say('duck.lap', mine.mine, mine.land > 100 ? 1 : 0, `${mine.deg.toFixed(0)} until it is back in the water`);
  let [left, n] = [0, 0];
  for (const what of ['alone', 'with me', 'I am sent away', 'I leave']) {
    const q = new World([m.agent('a')], { me: what !== 'alone' });
    q.run(1);
    tap(q);
    q.until(() => q.props('duckWalk').length > 0, 12);
    if (q.props('duckWalk').length) n++;
    q.run(6);
    if (what === 'I am sent away') q.sim.walkMe(7.4, 4.6);
    if (what === 'I leave') (q.meHere = false), q.set(q.agents);
    // the round itself takes about half a minute; a minute after it nobody is on land
    q.run(what === 'with me' || what === 'alone' ? 84 : 60);
    left += q.props('duckWalk').length;
  }
  say('duck.home', left, n, 'alone, with me, I am sent elsewhere, I leave');
});

piece('tree.leaves tree.birds tree.end tree.again', ({ park, World, say }) => {
  const trees = park.PARK_MAP.trees.length + 1;
  let [lo, hi, blo, bhi, again, n, first] = [Infinity, 0, Infinity, 0, 0, 0, 0];
  for (let i = 0; i < trees; i++) for (const seed of [1, 2, 3]) {
    const w = new World([], { seed });
    w.run(0.5);
    const most = () => {
      let [l, b] = [0, 0];
      w.run(1.2, () => {
        l = Math.max(l, w.props('leaf').length);
        b = Math.max(b, w.props('bird').length);
      });
      return [l, b];
    };
    w.sim.touch('tree', i, 0, 0);
    const [l, b] = most();
    [lo, hi, blo, bhi] = [Math.min(lo, l), Math.max(hi, l), Math.min(blo, b), Math.max(bhi, b)];
    if (l) n++;
    if (b) first++;
    // the first birds are out of the picture after about 4 s
    w.run(4.5);
    w.sim.touch('tree', i, 0, 0);
    again += most()[1];
  }
  say('tree.leaves', hi > 16 ? hi : lo, n, `${lo} to ${hi}, ${trees} trees`);
  say('tree.birds', bhi > 2 ? bhi : blo, n, `${blo} to ${bhi}`);
  say('tree.again', again, first, 'a second click 6 s later');
  const w = new World();
  w.run(0.5);
  for (let i = 0; i < 20; i++) w.sim.touch('tree', i % trees, 0, 0), w.run(0.15);
  const had = w.props('leaf').length;
  say('tree.end', w.until(() => !w.props('leaf').length && !w.props('bird').length && !w.sim.moving, 30), had, `${had} leaves after 20 clicks`);
});

piece('pond.ring pond.wave pond.come', ({ park, World, say }) => {
  const { POND } = park;
  let [off, lo, hi, share, n, came] = [0, Infinity, 0, 0, 0, 0];
  for (let i = 0; i < 12; i++) {
    const [a, r] = [i * 2.4, [0.3, 0.55, 0.8][i % 3]];
    const [x, z] = [POND.x + Math.sin(a) * r * POND.rx, POND.z + Math.cos(a) * r * POND.rz];
    const w = new World();
    w.run(2 + i);
    const nearest = () => Math.min(...w.props('duck').map((/** @type {any} */ d) => Math.hypot(d.x - x, d.z - z)));
    const before = nearest();
    w.sim.touch('pond', 0, x, z);
    w.step(1 / 60);
    const first = w.props('ripple')[0];
    if (first) off = Math.max(off, Math.hypot(first.x - x, first.z - z) * PX), n++;
    // every ring of this one click, by its place and size
    const rings = new Set();
    let most = 0;
    let best = before;
    w.run(8, () => {
      const r2 = w.props('ripple');
      most = Math.max(most, r2.length);
      for (const p of r2) rings.add(`${p.x.toFixed(2)} ${p.z.toFixed(2)}`);
      best = Math.min(best, nearest());
    }, 60);
    lo = Math.min(lo, most);
    hi = Math.max(hi, most * rings.size);
    if (before > 0.9) share = Math.max(share, (best / before) * 100), came++;
  }
  say('pond.ring', off, n, '12 points up to 80% of the way to the shore');
  say('pond.wave', hi > 3 ? hi : lo, n, `${lo} to ${hi} rings, all from one point`);
  say('pond.come', share, came);
});

// ---- C1, E12: the paper plane

/** a park at work with me here or away @param {any} m @param {any} World */
const office = (m, World, me = true, n = 13) => {
  const w = new World(m.many(n), { me });
  w.run(5);
  return w;
};

/** a point of somebody’s body in the park @param {any} a @param {number} x @param {number} y @param {number} z */
const on = (a, x, y, z) => {
  const [s, c, k] = [Math.sin(a.yaw), Math.cos(a.yaw), a.scale];
  return { x: a.x + (x * c + z * s) * k, y: a.y + y * k, z: a.z + (z * c - x * s) * k };
};
/** the middle between the two hands @param {any} a */
const hands = (a) => on(a, ...(/** @type {[number, number, number]} */ ([8, 9, 10].map((i) => (a.pose[i] + a.pose[i + 3]) / 2))));
/** @param {any} p @param {any} q */
const dist3 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

piece('plane.from plane.hand plane.time plane.read', ({ park, m, World, say }) => {
  const { GATE } = park;
  let [from, hand, lo, hi, rlo, rhi, n, reads] = [0, 0, Infinity, 0, Infinity, 0, 0, 0];
  for (const me of [true, false]) for (const id of ['a00', 'a02', 'a04', 'a08', 'a11']) {
    const w = office(m, World, me);
    const a = w.a(id);
    w.sim.play('handover', id);
    let [first, t, sheet] = [true, 0, 0];
    /** @type {any} */
    let last = null;
    let end = 0;
    w.run(8, () => {
      const p = w.props('plane')[0];
      if (p) {
        t += 1 / 60;
        if (first) from = Math.max(from, me ? dist(p, w.me) : dist(p, GATE)), (first = false);
        last = p;
        end = dist3(p, hands(a));
        // what is drawn and has not faded away
      } else if (last && a.pose[25] > 0.5 && a.pose[22] < 0.5) sheet += 1 / 60;
    }, 60);
    if (!last) continue;
    n++;
    hand = Math.max(hand, end);
    [lo, hi] = [Math.min(lo, t), Math.max(hi, t)];
    [rlo, rhi] = [Math.min(rlo, sheet), Math.max(rhi, sheet)];
    reads++;
  }
  say('plane.from', from, n, 'from me, and from the arch when I am away');
  say('plane.hand', hand, n);
  say('plane.time', hi > 3 ? hi : lo, n, `${lo.toFixed(2)} to ${hi.toFixed(2)} s`);
  say('plane.read', rhi > 2.5 ? rhi : rlo, reads, `${rlo.toFixed(2)} to ${rhi.toFixed(2)} s`);
});

piece('plane.jumps', ({ m, World, say }) => {
  const fly = (/** @type {number} */ hz) => {
    const w = office(m, World, true, 5);
    w.sim.play('handover', 'a04');
    /** @type {number[][]} */
    const at = [[], [], []];
    w.run(5, () => {
      const p = w.props('plane')[0];
      if (p) [p.x, p.y, p.z].forEach((q, i) => at[i].push(q));
    }, hz);
    return at;
  };
  const [slow, fast] = [fly(120), fly(480)];
  let worst = 0;
  for (let i = 0; i < 3; i++) worst = Math.max(worst, (kick(fast[i], 480) / Math.max(1e-9, kick(slow[i], 120))) * 100);
  say('plane.jumps', worst, slow[0].length > 60 ? 1 : 0, `${slow[0].length} pictures at 120`);
});

piece('plane.before plane.yield', ({ m, World, say }) => {
  let [busy, n] = [0, 0];
  for (const activity of ['writing', 'thinking', 'reading']) for (const me of [true, false]) {
    const w = new World([m.agent('a', { ...m.idle, statusSince: m.start - 5000 }), m.agent('b')], { me });
    w.run(5);
    w.change('a', { activity });
    w.sim.play('handover', 'a');
    if (w.props('plane').length) n++;
    w.run(8, () => {
      if (!w.props('plane').length) return true;
      const [pose] = w.sim.poseNow(w.a('a'));
      if (['type', 'think', 'read'].includes(pose)) busy++;
      return false;
    }, 60);
  }
  say('plane.before', busy, n);
  let [late, flown] = [0, 0];
  for (const patch of [m.waiting, m.failed, m.guessed]) for (const wait of [0.5, 1.9, 2.4]) {
    const w = office(m, World, true, 3);
    w.sim.play('handover', 'a02');
    // the first two while it flies, the last while it is caught or unfolded
    w.run(wait, undefined, 60);
    if (w.props('plane').length || w.a('a02').play?.kind === 'catch') flown++;
    w.change('a02', patch);
    const a = w.a('a02');
    let k = 0;
    const own = () => a.way.length > 0 || a.v > 0 || ['raise', 'ask', 'error'].includes(w.sim.poseNow(a)[0]);
    do {
      w.step(1 / 60);
      k++;
    } while (!own() && k < 240);
    late = Math.max(late, k);
  }
  say('plane.yield', late, flown, 'asks, guessed to ask, error; in the air, being caught, being read');
});

piece('plane.one plane.many plane.rest plane.focus', ({ m, World, say }) => {
  const count = (/** @type {any} */ w) => {
    let most = 0;
    let [n, was] = [0, 0];
    return { see: () => {
      const k = w.props('plane').length;
      if (k > was) n += k - was;
      was = k;
      most = Math.max(most, k);
    }, get most() { return most; }, get n() { return n; } };
  };
  const w = office(m, World);
  const c = count(w);
  w.sim.play('handover', 'a03');
  w.sim.play('handover', 'a03');
  w.run(8, c.see, 60);
  say('plane.one', Math.abs(c.n - 1), c.n, 'one task, told twice in the same moment');
  const v = office(m, World);
  const d = count(v);
  /** at work, and their task got no plane @type {any[]} */
  const without = [];
  let idle = 0;
  const see = () => {
    d.see();
    for (const a of without) if (!['type', 'think', 'read'].includes(v.sim.poseNow(a)[0]) || a.pose[22] < 0.5) idle++;
  };
  for (let i = 0; i < 13; i++) {
    const id = `a${String(i).padStart(2, '0')}`;
    if (!v.sim.play('handover', id)) without.push(v.a(id));
    v.run(1 / 13, see, 26);
  }
  v.run(9, see, 60);
  say('plane.many', d.most, d.n, 'thirteen tasks in one second');
  say('plane.rest', idle, without.length, `${without.length} without a plane`);
  const q = office(m, World);
  q.calm = true;
  q.run(1);
  const e = count(q);
  q.sim.play('handover', 'a03');
  q.run(5, e.see, 60);
  // the witness: the same moment without focus is seen
  say('plane.focus', e.most, c.n);
});

// ---- C2, E15: flags

piece('flag.count flag.ends flag.most', ({ m, World, say }) => {
  let [diff, ends, most, n, long] = [0, 0, 0, 0, 0];
  for (let total = 1; total <= 20; total++) for (const done of new Set([0, 1, total >> 1, total - 1, total])) {
    const w = new World([m.agent('a', { todos: m.todos(done, total) })]);
    w.run(1.5);
    const [up, bare] = [w.props('flag').length, w.props('stick').length];
    n++;
    most = Math.max(most, up + bare);
    if (total <= 8) diff += Math.abs(up - done) + Math.abs(bare - (total - done));
    else {
      long++;
      diff += Math.abs(up + bare - 8);
      // in proportion: not further than one flag from the share, and never all or none too soon
      if (Math.abs(up - (done / total) * 8) > 1) diff++;
      if ((done > 0 && up === 0) || (done < total && bare === 0) || (done === total && bare > 0)) ends++;
    }
  }
  say('flag.count', diff, n, `${n} lists`);
  say('flag.ends', ends, long);
  say('flag.most', most, long);
});

piece('flag.none', ({ m, World, say }) => {
  let bad = 0;
  const w = new World([m.agent('plain'), m.agent('list', { todos: m.todos(2, 5) }), m.agent('old', { todos: m.todos(3, 3), turnStartedAt: 1 })], { rest: ['p1'] });
  w.run(2);
  const seen = w.props('flag').length;
  if (seen !== 5) bad += Math.abs(seen - 5);
  // a new task with the finished list of the one before
  w.change('old', { todos: m.todos(3, 3), turnStartedAt: 2 });
  w.run(1);
  if (w.props('flag').length + w.props('stick').length !== 5) bad++;
  // the list is gone, and somebody free is off somewhere
  w.change('list', { ...m.idle, statusSince: w.now - 30_000, todos: m.todos(2, 5) });
  w.change('old', {});
  w.run(6);
  bad += w.props('flag').length + w.props('stick').length;
  say('flag.none', bad, seen, 'no list, the finished list of an earlier task, off to a bench');
});

piece('flag.whose flag.width', ({ m, World, say }) => {
  let [wrong, wide, n] = [0, 0, 0];
  const notes = [];
  // everybody at a table, and three leads on blankets
  const lead = [0, 1, 2].flatMap((i) => [m.agent(`l${i}`, { todos: m.todos(4, 8) }), m.agent(`h${i}`, { kind: 'subagent', parentId: `l${i}` })]);
  const w = new World([...lead, ...m.many(17, { todos: m.todos(4, 8) })]);
  w.run(4);
  const rows = new Map();
  for (const p of [...w.props('flag'), ...w.props('stick')]) rows.set(`${p.x.toFixed(4)} ${p.z.toFixed(4)}`, p);
  const seats = w.all.filter((/** @type {any} */ a) => a.kind !== 'me' && a.spot).map((/** @type {any} */ a) => a);
  const places = [...w.sim.map.desks, ...w.sim.map.teams.flat(), w.sim.map.me];
  for (const [id, set] of w.sim.plays.flags.sets) {
    const a = w.a(id);
    if (!set.row || !a?.spot) continue;
    n++;
    const pts = Array.from({ length: set.total }, (_, i) => w.sim.plays.flags.place(set.row, set.total, i));
    // read as drawn: every one of them is among the props
    if (pts.some(([x, z]) => !rows.has(`${x.toFixed(4)} ${z.toFixed(4)}`))) wrong++;
    const [mx, mz] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    const own = Math.hypot(mx - a.x, mz - a.z);
    if (seats.some((/** @type {any} */ o) => o !== a && Math.hypot(mx - o.x, mz - o.z) < own)) wrong++, notes.push(a.spot.id);
    const next = Math.min(...places.filter((s) => s !== a.spot && s.id !== a.spot.id).map((s) => dist(s, a.spot)));
    const width = Math.hypot(pts[7][0] - pts[0][0], pts[7][1] - pts[0][1]);
    if ((width / next) * 100 > wide) wide = (width / next) * 100, notes.push(`${a.spot.id}: ${width.toFixed(2)} of ${next.toFixed(2)} m`);
  }
  say('flag.whose', wrong, n, `${n} rows of eight`);
  say('flag.width', wide, n, notes[notes.length - 1]);
});

piece('flag.time flag.ahead', ({ m, World, say }) => {
  // ten newcomers with lists, all at once, into a park that had no time to prepare
  const w = new World(m.many(3));
  w.run(0.04);
  const flags = w.sim.plays.flags;
  const before = flags.rows.size;
  w.set([...w.agents, ...m.many(10, { todos: m.todos(3, 8) }, 'n').map((/** @type {any} */ a) => ({ ...a, staffId: `s-${a.id}` }))]);
  // what is worked out while the news come in is a step of its own
  let had = flags.rows.size;
  let [most, made] = [had - before, had - before];
  w.run(12, () => {
    most = Math.max(most, flags.rows.size - had);
    made += flags.rows.size - had;
    had = flags.rows.size;
  });
  say('flag.time', most, made, `${made} places found`);
  // nobody at work, two colleagues on a bench
  const q = new World([], { rest: ['p1', 'p2'] });
  let quiet = 0;
  q.run(30, () => {
    if (!q.sim.moving) quiet++;
  });
  const fixed = [...q.sim.map.desks, ...q.sim.map.teams.map((/** @type {any[]} */ t) => t[0])];
  say('flag.ahead', fixed.filter((/** @type {any} */ s) => !q.sim.plays.flags.rows.has(s.id)).length, quiet, `${fixed.length} fixed places`);
});

// ---- C3, C4, E14: waiting for me, smoke

piece('wait.comes wait.places wait.near wait.apart wait.ninth', ({ m, World, say }) => {
  let [wrong, least, n, places, tenth, extra, near, at] = [0, Infinity, 0, Infinity, 0, 0, 0, 0];
  const notes = [];
  for (const where of ['table', 'lawn']) for (const k of [5, 8, 10]) {
    const w = new World(m.many(k));
    w.run(5);
    if (where === 'lawn') w.sim.walkMe(0.3, 4.1), w.until(() => stands(w), 30), w.run(1);
    w.set(w.agents.map((/** @type {any} */ a) => ({ ...a, ...m.waiting, statusSince: w.now })));
    w.run(25);
    const ask = w.all.filter((/** @type {any} */ a) => a.level === 'waiting' && a.spot?.id.startsWith('ask'));
    const left = w.all.filter((/** @type {any} */ a) => a.level === 'waiting' && !ask.includes(a));
    n += w.all.filter((/** @type {any} */ a) => a.level === 'waiting').length;
    // standing on a waiting place, the sheet in the hand, the hand up over the shoulder
    const up = (/** @type {any} */ a) => Math.max(a.pose[9], a.pose[12]) > a.pose[0] + 0.45;
    if (k === 5) for (const a of w.all) if (a.level === 'waiting' && (!ask.includes(a) || a.pose[25] < 0.5 || !up(a))) wrong++, notes.push(`${where} ${a.id}`);
    if (k >= 8) places = Math.min(places, ask.length);
    if (where === 'table') for (const a of ask) (near = Math.max(near, dist(a, w.me))), at++;
    for (const a of ask) for (const b of [...ask, w.me]) if (a !== b) least = Math.min(least, dist(a, b));
    if (k === 10) {
      extra += left.length;
      for (const a of left) if (!a.spot || a.spot !== a.home || !up(a)) tenth++;
      if (left.length !== 2) tenth += Math.abs(left.length - 2);
    }
  }
  say('wait.comes', wrong, n, notes.join(', ') || 'five at my table, five on the lawn');
  say('wait.places', places, n, 'eight and ten who wait, at the table and around me');
  say('wait.near', near, at, 'at my table');
  say('wait.apart', least, n);
  say('wait.ninth', tenth, extra, 'the ninth and tenth');
});

piece('wait.sits wait.stays wait.paper', ({ m, World, say }) => {
  const w = new World([m.agent('a')]);
  w.run(5);
  w.change('a', m.waiting);
  const from = w.now;
  const a = w.a('a');
  w.until(() => a.spot?.id.startsWith('ask') && a.settled, 30);
  let [without, steps, sat, up, after] = [0, 0, 0, 0, 0];
  w.run(180, () => {
    steps++;
    if (a.pose[25] < 0.5) without++;
    // sitting: the hips are down
    if (!sat && a.pose[0] < 0.4) sat = (w.now - from) / 1000;
    if (sat) after++, (up += a.pose[0] >= 0.4 || !a.spot?.id.startsWith('ask') ? 1 : 0);
  });
  say('wait.sits', sat || 180, steps > 100 ? 1 : 0);
  say('wait.stays', up, after, `${(after / 30).toFixed(0)} s`);
  say('wait.paper', without, steps);
});

piece('wait.guess wait.done', ({ m, World, say }) => {
  const w = new World([m.agent('a'), m.agent('b')]);
  w.run(5);
  const a = w.a('a');
  const p = { x: a.x, z: a.z };
  w.change('a', m.guessed);
  w.change('b', m.waiting);
  let far = 0;
  w.run(20, () => {
    far = Math.max(far, dist(a, p));
  });
  say('wait.guess', far, w.agents.filter((/** @type {any} */ q) => q.waiting?.certain === false).length);
  const b = w.a('b');
  const there = b.spot?.id.startsWith('ask');
  w.change('b', {});
  say('wait.done', w.until(() => b.v > 0, 30), there ? 1 : 0);
});

piece('smoke.place', ({ m, World, say }) => {
  let [far, n] = [0, 0];
  for (const id of ['a00', 'a03', 'a06', 'a10']) {
    const w = office(m, World, true, 12);
    w.change(id, m.failed);
    const a = w.a(id);
    if (w.until(() => w.props('smoke').length > 0, 20) >= 20) continue;
    if (a.pose[22] > 0.5) n++;
    far = Math.max(far, dist3(w.props('smoke')[0], on(a, 0, a.pose[23] + 0.12, a.pose[24])));
  }
  say('smoke.place', far, n);
});

piece('smoke.on smoke.off smoke.false', ({ m, World, say }) => {
  const w = new World([m.agent('a'), m.agent('ok'), m.agent('run', m.failed), m.agent('air', m.failed)]);
  w.run(5);
  w.change('a', m.failed);
  const on = w.until(() => w.props('smoke').some((/** @type {any} */ p) => w.all.every((/** @type {any} */ q) => q.id === 'a' || dist(p, q) > dist(p, w.a('a')))), 20);
  w.run(8);
  let puffs = w.props('smoke').length;
  // recovered: the last puff over this one
  w.set(w.agents.map((/** @type {any} */ a) => (a.id === 'a' || a.id === 'run' || a.id === 'air' ? m.agent(a.id, { statusSince: w.now }) : a)));
  const off = w.until(() => !w.props('smoke').length, 20);
  say('smoke.on', on, on < 20 ? 1 : 0);
  say('smoke.off', off, puffs);
  let [bad, seen] = [0, 0];
  const v = new World([m.agent('ok'), m.agent('err', m.failed), m.agent('air', m.failed), m.agent('ask', m.waiting)], { rest: ['p1'] });
  v.run(6);
  const look = () => {
    for (const p of v.props('smoke')) {
      seen++;
      // whose laptop it is: the nearest person
      const a = v.all.filter((/** @type {any} */ q) => q.spot || q.air).sort((/** @type {any} */ q, /** @type {any} */ r) => dist(p, q) - dist(p, r))[0];
      if (p.fade < 0.6 && a && dist(a, p) < 0.9 && (a.level !== 'error' || a.play?.kind === 'photo')) bad++;
    }
  };
  v.run(3, look, 10);
  v.sim.lift('air');
  v.sim.carry(-3.9, 6.2);
  v.run(3.2);
  v.run(4, () => {
    look();
    bad += v.props('smoke').filter((/** @type {any} */ p) => dist(p, v.a('air')) < 1).length;
  }, 10);
  v.sim.drop();
  v.run(12, look, 10);
  v.sim.gather(true);
  v.until(() => v.sim.gathered, 15);
  v.run(4);
  v.run(4, () => {
    bad += v.props('smoke').length;
  }, 10);
  say('smoke.false', bad, seen, 'at work, in the hand, walking back, in the photo');
});

// ---- C5, E13: deliveries

/** the folders that can be seen, not counting one that is on its way out @param {any} w */
const pile = (w) => w.props('folder').filter((/** @type {any} */ p) => p.fade < 0.5).length;

piece('folder.first folder.brought folder.back', ({ m, World, say }) => {
  let [far, alone, away, n] = [0, 0, 0, 0];
  for (const me of [true, false]) for (const edits of [2, 0]) {
    const w = office(m, World, me, 6);
    const two = ['a03', 'a05'];
    // a second apart, so that the newest folder on the pile says whose it is
    two.forEach((id, i) => w.change(id, m.delivered(w.now - 1000 + i * 1000, edits)));
    let was = 0;
    /** who was on the way with a folder in the hands, and whose folder lies there already */
    const [carried, put] = [new Set(), new Set()];
    w.run(75, () => {
      for (const id of two) if (w.a(id).v > 0 && w.a(id).pose[27] > 0.5) carried.add(id);
      const k = pile(w);
      for (; was < k; was++) {
        const f = w.props('folder').sort((/** @type {any} */ p, /** @type {any} */ q) => q.y - p.y)[0];
        const id = put.has(w.sim.topFolder) ? two.find((q) => !put.has(q)) : w.sim.topFolder;
        put.add(id);
        const d = w.a(id) ? dist(w.a(id), f) : 99;
        far = Math.max(far, d);
        if (d > 1 || !carried.has(id)) alone++;
        n++;
      }
      was = k;
    });
    for (const id of two) {
      const a = w.a(id);
      if (!a.spot || a.spot !== a.goal || a.play) away++;
    }
    if (was !== 2) alone += 2 - was;
  }
  say('folder.first', far, n, `${n} folders: me here and away, with files and without`);
  say('folder.brought', alone, n, 'without files: every second one');
  say('folder.back', away, n);
});

piece('folder.place', ({ park, m, World, say }) => {
  const { TABLE, PARK_MAP } = park;
  let [far, n] = [0, 0];
  for (const me of [true, false]) {
    // three from before, two that are brought
    const w = new World([...m.many(3, m.delivered(m.start - 60_000), 'o'), ...m.many(3)], { me });
    w.run(5);
    for (const id of ['a00', 'a02']) w.change(id, m.delivered(w.now));
    w.run(60);
    for (const f of w.props('folder')) {
      n++;
      // the top of the table is 0.76 m high (art/scenery.ts); six of them are no higher than a quarter of a metre
      const on = Math.abs(f.x - TABLE.x) < TABLE.len / 2 && Math.abs(f.z - TABLE.z) < TABLE.w / 2 && f.y > 0.75 && f.y < 1.01;
      far = Math.max(far, dist(f, PARK_MAP.me) + (on ? 0 : 10));
    }
  }
  say('folder.place', far, n, 'me here and away, three old ones and two new ones');
});

piece('folder.old', ({ m, World, say }) => {
  let [bad, n] = [0, 0];
  for (const how of ['at opening', 'a moment later', 'long ago']) {
    const w = new World(how === 'at opening' ? [m.agent('x'), ...m.many(3, m.delivered(m.start - 60_000))] : [m.agent('x')]);
    w.run(how === 'at opening' ? 0.05 : 6);
    // history that is read later, and a replay: times from before the window was open
    if (how === 'a moment later') w.set([m.agent('x'), ...m.many(3, m.delivered(m.start - 5000))]);
    if (how === 'long ago') w.set([m.agent('x'), ...m.many(3, m.delivered(m.start - 86_400_000))]);
    w.step(1 / 30);
    const k = pile(w);
    if (k !== 3) bad += Math.abs(3 - k);
    let carried = 0;
    w.run(20, () => {
      for (const a of w.all) if (a.play?.kind === 'deliver') carried++;
    });
    if (carried) bad++;
    n += pile(w);
  }
  say('folder.old', bad, n, 'there at opening, known late, a day old');
});

piece('folder.count folder.open', ({ m, World, say }) => {
  let [diff, wrong, n, most] = [0, 0, 0, 0];
  for (const me of [true, false]) for (let k = 0; k <= 9; k++) {
    const w = new World([m.agent('x'), ...Array.from({ length: k }, (_, i) => m.agent(`d${i}`, m.delivered(m.start - 60_000 + i * 1000)))], { me });
    w.run(1);
    const now = () => {
      const seen = pile(w);
      diff += Math.abs(seen - Math.min(6, w.agents.length - 1));
      most = Math.max(most, seen);
      n++;
      const top = w.agents.filter((/** @type {any} */ a) => a.delivery).sort((/** @type {any} */ a, /** @type {any} */ b) => b.delivery.at - a.delivery.at)[0]?.id ?? null;
      if (w.sim.topFolder !== top || w.touches().some((/** @type {any} */ t) => t.kind === 'folders') !== (top !== null)) wrong++;
    };
    now();
    // looked at, one after the other, the newest and the oldest in turn
    while (w.agents.length > 1) {
      const del = w.agents.filter((/** @type {any} */ a) => a.delivery);
      const id = (w.agents.length % 2 ? del[0] : del[del.length - 1]).id;
      w.set(w.agents.filter((/** @type {any} */ a) => a.id !== id));
      w.run(4);
      now();
    }
  }
  say('folder.count', diff, most, `${n} states, 0 to 9 unread`);
  say('folder.open', wrong, most, 'the newest is the one a click opens, and nothing can be clicked when there is none');
});

piece('folder.less folder.pop', ({ m, World, say }) => {
  let [t, n, pop] = [0, 0, 0];
  for (const which of [0, 1, 2]) {
    const w = new World([m.agent('x'), ...Array.from({ length: 3 }, (_, i) => m.agent(`d${i}`, m.delivered(m.start - 60_000 + i * 1000)))]);
    w.run(1);
    const had = pile(w);
    // looked at: no longer a delivery
    w.change(`d${which}`, { ...m.idle, statusSince: w.now });
    /** @type {Map<string, any>} */
    let was = new Map(w.props('folder').map((/** @type {any} */ p) => [`${p.x} ${p.z}`, p]));
    let took = 6;
    w.run(6, () => {
      const f = new Map(w.props('folder').map((/** @type {any} */ p) => [`${p.x} ${p.z}`, p]));
      for (const [k, p] of was) {
        const q = f.get(k);
        // gone out of the list: whatever was left of it goes in this one picture
        pop = Math.max(pop, Math.abs((q ? q.fade : 1) - p.fade) * 100, q ? (Math.abs(q.y - p.y) / 0.06) * 100 : 0);
      }
      was = f;
      if (took === 6 && f.size && pile(w) === had - 1) took = 0;
      return false;
    }, 144);
    const v = new World([m.agent('x'), ...Array.from({ length: 3 }, (_, i) => m.agent(`d${i}`, m.delivered(m.start - 60_000 + i * 1000)))]);
    v.run(1);
    v.change(`d${which}`, { ...m.idle, statusSince: v.now });
    t = Math.max(t, v.until(() => pile(v) === had - 1, 6, 60));
    if (had === 3) n++;
  }
  say('folder.less', t, n);
  say('folder.pop', pop, n);
});

// ---- C6, E17, E21: the photo

const TO_VIEWER = Math.PI / 4;
/** @param {any} m @param {any} World @param {any} [o] */
const group = (m, World, o = {}) => {
  const w = new World(m.many(o.work ?? 15), { rest: Array.from({ length: o.rest ?? 0 }, (_, i) => `p${i}`), seed: o.seed ?? 1 });
  w.run(9);
  return w;
};
/** who stands together under the tree @param {any} w */
const inside = (w) => w.all.filter((/** @type {any} */ a) => a.play?.kind === 'photo' && a.spot === a.play.spot);

piece('photo.time photo.missing photo.still photo.back', ({ m, World, say }) => {
  let [t, missing, n, paint, stood, astray] = [0, 0, 0, 0, 0, 0];
  const notes = [];
  for (const [work, rest] of [[15, 0], [6, 9]]) {
    const w = group(m, World, { work, rest });
    const home = new Map(w.all.map((/** @type {any} */ a) => [a.id, a.goal?.id]));
    w.sim.gather(true);
    const s = w.until(() => w.sim.gathered, 25, 60);
    notes.push(`${work} at work and ${rest} free: ${s.toFixed(1)} s`);
    t = Math.max(t, s);
    missing += 16 - inside(w).length;
    n += inside(w).length;
    // everybody is in it: nobody works on in the background
    w.run(1);
    w.run(5, () => {
      stood++;
      if (w.sim.moving || w.sim.life(w.now) !== 'none') paint++;
    });
    w.sim.gather(false);
    w.run(20);
    for (const a of w.all) if (!a.spot || a.spot !== a.goal || a.play?.kind === 'photo' || a.goal.id !== home.get(a.id)) astray++;
  }
  say('photo.time', t, n, notes.join(', '));
  say('photo.missing', missing, n);
  say('photo.still', paint, stood);
  say('photo.back', astray, n, 'everybody in the very place they had, at work and free');
});

piece('photo.most photo.first photo.helpers', ({ m, World, say }) => {
  const w = new World([...m.many(12), ...['h0', 'h1', 'h2'].map((id) => m.agent(id, { kind: 'subagent', parentId: 'a00' }))], { rest: Array.from({ length: 10 }, (_, i) => `p${i}`) });
  w.run(12);
  w.sim.gather(true);
  w.run(12);
  const who = w.all.filter((/** @type {any} */ a) => a.play?.kind === 'photo');
  say('photo.most', who.length, w.all.length, `${w.all.length} people in the park`);
  const main = who.filter((/** @type {any} */ a) => a.kind === 'agent' && !a.helper).length;
  say('photo.first', 12 - main, who.length, 'sessions left out although somebody without one is in it');
  say('photo.helpers', who.filter((/** @type {any} */ a) => a.helper).length, w.all.filter((/** @type {any} */ a) => a.helper).length);
});

piece('photo.faces', ({ park, m, World, say }) => {
  /**
   * Its own reading, not the simulation’s: heads and bodies in the sizes and leanings of the model
   * (art/person.ts: a skull of 0.272 x 0.262 x 0.258, a body 0.186 x 0.146), the trunk of art/scenery.ts,
   * one ray from each of 300 points of the face, as the viewer sees it, to the eye.
   * @param {any} w @param {number} yaw toward the viewer @param {number} pitch
   */
  let worstShare = 0;
  const hidden = (w, yaw, pitch) => {
    const e = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)];
    const all = w.all.filter((/** @type {any} */ a) => !a.outside).map((/** @type {any} */ a) => {
      const b = new Float32Array(16 * 32);
      park.setBones(b, a.pose);
      const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
      const at = (/** @type {number} */ bone, /** @type {number[]} */ q) => {
        const o = bone * 16;
        const p = [0, 1, 2].map((i) => (b[o + i] * q[0] + b[o + 4 + i] * q[1] + b[o + 8 + i] * q[2] + b[o + 12 + i]) * a.scale);
        return [a.x + p[0] * c + p[2] * s, a.y + p[1], a.z - p[0] * s + p[2] * c];
      };
      // the skull of the model (art/person.ts), and a body from the hips to the shoulders
      const head = at(2, [0, 0.255, 0]);
      /** the way of a line of sight in the axes of a bone, for its ellipsoid @param {number} bone */
      const axes = (bone) => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((q) => {
        const [p0, p1] = [at(bone, [0, 0, 0]), at(bone, q)];
        return [0, 1, 2].map((i) => (p1[i] - p0[i]) / a.scale);
      });
      return { a, head, skull: axes(2), chest: axes(1), low: at(1, [0, 0, 0]), high: at(1, [0, 0.33, 0]), k: a.scale };
    });
    let [n, k] = [0, 0];
    const dot3 = (/** @type {number[]} */ p, /** @type {number[]} */ q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    /** does the line from `p` to the eye go through the ellipsoid at `c`? */
    const through = (/** @type {number[]} */ p, /** @type {number[]} */ c, /** @type {number[][]} */ ax, /** @type {number[]} */ half) => {
      const d = [0, 1, 2].map((i) => c[i] - p[i]);
      const [D, E] = [ax.map((v, i) => dot3(v, d) / half[i]), ax.map((v, i) => dot3(v, e) / half[i])];
      const t = dot3(D, E) / dot3(E, E);
      return t > 0 && dot3(D, D) - t * t * dot3(E, E) < 1;
    };
    for (const g of all) {
      if (g.a.play?.kind !== 'photo') continue;
      n++;
      let [gone, dots] = [0, 0];
      const near = all.filter((/** @type {any} */ o) => o !== g && Math.abs(dot3(r, [0, 1, 2].map((i) => o.head[i] - g.head[i]))) < 0.75);
      for (let i = 0; i < 300; i++) {
        const q = 0.262 * g.k * Math.sqrt((i + 0.5) / 300);
        const [sx, sy] = [q * Math.cos(i * 2.39996), q * Math.sin(i * 2.39996)];
        const p = g.head.map((v, j) => v + r[j] * sx + u[j] * sy);
        dots++;
        const covered = near.some((/** @type {any} */ o) => {
          if (through(p, o.head, o.skull, [0.272 * o.k, 0.262 * o.k, 0.258 * o.k])) return true;
          for (let h = 0; h <= 5; h++) if (through(p, o.low.map((/** @type {number} */ v, /** @type {number} */ j) => v + (o.high[j] - v) * (h / 5)), o.chest, [0.186 * o.k, 0.15 * o.k, 0.146 * o.k])) return true;
          return false;
        });
        // the trunk is a post, 0.32 m round on average where a face can be behind it, 2.6 m high
        const [dx, dz] = [park.TREE.x - p[0], park.TREE.z - p[2]];
        const flat = Math.hypot(e[0], e[2]);
        const t = (dx * e[0] + dz * e[2]) / flat;
        const trunk = t > 0 && Math.abs(dx * e[2] - dz * e[0]) / flat < 0.32 && p[1] + (t / flat) * e[1] < 2.6;
        if (covered || trunk) gone++;
      }
      worstShare = Math.max(worstShare, gone / dots);
      if (gone > dots / 2) k++;
    }
    return [k, n];
  };
  let [worst, n, top] = [0, 0, 0];
  const notes = [];
  // alone in the park, and in a park where nine more sit and stand around the tree
  for (const work of [15, 24]) for (const [pitch, yaws] of /** @type {[number, number[]][]} */ (work === 15 ? [[20, [0, 60, 90, 180, 270]], [22, [0, 60, 90, 180, 270]], [34, [0, 60, 90, 180, 270]]] : [[20, Array.from({ length: 18 }, (_, i) => i * 20)]])) {
    const w = group(m, World, { work });
    w.sim.gather(true, TO_VIEWER);
    w.until(() => w.sim.gathered, 25);
    for (const yaw of yaws) {
    const to = TO_VIEWER + yaw / DEG;
    // what the engine is to do when the camera has come to rest (stage.ts)
    if (w.sim.hiddenFaces(to, pitch / DEG) > 0) w.sim.gather(true, to);
    else w.sim.lookTo(to);
    w.run(0.3);
    w.until(() => w.sim.gathered, 25);
    const [k, all] = hidden(w, to, pitch / DEG);
    n += all;
    worst = Math.max(worst, k);
    top = Math.max(top, worstShare);
    if (k) notes.push(`${work} at work, yaw ${yaw} at ${pitch} degrees: ${k}, ${(worstShare * 100).toFixed(0)}% hidden, the simulation itself says ${w.sim.hiddenFaces(to, pitch / DEG)}`);
    worstShare = 0;
    }
  }
  say('photo.faces', worst, n, `${notes.join('; ') || '33 views of 16 people'}; the face hidden most: ${(top * 100).toFixed(0)}%`);
});

piece('photo.look', ({ m, World, say }) => {
  let [worst, n] = [0, 0];
  for (const by of [90, -90, 25]) {
    const w = group(m, World);
    w.sim.gather(true, TO_VIEWER);
    w.until(() => w.sim.gathered, 25);
    const to = TO_VIEWER + by / DEG;
    if (w.sim.hiddenFaces(to, 0.45) > 0) w.sim.gather(true, to);
    else w.sim.lookTo(to);
    w.run(8);
    for (const a of inside(w)) worst = Math.max(worst, Math.abs(turn(face(a), to)) * DEG), n++;
  }
  say('photo.look', worst, n);
});

piece('photo.held', ({ m, World, say }) => {
  const w = group(m, World);
  w.sim.lift('a05');
  w.sim.carry(-3.9, 6.2);
  w.run(0.7);
  const high = w.a('a05').y > 0.3;
  w.sim.gather(true);
  w.run(1.5);
  let bad = w.a('a05').y > 0 ? 1 : 0;
  w.until(() => w.sim.gathered, 25);
  if (!inside(w).includes(w.a('a05'))) bad++;
  say('photo.held', bad, high ? 1 : 0, 'down before the group stands, and in it');
});

// ---- E11: reduced motion; E23: the widget; D9: rest

piece('less.show less.late less.hand', ({ m, World, say }) => {
  const w = new World([...m.many(5), m.agent('d', {})], { rest: ['p1', 'p2', 'p3', 'p4'] });
  w.less = true;
  w.run(6);
  let [shows, late, done] = [0, 0, 0];
  const notes = new Set();
  const swim = w.props('duck').length;
  /** @param {string} name @param {() => void} act @param {() => boolean} result */
  const play = (name, act, result) => {
    act();
    let k = 0;
    do {
      w.step(1 / 30);
      k++;
    } while (!result() && k < 900);
    if (k > 1) notes.add(`${name}: ${k} steps`);
    if (k < 900) done++;
    late = Math.max(late, k);
    w.run(1.5, () => {
      const p = w.props();
      const bad = p.filter((/** @type {any} */ q) => ['plane', 'leaf', 'bird', 'ripple', 'duckWalk'].includes(q.kind)).length + w.all.filter((/** @type {any} */ a) => a.waveTill > w.sim.t || a.way.length || a.play?.kind === 'stroll' || a.play?.kind === 'lap').length;
      if (bad) shows += bad, notes.add(`${name} is played`);
    });
  };
  play('I walk', () => w.sim.walkMe(0.3, 4.1), () => stands(w) && dist(w.me, { x: 0.3, z: 4.1 }) < 0.1);
  play('a request', () => w.change('a01', m.waiting), () => dist(w.a('a01'), w.me) < 1.9 && w.a('a01').spot !== null);
  play('a delivery', () => w.change('d', m.delivered(w.now)), () => pile(w) === 1);
  play('a task', () => w.sim.play('handover', 'a02'), () => w.sim.poseNow(w.a('a02'))[0] === 'type');
  play('a tree', () => w.sim.touch('tree', 0, 0, 0), () => true);
  play('the pond', () => w.sim.touch('pond', 0, -6, 2), () => true);
  play('the duck', () => { for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0); }, () => w.props('duck').length === swim);
  play('past somebody free', () => w.sim.walkMe(w.all.find((/** @type {any} */ a) => a.free).x + 0.5, w.all.find((/** @type {any} */ a) => a.free).z + 0.5), () => stands(w));
  play('an error', () => w.change('a03', m.failed), () => w.sim.poseNow(w.a('a03'))[0] === 'error');
  play('the photo', () => w.sim.gather(true), () => w.sim.gathered);
  play('after the photo', () => w.sim.gather(false), () => w.all.every((/** @type {any} */ a) => a.spot && a.spot === a.goal));
  say('less.show', shows, done, [...notes].filter((q) => q.includes('played')).join(', '));
  say('less.late', late, done, [...notes].filter((q) => q.includes('steps')).join(', ') || 'eleven plays, the result in the next step');
  // the hand: still exact, and down at once
  const v = new World([m.agent('a')]);
  v.less = true;
  v.run(5);
  const a = v.a('a');
  v.sim.lift('a');
  let [off, up] = [0, 0];
  for (let i = 0; i < 30; i++) {
    v.sim.carry(i * 0.05, 4);
    v.step(1 / 60);
    off = Math.max(off, Math.abs(a.x - i * 0.05) * PX);
    up = Math.max(up, a.y);
  }
  v.sim.drop();
  let k = 0;
  do {
    v.step(1 / 60);
    k++;
  } while ((a.y > 0 || a.air) && k < 120);
  say('less.hand', off > 3 ? 100 + off : k, up > 0.4 ? 1 : 0, `${off.toFixed(1)} px from the hand; steps until the feet are down`);
});

piece('widget.only', ({ park, m, World, say }) => {
  const w = new World([m.agent('a', { todos: m.todos(2, 5) }), m.agent('b', m.failed), m.agent('c', m.waiting)], { map: park.WIDGET_MAP });
  w.run(2);
  let [other, smoke] = [0, 0];
  let answers = 0;
  const act = () => {
    if (w.sim.touch('tree', 0, 0, 0)) answers++;
    if (w.sim.touch('pond', 0, 0, 0)) answers++;
    if (w.sim.touch('basket', 0, 0, 0)) answers++;
    if (w.sim.play('handover', 'a')) answers++;
    if (w.sim.lift('a')) answers++;
    if (w.sim.walkMe(0, 1)) answers++;
    w.sim.gather(true);
    w.change('a', m.delivered(w.now));
  };
  act();
  w.run(20, () => {
    for (const p of w.props()) p.kind === 'smoke' ? smoke++ : other++;
    answers += w.touches().length;
    for (const a of w.all) if (a.play) answers++;
  });
  say('widget.only', other + answers, smoke, 'things besides smoke, and answers to the pointer, on the map of the widget');
});

piece('play.still', ({ m, World, say }) => {
  /** @type {[string, (w: any) => void, number][]} */
  const plays = [
    ['tree', (w) => w.sim.touch('tree', 0, 0, 0), 7], ['pond', (w) => w.sim.touch('pond', 0, -6, 2), 25], ['basket', (w) => w.sim.touch('basket', 0, 0, 0), 20],
    ['duck', (w) => { for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0); }, 110], ['I look', (w) => w.sim.lookMe(8, 4), 4], ['I walk and go home', (w) => w.sim.walkMe(0.3, 4.1), 85],
    ['dropped', (w) => { w.sim.lift('d'); w.sim.carry(0, 4); w.run(1); w.sim.drop(); }, 20], ['delivered', (w) => w.change('d', m.delivered(w.now)), 25],
    ['photo and back', (w) => { w.sim.gather(true); w.run(10); w.sim.gather(false); }, 20]
  ];
  let [worst, n] = [0, 0];
  const notes = [];
  for (const [name, act, sec] of plays) {
    // nobody at work, and who is free has nothing of their own to do (V012: on the island there would always be something): only what was played can still move
    const w = new World([m.agent('d', m.delivered(m.start - 60_000)), m.agent('s', { status: 'resting', activity: 'none', statusSince: m.start - 600_000 })]);
    w.sim.leisure?.(false);
    w.set(w.agents);
    w.run(8);
    act(w);
    w.step(1 / 30);
    if (w.sim.moving) n++;
    w.run(sec);
    let k = 0;
    w.run(5, () => {
      if (w.sim.moving || w.sim.life(w.now) !== 'none') k++;
    });
    if (k) notes.push(`${name}: ${k}`);
    worst = Math.max(worst, k);
  }
  say('play.still', worst, n, notes.join(', ') || `${plays.length} plays`);
});
