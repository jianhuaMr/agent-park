/**
 * The order of the park (docs/tasks/V012.md, D and "when the island is alive"): projects sit together
 * under their board, people come in by the arch and go out by the way out, I can sit where I like, and
 * nothing goes on when nobody watches.
 */
import { describe, expect, it } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { ME_ID } from '../../../../../src/renderer/src/engine/sim/presence';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { signFace } from '../../../../../src/renderer/src/engine/park/art/props';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';
import { ARCH, PARK_MAP, POND, WAY_OUT, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { ZONE_HOLD_MS } from '../../../../../src/renderer/src/engine/park/sim/zones';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Sign } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { agent, dist, idle, waiting, World, type Patch, Leisure } from './people';

/** somebody of project `key` */
const of = (key: string, id: string, patch: Patch = {}): AgentSnapshot => agent(id, { project: { key, cwd: `/${key}`, name: `${key}-name` }, ...patch });
const crew = (key: string, n: number, patch: Patch = {}): AgentSnapshot[] => Array.from({ length: n }, (_, i) => of(key, `${key}${i}`, patch));
const all = (w: World): Actor[] => [...w.sim.actors.values()];
const zoneOf = (a: Actor): string | undefined => PARK_MAP.zones.find((z) => z.seats.some((s) => s.id === a.home?.id))?.id;
const signs = (w: World): Sign[] => {
  const out: Sign[] = [];
  w.sim.signs(out);
  return out.map((s) => ({ ...s }));
};
/** the park as it stands once everybody is where they belong */
const settled = (people: AgentSnapshot[], rest: string[] = []): World => {
  const w = new World(people, true, rest);
  // (colleagues without a session come in one by one)
  if (rest.length) w.run(2.5 * rest.length);
  w.sim.settle();
  return w;
};
/** a step with less motion, as the engine makes it: only what has come of it is shown */
const calmly = (w: World): void => {
  w.calm = true;
  w.now += 1000 / 60;
  w.sim.step(1 / 60, w.now, true);
  w.sim.settle();
};

describe('the map', () => {
  const paths = new PathFinder(PARK_MAP);
  it('has a place for five projects: every seat can be walked to, and no two are one', () => {
    expect(PARK_MAP.zones.map((z) => [z.id, z.seats.length])).toEqual([['long', 9], ['round0', 4], ['round1', 4], ['glade0', 4], ['glade1', 4]]);
    const seats = PARK_MAP.zones.flatMap((z) => z.seats);
    expect(new Set(seats.map((s) => s.id)).size).toBe(seats.length);
    for (const s of seats) {
      // from the arch to a point beside it
      const near = paths.nearestOpen(s.x, s.z);
      expect(near, s.id).not.toBeNull();
      expect(Math.hypot(near![0] - s.x, near![1] - s.z), s.id).toBeLessThan(1.2);
      expect(paths.find(PARK_MAP.gate!.inside, near!), s.id).not.toBeNull();
      for (const o of [...seats, ...PARK_MAP.teams.flat(), ...PARK_MAP.leisure, ...PARK_MAP.naps, PARK_MAP.me!]) if (o !== s && o.id !== s.id) expect(Math.hypot(o.x - s.x, o.z - s.z), `${s.id} ${o.id}`).toBeGreaterThan(0.55);
    }
    // my own seat is none of them
    expect(seats.some((s) => s.id === PARK_MAP.me!.id)).toBe(false);
  });
  it('has one way in and one way out, at two ends of the island, both open all the way', () => {
    const { gate, exit } = PARK_MAP;
    expect(Math.hypot(exit!.outside[0] - gate!.outside[0], exit!.outside[1] - gate!.outside[1])).toBeGreaterThan(12);
    expect(exit).toEqual(WAY_OUT);
    for (const p of [exit!.inside, exit!.outside, gate!.inside, gate!.outside, ARCH]) expect(paths.isOpen(...p)).toBe(true);
    expect(paths.find(PARK_MAP.gate!.inside, exit!.inside)).not.toBeNull();
    expect(paths.clear(exit!.inside, exit!.outside)).toBe(true);
    // the widget has neither projects nor a way out
    expect([WIDGET_MAP.exit, WIDGET_MAP.zones, WIDGET_MAP.perches]).toEqual([null, [], []]);
  });
});

