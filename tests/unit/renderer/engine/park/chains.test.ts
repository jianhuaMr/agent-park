/** One thing leads to another (V012 F1 to F5): what it takes, how often, how it ends, and that a state always comes first. */
import { describe, expect, it } from 'vitest';
import { ASKS_AGAIN_MS, AT_ONCE, BIRDS_AFTER_S, BIRDS_STAY_S, Chains, CRUMBS_S, FINDS_AGAIN_MS, LEAF_ON_S, PERCH_EVERY_ALONE_MS, PERCH_EVERY_MS, PERCH_PLACES, PERCH_STAYS_S, REACH, SCARED, WAKE_S, WATCH_S } from '../../../../../src/renderer/src/engine/park/sim/chains';
import type { Ducks } from '../../../../../src/renderer/src/engine/park/sim/ducks';
import { heldAt } from '../../../../../src/renderer/src/engine/park/sim/hold';
import { Pastimes, type Thing } from '../../../../../src/renderer/src/engine/park/sim/pastimes';
import type { Plays } from '../../../../../src/renderer/src/engine/park/sim/plays';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { BENCHES, BLANKETS, LIDS, POND, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, dist, failed, idle, resident, waiting, World } from './people';

interface Inside {
  leaf: { a: Actor; b: Actor | null; part: string; at: number; till: number; wakes: number; next: number; seen: boolean; wet: boolean; duck: number; to: { x: number; z: number } } | null;
  crumbs: { k: number; spots: { x: number; z: number }[]; birds: number; till: number }[];
  flock: { k: number; birds: { x: number; y: number; z: number; mode: string }[]; till: number } | null;
  lone: { p: { kind: string; bench: number }; end: number; till: number; bird: { x: number; y: number; z: number; mode: string } } | null;
  found: { a: Actor; part: number } | null;
  beg: { a: Actor; duck: number; part: number } | null;
  away: unknown[];
  perchAt: number | null;
  begged: number;
  rnd(): number;
  release(l: unknown, p: { x: number; y: number; z: number }): void;
}
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const plays = (w: World): Plays => (w.sim as unknown as { plays: Plays }).plays;
const chains = (w: World): Chains => plays(w).chains;
const inside = (w: World): Inside => chains(w) as unknown as Inside;
const ducks = (w: World): Ducks => (plays(w) as unknown as { ducks: Ducks }).ducks;
const all = (w: World): Actor[] => [...w.sim.actors.values()];
const naps = (w: World): Actor[] => all(w).filter((a) => (plays(w) as unknown as { naps(a: Actor): boolean }).naps(a));
const water = (p: { x: number; z: number }): number => Math.hypot((p.x - POND.x) / POND.rx, (p.z - POND.z) / POND.rz);
/** everybody has arrived, somebody looks on closely, and of their own accord they do nothing (or only this) */
function world(n = 9, seed = 2, only: Thing = 'sapling'): World {
  const w = new World([], true, names(n), seed);
  plays(w).pastimes.only = 'sapling';
  // the colleagues come in, one after the other
  w.until(() => all(w).length > n && all(w).every((a) => a.spot !== null && !a.play), 60);
  plays(w).pastimes.only = only;
  return w;
}
/** luck as it is wanted: this, again and again */
const luck = (w: World, ...u: number[]): void => {
  let i = 0;
  inside(w).rnd = () => u[i++ % u.length]!;
};

