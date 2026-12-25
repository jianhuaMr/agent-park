/** Anything at any time, with the same luck for the same seed; every step is checked. */
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { FolderPile } from '../../../../../src/renderer/src/engine/park/sim/deliveries';
import { applyNotes, type MemoryNote } from '../../../../../src/shared/parkMemory';
import { usedMemory } from '../../../../../src/renderer/src/mock/fakeMemory';
import { staffIdOfResident } from '../../../../../src/renderer/src/engine/sim/presence';
import { edge, GATE, PARK_MAP, POND } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, delivered, dist, failed, idle, NOW, steps, waiting, World, type Patch } from './people';

export interface Chaos {
  people: number;
  seconds: number;
  /** steps a second */
  hz: number;
  seed: number;
  calm?: boolean;
  /** reduced motion: everybody where they belong after every step */
  reduced?: boolean;
  /** the island has been in use for a while, and remembers more all the time */
  remembers?: boolean;
  /** things that happen in a second, about */
  wild?: number;
}
export interface Report {
  /** what was wrong: how often, when first, and what had happened before */
  found: string[];
  /** s until everything was still when nothing happened any more; null: never within 5 minutes */
  still: number | null;
  stepMs: number;
  planes: number;
}

const FASTEST = 2.35;
const maybe = { status: 'waiting', waiting: { reason: 'unknown', certain: false } } as Patch;