describe('a project', () => {
  it('sits together, the larger one at the larger table, each under one board with its name', () => {
    const w = settled([...crew('c', 2), ...crew('a', 5), of('d', 'd0'), ...crew('b', 3)]);
    for (const [key, zone] of [['a', 'long'], ['b', 'round0'], ['c', 'round1'], ['d', 'glade0']] as const) for (const a of all(w)) if (a.snap.project.key === key && a !== w.me) expect(zoneOf(a), a.id).toBe(zone);
    const s = signs(w);
    expect(s.map((q) => q.text).sort()).toEqual(['a-name', 'b-name', 'c-name', 'd-name']);
    for (const q of s) {
      const z = PARK_MAP.zones.find((o) => `${o.id === 'long' ? 'a' : o.id === 'round0' ? 'b' : o.id === 'round1' ? 'c' : 'd'}-name` === q.text && ['long', 'round0', 'round1', 'glade0'].includes(o.id))!;
      expect([q.x, q.z]).toEqual([z.sign.x, z.sign.z]);
      expect(q.y).toBeCloseTo(z.sign.y + signFace(q.tint).y);
    }
    // a board for each, standing where the words are, and nobody sits in one
    const boards = w.props('sign');
    expect(boards.length).toBe(4);
    for (const b of boards) {
      expect(b.fade).toBe(0);
      expect(s.some((q) => q.x === b.x && q.z === b.z && q.tint === b.tint && Math.abs(q.y - b.y - signFace(b.tint).y) < 1e-9)).toBe(true);
      for (const a of all(w)) expect(dist(a, b), a.id).toBeGreaterThan(0.3);
    }
    // my seat is where it always was
    expect(w.me.home).toBe(PARK_MAP.me);
  });
  it('is the same picture for the same people, in whatever order they are told', () => {
    const people = [...crew('c', 2), ...crew('a', 5), of('d', 'd0'), ...crew('b', 3)];
    const seats = (w: World): string[] => all(w).map((a) => `${a.id}:${a.home?.id}`).sort();
    expect(seats(settled(people))).toEqual(seats(settled(people)));
    expect(signs(settled(people))).toEqual(signs(settled(people)));
    // (the first there picks first among equals: so the order of two of a size does count, the rest does not)
    expect(seats(settled([...people].reverse())).filter((s) => /^[ad]/.test(s))).toEqual(seats(settled(people)).filter((s) => /^[ad]/.test(s)));
  });
  it('keeps its place when others come, and nobody changes seats because of them', () => {
    const w = settled(crew('a', 2));
    const before = all(w).map((a) => [a, a.home] as const);
    w.set([...crew('a', 2), ...crew('b', 7)]);
    w.sim.settle();
    for (const [a, home] of before) expect(a.home).toBe(home);
    expect(zoneOf(w.a('a0'))).toBe('long');
    // seven do not fit at a round table: four sit there, the others on the grass, and nobody at the table of the first
    const b = all(w).filter((a) => a.snap.project.key === 'b');
    expect(b.filter((a) => zoneOf(a) === 'round0').length).toBe(4);
    expect(b.filter((a) => a.home?.id.startsWith('lawn')).length).toBe(3);
    expect(signs(w).map((s) => s.text).sort()).toEqual(['a-name', 'b-name']);
  });
  it('has its place kept for ten minutes after the last one went, then it is free', () => {
    const w = settled(crew('a', 3));
    w.set([]);
    w.run(30);
    expect(signs(w)).toEqual([]);
    expect(w.props('sign')).toEqual([]);
    // somebody else comes: the long table is still kept
    w.set(crew('b', 2));
    w.sim.settle();
    expect(zoneOf(w.a('b0'))).toBe('round0');
    // they are back in time: at their table
    w.set([...crew('b', 2), ...crew('a', 1)]);
    w.sim.settle();
    expect(zoneOf(w.a('a0'))).toBe('long');
    // gone for more than ten minutes: whoever comes then has it
    w.set(crew('b', 2));
    w.sim.settle();
    w.now += ZONE_HOLD_MS + 60_000;
    w.run(1);
    w.set([...crew('b', 2), ...crew('c', 2)]);
    w.sim.settle();
    expect(zoneOf(w.a('c0'))).toBe('long');
    expect(zoneOf(w.a('b0'))).toBe('round0');
  });
  it('goes back to the place the island remembers, if that is free', () => {
    const w = new World([], true);
    w.sim.preferZone = (key) => (key === 'a' ? 'glade1' : key === 'b' ? 'no such place' : undefined);
    w.set([...crew('a', 2), ...crew('b', 2)]);
    w.sim.settle();
    expect(zoneOf(w.a('a0'))).toBe('glade1');
    expect(zoneOf(w.a('b0'))).toBe('long');
  });
  it('of a lead with helpers stays on the blanket, and the board stands beside it', () => {
    const w = settled([of('a', 'lead'), of('a', 'h0', { kind: 'subagent', parentId: 'lead' }), of('a', 'h1', { kind: 'subagent', parentId: 'lead' }), ...crew('b', 2)]);
    expect(w.a('lead').spot?.id).toBe('team00');
    expect(w.a('h0').spot?.id).toMatch(/^team0/);
    // the table goes to the others
    expect(zoneOf(w.a('b0'))).toBe('long');
    const s = signs(w).find((q) => q.text === 'a-name')!;
    expect(Math.hypot(s.x - w.a('lead').x, s.z - w.a('lead').z)).toBeLessThan(2.6);
    expect(s.y).toBeCloseTo(signFace(s.tint).y);
    for (const a of all(w)) expect(dist(a, s), a.id).toBeGreaterThan(0.35);
    // with somebody of the project at a table, the board is there
    w.set([of('a', 'lead'), of('a', 'h0', { kind: 'subagent', parentId: 'lead' }), ...crew('b', 2), of('a', 'a9')]);
    w.sim.settle();
    expect(zoneOf(w.a('a9'))).toBe('round0');
    const t = signs(w).find((q) => q.text === 'a-name')!;
    expect([t.x, t.z]).toEqual([PARK_MAP.zones[1]!.sign.x, PARK_MAP.zones[1]!.sign.z]);
  });
  it('is not where colleagues with nothing to do sit: they have the benches, the tree and the grass', () => {
    const rest = Array.from({ length: 10 }, (_, i) => `r${i}`);
    const w = settled(crew('a', 2), rest);
    const seats = new Set(PARK_MAP.zones.flatMap((z) => z.seats.map((s) => s.id)));
    const free = all(w).filter((a) => a.kind === 'resident');
    expect(free.length).toBe(10);
    for (const a of free) expect(seats.has(a.spot!.id), `${a.id} at ${a.spot!.id}`).toBe(false);
    // nor does a project of people who are all free get a board
    w.set([...crew('a', 2), ...crew('z', 2, idle)]);
    w.sim.settle();
    expect(signs(w).map((s) => s.text)).toEqual(['a-name']);
  });
  it('shows its board softly when it comes and when it goes, and at once with less motion', () => {
    const w = settled(crew('a', 1));
    w.set([...crew('a', 1), ...crew('b', 1)]);
    const fades: number[] = [];
    w.run(12, () => {
      const b = w.props('sign').find((p) => Math.hypot(p.x - PARK_MAP.zones[1]!.sign.x, p.z - PARK_MAP.zones[1]!.sign.z) < 1e-6);
      if (b) fades.push(b.fade);
    });
    expect(fades[0]).toBeGreaterThan(0.8);
    expect(fades.at(-1)).toBe(0);
    for (let i = 1; i < fades.length; i++) expect(fades[i - 1]! - fades[i]!).toBeLessThan(0.15);
    expect(w.sim.moving).toBe(false);
  });
});