describe('a leaf for who naps under the tree (F1)', () => {
  const leaf = (w: World): Inside['leaf'] => inside(w).leaf;
  const touch = (w: World): boolean => w.sim.touch('tree', 0, TREE.x, TREE.z);
  /** it has come to lie on their head */
  function on(w: World): Actor {
    luck(w, 0.3);
    expect(touch(w)).toBe(true);
    const { a } = leaf(w)!;
    w.until(() => leaf(w)!.part === 'on', 5);
    return a;
  }
  it('comes down on the head, wakes them after a while, and a colleague takes it off', () => {
    const w = world();
    const a = on(w);
    expect(Math.hypot(a.x - TREE.x, a.z - TREE.z)).toBeLessThan(2.05);
    const head = heldAt(a, 'head', 0, 0, { x: 0, y: 0, z: 0, yaw: 0 });
    expect(w.props('leaf').some((p) => Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z) < 0.05)).toBe(true);
    expect(naps(w)).toContain(a);
    const s = w.until(() => !naps(w).includes(a), WAKE_S[1] + 2);
    expect(s).toBeGreaterThan(WAKE_S[0] - 1);
    // it stays where it is while they walk
    w.until(() => a.v > 0.5, 10);
    const h = heldAt(a, 'head', 0, 0, { x: 0, y: 0, z: 0, yaw: 0 });
    expect(w.props('leaf').some((p) => Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z) < 0.05)).toBe(true);
    w.until(() => leaf(w)!.part === 'taken', 60);
    const b = leaf(w)!.b!;
    // near enough to reach, and the two heads (0.265 from the middle to the skin) never touch, bowed or not
    expect(dist(a, b)).toBeLessThan(REACH + 0.12);
    expect(a.spot?.seat).toBe('stand');
    let [bow, near] = [0, Infinity];
    const p = { x: 0, y: 0, z: 0, yaw: 0 };
    w.until(() => {
      bow = Math.max(bow, a.pose[P.headX]! + a.pose[P.torsoX]!);
      const [m, n] = [a, b].map((o) => ({ ...heldAt(o, 'head', -0.305, 0, p) }));
      near = Math.min(near, Math.hypot(m!.x - n!.x, m!.y - n!.y, m!.z - n!.z));
      return leaf(w)!.part === 'held';
    }, 3);
    expect(bow).toBeGreaterThan(0.5);
    expect(near).toBeGreaterThan(0.265 * 2 + 0.05);
    // it goes from the hair into the hand without a jump
    let [last, most] = [w.props('leaf')[0]!, 0];
    let [lx, ly, lz] = [last.x, last.y, last.z];
    w.until(() => {
      last = w.props('leaf')[0]!;
      most = Math.max(most, Math.hypot(last.x - lx, last.y - ly, last.z - lz));
      [lx, ly, lz] = [last.x, last.y, last.z];
      return leaf(w)!.part === 'flies';
    }, 3);
    expect(most).toBeLessThan(0.2);
    w.until(() => leaf(w) === null, 25);
    // both go home again
    w.until(() => !b.play && !a.play, 60);
    expect(b.spot).toBe(b.goal);
  });
  it('who came to help and is not needed any more goes back, and does not stand there for good', () => {
    const w = world();
    luck(w, 0.3);
    touch(w);
    w.until(() => leaf(w)!.part === 'comes', 60);
    const b = leaf(w)!.b!;
    leaf(w)!.till = 0; // it falls off by itself while they are on the way
    w.until(() => leaf(w)?.b !== b, 5);
    w.until(() => !b.play, 60);
    expect(b.spot).toBe(b.goal);
  });
  it('who really rests is not woken by it, and it falls off by itself in the end', () => {
    const w = new World([], true, []);
    w.set(names(6).map((id) => agent(id, { status: 'resting', activity: 'none', statusSince: 0 })));
    w.sim.settle();
    // (nobody thinks of anything else to do)
    plays(w).pastimes.only = 'sapling';
    luck(w, 0.3);
    touch(w);
    const { a } = leaf(w)!;
    const { spot } = a;
    w.until(() => leaf(w)!.part === 'on', 5);
    const s = w.until(() => leaf(w)?.part !== 'on', LEAF_ON_S + 5);
    expect(s).toBeGreaterThan(LEAF_ON_S - 1);
    expect(a.spot).toBe(spot);
    expect(a.play).toBeNull();
    w.until(() => leaf(w) === null, 25);
  });
  it('not every time, not with nobody asleep there, and one at a time', () => {
    let [n, sleepy] = [0, 0];
    for (let seed = 1; seed <= 40; seed++) {
      const w = world(9, seed);
      const under = naps(w).filter((a) => Math.hypot(a.x - TREE.x, a.z - TREE.z) < 2.05).length;
      touch(w);
      if (!under) expect(leaf(w)).toBeNull();
      else {
        sleepy++;
        if (leaf(w)) n++;
      }
    }
    expect(n).toBeGreaterThan(sleepy * 0.5);
    expect(n).toBeLessThan(sleepy);
    const w = world();
    luck(w, 0.9);
    touch(w);
    expect(leaf(w)).toBeNull();
    luck(w, 0.3);
    touch(w);
    const first = leaf(w);
    expect(first).not.toBeNull();
    touch(w);
    expect(leaf(w)).toBe(first);
  });
  it('near the pond it comes down on the water, and a duck has it', () => {
    const w = world();
    on(w);
    inside(w).release(leaf(w), { x: POND.x + POND.rx + 1, y: 1.2, z: POND.z });
    expect(leaf(w)!.wet).toBe(true);
    expect(water(leaf(w)!.to)).toBeLessThan(0.8);
    w.until(() => leaf(w)!.part === 'floats', 6);
    const { duck, to } = leaf(w)!;
    expect(duck).toBeGreaterThanOrEqual(0);
    w.until(() => leaf(w) === null, 20);
    expect(dist(ducks(w).list[duck]!, to)).toBeLessThan(0.8);
    // … and swims on
    w.until(() => ducks(w).list.every((d) => d.mode === 'round'), 60);
  });
  it.each([['waiting', waiting], ['an error', failed], ['work', { status: 'working', activity: 'writing' } as const]])('%s comes first: nobody stands there with it, nobody is held up by it', (_, patch) => {
    const w = new World([], true, []);
    w.set(names(9).map((id) => agent(id, idle)));
    w.sim.settle();
    plays(w).pastimes.only = 'sapling';
    const a = on(w);
    w.now_(a.id, patch);
    w.until(() => a.spot !== null && a.spot === a.goal, 30);
    expect(leaf(w)?.part).not.toBe('on');
    expect(a.play).toBeNull();
    // the colleague who was on the way goes home when work comes in between
    const v = new World([], true, []);
    v.set(names(9).map((id) => agent(id, idle)));
    v.sim.settle();
    plays(v).pastimes.only = 'sapling';
    on(v);
    v.until(() => leaf(v)!.part === 'comes', 60);
    const b = leaf(v)!.b!;
    v.now_(b.id, { status: 'working', activity: 'writing' });
    expect(b.level).toBe('working');
    v.run(0.2);
    expect(leaf(v)!.b).toBeNull();
    v.until(() => b.spot !== null && b.spot === b.goal, 30);
  });
  it('the hand is already up when work comes: it falls from the hair, and nobody holds it', () => {
    const w = world();
    const a = on(w);
    w.until(() => leaf(w)!.part === 'taken', 60);
    const b = leaf(w)!.b!;
    w.now_(a.id, { status: 'working', activity: 'writing' });
    // (residents have no session: the level is what counts)
    a.level = 'working';
    w.run(1 / 30);
    expect(leaf(w)!.part).toBe('flies');
    expect(w.props('leaf').some((p) => dist(p, a) < 0.3)).toBe(true);
    w.until(() => leaf(w) === null && !b.play, 60);
  });
  it('they are lifted, or gone: it falls', () => {
    const w = world();
    const a = on(w);
    w.sim.lift(a.id);
    w.run(0.1);
    expect(leaf(w)!.part).toBe('flies');
    w.sim.drop();
    w.until(() => leaf(w) === null, 25);
  });
});

