// @ts-nocheck: the functions are text for other places and reach into fields that no type gives away
/**
 * How every row is proven able to fail. `what` says how the product is spoilt. With code it is spoilt
 * from outside: `on(sim)` once, `before` and `after` in every step (`m` is an empty object that stays
 * the same). They use nothing from this file, so that their text can be run in the page on
 * `__aoEngine.sim` as well: `spoilSource(name)`. They reach the public methods of the simulation and,
 * where nothing public does, its own fields (`sim.plays`): read off the behaviour branch, to be looked
 * at again when these files change. Without code the spoiling belongs to the engine, the page or the
 * window, and is written together with the scene there.
 *
 * `rows` is filled in from LIMITS: the rows that name it. All of them have to miss with a number while
 * the witness is there.
 *
 * @typedef {(sim: any, dt: number, now: number, calm: boolean, m: any) => void} Each
 * @type {Record<string, { what: string, on?: (sim: any) => void, before?: Each, after?: Each, rows: string[], scene: string }>}
 */
export const SPOILT = {
  // me
  dawdle: { what: 'I look there a tenth of a second late', on: (sim) => { const go = sim.lookMe.bind(sim); sim.late = null; sim.lookMe = (x, z) => ((sim.late = [x, z, sim.t + 0.1]), true); sim.lateLook = go; }, before: (sim) => { if (sim.late && sim.t >= sim.late[2]) sim.lateLook(sim.late[0], sim.late[1]), (sim.late = null); } },
  averted: { what: 'I turn away from the point instead of to it', on: (sim) => { const p = sim.plays; const go = p.gaze.bind(p); p.gaze = (a) => { const q = go(a); return q === null ? null : q > 0 ? q - Math.PI : q + Math.PI; }; } },
  glance: { what: 'I turn only a twentieth of the way to the point', on: (sim) => { const p = sim.plays; const go = p.gaze.bind(p); p.gaze = (a) => { const q = go(a); return q === null ? null : q * 0.05; }; } },
  beside: { what: 'I go half a metre beside the point', on: (sim) => { const go = sim.walkMe.bind(sim); sim.walkMe = (x, z) => go(x + 0.5, z); } },
  ringed: { what: 'a ring on the ground where I clicked', on: (sim) => { const [look, get] = [sim.lookMe.bind(sim), sim.props.bind(sim)]; let p = null; sim.lookMe = (x, z) => ((p = { x, z, till: sim.t + 1 }), look(x, z)); sim.props = (out) => { get(out); if (p && sim.t < p.till) out.push({ kind: 'ripple', x: p.x, y: 0.02, z: p.z, yaw: 0, pitch: 0, roll: 0, scale: 0.4, fade: 0, tint: 0 }); }; } },
  straight: { what: 'ways go straight through everything, to the very point', on: (sim) => { sim.paths.find = (_a, b) => [b]; sim.paths.nearestOpen = (x, z) => [x, z]; } },
  twoclicks: { what: 'the late second press takes nothing back', on: (sim) => { sim.recallMe = () => false; } },
  chased: { what: 'those who wait come after me while I walk', after: (sim, dt) => { if (sim.plays.meAt === 'walk') for (const a of sim.actors.values()) if (a.level === 'waiting') a.x += 0.5 * dt; } },
  alone: { what: 'no places around me: those who wait go to their seats', on: (sim) => { sim.plays.around = () => []; } },
  stays: { what: 'I never go home', before: (sim, _dt, now) => { sim.plays.stoodAt = now; } },
  impatient: { what: 'the 60 s count from the first time I stopped, another walk does not begin them again', after: (sim, _dt, _now, _calm, m) => { const p = sim.plays; if (p.meAt === 'seat') m.at = undefined; else if (p.meAt === 'stand') (m.at ??= p.stoodAt), (p.stoodAt = m.at); } },
  hasty: { what: 'I set out on the press' },
  onlyme: { what: 'the late second press calls me back and leaves the camera where it is' },
  greedy: { what: 'every click on the ground walks, also with somebody selected and on a gliding island' },
  chatty: { what: 'the main window always sends select(null), the widget never' },

  // walking
  robot: { what: 'full speed at once', before: (sim) => { for (const a of sim.actors.values()) if (a.way.length) a.v = sim.plays.speed(a); } },
  ship: { what: 'a second to get going', before: (sim, _dt, _now, _calm, m) => { m.v = new Map([...sim.actors.values()].map((a) => [a, a.v])); }, after: (sim, dt, _now, _calm, m) => { for (const a of sim.actors.values()) if (a.way.length) a.v = Math.min(a.v, (m.v.get(a) ?? 0) + sim.plays.speed(a) * dt); } },
  perframe: { what: 'speed loses three in a hundred in every step, however long the step is', after: (sim) => { for (const a of sim.actors.values()) a.v *= 0.97; } },
  marble: { what: 'people slide without moving their legs', after: (sim, _dt, _now, _calm, m) => { for (const a of sim.actors.values()) if (!a.way.length) m[a.id] = [...a.pose.slice(14, 20)]; else if (m[a.id]) m[a.id].forEach((v, i) => (a.pose[14 + i] = v)); } },
  snap: { what: 'poses change at once', after: (sim) => { for (const a of sim.actors.values()) if (a.spot && !a.way.length && !a.air) sim.still(a, sim.t); } },
  spin: { what: 'bodies face the new way at once', after: (sim) => { for (const a of sim.actors.values()) if (a.way.length) (a.yaw = Math.atan2(a.way[0][0] - a.x, a.way[0][1] - a.z)), (a.w = 0); } },
  ghosts: { what: 'ways do not look at who sits there', on: (sim) => { sim.sitting = () => []; } },
  rush: { what: 'everybody comes through the gate at once', before: (sim) => { sim.gateAt = -1; } },
  sluice: { what: 'a second longer from one to the next at the gate', before: (sim, _dt, _now, _calm, m) => { if (sim.gateAt > sim.t && sim.gateAt !== m.at) m.at = sim.gateAt += 1; } },
  lingers: { what: 'a second longer under the arch than it takes to look around', after: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'arrive' && a.play.span && !a.play.longer) (a.play.longer = true), (a.play.span += 1); } },
  nameless: { what: 'a helper nobody knows waits four seconds outside', before: (sim, dt) => { for (const a of sim.actors.values()) if (a.outside && a.snap.kind === 'subagent' && !a.snap.staffId && (a.kept4 = (a.kept4 ?? 0) + dt) < 4 && [...sim.actors.values()].some((o) => o.helper && !o.outside)) a.from = sim.t; } },
  doubles: { what: 'nobody notices that two of them are the same person', on: (sim) => { sim.identify = () => undefined; } },
  haunted: { what: 'who is still outside the gate is drawn and can be clicked (`a.outside` is not asked)' },
  lurch: { what: 'the first step after a rest takes 0.1 s' },
  thrifty: { what: 'people who walk are drawn 30 times a second, also while the hand turns the small island' },
  lavish: { what: 'the widget draws at the rate of the screen whenever somebody moves' },

  // greetings
  shy: { what: 'nobody waves', before: (sim, _dt, now) => { for (const a of sim.actors.values()) a.waved = now + 1000 - 1; }, after: (sim) => { for (const a of sim.actors.values()) a.waved = 0; } },
  sleepwave: { what: 'who is asleep waves as well', after: (sim, _dt, now) => { const me = [...sim.actors.values()].find((a) => a.kind === 'me'); if (!me || !(me.v > 0)) return; for (const a of sim.actors.values()) if (a !== me && sim.poseNow(a)[0] === 'nap' && Math.hypot(a.x - me.x, a.z - me.z) < 1.3 && now - a.waved > 60000) { a.waved = now; a.waveTill = sim.t + 1.5; } } },
  light: { what: 'who is asleep wakes up when I come by', on: (sim) => { const pose = sim.poseNow.bind(sim); sim.poseNow = (a, ...q) => { const p = pose(a, ...q); const me = [...sim.actors.values()].find((o) => o.kind === 'me'); return p[0] === 'nap' && me && me.v > 0 && Math.hypot(a.x - me.x, a.z - me.z) < 1.25 ? ['rest', ...p.slice(1)] : p; }; } },
  eager: { what: 'everybody waves from 3 m, every 5 s, whatever they do, and looks straight ahead', on: (sim) => { sim.plays.toMe = () => 0; }, before: (sim, _dt, now) => { const me = sim.actors.get('@me'); if (!me || !(me.v > 0)) return; for (const a of sim.actors.values()) if (a !== me && Math.hypot(a.x - me.x, a.z - me.z) < 3 && now - a.waved > 5000) (a.waved = now), (a.waveTill = sim.t + 1.5); } },
  limp: { what: 'the head turns, the hand stays down', after: (sim) => { for (const a of sim.actors.values()) if (a.waveTill > sim.t) a.pose[9] = a.pose[12] = a.pose[0] + 0.1; } },

  // the hand
  sluggish: { what: 'the person comes along only after a tenth of a second', on: (sim) => { const [up, go] = [sim.lift.bind(sim), sim.carry.bind(sim)]; let from = 0; sim.lift = (id) => ((from = sim.t), up(id)); sim.carry = (x, z) => { if (sim.t - from > 0.1) go(x, z); }; } },
  rubber: { what: 'the person trails behind the hand', on: (sim) => { const go = sim.carry.bind(sim); let [x, z, at] = [NaN, NaN, 0]; sim.carry = (tx, tz) => { const f = Number.isNaN(x) || sim.t - at > 0.5 ? 1 : Math.min(1, (sim.t - at) * 8); x = f === 1 ? tx : x + (tx - x) * f; z = f === 1 ? tz : z + (tz - z) * f; at = sim.t; go(x, z); }; } },
  leash: { what: 'whoever is in the hand stops short of the edge of the island', on: (sim) => { const go = sim.carry.bind(sim); sim.carry = (x, z) => { const m = sim.map, q = 2 / m.e, out = ((Math.abs(x) / m.A) ** q + (Math.abs(z) / m.B) ** q) ** (1 / q), k = out > 0.96 ? 0.96 / out : 1; go(x * k, z * k); }; } },
  dragged: { what: 'dragged over the ground, not lifted, legs still', after: (sim) => { for (const a of sim.actors.values()) if (a.y > 0) (a.y = 0), (a.pose[16] = a.pose[19] = 0); } },
  dropped: { what: 'on the ground in the very step of letting go', on: (sim) => { const p = sim.plays; const go = p.drop.bind(p); p.drop = () => { const a = p.held?.a; go(); if (a?.air) (a.air.y.at = a.air.y.v = 0), (a.y = 0); }; } },
  springy: { what: 'a height that swings, by the step and not by the time', after: (sim, _dt, _now, _calm, m) => { for (const a of sim.actors.values()) if (a.air) (m.n = (m.n ?? 0) + 1), (a.air.y.at += Math.sin(m.n * 0.7) * 0.03), (a.y = a.air.y.at); } },
  dead: { what: 'let go, they stop at once', on: (sim) => { const p = sim.plays; const go = p.drop.bind(p); p.drop = () => { const f = p.held?.a.air; if (f) f.x.v = f.z.v = 0; go(); }; } },
  clockwork: { what: 'every fall takes 0.4 s, in a straight line', on: (sim) => { const p = sim.plays; const go = p.drop.bind(p); p.drop = () => { const f = p.held?.a.air; go(); if (!f) return; const [x, y, z] = [f.x.at, f.y.at, f.z.at]; let s = 0; f.step = (dt) => { s += dt; const u = Math.min(1, s / 0.4); f.x.at = x + (f.to[0] - x) * u; f.y.at = y * (1 - u); f.z.at = z + (f.to[1] - z) * u; if (u < 1) return false; f.land(); return true; }; }; } },
  thrown: { what: 'lands a metre further on, wherever that is', on: (sim) => { const p = sim.plays; const go = p.drop.bind(p); p.drop = () => { const f = p.held?.a.air; go(); if (f) f.to = [f.to[0] - 0.9, f.to[1] - 0.5]; }; } },
  forgets: { what: 'pats the clothes for ever and goes nowhere', before: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'dust') a.play.at = sim.t; } },
  sticky: { what: 'the hand is empty, and nobody tells the one who was in it', on: (sim) => { const p = sim.plays; p.drop = () => { p.held = null; }; } },
  both: { what: 'the island turns along with the person' },
  grabby: { what: 'a drag from a bubble, a head at the edge or me lifts somebody' },
  jumpy: { what: 'lifted on the press' },
  chase: { what: 'the camera follows the person in the hand and says so' },
  aside: { what: 'whoever the camera goes along with hangs 0.9 m beside the hand' },
  slam: { what: 'the camera stops from one picture to the next when the followed person is lifted' },
  dropout: { what: 'the camera has forgotten the person once they are put down' },
  noisy: { what: 'a store update for every move of the hand' },
  treacle: { what: 'props built anew in every frame, each with a buffer of its own, for forty times as many as there are' },

  // habits
  moody: { what: 'the habit goes by the session', after: (sim) => { for (const a of sim.actors.values()) a.habit = ['ducks', 'nap', 'mug', 'stroll', 'book'][[...a.id].reduce((s, c) => s + c.charCodeAt(0), 0) % 5]; } },
  lazy: { what: 'everybody counts as free', before: (sim) => { for (const a of sim.actors.values()) a.free = a.kind !== 'me'; }, after: (sim) => { for (const a of sim.actors.values()) a.free = a.kind !== 'me'; } },
  sheep: { what: 'everybody strolls, all the time', before: (sim) => { for (const a of sim.actors.values()) { if (a.kind !== 'resident') continue; a.habit = 'stroll'; if (!a.free || a.play || !a.spot || a.spot !== a.goal) continue; a.play = { kind: 'stroll', spot: null, at: sim.t, part: 0, until: 0, pts: [[-0.5, 0.05], [3.6, 0.6]], k: 0, pose: null }; sim.plays.nextPoint(a, a.play); } } },
  snore: { what: 'a nap is written as "resting", with zZ' },

  // things
  numb: { what: 'things answer two seconds late', on: (sim) => { const go = sim.touch.bind(sim); sim.todo = []; sim.doTouch = go; sim.touch = (...q) => (sim.todo.push([null, q]), true); }, before: (sim, _dt, now) => { for (const q of sim.todo) q[0] ??= now + 2000; while (sim.todo.length && sim.todo[0][0] <= now) sim.doTouch(...sim.todo.shift()[1]); } },
  bigballs: { what: 'what can be touched is twice as large', on: (sim) => { const get = sim.touches.bind(sim); sim.touches = (out) => { const n = out.length; get(out); for (let i = n; i < out.length; i++) out[i] = { ...out[i], r: out[i].r * 2 }; }; } },
  dblhome: { what: 'a double click on anything but a person goes home' },
  lastpress: { what: 'a double click goes by where its second press lands' },
  onpress: { what: 'things answer on the press, and swallow the drag' },
  unmarked: { what: 'the arrow stays an arrow, and a tooltip says what can be clicked' },
  roundpond: { what: 'the pond is the ball around it (`touches`), not its water' },
  flood: { what: 'the pond is asked first' },
  feast: { what: 'the two furthest come, from their work, and stay', on: (sim) => { const go = sim.touch.bind(sim); sim.touch = (k, i, x, z) => { const r = go(k, i, x, z); if (k !== 'basket') return r; const at = sim.map.teams[i][0]; const who = [...sim.actors.values()].filter((a) => a.kind !== 'me' && (a.spot || a.play)); for (const a of who) if (a.play?.kind === 'picnic') (a.play = null), sim.head(a); who.sort((a, b) => Math.hypot(b.x - at.x, b.z - at.z) - Math.hypot(a.x - at.x, a.z - at.z)); who.slice(0, 2).forEach((a, n) => { a.play = { kind: 'picnic', spot: sim.map.teams[i][n * 2], at: sim.t, part: 0, until: 0, pts: [], k: i, pose: null }; sim.head(a); }); return r; }; }, before: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'picnic') a.play.until = Infinity; } },
  snack: { what: 'the guests get up as soon as they sit', before: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'picnic') a.play.until = 0; } },
  deaf: { what: 'clicks on the duck do nothing', on: (sim) => { const go = sim.touch.bind(sim); sim.touch = (k, i, x, z) => k !== 'duck' && go(k, i, x, z); } },
  tame: { what: 'the duck comes at the first click', on: (sim) => { const go = sim.touch.bind(sim); sim.touch = (k, i, x, z) => { if (k === 'duck') go(k, i, x, z), go(k, i, x, z); return go(k, i, x, z); }; } },
  lost: { what: 'the duck walks half a round, alone, and stays on land', on: (sim) => { const d = sim.plays.ducks; const [step, alone, set] = [d.step.bind(d), d.alone.bind(d), d.set.bind(d)]; d.step = (dt, t, calm) => step(dt, t, calm, null); d.alone = (q, t) => { alone(q, t); q.way = q.way.slice(0, 6); }; d.set = (q, mode, t) => { if (mode !== 'in') set(q, mode, t); }; } },
  halflap: { what: 'the round with me ends after a third of the way around', on: (sim) => { const p = sim.plays; const go = p.lapFrom.bind(p); p.lapFrom = (a, people) => { const way = go(a, people); return way && way.slice(0, way.length - Math.floor((p.lapLegs.length * 2) / 3)); }; } },
  autumn: { what: 'a click on a tree counts as five, and leaves fall for ever', on: (sim) => { const n = sim.plays.nature; const [tree, step] = [n.tree.bind(n), n.step.bind(n)]; n.tree = (i, t) => { for (let k = 0; k < 4; k++) tree(i, t); return tree(i, t); }; n.step = (t) => { for (const l of n.leaves) if (t - l.born > 3.5) l.born = t - 1; step(t); }; } },
  flock: { what: 'four birds every time', on: (sim) => { const n = sim.plays.nature; const tree = n.tree.bind(n); n.tree = (i, t) => { const r = tree(i, t); while (n.birds.length && n.birds.length < 4) n.birds.push({ ...n.birds[0] }); return r; }; } },
  startled: { what: 'birds at every click', on: (sim) => { const n = sim.plays.nature; const tree = n.tree.bind(n); n.tree = (i, t) => (n.flown.clear(), tree(i, t)); } },
  drain: { what: 'rings in the middle of the pond, and the ducks do not care', on: (sim) => { const [n, d] = [sim.plays.nature, sim.plays.ducks]; const wave = n.wave.bind(n); n.wave = (_x, _z, t, rings, size) => wave(-6.3, 2, t, rings, size); d.call = () => undefined; } },
  storm: { what: 'five rings for one click', on: (sim) => { const n = sim.plays.nature; const wave = n.wave.bind(n); n.wave = (x, z, t) => wave(x, z, t, 5, 1.6); } },

  // planes
  stray: { what: 'planes start at the big tree, take 5 s in jerks and end a metre beside him; he types on', on: (sim) => { const p = sim.plays; const [send, where] = [p.handover.bind(p), p.locate.bind(p)]; p.handover = (id) => { const r = send(id); const q = p.planes[p.planes.length - 1]; if (r && q) (q.x = -3.7), (q.z = -3.9), (q.dur = 5); return r; }; p.locate = (q) => { const u = where(q); p.fly.x += u + (Math.floor(sim.t * 10) % 2) * 0.1; return u; }; }, after: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'catch') a.play = null; } },
  overhead: { what: 'the plane ends 1.7 m over the hands', on: (sim) => { const p = sim.plays; const where = p.locate.bind(p); p.locate = (q) => { const u = where(q); p.fly.y += 1.7 * u; return u; }; } },
  typist: { what: 'he works on while the plane is in the air', on: (sim) => { const p = sim.plays; const go = p.pose.bind(p); p.pose = (a, now) => { const r = go(a, now); return r === 'rest' && a.level === 'working' ? null : r; }; } },
  stubborn: { what: 'the plane comes first, whatever the state says', on: (sim) => { const p = sim.plays; const [send, pose] = [p.handover.bind(p), p.pose.bind(p)]; sim.busyTill = new Map(); p.handover = (id) => (sim.busyTill.set(id, sim.t + 6), send(id)); p.pose = (a, now) => (sim.t < (sim.busyTill.get(a.id) ?? 0) ? 'rest' : pose(a, now)); }, before: (sim) => { for (const a of sim.actors.values()) if (sim.t < (sim.busyTill.get(a.id) ?? 0)) (a.way = []), (a.seek = false), (a.v = 0); } },
  zeal: { what: 'planes in focus mode as well', on: (sim) => { const p = sim.plays; const go = p.handover.bind(p); p.handover = (id) => ((p.calm = false), go(id)); } },
  gossip: { what: 'every moment is played, also the second time, without a limit', on: (sim) => { const p = sim.plays; const go = p.handover.bind(p); p.handover = (id) => { const had = p.planes.splice(0); const r = go(id); p.planes.unshift(...had); return r; }; } },
  stunned: { what: 'who gets no plane sits idle for 15 s', on: (sim) => { const p = sim.plays; const [send, pose] = [p.handover.bind(p), p.pose.bind(p)]; const till = new Map(); p.handover = (id) => { const full = p.planes.length >= 3; const r = send(id); if (!r && full) till.set(id, sim.t + 15); return r; }; p.pose = (a, now) => (a.level === 'working' && sim.t < (till.get(a.id) ?? 0) ? 'rest' : pose(a, now)); } },
  retold: { what: 'the feed of moments does not ask whether they are live, new, or somebody’s own' },

  // flags
  boast: { what: 'one flag more than steps done, for everybody', on: (sim) => { const get = sim.props.bind(sim); sim.props = (out) => { get(out); const a = [...sim.actors.values()].find((q) => q.kind === 'agent'); if (a) out.push({ kind: 'flag', x: a.x, y: 0, z: a.z + 0.5, yaw: 0, pitch: 0, roll: 0, scale: 1, fade: 0, tint: 0 }); }; } },
  rounded: { what: 'shares rounded: 1 of 20 shows none, 19 of 20 shows all', on: (sim) => { const f = sim.plays.flags; const go = f.sync.bind(f); f.sync = (id, a, seat, t) => { go(id, a, seat, t); const s = f.sets.get(id); const n = a.todos?.length ?? 0; if (s && n > 8) s.done = Math.round((a.todos.filter((q) => q.status === 'completed').length / n) * 8); }; } },
  fence: { what: 'rows a metre further on and twice as wide', on: (sim) => { const f = sim.plays.flags; const go = f.rowOf.bind(f); f.rowOf = (s) => { const r = go(s); if (!r.moved) (r.moved = true), (r.x += 1), (r.z += 0.3), (r.gap *= 2.2); return r; }; } },
  sideways: { what: 'flags that always face the front', on: (sim) => { const get = sim.props.bind(sim); sim.props = (out) => { get(out); for (const p of out) if (p.kind === 'flag') p.yaw = Math.PI / 4; }; } },
  specks: { what: 'flags a quarter as large', on: (sim) => { const get = sim.props.bind(sim); sim.props = (out) => { get(out); for (const p of out) if (p.kind === 'flag') p.scale *= 0.25; }; } },
  hurry: { what: 'all rows are worked out in the step in which they are missing', on: (sim) => { const f = sim.plays.flags; const go = f.work.bind(f); f.work = (rest) => { let r = go(rest); for (let i = 0; i < 8 && f.missing; i++) r = go(false) || r; return r; }; } },
  unready: { what: 'nothing is worked out beforehand', on: (sim) => { const f = sim.plays.flags; const go = f.work.bind(f); f.work = () => go(false); } },

  // waiting, smoke
  homely: { what: 'there are no waiting places: who waits stays at the desk', on: (sim) => { sim.map = { ...sim.map, ask: [] }; sim.plays.around = () => []; } },
  squeeze: { what: 'waiting places 0.4 m apart', on: (sim) => { const s = sim.map.ask[0]; sim.map = { ...sim.map, ask: sim.map.ask.map((q, i) => ({ ...q, x: s.x + (i % 3) * 0.4, z: s.z + Math.floor(i / 3) * 0.4 })) }; } },
  faraway: { what: 'the places at my table are at the other end of the lawn', on: (sim) => { sim.map = { ...sim.map, ask: sim.map.ask.map((q, i) => ({ ...q, x: 4.2 + (i % 4) * 0.7, z: 5 + Math.floor(i / 4) * 0.7 })) }; } },
  meek: { what: 'who finds no place sits there with the hands down', after: (sim) => { for (const a of sim.actors.values()) if (a.level === 'waiting' && !a.spot?.id.startsWith('ask')) a.pose[9] = a.pose[12] = 0.4; } },
  tired: { what: 'sits down after 90 s', on: (sim) => { sim.plays.sits = (a, now) => a.level === 'waiting' && a.spot !== null && a.spot.id.startsWith('ask') && now - a.since >= 90000; } },
  fidget: { what: 'gets up again after 5 s', on: (sim) => { const p = sim.plays; const go = p.sits.bind(p); p.sits = (a, now) => go(a, now) && now - a.since < 65000; } },
  loser: { what: 'the sheet is gone', after: (sim) => { for (const a of sim.actors.values()) if (a.level === 'waiting') a.pose[25] = 0; } },
  pushy: { what: 'guessed waits are taken as certain', on: (sim) => { const go = sim.set.bind(sim); sim.set = (agents, ...q) => go(agents.map((a) => (a.waiting ? { ...a, waiting: { ...a.waiting, certain: true } } : a)), ...q); } },
  glued: { what: 'answered, he does not go back to his seat', before: (sim) => { for (const a of sim.actors.values()) if (a.level === 'working') (a.way = []), (a.seek = false), (a.v = 0); } },
  damp: { what: 'smoke only after 4 s', on: (sim) => { const since = new Map(); sim.plays.smokes = (a) => { if (!a || a.level !== 'error') return false; if (!since.has(a.id)) since.set(a.id, sim.t); return sim.t - since.get(a.id) > 4; }; } },
  chimney: { what: 'the smoke comes up behind the back', on: (sim) => { const s = sim.plays.smoke; const go = s.feed.bind(s); s.feed = (id, x, y, z, yaw, ...q) => go(id, x - Math.sin(yaw) * 1.2, y, z - Math.cos(yaw) * 1.2, yaw, ...q); } },
  fire: { what: 'smoke over everybody, and never less', on: (sim) => { sim.plays.smokes = () => true; } },

  // deliveries
  magic: { what: 'the folder lies there at once, nobody brings it', before: (sim) => { sim.plays.pile.putAll(); } },
  errand: { what: 'the first who comes puts down the folders of all the others as well', on: (sim) => { const p = sim.plays; const go = p.handOver.bind(p); p.handOver = (a) => { go(a); p.pile.landAll(); }; } },
  shelf: { what: 'the pile lies over the open lawn', on: (sim) => { const get = sim.props.bind(sim); sim.props = (out) => { const n = out.length; get(out); for (let i = n; i < out.length; i++) if (out[i].kind === 'folder') (out[i].x -= 2.5), (out[i].z += 4.2); }; } },
  porters: { what: 'old deliveries are carried over as well', on: (sim) => { const f = sim.plays.pile; const go = f.sync.bind(f); f.sync = (agents, now) => go(agents, now, -Infinity); } },
  loiter: { what: 'the courier stays at the table', on: (sim) => { const p = sim.plays; const go = p.end.bind(p); sim.stay = new Set(); p.end = (a) => { if (a.play?.kind === 'deliver') sim.stay.add(a); go(a); }; }, before: (sim) => { for (const a of sim.stay) (a.way = []), (a.seek = false), (a.v = 0); } },
  hoard: { what: 'folders pile up and never get less', on: (sim) => { const get = sim.props.bind(sim); let kept = []; sim.props = (out) => { const n = out.length; get(out); const f = out.slice(n).filter((p) => p.kind === 'folder'); if (f.length >= kept.length) kept = f.map((p) => ({ ...p })); else { for (let i = out.length - 1; i >= n; i--) if (out[i].kind === 'folder') out.splice(i, 1); out.push(...kept.map((p) => ({ ...p }))); } }; } },
  oldest: { what: 'the pile opens the oldest', on: (sim) => { Object.defineProperty(sim, 'topFolder', { get: () => sim.plays.pile.list.find((f) => f.placed)?.id ?? null }); } },
  clingy: { what: 'one that was looked at goes only after 3 s', on: (sim) => { const f = sim.plays.pile; const go = f.sync.bind(f); let had = -1; sim.dueSync = null; f.sync = (agents, now, since) => { const n = agents.filter((a) => a.delivery).length; const late = () => go(agents, now, since); if (sim.dueSync) sim.dueSync[1] = late; else if (n >= had) late(); else sim.dueSync = [now + 3000, late]; had = n; }; }, before: (sim, _dt, now) => { if (sim.dueSync && now >= sim.dueSync[0]) sim.dueSync[1](), (sim.dueSync = null); } },
  blink: { what: 'one that was looked at is gone from one picture to the next', before: (sim) => { sim.plays.pile.old.length = 0; } },

  // the photo
  leisurely: { what: 'the group comes at half a metre a second', on: (sim) => { const p = sim.plays; const go = p.speed.bind(p); p.speed = (a) => (a.play?.kind === 'photo' ? 0.5 : go(a)); } },
  leftout: { what: 'three are not asked', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); p.gather = (on, yaw, people) => go(on, yaw, people.slice(0, -3)); } },
  everyone: { what: 'everybody comes, helpers too, however many there are', on: (sim) => { const p = sim.plays; const go = p.assemble.bind(p); p.assemble = (people) => { go(people); for (const a of sim.actors.values()) if (!p.photo.who.includes(a) && !a.outside) p.photo.who.push(a), (a.play = { ...p.photo.who[0].play }); }; } },
  reversed: { what: 'who has no session is asked first', on: (sim) => { const p = sim.plays; const go = p.assemble.bind(p); p.assemble = (people) => go([people[0], ...people.slice(1).reverse()]); } },
  queue: { what: 'they stand in one line behind each other', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); p.gather = (on, yaw, people) => { go(on, yaw, people); if (on) p.photo.who.forEach((a, i) => { const r = 1.9 + i * 0.35; a.play.spot = { ...a.play.spot, x: -3.7 + Math.sin(yaw) * r, z: -3.9 + Math.cos(yaw) * r }; a.to = null; sim.head(a); }); }; } },
  backs: { what: 'they look past the viewer, wherever the viewer is', before: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'photo' && a.play.spot) a.play.spot.yaw = 3; } },
  dreamers: { what: 'bodies face the viewer, heads are turned aside by 80 degrees', after: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'photo' && a.play.part) a.pose[6] = 1.4; } },
  stiff: { what: 'the group stays turned to where the camera was when they came, also at new places', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); let at = null; sim.lookTo = () => undefined; p.gather = (on, yaw, people) => { go(on, yaw, people); if (!on) return void (at = null); at ??= yaw; for (const a of p.photo.who) if (a.play.spot) a.play.spot.yaw = at; }; } },
  rooted: { what: 'they turn to the camera, and nobody takes another place however many faces are hidden', on: (sim) => { sim.hiddenFaces = () => 0; } },
  posing: { what: 'the group never stands still', after: (sim) => { for (const a of sim.actors.values()) if (a.play?.kind === 'photo') a.settled = false; } },
  clutch: { what: 'the one in the hand is not put down', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); p.gather = (...q) => { const drop = p.drop; p.drop = () => undefined; go(...q); p.drop = drop; }; } },
  stuckfast: { what: 'nobody is let go after the picture', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); p.gather = (on, ...q) => on && go(on, ...q); } },
  musical: { what: 'after the picture the free ones go to each other’s places', on: (sim) => { const p = sim.plays; const go = p.gather.bind(p); p.gather = (on, ...q) => { if (!on && p.photo) { const who = p.photo.who.filter((a) => a.kind === 'resident' && a.goal); const had = who.map((a) => a.goal); who.forEach((a, i) => { a.goal = had[(i + 1) % had.length]; }); } go(on, ...q); }; } },
  everywhere: { what: 'the button is there in the pixel office as well' },
  fidgety: { what: 'new places for every 30 degrees, also while it turns' },
  everyturn: { what: 'new places after every turn of more than 45 degrees, once it stands, whether a face is hidden or not' },
  deserters: { what: 'where a face is hidden nobody takes another place: all but five walk out of the photo' },
  sidestep: { what: 'one of them takes another place half a metre aside, 1.2 s after all of them stand' },
  reshuffle: { what: 'all of them take the places for a camera 30 degrees beside this one, 1.2 s after they stand' },
  blocker: { what: 'one of them steps right before the face of another, 1.2 s after they stand' },
  lowdown: { what: 'the view goes down to 14 degrees in the photo as well' },
  hushed: { what: 'marks and heads go away for the photo, and are in the image if they stay' },
  brag: { what: 'the number of all rounds, names and bubbles in the image' },
  tally: { what: 'every delivery with files counts, also the second one of a round' },
  bareprint: { what: 'the bare picture, without edge, date and number' },
  zero: { what: 'the line is written with 0' },
  bigprint: { what: 'the image is encoded on the main thread at four times the size' },
  fixedfile: { what: 'saved without asking, always under the same name' },

  // the camera around people, the widget, the second screen
  onehand: { what: 'right button and Shift turn the island' },
  loose: { what: 'the camera follows a second late, and goes on following after home' },
  offcentre: { what: 'close to somebody, the view turns around the middle of the island and not around them' },
  blind: { what: 'one of those who wait has no head at the edge, and a click on a head does nothing' },
  gallery: { what: 'heads at the edge for everybody, also who can be seen and who does not wait' },
  plain: { what: 'the button always looks the same' },
  twobuttons: { what: 'the old button keeps its name, and a second one for the way home comes up beside it when the view is away' },
  stuck: { what: 'the handle is always there, does not turn, and drags the window; the island turns under a drag' },
  towed: { what: 'the handle and the wheel turn the island, and the window goes along' },
  latecomer: { what: 'the handle fades in over a second' },
  mute: { what: 'a click on empty ground says nothing in the widget either' },
  party: { what: 'leaves on the small island, and its trees answer', on: (sim) => { if (sim.map.kind !== 'widget') return; const get = sim.props.bind(sim); sim.props = (out) => { get(out); out.push({ kind: 'leaf', x: 0, y: 1, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, fade: 0, tint: 0 }); }; sim.touch = () => true; } },
  spill: { what: 'the queue and the status bar draw the things of the park as well' },
  partial: { what: 'the second screen shows people only' },
  untouchable: { what: 'the second screen does not take the pointer' },

  // reduced motion, the picture, everything together
  busybody: { what: 'the switch of the system is not asked', on: (sim) => { const go = sim.step.bind(sim); sim.settle = () => undefined; sim.step = (dt, now) => go(dt, now, false); } },
  repaint: { what: 'every colour a little warmer (20 of 255 more red)' },
  sunstill: { what: 'the sun stays where it is while the island turns' },
  thickline: { what: 'ink in world units: it grows and shrinks with the way it faces' },
  balding: { what: 'the whole crown goes thin, and stays so' },
  flick: { what: 'the thin place is there from one frame to the next' },
  sunset: { what: 'one folder painted amber' },
  stumble: { what: 'for a tenth of every second no picture is made, although the thread is free' },
  freeze: { what: 'now and then the thread stands still for 42 ms, between two pictures and not in one' },
  card: { what: 'the thread is free, but now and then the card is busy for 60 ms with something that is no picture of the page' },
  pileup: { what: 'ways, rows, faces and labels of all ten newcomers in the frame in which they come' },
  restless: { what: 'the simulation always says that it moves', on: (sim) => { Object.defineProperty(sim, 'moving', { get: () => true }); } },
  hurried: { what: 'whoever does something in one place is drawn at the rate of the screen' },
  ticking: { what: 'one picture in every second, although nothing moves', on: (sim) => { const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sim), 'moving').get; Object.defineProperty(sim, 'moving', { get: () => sim.ticks === true || own.call(sim) }); }, after: (sim, _dt, now, _calm, m) => { const s = Math.floor(now / 1000); sim.ticks = s !== m.s; m.s = s; } },
  dotted: { what: 'a middle dot in the title of the photo, and a line that explains what to do' }
};

/** the text of a function (sim) => void that spoils it, for `new Function` here and `evaluate` in the page @param {string} name */
export function spoilSource(name) {
  const s = SPOILT[name];
  if (!s || !(s.on || s.before || s.after)) return null;
  return `(sim) => { const [on, before, after, m] = [${s.on ?? null}, ${s.before ?? null}, ${s.after ?? null}, {}]; on?.(sim); if (!before && !after) return; const step = sim.step.bind(sim); sim.step = (dt, now, calm) => { before?.(sim, dt, now, calm, m); step(dt, now, calm); after?.(sim, dt, now, calm, m); }; }`;
}