describe('coming in', () => {
  /** how long somebody stood under the arch, and how they stood */
  const arrival = (w: World, id: string, max = 20): { stood: number; washed: number[]; looked: number; at: [number, number] | null } => {
    const out = { stood: 0, washed: [] as number[], looked: 0, at: null as [number, number] | null };
    w.run(max, () => {
      const a = w.sim.actors.get(id);
      if (!a || a.outside) return;
      out.washed.push(a.wash);
      if (a.play?.kind === 'arrive' && a.spot?.id === 'arch') {
        out.stood += 1 / 30;
        out.at = [a.x, a.z];
        out.looked = Math.max(out.looked, Math.abs(a.pose[P.headY]! + a.pose[P.torsoY]!));
      }
      return a.spot !== null && a.spot === a.home;
    });
    return out;
  };
  it('is through the arch: out of the paper, a short stop and a look around, then to the seat', () => {
    const w = settled(crew('a', 1));
    w.set([...crew('a', 1), of('a', 'n')]);
    expect(w.a('n').outside).toBe(true);
    const r = arrival(w, 'n');
    expect(r.at && Math.hypot(r.at[0] - ARCH[0], r.at[1] - ARCH[1])).toBeLessThan(0.05);
    expect(r.stood).toBeGreaterThan(0.45);
    expect(r.stood).toBeLessThan(0.8);
    expect(r.looked).toBeGreaterThan(0.2);
    // paper at first, all there before the arch is reached, never a jump
    expect(r.washed[0]).toBeGreaterThan(0.9);
    expect(r.washed.at(-1)).toBe(0);
    for (let i = 1; i < r.washed.length; i++) {
      expect(r.washed[i]!).toBeLessThanOrEqual(r.washed[i - 1]!);
      expect(r.washed[i - 1]! - r.washed[i]!).toBeLessThan(0.08);
    }
    expect(w.a('n').spot).toBe(w.a('n').home);
    expect(zoneOf(w.a('n'))).toBe('long');
  });
  it('takes two seconds the first time somebody is here', () => {
    const w = settled(crew('a', 1));
    const asked: [string, string | null | undefined][] = [];
    w.sim.newcomer = (id, staffId) => (asked.push([id, staffId]), id === 'new');
    w.set([...crew('a', 1), of('a', 'new', { staffId: 's-new' })]);
    const first = arrival(w, 'new');
    expect(first.stood).toBeGreaterThan(1.85);
    expect(first.stood).toBeLessThan(2.2);
    expect(asked).toEqual([['new', 's-new']]);
    w.set([...crew('a', 1), of('a', 'new', { staffId: 's-new' }), of('a', 'old')]);
    expect(arrival(w, 'old').stood).toBeLessThan(0.8);
  });
  it('is without a stop for who waits for me, and for helpers', () => {
    const w = settled(crew('a', 1));
    w.set([...crew('a', 1), of('a', 'w', waiting)]);
    expect(arrival(w, 'w', 8).stood).toBe(0);
    w.set([...crew('a', 1), of('a', 'w', waiting), of('a', 'h', { kind: 'subagent', parentId: 'a0' })]);
    expect(arrival(w, 'h', 12).stood).toBe(0);
    expect(w.a('h').spot?.id).toMatch(/^team/);
  });
  it('is one at a time: nobody comes while somebody stands under the arch', () => {
    const w = settled(crew('a', 1));
    w.set([...crew('a', 1), ...crew('n', 4)]);
    let most = 0;
    w.run(14, () => {
      const under = all(w).filter((a) => !a.outside && (a.play?.kind === 'arrive' || a.to?.id === 'arch'));
      most = Math.max(most, under.length);
    });
    expect(most).toBe(1);
    expect(all(w).some((a) => a.outside)).toBe(false);
  });
  it('is at once, without any of it, with less motion', () => {
    const w = settled(crew('a', 1));
    w.calm = true;
    w.set([...crew('a', 1), of('a', 'n')]);
    calmly(w);
    expect(w.sim.moving).toBe(false);
    expect(w.a('n').spot).toBe(w.a('n').home);
    expect(w.a('n').wash).toBe(0);
    expect(w.a('n').play).toBeNull();
  });
});