describe('crumbs and birds (F2)', () => {
  /** a picnic, and everybody has left it */
  function eaten(w: World, ...u: number[]): Inside {
    const c = inside(w);
    w.sim.touch('basket', 1, 0, 0);
    if (u.length) luck(w, ...u);
    w.until(() => c.crumbs.length > 0, 150);
    return c;
  }
  const mix = [0.8, 0.3, 0.6, 0.1, 0.95, 0.45];
  it('what is left of a picnic lies there, clear of the basket, and a few seconds later birds come', () => {
    const w = world(9, 3);
    const c = eaten(w, ...mix);
    const { k, spots, birds } = c.crumbs[0]!;
    const b = BLANKETS[k]!;
    expect(spots.length).toBeGreaterThan(1);
    for (const s of spots) {
      expect(dist(s, b)).toBeLessThan(b.r);
      expect(dist(s, LIDS[k]!)).toBeGreaterThan(0.25);
    }
    expect(w.props('crumbs').length).toBe(spots.length);
    expect((birds - w.now) / 1000).toBeGreaterThan(BIRDS_AFTER_S[0] - 0.1);
    expect((birds - w.now) / 1000).toBeLessThan(BIRDS_AFTER_S[1]);
    // nobody comes near while they are there
    for (const a of all(w)) if (a.kind !== 'me') a.strollAt = Infinity;
    w.until(() => c.flock !== null, 40);
    const n = c.flock!.birds.length;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(3);
    w.until(() => c.flock!.birds.every((q) => q.mode !== 'comes'), 5);
    expect(w.props('birdSit')).toHaveLength(n);
    const modes = new Set<string>();
    const s = w.until(() => {
      for (const q of c.flock?.birds ?? []) {
        modes.add(q.mode);
        expect(dist(q, b)).toBeLessThan(b.r + 0.4);
        expect(dist(q, LIDS[k]!)).toBeGreaterThan(0.25);
      }
      return c.flock === null;
    }, BIRDS_STAY_S[1] + 5);
    expect(s).toBeLessThan(BIRDS_STAY_S[1]);
    expect(modes).toEqual(new Set(['sits', 'pecks', 'hops']));
    // eaten up
    w.run(4);
    expect(c.crumbs).toHaveLength(0);
    expect(w.props('birdSit')).toHaveLength(0);
    expect(w.props('crumbs')).toHaveLength(0);
  });
  it('without birds the crumbs are gone after a while', () => {
    const w = world(9, 3);
    const c = eaten(w, 0.95);
    expect(c.crumbs[0]!.birds).toBe(Infinity);
    const s = w.until(() => c.crumbs.length === 0, CRUMBS_S + 5);
    expect(s).toBeGreaterThan(10);
    expect(c.flock).toBeNull();
  });
  it('off they go when somebody comes near, or is touched', () => {
    for (const how of ['near', 'touch'] as const) {
      const w = world(9, 3);
      const c = eaten(w, ...mix);
      for (const a of all(w)) a.strollAt = Infinity;
      w.until(() => c.flock !== null && c.flock.birds.every((q) => q.mode !== 'comes'), 45);
      const f = c.flock!;
      const at = { ...f.birds[0]! };
      if (how === 'touch') {
        const t = w.touches().filter((q) => q.kind === 'birds');
        expect(t).toHaveLength(f.birds.length);
        expect(w.sim.touch('birds', t[0]!.index, t[0]!.x, t[0]!.z)).toBe(true);
        expect(c.flock).toBeNull();
      } else {
        w.sim.walkMe(at.x, at.z);
        w.until(() => c.flock === null, 25);
        expect(Math.min(...f.birds.map((q) => dist(q, w.me)))).toBeLessThan(SCARED + 0.1);
        expect(Math.min(...f.birds.map((q) => dist(q, w.me)))).toBeGreaterThan(SCARED - 0.4);
      }
      expect(w.props('bird').length + w.props('birdSit').length).toBeGreaterThanOrEqual(f.birds.length);
      w.run(3);
      expect(c.away).toHaveLength(0);
    }
  });
  it('a single bird sits down now and then on a bench, the arch or a post, and stays for a while', () => {
    const w = world(4, 5);
    const c = inside(w);
    const kinds = new Set<string>();
    const gaps: number[] = [];
    let [last, was] = [w.now, false];
    w.run(3000, () => {
      w.sim.attend(w.now);
      if (c.lone && !was) {
        gaps.push(w.now - last);
        last = w.now;
        kinds.add(c.lone.p.kind);
      }
      was = c.lone !== null;
    }, 0.1);
    expect(gaps.length).toBeGreaterThan(8);
    for (const g of gaps) expect(g).toBeGreaterThan(PERCH_EVERY_MS[0] - 1000);
    expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeLessThan(PERCH_EVERY_MS[1] + 30_000);
    expect(kinds.size).toBeGreaterThan(1);
    expect(PERCH_EVERY_ALONE_MS[0]).toBeGreaterThan(PERCH_EVERY_MS[1]);
    expect(new Set(PERCH_PLACES.map((p) => p.kind))).toEqual(new Set(['bench', 'arch', 'post']));
  }, 60_000);
  it('on a bench it makes room for one, and flies when both sit there', () => {
    const w = world(0, 5);
    w.come([]);
    const c = inside(w);
    w.run(0.1);
    // a bench, its first end
    luck(w, 0.01);
    c.perchAt = 0;
    w.run(2.5);
    expect(c.lone?.p.kind).toBe('bench');
    luck(w, 0.9);
    const b = BENCHES[c.lone!.p.bench]!;
    const { end } = c.lone!;
    const from = { ...c.lone!.bird };
    expect(from.y).toBeGreaterThan(0.8);
    // I sit down at its end
    const right = { x: Math.cos(b.yaw), z: -Math.sin(b.yaw) };
    const side = end === 0 ? 0.32 : -0.32;
    const spot = { id: 'here', x: b.x + right.x * side, z: b.z + right.z * side, yaw: b.yaw, seat: 'bench' as const };
    const sit = (a: Actor, s: typeof spot): void => void Object.assign(a, { to: s, spot: s, x: s.x, z: s.z, way: [] });
    sit(w.me, spot);
    (chains(w) as unknown as { perch(may: boolean): void }).perch(true);
    expect(c.lone!.end).toBe(1 - end);
    expect(c.lone!.bird.mode).toBe('hops');
    // the middle of it takes both
    sit(w.me, { ...spot, x: b.x, z: b.z });
    (chains(w) as unknown as { perch(may: boolean): void }).perch(true);
    expect(c.lone).toBeNull();
    expect(PERCH_STAYS_S[0]).toBeGreaterThan(30);
  });
});