export function chaos({ people: n, seconds, hz, seed, calm = false, reduced = false, remembers = false, wild = 1 }: Chaos): Report {
  let s = seed * 7919 + 13;
  const R = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(a: readonly T[]): T | undefined => a[Math.floor(R() * a.length)];
  /** anywhere, or next to somebody */
  const at = (): [number, number] => {
    const by = R() < 0.4 ? pick([...sim.actors.values()]) : undefined;
    return by ? [by.x + (R() - 0.5) * 3, by.z + (R() - 0.5) * 3] : [(R() * 2 - 1) * 10.5, (R() * 2 - 1) * 9.5];
  };

  const w = new World([], true, Array.from({ length: Math.min(6, n) }, (_, i) => `s${i}`), seed);
  w.calm = calm || reduced;
  const sim = w.sim;
  const plays = (sim as unknown as { plays: { held: { a: Actor } | null; pile: FolderPile; planes: { a: Actor }[] } }).plays;
  const paths = sim.paths;
  const roster = new Map<string, { base: Patch; snap: AgentSnapshot }>();
  let next = 0;
  let photoTill = 0;
  let hand: [number, number, number, number] | null = null;

  let memory = remembers ? usedMemory(40, NOW, Array.from({ length: 6 }, (_, i) => ({ staffId: `s${i}`, project: i < 3 ? 'p' : 'q' })), { staffId: 's5', days: 20 }) : null;
  const told: MemoryNote[] = [];
  if (memory) sim.remember(memory);

  // ---------------------------------------------------------------- what happens
  const state = (): Patch =>
    pick<Patch>([{}, {}, { activity: 'thinking' }, { activity: 'reading' }, waiting, maybe, failed, delivered(w.now), idle, { status: 'idle', activity: 'none' }, { status: 'resting', activity: 'none' }, { unconfirmedSince: w.now }, steps(Math.floor(R() * 9), 9)])!;
  const put = (id: string, base: Patch, p: Patch): void => void roster.set(id, { base, snap: agent(id, { statusSince: w.now, ...base, ...p }) });
  const push = (): void => {
    w.set([...roster.values()].map((q) => q.snap));
    if (reduced) sim.settle();
  };
  const change = (id: string, p: Patch): void => {
    put(id, roster.get(id)!.base, p);
    push();
  };
  /** a person without a session: helpers are other people than the colleagues */
  const nobody = (base: Patch): string | undefined => {
    const staffId = `${base.parentId ? 'h' : 's'}${Math.floor(R() * 6)}`;
    return [...roster.values()].some((q) => q.base.staffId === staffId) ? undefined : staffId;
  };
  const come = (): void => {
    const id = `p${next++}`;
    const base: Patch = {};
    const lead = pick([...roster].filter(([, q]) => !q.base.parentId))?.[0];
    if (lead && R() < 0.3) Object.assign(base, { kind: 'subagent', parentId: lead });
    if (R() < 0.4) base.staffId = nobody(base);
    put(id, base, state());
  };
  const some = (): string | undefined => pick([...roster.keys()]);
  const ops: Record<string, () => unknown> = {
    state: () => {
      const id = some();
      if (id) change(id, state());
      return id && `${id} ${roster.get(id)!.snap.status}`;
    },
    task: () => {
      const id = some();
      if (id) change(id, {});
      return id && `${id} ${sim.play('handover', id)}`;
    },
    delivery: () => {
      const id = some();
      if (id) change(id, delivered(w.now));
      return id && `${id} ${R() < 0.5 && sim.play('delivery', id)}`;
    },
    seen: () => {
      const id = [...roster].find(([, q]) => q.snap.delivery)?.[0];
      if (id) change(id, idle);
      return id;
    },
    come: () => {
      if (roster.size > n + 3) return;
      come();
      push();
      return next;
    },
    go: () => {
      const id = some();
      if (!id || roster.size < n - 3) return;
      roster.delete(id);
      push();
      return id;
    },
    // it comes out who somebody is, or somebody else takes over, or two change places
    person: () => {
      const id = some();
      if (!id) return;
      const q = roster.get(id)!;
      const o = pick([...roster].filter(([, p]) => p !== q && !p.base.parentId === !q.base.parentId))?.[1];
      const staffId = R() < 0.3 && o ? o.base.staffId : nobody(q.base);
      const swap = o?.base.staffId === staffId ? o : undefined;
      if (swap) swap.base = { ...swap.base, staffId: q.base.staffId };
      q.base = { ...q.base, staffId };
      for (const p of swap ? [q, swap] : [q]) p.snap = { ...p.snap, staffId: p.base.staffId };
      push();
      return `${id} ${staffId}`;
    },
    clock: () => {
      if (R() < 0.8) return;
      const ms = R() * 4e6;
      w.now -= ms;
      if (photoTill) photoTill -= ms;
      push();
      return `back ${(ms / 1000).toFixed(0)} s`;
    },
    me: () => {
      if (R() < 0.6) return;
      w.meHere = !w.meHere;
      push();
      return w.meHere;
    },
    walk: () => [sim.lookMe(...at()), sim.walkMe(...at())],
    back: () => [sim.walkMe(...at()), sim.recallMe()],
    look: () => sim.lookMe(...at()),
    lift: () => {
      const id = pick([...sim.actors.keys()]);
      if (!id || !sim.lift(id)) return;
      const a = sim.actors.get(id)!;
      hand = [a.x, a.z, ...at()];
      return id;
    },
    drop: () => {
      sim.drop();
      hand = null;
    },
    touch: () => {
      const t = pick(w.touches());
      if (!t) return;
      for (let i = 0; i < 1 + R() * 4; i++) sim.touch(t.kind, t.index, t.x + R() - 0.5, t.z + R() - 0.5);
      return t.kind;
    },
    photo: () => {
      if (R() < 0.6) return;
      sim.gather(true, R() * 6.28);
      hand = null;
      photoTill = w.now + 3000 + R() * 25000;
      return 'on';
    },
    // it comes back with what was told, is emptied, or cannot be read
    memory: () => {
      // (in the first moment everybody goes back to their seat at once)
      if (!memory || w.now - NOW < 2000) return;
      told.length = 0;
      sim.notes(told);
      memory = applyNotes(memory, told, w.now);
      const r = R();
      if (r < 0.1) sim.remember(null);
      sim.remember(r < 0.2 ? (memory = usedMemory(Math.floor(R() * 60), w.now, [...sim.actors.values()].map((a) => ({ staffId: staffIdOfResident(a.id) ?? a.snap.staffId ?? a.id, project: 'p' })))) : memory);
      return `${told.length}`;
    },
    turn: () => {
      if (!photoTill) return;
      const yaw = R() * 6.28;
      if (sim.hiddenFaces(yaw, 0.35)) sim.gather(true, yaw);
      else sim.lookTo(yaw);
      return 'turned';
    }
  };
  const names = [...Object.keys(ops), 'state', 'state', 'task', 'touch', 'delivery', 'walk', 'go', 'come'];

  // ---------------------------------------------------------------- what must hold
  const found = new Map<string, { n: number; text: string }>();
  const log: string[] = [];
  const bad = (what: string, who: string): void => {
    const f = found.get(what);
    if (f) f.n++;
    else found.set(what, { n: 1, text: `${((w.now - NOW) / 1000).toFixed(2)} s: ${who} (after ${log.slice(-5).join(', ')})` });
  };
  interface Was { x: number; y: number; z: number; air: boolean; outside: boolean; lost: number; up: number; inside: number; side: number; from: { x: number; z: number } }
  const was = new WeakMap<Actor, Was>();
  let shown: Actor[] = [];
  const own = new Set(PARK_MAP.desks.concat(PARK_MAP.ask, PARK_MAP.leisure, PARK_MAP.naps, ...PARK_MAP.teams).map((q) => q.id));
  const solid = (x: number, z: number): boolean =>
    ((x - POND.x) / POND.rx) ** 2 + ((z - POND.z) / POND.rz) ** 2 < 0.98 || PARK_MAP.circles.some((c) => Math.hypot(c.x - x, c.z - z) < c.r - 0.1) || PARK_MAP.rects.some((r) => x > r.x0 + 0.1 && x < r.x1 - 0.1 && z > r.z0 + 0.1 && z < r.z1 - 0.1);
  let planes = 0;
  const check = (dt: number): void => {
    const all = [...sim.actors.values()];
    const goals = new Set<string>();
    const tos = new Set<string>();
    let moves = plays.planes.length > 0;
    planes = Math.max(planes, plays.planes.length);
    // people go out by the way out; only who turns out to be the one in the hand is there at once
    const [gx, gz] = PARK_MAP.exit!.outside;
    if (!reduced && !plays.held) for (const a of shown) if (!all.includes(a) && dist(a, { x: gx, z: gz }) > 0.3) bad('vanishes', `${a.id} ${a.x.toFixed(1)} ${a.z.toFixed(1)}`);
    shown = all.filter((a) => !a.outside);
    const props = w.props();
    const sticks = props.filter((p) => p.kind === 'flag' || p.kind === 'stick');
    for (const a of all) {
      const say = `${a.id} ${a.level} ${a.play?.kind ?? '-'} at ${a.spot?.id ?? '-'} to ${a.to?.id ?? '-'}`;
      const held = plays.held?.a === a;
      const l = was.get(a) ?? { x: a.x, y: a.y, z: a.z, air: a.air !== null, outside: a.outside, lost: 0, up: 0, inside: 0, side: a.pose[P.headY]! + a.pose[P.torsoY]!, from: { x: a.x, z: a.z } };
      if (![a.x, a.y, a.z, a.yaw, a.v, a.w, ...a.pose].every(Number.isFinite)) bad('bad numbers', say);
      if (!reduced && !held && !(l.air && !a.air) && !(l.outside && a.spot)) {
        const d = Math.hypot(a.x - l.x, a.z - l.z);
        if (d > (a.air ? 8.5 : FASTEST) * dt + 1e-6) bad('jumps', `${say} ${d.toFixed(2)} m`);
        if (Math.abs(a.y - l.y) > 5.5 * dt) bad('jumps up or down', `${say} ${(a.y - l.y).toFixed(2)} m`);
      }
      // head and shoulders go to the side softly, whatever happens
      const side = a.pose[P.headY]! + a.pose[P.torsoY]!;
      if (!reduced && !l.outside && Math.abs(side - l.side) > 2.2 * (1 - Math.exp(-16 * dt))) bad('a head snaps around', `${say} ${(side - l.side).toFixed(2)}`);
      if ((a.spot?.id === 'mine' || a.spot?.id.startsWith('askme')) && sticks.some((p) => dist(p, a) < 0.2)) bad('stands in the flags', say);
      if (a.y < 0 || a.y > 0.6 || (a.y > 0 && !a.air)) bad('floats', `${say} ${a.y}`);
      const up = a.air && !held ? l.up + dt : 0;
      if (up > 3 || (reduced && up > 0)) bad('does not come down', say);
      if (!a.leaving && a.goal && goals.size === goals.add(a.goal.id).size) bad('one place for two', `${say} ${a.goal.id}`);
      if (!a.leaving && a.to && a.to.id !== 'stroll' && tos.size === tos.add(a.to.id).size) bad('two on the way to one place', say);
      // sitting down and getting up goes over the edge of a bench or a blanket
      const from = a.spot ? { x: a.x, z: a.z } : a.air ? { x: a.x, z: a.z } : l.from;
      const legal = a.air || a.outside || (a.spot && (a.spot.seat !== 'stand' || own.has(a.spot.id))) || dist(a, from) < 1.3 || (a.to !== null && dist(a, a.to) < 1.3);
      const inside = !legal && solid(a.x, a.z) ? l.inside + dt : 0;
      if (inside > 0) bad('inside something', `${say} ${a.x.toFixed(2)} ${a.z.toFixed(2)} from ${from.x.toFixed(2)} ${from.z.toFixed(2)}`);
      if (!a.air && !a.outside && !a.leaving && Math.hypot(a.x - GATE.x, a.z - GATE.z) > 1.5 && edge(PARK_MAP, a.x, a.z) > 1) bad('off the island', say);
      // after a photo they set out one after the other, soon
      if (a.hold > sim.t + 3.5) bad('waits for ever', say);
      const lost = !a.spot && !a.way.length && !a.play && !a.air && a.hold <= sim.t ? (l.outside === a.outside ? l.lost : 0) + dt : 0;
      if (lost > (a.outside ? 30 : Math.max(0.6, 10 * dt))) bad('stands nowhere', say);
      if (a.level !== 'calm' && !(a.level === 'delivered' && plays.pile.has(a.who.id)) && (a.play?.kind === 'stroll' || a.play?.kind === 'picnic' || a.play?.kind === 'pastime')) bad('plays against the state', say);
      if (w.calm && (a.play?.kind === 'stroll' || a.play?.kind === 'pastime')) bad('strolls in quiet', say);
      if (a.settled && a.spot && a.spot === a.goal && !a.play && !a.air && a.waveTill <= sim.t && a.kind === 'agent') {
        const flying = a.level === 'working' && plays.planes.some((p) => p.a === a);
        const [laptop, paper, folder] = [a.pose[P.laptop]!, a.pose[P.paper]!, a.pose[P.folder]!];
        const types = a.level === 'working' && !flying && a.snap.activity !== 'reading';
        if (types && laptop < 0.85) bad('works without a laptop', say);
        if ((flying || a.level === 'calm' || (a.level === 'delivered' && plays.pile.has(a.id))) && laptop > 0.15) bad('types with nothing to do', say);
        if (a.level === 'waiting' && a.spot.id.startsWith('ask') && paper < 0.85) bad('waits without a request', say);
        if (folder > 0.15) bad('a folder in the hand at their place', say);
      }
      if (a.way.length || a.seek || a.air) moves = true;
      was.set(a, { x: a.x, y: a.y, z: a.z, air: a.air !== null, outside: a.outside, up, lost, inside, side, from });
    }
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const [p, q] = [all[i]!, all[j]!];
        const who = [p, q].map((a) => staffIdOfResident(a.id) ?? a.snap.staffId);
        if (!p.outside && !q.outside && who[0] && who[0] === who[1]) bad('the same person twice', `${p.id} ${q.id} ${who[0]}`);
        if (p.spot && q.spot && !p.air && !q.air && dist(p, q) < 0.4) bad('two in one place', `${p.id} ${p.spot.id} ${p.play?.kind ?? '-'}, ${q.id} ${q.spot.id} ${q.play?.kind ?? '-'}`);
      }
    if (all.filter((a) => a.to?.id.startsWith('ask')).length > 8) bad('more than eight wait beside me', '');
    if (plays.planes.length > 3 || ((calm || reduced) && plays.planes.length)) bad('too many planes', `${plays.planes.length}`);
    if (moves && !sim.moving) bad('moves and says it does not', '');
    for (const p of props) if (!Object.values(p).every((v) => typeof v !== 'number' || Number.isFinite(v)) || p.y < -0.5 || p.fade < 0) bad('a thing with bad numbers', p.kind);
  };

  // ---------------------------------------------------------------- time
  for (let i = 0; i < n; i++) come();
  push();
  const dt = 1 / hz;
  let ms = 0;
  const step = (): void => {
    if (hand && plays.held) {
      const [x, z, tx, tz] = hand;
      const d = Math.hypot(tx - x, tz - z);
      const v = Math.min(1, (3 * dt) / Math.max(d, 1e-6));
      hand = d < 0.05 ? [x, z, ...at()] : [x + (tx - x) * v, z + (tz - z) * v, tx, tz];
      sim.carry(hand[0], hand[1]);
      const a = plays.held.a;
      if (edge(PARK_MAP, hand[0], hand[1]) < 0.95 && dist(a, { x: hand[0], z: hand[1] }) > 1e-9) bad('not where the hand is', a.id);
    }
    w.now += dt * 1000;
    const t = performance.now();
    sim.step(dt, w.now, w.calm);
    ms = Math.max(ms, performance.now() - t);
    if (reduced) sim.settle();
    check(dt);
    if (paths.left < 0) bad('too many ways in one step', '');
  };
  step();
  for (let k = 0; k < seconds * hz; k++) {
    if (R() < wild * dt) {
      const name = pick(names)!;
      const r = ops[name]!();
      if (r !== undefined) log.push(`${name} ${String(r)}`);
    }
    if (photoTill && w.now > photoTill) {
      sim.gather(false);
      photoTill = 0;
      log.push('photo off');
    }
    if (plays.held && R() < dt / 3) ops['drop']!();
    step();
  }
  // nothing happens any more
  ops['drop']!();
  sim.gather(false);
  for (const id of roster.keys()) put(id, roster.get(id)!.base, idle);
  push();
  w.calm = true;
  let still: number | null = null;
  for (let k = 0; k < 300 * hz && (still === null || k / hz < still + 5); k++) {
    step();
    if (sim.moving || sim.life(w.now) !== 'none') still = null;
    else still ??= k / hz;
  }
  for (const a of sim.actors.values()) if (a.spot !== a.goal) bad('not at their place in the end', a.id);
  return { found: [...found].map(([k, f]) => `${k}, ${f.n} times, first ${f.text}`), still, stepMs: ms, planes };
}