describe('going', () => {
  it('is by the way out: a wave to the others, the walk, a look back, and into the paper', () => {
    const w = settled(crew('a', 3));
    const a = w.a('a2');
    const from = { x: a.x, z: a.z };
    w.set(crew('a', 2));
    expect(a.leaving).toBe(true);
    const parts: number[] = [];
    const washed: number[] = [];
    let [waved, back, last] = [0, 0, { x: a.x, z: a.z }];
    const [ox, oz] = WAY_OUT.outside;
    w.run(40, () => {
      if (!all(w).includes(a)) return true;
      const p = a.play?.kind === 'leave' ? a.play.part : -1;
      if (parts.at(-1) !== p) parts.push(p);
      washed.push(a.wash);
      if (p === 0) {
        waved += 1 / 30;
        // still at the seat, an arm up
        expect(dist(a, from)).toBeLessThan(0.6);
        expect(Math.max(a.pose[P.hly]!, a.pose[P.hry]!)).toBeGreaterThan(0.75);
      }
      if (p === 2) {
        back += 1 / 30;
        expect(Math.hypot(a.x - WAY_OUT.inside[0], a.z - WAY_OUT.inside[1])).toBeLessThan(0.1);
      }
      last = { x: a.x, z: a.z };
      return false;
    });
    expect(parts).toEqual([0, 1, 2, 3]);
    expect(waved).toBeGreaterThan(1);
    expect(waved).toBeLessThan(1.6);
    expect(back).toBeGreaterThan(0.6);
    expect(back).toBeLessThan(1.2);
    // gone at the end of the path, as paper; never by the arch
    expect(all(w)).not.toContain(a);
    expect(Math.hypot(last.x - ox, last.z - oz)).toBeLessThan(0.15);
    expect(washed.at(-1)).toBeGreaterThan(0.85);
    expect(washed.slice(0, washed.length >> 1).every((v) => v === 0)).toBe(true);
    for (let i = 1; i < washed.length; i++) expect(washed[i]! - washed[i - 1]!).toBeLessThan(0.1);
    expect(w.sim.moving).toBe(false);
  });
  it('is by the way out also for who was on their last steps to somewhere: nobody vanishes where they stand', () => {
    const w = settled(crew('a', 2));
    w.set([...crew('a', 2), of('a', 'n')]);
    const a = w.a('n');
    w.until(() => a.to !== null && a.to === a.home && a.v > 0 && dist(a, a.to) < 0.1, 40);
    // less of the way is left than they need to stop
    a.way = [[a.x + 0.005, a.z]];
    w.set(crew('a', 2));
    let last = { x: a.x, z: a.z };
    w.until(() => {
      if (!all(w).includes(a)) return true;
      last = { x: a.x, z: a.z };
      return false;
    }, 40);
    expect(Math.hypot(last.x - WAY_OUT.outside[0], last.z - WAY_OUT.outside[1])).toBeLessThan(0.15);
  });
  it.each([0, 1, 2])('back before they are gone (part %i of the goodbye): they go to their place, and all is quiet again', (part) => {
    const w = settled(crew('a', 3));
    const a = w.a('a2');
    w.set(crew('a', 2));
    w.until(() => a.play?.kind === 'leave' && a.play.part === part, 60);
    w.set(crew('a', 3));
    expect(a.play).toBeNull();
    w.until(() => a.spot !== null && a.spot === a.goal, 60);
    w.run(5);
    expect(w.sim.moving).toBe(false);
  });
  it('looks back at the island: the head turns over the shoulder toward the middle', () => {
    const w = settled(crew('a', 2));
    const a = w.a('a1');
    w.set(crew('a', 1));
    w.until(() => a.play?.kind === 'leave' && a.play.part === 2, 40);
    w.run(0.6);
    // where they look: the way they stand and what the head and the body add
    const looks = a.yaw + a.pose[P.headY]! + a.pose[P.torsoY]!;
    const toIsland = Math.atan2(-a.x, -a.z);
    expect(Math.abs(turn(looks, toIsland))).toBeLessThan(0.9);
  });
  it('is without the wave when nobody is near to wave to, and without anything for helpers', () => {
    const w = settled([of('a', 'lead'), of('a', 'h', { kind: 'subagent', parentId: 'lead' })]);
    const h = w.a('h');
    w.set([of('a', 'lead')]);
    let played = false;
    w.run(30, () => {
      if (h.play?.kind === 'leave') played = true;
      return !all(w).includes(h);
    });
    expect(played).toBe(false);
    expect(all(w)).not.toContain(h);
    // alone in the park (I am not there): no wave, the look back stays
    const v = new World([of('a', 'x')], false);
    v.sim.settle();
    const x = v.a('x');
    v.set([]);
    const parts = new Set<number>();
    v.run(40, () => {
      if (x.play?.kind === 'leave') parts.add(x.play.part);
      return !all(v).includes(x);
    });
    expect([...parts].sort()).toEqual([1, 2, 3]);
  });
  it('is at once with less motion', () => {
    const w = settled(crew('a', 2));
    w.calm = true;
    w.set(crew('a', 1));
    calmly(w);
    expect(w.sim.actors.has('a1')).toBe(false);
    expect(w.sim.moving).toBe(false);
  });
});