describe('put down at the pond (F3)', () => {
  const at = { x: POND.x + POND.rx + 0.75, z: POND.z - 0.6 };
  function put(w: World, a: Actor, p: { x: number; z: number }): void {
    expect(w.sim.lift(a.id)).toBe(true);
    w.sim.carry(p.x, p.z);
    w.run(0.5);
    w.sim.drop();
  }
  it('they pat their clothes, find the ducks, crouch and watch; one comes nearer; then they go home', () => {
    const w = world(6, 3);
    luck(w, 0.3);
    const a = w.a(resident('p1').id);
    put(w, a, at);
    const c = inside(w);
    w.until(() => c.found !== null, 5);
    expect(c.found!.a).toBe(a);
    w.until(() => Pastimes.there(a)?.pose === 'crouch', 6);
    const near = Math.min(...ducks(w).list.map((d) => dist(d, a)));
    // toward the water
    expect(Math.cos(a.yaw - Math.atan2(POND.x - a.x, POND.z - a.z))).toBeGreaterThan(0.7);
    const s = w.until(() => Pastimes.there(a)?.pose !== 'crouch', 12);
    expect(s).toBeGreaterThan(WATCH_S[0] - 0.5);
    expect(s).toBeLessThan(WATCH_S[1] + 0.5);
    expect(Math.min(...ducks(w).list.map((d) => dist(d, a)))).toBeLessThan(near);
    w.until(() => !a.play && a.spot === a.goal, 40);
    expect(c.found).toBeNull();
    // put down there again at once: they know the ducks by now
    put(w, a, at);
    w.run(3);
    expect(c.found).toBeNull();
    w.run(FINDS_AGAIN_MS / 1000);
    put(w, a, at);
    w.until(() => c.found !== null, 5);
  });
  it('not elsewhere, not who has something to do, and never me', () => {
    const w = new World([agent('busy'), agent('free', idle)], true, names(3), 3);
    w.sim.settle();
    luck(w, 0.3);
    const c = inside(w);
    expect(w.sim.lift(w.me.id)).toBe(false);
    for (const [a, p] of [[w.a('free'), { x: 5, z: 3 }], [w.a('busy'), at]] as const) {
      put(w, a, p);
      w.run(4, () => void expect(c.found, a.id).toBeNull());
    }
  });
  it('work comes in between: they get up and go at once', () => {
    const w = new World([agent('free', idle)], true, names(2), 3);
    w.sim.settle();
    luck(w, 0.3);
    const a = w.a('free');
    put(w, a, at);
    w.until(() => Pastimes.there(a)?.pose === 'crouch', 10);
    w.now_('free', { status: 'working', activity: 'writing' });
    w.run(0.1);
    expect(a.play).toBeNull();
    expect(inside(w).found).toBeNull();
    w.until(() => a.spot === a.home, 30);
  });
});