describe('when nobody watches', () => {
  /** somebody new who is past the arch and walks to the seat */
  const walker = (w: World): Actor => {
    w.set([...crew('a', 2), of('a', 'n')]);
    w.until(() => !w.a('n').outside && !w.a('n').play && w.a('n').v > 1, 10);
    return w.a('n');
  };
  it('everybody stops where they are within three seconds, and nothing begins', () => {
    const w = settled(crew('a', 2), ['r0', 'r1', 'r2']);
    const n = walker(w);
    w.sim.live(false);
    w.run(2.95);
    expect(w.sim.moving).toBe(false);
    expect(w.sim.life(w.now)).toBe('none');
    // on the way, not at the seat: as somebody who stands
    expect(n.spot).toBeNull();
    expect(n.v).toBe(0);
    expect(n.pose[P.hipY]).toBeGreaterThan(0.55);
    const at = all(w).map((a) => [a, a.x, a.z, a.yaw, [...a.pose]] as const);
    w.run(300, () => {
      expect(w.sim.moving).toBe(false);
      expect(w.sim.life(w.now)).toBe('none');
    }, 1 / 4);
    for (const [a, x, z, yaw, pose] of at) expect([a.x, a.z, a.yaw, [...a.pose]], a.id).toEqual([x, z, yaw, pose]);
    expect(all(w).some((a) => a.play?.kind === 'stroll')).toBe(false);
    // it goes on where it stopped
    w.sim.live(true);
    expect(w.sim.moving).toBe(true);
    expect(dist(n, { x: at.find((q) => q[0] === n)![1], z: at.find((q) => q[0] === n)![2] })).toBe(0);
    let far = 0;
    let was = { x: n.x, z: n.z };
    w.until(() => {
      far = Math.max(far, dist(n, was));
      was = { x: n.x, z: n.z };
      return n.spot === n.home;
    }, 40);
    // walked all the way, no jump
    expect(far).toBeLessThan(0.1);
  });
  it('a walker comes to a halt softly, and looked at again in time nothing has happened', () => {
    const w = settled(crew('a', 2));
    const n = walker(w);
    w.sim.live(false);
    // not yet: the first moments go on as before
    w.run(1);
    expect(n.v).toBeGreaterThan(1);
    const v: number[] = [];
    w.run(1.9, () => void v.push(n.v), 1 / 60);
    expect(v.at(-1)).toBe(0);
    for (let i = 1; i < v.length; i++) expect(v[i - 1]! - v[i]!).toBeLessThan(0.2);
    const u = settled(crew('a', 2));
    const m = walker(u);
    u.sim.live(false);
    u.run(1);
    u.sim.live(true);
    u.run(1, () => expect(m.v).toBeGreaterThan(1));
  });
  it('what the states say is shown at once, without anybody walking: nobody saw the way', () => {
    const w = settled(crew('a', 2));
    w.sim.live(false);
    w.run(10);
    // somebody waits for me, somebody new has come, somebody has gone
    w.set([of('a', 'a1', { ...waiting, statusSince: w.now }), of('a', 'new')]);
    w.run(1 / 30);
    expect(w.sim.moving).toBe(false);
    expect(w.sim.life(w.now)).toBe('none');
    expect(w.a('a1').level).toBe('waiting');
    expect(w.a('a1').spot?.id).toMatch(/^ask/);
    expect(w.a('new').spot).toBe(w.a('new').home);
    expect(w.a('new').wash).toBe(0);
    expect(w.sim.actors.has('a0')).toBe(false);
    // looked at again: there is nothing to catch up on
    w.sim.live(true);
    w.run(3);
    expect(w.sim.moving).toBe(false);
  });
  it('somebody in the hand is not left hanging', () => {
    const w = settled(crew('a', 2));
    expect(w.sim.lift('a0')).toBe(true);
    w.sim.carry(0, 4);
    w.sim.live(false);
    w.run(6);
    w.sim.drop();
    w.run(20);
    expect(w.a('a0').air).toBeNull();
    expect(w.sim.moving).toBe(false);
  });
});