describe('softly past a sleeper (F4)', () => {
  const hushed = (w: World): Set<Actor> => (plays(w) as unknown as { hushed: Set<Actor> }).hushed;
  it('I go slower and on my toes near them, and as before further on', () => {
    const w = world();
    w.run(1);
    const o = naps(w).find((a) => Math.hypot(a.x - TREE.x, a.z - TREE.z) < 2.6 && a.spot!.seat !== 'ground')!;
    const out = { x: o.x + ((o.x - TREE.x) / dist(o, TREE)) * 0.95, z: o.z + ((o.z - TREE.z) / dist(o, TREE)) * 0.95 };
    w.sim.walkMe(out.x, out.z);
    const v = { near: 0, far: 0 };
    let [arms, n] = [0, 0];
    w.until(() => {
      const d = Math.min(...naps(w).map((a) => dist(a, w.me)));
      if (d < 1.4 && hushed(w).has(w.me)) {
        n++;
        v.near = Math.max(v.near, n > 20 ? w.me.v : 0);
        arms = Math.max(arms, w.me.pose[P.hly]!);
      } else if (d > 2.2) v.far = Math.max(v.far, w.me.v);
      return n > 0 && w.me.v === 0;
    }, 30);
    expect(n).toBeGreaterThan(20);
    expect(v.near).toBeLessThan(1);
    expect(v.near).toBeGreaterThan(0.4);
    expect(v.far).toBeGreaterThan(v.near * 1.4);
    expect(arms).toBeGreaterThan(0);
    // back away from them it is over
    w.sim.walkMe(0, 6.5);
    w.until(() => !hushed(w).has(w.me) && w.me.v > 1.2, 30);
  });
  it('the foot that is down stays where it was put, with small steps, on the way in and out of it', () => {
    const w = world();
    const o = naps(w)[0]!;
    const foot = (a: Actor, i: 0 | 1): { x: number; y: number; z: number } => {
      const [sin, cos] = [Math.sin(a.yaw), Math.cos(a.yaw)];
      const [x, z] = [a.pose[P.flx + i * 3]! * a.scale, a.pose[P.flz + i * 3]! * a.scale];
      return { x: a.x + x * cos + z * sin, y: a.pose[P.fly + i * 3]!, z: a.z - x * sin + z * cos };
    };
    w.sim.walkMe(o.x + 1.0, o.z + 0.9);
    let [low, soft, steps, metres] = [-1, 0, 0, 0];
    let was = [foot(w.me, 0), foot(w.me, 1)];
    const look = (): void => {
      const now = [foot(w.me, 0), foot(w.me, 1)];
      const down = now[0]!.y === now[1]!.y ? -1 : now[0]!.y < now[1]!.y ? 0 : 1;
      if (down >= 0 && down === low) expect(dist(now[down]!, was[down]!)).toBeLessThan(1e-3);
      if (hushed(w).has(w.me) && w.me.v > 0) {
        soft++;
        metres += w.me.v / 60;
        if (down !== low) steps++;
      }
      [low, was] = [down, now];
    };
    w.run(12, look, 1 / 60);
    w.sim.walkMe(0, 6.5);
    w.run(8, look, 1 / 60);
    expect(soft).toBeGreaterThan(60);
    // more steps to a metre than anybody else takes (about two)
    expect(steps / metres).toBeGreaterThan(2.8);
  });
  it('not on the second screen: everybody goes as before there', () => {
    const w = world();
    w.sim.leisure(false);
    const o = naps(w).find((a) => Math.hypot(a.x - TREE.x, a.z - TREE.z) < 2.6 && a.spot!.seat !== 'ground')!;
    w.sim.walkMe(o.x + ((o.x - TREE.x) / dist(o, TREE)) * 0.95, o.z + ((o.z - TREE.z) / dist(o, TREE)) * 0.95);
    let near = Infinity;
    w.until(() => {
      near = Math.min(near, ...naps(w).map((a) => dist(a, w.me)));
      expect(hushed(w).size).toBe(0);
      return w.me.spot !== null;
    }, 30);
    expect(near).toBeLessThan(1.4);
  });
  it('who has to come to me, or carries something, goes as ever', () => {
    const w = new World([agent('a', idle)], true, names(9), 2);
    w.sim.settle();
    const a = w.a('a');
    w.now_('a', waiting);
    w.until(() => {
      expect(hushed(w).has(a)).toBe(false);
      return a.spot !== null && a.spot === a.goal;
    }, 40);
  });
});