describe('the rhythm of a free afternoon', () => {
  /** ten minutes: how often somebody set out for something else, and how many were under way for it at once */
  const tenMinutes = (n: number, attended: boolean, seed = 1): { gaps: number[]; most: number; still: number } => {
    const w = new World([], true, Array.from({ length: n }, (_, i) => `r${i}`), seed);
    w.sim.settle();
    w.run(5);
    const l = new Leisure();
    let [most, still, steps] = [0, 0, 0];
    w.run(600, () => {
      if (attended && steps % 100 === 0) w.sim.attend(w.now);
      steps++;
      l.step(w);
      most = Math.max(most, l.walking);
      if (!w.sim.moving) still++;
    }, 1 / 10);
    return { gaps: l.gaps, most, still: still / steps };
  };
  const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / l.length;
  it('with the pointer over the picture somebody finds something else to do every 20 to 40 seconds on average', () => {
    // three afternoons each: a single one has only some fifteen gaps, and its mean says little
    for (const n of [5, 10, 15]) {
      const days = [1, 2, 3].map((seed) => tenMinutes(n, true, seed));
      expect(mean(days.flatMap((r) => r.gaps)), `${n} people`).toBeGreaterThanOrEqual(20_000);
      expect(mean(days.flatMap((r) => r.gaps)), `${n} people`).toBeLessThanOrEqual(40_000);
      for (const r of days) expect(r.most, `${n} people`).toBeLessThanOrEqual(2);
    }
  });
  it('without it every 60 to 120 seconds, and never more than two walk for it at once', () => {
    for (const [n, seed] of [[5, 1], [10, 2], [15, 3]] as const) {
      const r = tenMinutes(n, false, seed);
      expect(mean(r.gaps), `${n} people`).toBeGreaterThanOrEqual(60_000);
      expect(mean(r.gaps), `${n} people`).toBeLessThanOrEqual(120_000);
      expect(r.most, `${n} people`).toBeLessThanOrEqual(2);
      // in between nobody and nothing goes anywhere
      expect(r.still, `${n} people`).toBeGreaterThan(0.5);
    }
  });
  it('is over thirty seconds after the pointer last moved', () => {
    const w = settled([]);
    w.sim.attend(w.now);
    expect(w.sim.attended(w.now + 29_999)).toBe(true);
    expect(w.sim.attended(w.now + 30_000)).toBe(false);
  });
  it('is nothing at all with less motion, and when nobody watches', () => {
    for (const how of ['calm', 'unwatched'] as const) {
      const w = new World([], true, ['r0', 'r1', 'r2', 'r3', 'r4']);
      w.sim.settle();
      if (how === 'calm') w.calm = true;
      else w.sim.live(false);
      w.run(5);
      let strolls = 0;
      w.run(600, () => {
        w.sim.attend(w.now);
        if (all(w).some((a) => a.play)) strolls++;
        expect(w.sim.moving, how).toBe(false);
      }, 1 / 4);
      expect(strolls, how).toBe(0);
    }
  });
});