describe('stones and ducks (F5)', () => {
  it('a stone touches the water two to four times, one ring each, and the ducks near it get out of the way', () => {
    const touches = new Set<number>();
    let shied = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = world(6, seed, 'stones');
      const { throws } = plays(w).pastimes as unknown as { throws: { stones: { legs: unknown[] }[] } };
      const seen = new Set<object>();
      w.run(150, () => {
        for (const s of throws.stones) if (!seen.has(s)) seen.add(s);
        if (ducks(w).list.some((d) => d.hurry > 1)) shied++;
      });
      for (const s of seen) touches.add((s as { legs: unknown[] }).legs?.length ?? 0);
    }
    expect(Math.min(...touches)).toBeGreaterThanOrEqual(2);
    expect(Math.max(...touches)).toBeLessThanOrEqual(4);
    expect(touches.size).toBeGreaterThan(1);
    expect(shied).toBeGreaterThan(0);
  }, 60_000);
  it('a duck that was fed comes ashore now and then: they crouch, it eats, and goes back', () => {
    const w = world(6, 3, 'feed');
    luck(w, 0.1);
    const c = inside(w);
    w.until(() => c.beg !== null, 200);
    const { a, duck } = c.beg!;
    w.until(() => c.beg?.part === 2, 20);
    const d = ducks(w).list[duck]!;
    expect(water(d)).toBeGreaterThan(1);
    expect(dist(d, a)).toBeLessThan(1);
    expect(Pastimes.there(a)?.pose).toBe('crouch');
    expect(w.props('crumbs').some((p) => dist(p, d) < 0.5)).toBe(true);
    const at = w.now;
    w.until(() => c.beg === null, 10);
    // (nobody throws them anything else)
    plays(w).pastimes.only = 'sapling';
    w.until(() => ducks(w).list[duck]!.mode === 'round', 200);
    expect(water(ducks(w).list[duck]!)).toBeLessThan(1);
    // not again soon
    w.run(100, () => void expect(c.beg).toBeNull());
    expect(w.now - at).toBeLessThan(ASKS_AGAIN_MS);
  });
  it('they are called away: the duck turns round, and nothing is left of it', () => {
    const w = new World([agent('a', idle)], true, [], 3);
    w.sim.settle();
    plays(w).pastimes.only = 'feed';
    luck(w, 0.1);
    const c = inside(w);
    w.until(() => c.beg?.part === 1, 300);
    w.now_('a', waiting);
    w.run(0.2);
    expect(c.beg).toBeNull();
    w.until(() => w.a('a').spot === w.a('a').goal, 30);
    w.until(() => ducks(w).list.every((d) => d.mode === 'round'), 90);
  });
  it('from throwing stones on to feeding the ducks at the same place: it begins, and the park comes to rest', () => {
    const w = world(3, 1, 'stones');
    const a = ((): Actor => {
      const there = (): Actor | undefined => all(w).find((q) => Pastimes.there(q)?.what === 'stones');
      w.until(() => there() !== undefined, 120);
      return there()!;
    })();
    const { spot } = a;
    plays(w).pastimes.go(a, 'feed', spot!);
    w.run(0.2);
    expect(Pastimes.there(a)?.what).toBe('feed');
    w.until(() => !a.play, 200);
  });
});

describe('all of it', () => {
  /** everything at once, for a long time */
  function busy(seed: number, sec = 240, each?: (w: World) => void): string {
    const w = new World([agent('x'), agent('y', idle)], true, names(9), seed);
    w.sim.settle();
    let s = '';
    let k = 0;
    w.run(sec, () => {
      if (k++ % 60 === 0) {
        w.sim.attend(w.now);
        w.sim.touch('tree', 0, 0, 0);
        w.sim.touch('basket', k % 4, 0, 0);
        s += w.props().map((p) => `${p.kind} ${p.x.toFixed(3)} ${p.z.toFixed(3)}`).join();
      }
      each?.(w);
    });
    return s;
  }
  it('same seed, same story; another seed, another one', () => {
    expect(busy(4)).toBe(busy(4));
    expect(busy(4)).not.toBe(busy(5));
  }, 60_000);
  it('no more than two at the same time', () => {
    let most = 0;
    for (const seed of [1, 2, 3]) busy(seed, 400, (w) => void (most = Math.max(most, chains(w).playing)));
    expect(most).toBe(AT_ONCE);
  }, 90_000);
  it.each(['focus', 'reduced'] as const)('%s: nothing of it begins, and what goes on ends at once', (how) => {
    const w = world(9, 3);
    luck(w, 0.3);
    w.sim.touch('tree', 0, 0, 0);
    const c = inside(w);
    c.perchAt = 0;
    w.run(3);
    expect(chains(w).playing).toBeGreaterThan(0);
    const settle = (): void => {
      if (how === 'reduced') w.sim.settle();
    };
    w.calm = true;
    w.run(1 / 30);
    settle();
    w.run(8, settle);
    expect(chains(w).playing).toBe(0);
    c.perchAt = 0;
    w.run(20, () => {
      settle();
      w.sim.touch('tree', 0, 0, 0);
      expect(chains(w).playing).toBe(0);
      expect([...w.props('birdSit'), ...w.props('crumbs')]).toEqual([]);
    });
    expect(chains(w).busy).toBe(false);
  });
  it('nobody watches: nothing new begins', () => {
    const w = world(9, 3);
    w.run(1);
    w.sim.watching = false;
    luck(w, 0.3);
    inside(w).perchAt = 0;
    w.sim.touch('tree', 0, 0, 0);
    w.run(20);
    expect(chains(w).playing).toBe(0);
  });
  it('the clock set back by hours neither stops it nor makes it come all at once', () => {
    const w = world(4, 5);
    const c = inside(w);
    w.run(5);
    w.now -= 3 * 3_600_000;
    w.run(1);
    expect(c.perchAt! - w.now).toBeLessThan(PERCH_EVERY_ALONE_MS[1]);
    expect(c.perchAt! - w.now).toBeGreaterThan(PERCH_EVERY_MS[0] / 2);
  });
  it('nor does it keep the leaf, the crumbs, the birds or a duck waiting for hours', () => {
    const w = world(9, 3);
    const c = inside(w);
    luck(w, 0.3);
    w.sim.touch('tree', 0, 0, 0);
    w.until(() => c.leaf!.part === 'on', 5);
    w.sim.touch('basket', 1, 0, 0);
    luck(w, 0.8, 0.3, 0.6, 0.1, 0.95, 0.45);
    w.until(() => c.crumbs.length > 0, 150);
    ducks(w).list[0]!.till = w.now + 5000;
    const waits = (): number[] => [...(c.leaf ? [c.leaf.till, c.leaf.wakes, c.leaf.next] : []), ...c.crumbs.flatMap((q) => [q.birds, q.till]), ducks(w).list[0]!.till].filter(Number.isFinite).map((t) => t - w.now);
    const was = waits();
    expect(was.length).toBeGreaterThan(2);
    w.now -= 3 * 3_600_000;
    w.run(1 / 30);
    const is = waits();
    was.forEach((t, i) => expect(Math.abs(is[i]! - t)).toBeLessThan(600));
  });
  it('a bird that sits somewhere costs no more pictures than somebody at rest', () => {
    const w = new World([], true, []);
    w.sim.settle();
    const c = inside(w);
    w.run(0.1);
    luck(w, 0.55);
    c.perchAt = 0;
    w.until(() => c.lone !== null && c.lone.bird.mode !== 'comes', 6);
    luck(w, 0.55, 0.2, 0.7);
    w.run(1);
    w.run(30, () => {
      expect(w.sim.moving).toBe(false);
      expect(w.sim.life(w.now)).not.toBe('work');
    });
  });
});