describe('a place to sit', () => {
  const perch = (w: World, index: number, near?: { x: number; z: number }): boolean => {
    const l = w.touches().filter((t) => t.kind === 'perch' && t.index === index);
    const t = near ? [...l].sort((p, q) => dist(p, near) - dist(q, near))[0]! : l[0]!;
    return w.sim.touch('perch', index, t.x, t.z);
  };
  const sits = (w: World): boolean => w.me.spot?.id === 'mine' && w.me.v === 0;
  it('can be touched: both benches, the ring under the tree, every blanket, my own seat', () => {
    const w = settled(crew('a', 1));
    const l = w.touches().filter((t) => t.kind === 'perch');
    expect([...new Set(l.map((t) => t.index))].sort()).toEqual(PARK_MAP.perches.map((_, i) => i));
    expect(PARK_MAP.perches.map((p) => p.kind)).toEqual(['bench', 'bench', 'ring', 'blanket', 'blanket', 'blanket', 'blanket', 'seat']);
    // nothing of it while I am not there, or in the widget
    const v = new World(crew('a', 1), false);
    v.sim.settle();
    expect(v.touches().filter((t) => t.kind === 'perch')).toEqual([]);
    expect(v.sim.touch('perch', 0, 0, 0)).toBe(false);
  });
  it('is where I walk to and sit down, leaning back; after three minutes I go back to my seat', () => {
    for (const index of [0, 1, 2, 3, 6]) {
      const w = settled(crew('a', 1));
      const p = PARK_MAP.perches[index]!;
      expect(perch(w, index), p.kind).toBe(true);
      expect(w.sim.moving).toBe(true);
      w.until(() => sits(w), 40);
      w.run(1.5);
      const seat = p.seats.find((s) => Math.hypot(s.x - w.me.x, s.z - w.me.z) < 0.05);
      expect(seat, `${p.kind} ${index}`).toBeDefined();
      expect(Math.abs(turn(w.me.yaw, seat!.yaw))).toBeLessThan(0.05);
      // down: the hips are lower than those of somebody who stands
      expect(w.me.pose[P.hipY]).toBeLessThan(0.56);
      expect(w.sim.moving).toBe(false);
      // once more on the same: nothing
      expect(w.sim.touch('perch', index, seat!.x, seat!.z)).toBe(false);
      const from = w.now;
      w.run(178 - 1.5);
      expect(w.me.spot?.id).toBe('mine');
      w.run(4);
      expect(w.me.spot?.id).not.toBe('mine');
      w.until(() => w.me.spot === PARK_MAP.me, 40);
      expect(w.now - from).toBeGreaterThan(180_000);
    }
  });
  it('of my own takes me home at once', () => {
    const w = settled(crew('a', 1));
    expect(w.sim.touch('perch', 7, PARK_MAP.me!.x, PARK_MAP.me!.z)).toBe(false);
    perch(w, 0);
    w.until(() => sits(w), 40);
    expect(w.sim.touch('perch', 7, PARK_MAP.me!.x, PARK_MAP.me!.z)).toBe(true);
    w.until(() => w.me.spot === PARK_MAP.me, 40);
  });
  it('on a bench is the free side beside who sits there; two who sit there move apart and I sit between them', () => {
    const rest = Array.from({ length: 8 }, (_, i) => `r${i}`);
    const w = settled(crew('a', 1), rest);
    const on = (id: string): Actor | undefined => all(w).find((a) => a.spot?.id === id);
    const [b0] = PARK_MAP.perches;
    // one sits on the second bench only at one end
    const lone = PARK_MAP.perches.slice(0, 2).find((p) => [p.seats[0]!, p.seats[1]!].filter((s) => on(s.id)).length === 1);
    const full = PARK_MAP.perches.slice(0, 2).find((p) => [p.seats[0]!, p.seats[1]!].every((s) => on(s.id)));
    expect(full).toBeDefined();
    expect(lone).toBeDefined();
    if (lone) {
      const taken = lone.seats.slice(0, 2).find((s) => on(s.id))!;
      const free = lone.seats.slice(0, 2).find((s) => !on(s.id))!;
      // clicked right where the other one sits
      expect(w.sim.touch('perch', PARK_MAP.perches.indexOf(lone), taken.x, taken.z)).toBe(true);
      w.until(() => sits(w), 40);
      expect(Math.hypot(w.me.x - free.x, w.me.z - free.z)).toBeLessThan(0.05);
      expect(on(taken.id)!.spot).toBe(taken);
    }
    if (full) {
      const [l, r] = [on(full.seats[0]!.id)!, on(full.seats[1]!.id)!];
      const was = dist(l, r);
      expect(w.sim.touch('perch', PARK_MAP.perches.indexOf(full), full.seats[2]!.x, full.seats[2]!.z)).toBe(true);
      let near = Infinity;
      w.until(() => {
        near = Math.min(near, dist(w.me, l), dist(w.me, r));
        return sits(w);
      }, 40);
      w.run(1);
      expect(Math.hypot(w.me.x - full.seats[2]!.x, w.me.z - full.seats[2]!.z)).toBeLessThan(0.05);
      // they made room, each to their side, and nobody ever sat in somebody
      expect(dist(l, r)).toBeGreaterThan(was + 0.2);
      expect(near).toBeGreaterThan(0.4);
      expect(dist(w.me, l)).toBeGreaterThan(0.45);
      expect(dist(w.me, r)).toBeGreaterThan(0.45);
      // and still on the bench
      for (const o of [l, r]) expect(Math.hypot(o.x - full.seats[2]!.x, o.z - full.seats[2]!.z)).toBeLessThan(0.8);
      expect(w.sim.moving).toBe(false);
      // I get up: they move back
      w.sim.touch('perch', 7, 0, 0);
      w.until(() => w.me.spot === PARK_MAP.me, 40);
      w.run(3);
      // (unless one of them has gone for a walk in the meantime)
      for (const o of [l, r]) if (o.spot && !o.play) expect(Math.hypot(o.x - o.spot.x, o.z - o.spot.z)).toBeLessThan(0.01);
      expect([l, r].some((o) => o.spot !== null && !o.play)).toBe(true);
    }
    expect(b0!.seats.length).toBe(3);
  });
  it('is not taken from somebody who is on the way to it: then I stand beside it', () => {
    const w = settled(crew('a', 1));
    const [bench] = PARK_MAP.perches;
    // both ends are somebody's who is not there yet
    w.come(['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']);
    const coming = all(w).filter((a) => a.goal && bench!.seats.slice(0, 2).includes(a.goal));
    if (coming.length < 2) return;
    expect(w.sim.touch('perch', 0, bench!.seats[2]!.x, bench!.seats[2]!.z)).toBe(true);
    w.until(() => w.me.spot?.id === 'mine' && w.me.v === 0, 40);
    for (const s of bench!.seats) expect(Math.hypot(w.me.x - s.x, w.me.z - s.z)).toBeGreaterThan(0.3);
    expect(w.me.pose[P.hipY]).toBeGreaterThan(0.56);
  });
  it('on a blanket gets me a share from the basket', () => {
    const w = settled(crew('a', 1));
    const eats = (): boolean => w.me.play?.kind === 'picnic';
    // from my own seat the basket is for the others
    w.sim.touch('basket', 0, 0, 0);
    w.run(4);
    expect(eats()).toBe(false);
    w.run(60);
    perch(w, 3);
    w.until(() => sits(w), 40);
    w.run(1);
    expect(w.sim.touch('basket', 0, 0, 0)).toBe(true);
    w.until(eats, 6);
    expect(w.me.spot?.id).toBe('mine');
    w.until(() => !eats(), 120);
    // still sitting there, and the three minutes go on
    expect(w.me.spot?.id).toBe('mine');
    // the basket of another blanket is not for me
    const v = settled(crew('a', 1));
    perch(v, 3);
    v.until(() => sits(v), 40);
    v.sim.touch('basket', 1, 0, 0);
    v.run(4);
    expect(v.me.play?.kind).not.toBe('picnic');
  });
  it('is no place to hide: who waits for me comes to where I sit and stands in front of me', () => {
    const w = settled(crew('a', 2));
    perch(w, 0);
    w.until(() => sits(w), 40);
    w.set([of('a', 'a0'), of('a', 'a1', { ...waiting, statusSince: w.now })]);
    w.until(() => w.a('a1').spot?.id.startsWith('ask') === true, 30);
    // they have turned round by then
    w.run(0.5);
    const a = w.a('a1');
    expect(dist(a, w.me)).toBeLessThan(2.2);
    expect(dist(a, w.me)).toBeGreaterThan(0.6);
    expect(Math.abs(turn(a.yaw, Math.atan2(w.me.x - a.x, w.me.z - a.z)))).toBeLessThan(0.3);
    // not behind the back rest
    expect((a.x - w.me.x) * Math.sin(w.me.yaw) + (a.z - w.me.z) * Math.cos(w.me.yaw)).toBeGreaterThan(-0.2);
  });
});

describe('the bank of the pond', () => {
  it('is where I stand at the edge and look at the water, for a minute', () => {
    for (const deg of [0, 60, 140, 200, 300]) {
      const w = settled(crew('a', 1));
      const [u, v] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
      const [x, z] = [POND.x + u * POND.rx * 1.3, POND.z + v * POND.rz * 1.3];
      if (!w.sim.walkMe(x, z)) continue;
      w.until(() => w.me.spot?.id === 'mine' && w.me.v === 0, 40);
      w.run(1);
      const k = Math.hypot((w.me.x - POND.x) / POND.rx, (w.me.z - POND.z) / POND.rz);
      expect(k, `${deg}`).toBeGreaterThan(1.03);
      expect(k, `${deg}`).toBeLessThan(1.5);
      expect(Math.abs(turn(w.me.yaw, Math.atan2(POND.x - w.me.x, POND.z - w.me.z))), `${deg}`).toBeLessThan(0.05);
      expect(w.me.pose[P.hipY]).toBeGreaterThan(0.56);
      const from = w.now;
      w.until(() => w.me.spot !== null && w.me.spot.id !== 'mine' && w.me.spot === PARK_MAP.me, 120);
      expect(w.now - from).toBeGreaterThan(58_000);
      expect(w.now - from).toBeLessThan(100_000);
    }
  });
  it('is not the lawn further off: there I stand as I came', () => {
    const w = settled(crew('a', 1));
    expect(w.sim.walkMe(0, 4)).toBe(true);
    w.until(() => w.me.spot?.id === 'mine' && w.me.v === 0, 40);
    expect(Math.hypot(w.me.x, w.me.z - 4)).toBeLessThan(0.1);
  });
  it('still rings the water when the water itself is touched', () => {
    const w = settled(crew('a', 1));
    expect(w.sim.touch('pond', 0, POND.x, POND.z)).toBe(true);
    w.run(0.2);
    expect(w.props('ripple').length).toBeGreaterThan(0);
    expect(w.me.spot).toBe(PARK_MAP.me);
  });
});

describe('me', () => {
  it('is never sent home by the plans of the others while I sit somewhere', () => {
    const w = settled(crew('a', 1));
    w.sim.touch('perch', 2, 0, 0);
    w.until(() => w.me.spot?.id === 'mine' && w.me.v === 0, 40);
    const at = { x: w.me.x, z: w.me.z };
    w.set([...crew('a', 3), ...crew('b', 2)]);
    w.run(20);
    expect(dist(w.me, at)).toBeLessThan(0.01);
    expect(w.sim.actors.get(ME_ID)).toBe(w.me);
  });
});
