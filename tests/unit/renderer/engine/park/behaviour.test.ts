/** Places, ways and states: what went wrong when several things happen at once. All people made up. */
import { describe, expect, it } from 'vitest';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { FlagRows } from '../../../../../src/renderer/src/engine/park/sim/flags';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { DROP, PARK_MAP, ROUND, STROLLS, TABLE, type Spot } from '../../../../../src/renderer/src/engine/park/world/map';
import { PathFinder, WAYS_A_STEP } from '../../../../../src/renderer/src/engine/park/world/path';
import { ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { agent, delivered, dist, failed, idle, known, NOW, spread, steps, waiting, World } from './people';

type Agents = ReturnType<typeof agent>[];
const many = (n: number, id = 'a'): Agents => Array.from({ length: n }, (_, i) => agent(`${id}${String(i).padStart(2, '0')}`));
const kid = (id: string, parentId = 'lead'): Agents[number] => agent(id, { kind: 'subagent', parentId });
const resting = { status: 'resting', activity: 'none' } as const;
const all = (w: World): Actor[] => [...w.sim.actors.values()];
/** who can be seen, two by two */
const pairs = (w: World, f: (a: Actor, b: Actor) => void): void => {
  const l = all(w).filter((a) => !a.outside);
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) f(l[i]!, l[j]!);
};
/** the same person seen twice */
const twice = (w: World): boolean => {
  let two = false;
  pairs(w, (a, b) => {
    const [p, q] = [a, b].map((o) => (o.id.startsWith(residentId('')) ? o.id.slice(residentId('').length) : o.snap.staffId));
    if (p && p === q) two = true;
  });
  return two;
};
/** who was seen before something happened and is not there any more, although they are not at the way out */
const vanished = (w: World, f: () => void): string[] => {
  const seen = all(w).filter((a) => !a.outside);
  f();
  const [x, z] = PARK_MAP.exit!.outside;
  return seen.filter((a) => !all(w).includes(a) && dist(a, { x, z }) > 0.3).map((a) => a.id);
};

describe('nobody stays in the air', () => {
  it('not into the photo', () => {
    const w = new World([agent('a')]);
    w.run(1);
    w.sim.lift('a');
    w.sim.carry(1, 1);
    w.run(1);
    w.sim.gather(true);
    expect(w.sim.moving).toBe(true);
    let was = w.a('a').y;
    expect(was).toBeGreaterThan(0.5);
    const from = w.now;
    w.run(1, () => {
      expect(w.a('a').y).toBeLessThan(was);
      was = w.a('a').y;
      return was === 0;
    });
    expect((w.now - from) / 1000).toBeLessThan(0.4);
    w.until(() => w.sim.gathered, 20);
    expect(w.a('a').y).toBe(0);
  });
  it('not on the way out, and not when the session comes back meanwhile', () => {
    for (const back of [false, true]) {
      const w = new World([agent('a', { staffId: 'x' }), agent('b')]);
      w.run(1);
      w.sim.lift('a');
      w.sim.carry(1, 1);
      w.run(1);
      w.sim.drop();
      w.run(0.15);
      w.set([agent('b')]);
      if (back) {
        w.run(0.04);
        w.set([agent('b'), agent('a2', { staffId: 'x' })]);
      }
      expect(w.a(back ? 'a2' : 'a').y).toBeGreaterThan(0);
      w.run(0.5);
      expect(w.a(back ? 'a2' : 'a').y).toBe(0);
      w.run(30);
      expect(w.sim.actors.has('a')).toBe(false);
      expect(w.sim.moving).toBe(false);
    }
  });
  it('and nobody walks before they are down', () => {
    const w = new World([agent('a')]);
    w.run(1);
    w.sim.lift('a');
    w.sim.carry(1, 4);
    w.run(1);
    w.sim.gather(true);
    const from = { x: w.a('a').x, z: w.a('a').z };
    w.until(() => {
      if (w.a('a').y > 0) expect(dist(w.a('a'), from)).toBeLessThan(0.01);
      return w.a('a').y === 0;
    }, 1);
  });
});

describe('one place, one person', () => {
  it('a guest of a picnic gives way to the lead whose blanket it becomes', () => {
    const w = new World([agent('lead'), agent('g', idle)]);
    w.run(1);
    w.sim.touch('basket', 0, 0, 0);
    w.until(() => w.a('g').spot?.id === 'team00');
    w.set([agent('lead'), kid('k'), agent('g', idle)]);
    expect(w.a('lead').to!.id).toBe('team00');
    expect(w.a('g').play).toBeNull();
    expect(w.a('g').to!.id).not.toMatch(/^team/);
  });
  it('a picnic beside a lead who is somewhere else: their place stays free, and every guest sits down', () => {
    for (const helpers of [1, 3]) for (const [guests, sit] of [[1, 1], [4, 2]] as const) {
      const l = [agent('lead', { ...waiting, staffId: 'l' }), ...Array.from({ length: helpers }, (_, i) => agent(`h${i}`, { kind: 'subagent', parentId: 'lead', staffId: `h${i}` }))];
      const w = new World(l, true, Array.from({ length: guests }, (_, i) => `r${i}`));
      w.run(30);
      const lead = w.a('lead');
      expect(lead.spot!.id).toMatch(/^ask/);
      w.sim.touch('basket', 0, 0, 0);
      const ate = new Set<string>();
      w.run(25, () => {
        for (const a of all(w)) if (a.play?.kind === 'picnic') {
          expect(a.play.spot!.id).not.toBe('team00');
          if (a.play.part) ate.add(a.id);
        }
        // the same states again, as they come all the time
        if (Math.round(w.sim.t * 30) % 15 === 0) w.set(l);
      });
      expect(ate.size, `${helpers} helpers, ${guests} free`).toBe(sit);
    }
  });
  it('nobody is given the place I stand on, whatever kind it is', () => {
    const check = (s: { x: number; z: number }, then: Agents): void => {
      const w = new World([agent('x')]);
      w.sim.walkMe(s.x, s.z);
      w.until(() => w.me.spot !== null, 30);
      w.set([agent('x'), ...then]);
      for (const a of all(w)) if (a !== w.me) expect(dist(a.goal!, w.me), a.goal!.id).toBeGreaterThan(0.45);
    };
    check(PARK_MAP.naps[2]!, [agent('r1', resting), agent('r2', resting), agent('r3', resting)]);
    check(PARK_MAP.desks[4]!, many(8));
    check(PARK_MAP.teams[0]![0]!, [kid('k', 'x')]);
    check(PARK_MAP.lawn(0), many(20));
    check(PARK_MAP.leisure[2]!, many(13).map((a) => agent(a.id, idle)));
  });
  it('I do not stand where folders are put down, nor on a place somebody comes back to', () => {
    const w = new World([agent('x')]);
    w.sim.walkMe(DROP.x, DROP.z);
    expect(dist(w.me.to!, DROP)).toBeGreaterThan(0.5);
    const v = new World([agent('i', idle)]);
    v.until(() => v.a('i').play?.kind === 'stroll', 200);
    v.run(2);
    const back = v.a('i').goal!;
    v.sim.walkMe(back.x, back.z);
    expect(dist(v.me.to!, back)).toBeGreaterThan(0.5);
    v.run(1);
    expect(v.a('i').goal).toBe(back);
  });
  it('a click right beside me when I have almost arrived is over soon: I stand, and nothing moves any more', () => {
    for (const [x, z] of [[0.3, 4.1], [4, 4.5]] as const) {
      for (let k = 0; k < 20; k++) {
        const w = new World([], true, []);
        w.sim.settle();
        w.run(1);
        w.sim.walkMe(x, z);
        w.until(() => w.me.way.length > 0 && Math.hypot(w.me.x - x, w.me.z - z) < 0.5, 40);
        w.run(k / 60, undefined, 1 / 60);
        w.sim.walkMe(w.me.x, w.me.z);
        w.run(6);
        expect(w.me.spot, `${x} ${k}`).not.toBeNull();
        expect(w.sim.moving, `${x} ${k}`).toBe(false);
      }
    }
  });
  it('who waits around me stands on nobody else\'s place', () => {
    for (const [x, z] of [[4.2, -4.3], [-0.6, 1.2], [6.4, -1.2], [-5.2, 4.6]] as const) {
      const w = new World([...many(5).map((a) => agent(a.id, waiting)), ...many(12, 'n')]);
      w.run(1);
      w.sim.walkMe(x, z);
      w.run(20);
      const places = all(w).flatMap((a) => (a.level === 'waiting' ? [a.home!] : [a.spot!]));
      for (const a of all(w).filter((q) => q.level === 'waiting' && q.spot?.id.startsWith('askme'))) {
        for (const p of [...places, DROP]) expect(dist(a, p), `${a.spot!.id} ${p.id}`).toBeGreaterThan(0.5);
      }
    }
  });
  it('who stands for the photo does not stand in somebody who is not in it, and newcomers keep off them', () => {
    for (let i = 0; i < 12; i++) {
      const w = new World(known(many(30)), true, ['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
      w.sim.gather(true, (i / 12) * Math.PI * 2);
      w.set(known([...many(30), ...many(6, 'late')]));
      const l = all(w);
      expect(l.filter((a) => a.play?.kind === 'photo').length).toBe(16);
      for (const a of l) if (a.play?.kind === 'photo') for (const b of l) if (b.play?.kind !== 'photo') for (const p of [b.to!, b.home ?? b.to!]) expect(dist(a.to!, p), `${a.to!.id} ${p.id}`).toBeGreaterThan(0.45);
    }
  });
});

describe('ways', () => {
  const f = new PathFinder(PARK_MAP);
  const places = [...PARK_MAP.desks, PARK_MAP.me!, ...PARK_MAP.leisure, ...PARK_MAP.naps, ...PARK_MAP.ask, DROP, ...PARK_MAP.teams.flat()];
  it('from every place to every other one: none through a table', () => {
    for (const a of places) for (const b of places) {
      if (a === b) continue;
      const way = [[a.x, a.z] as const, ...f.find([a.x, a.z], [b.x, b.z])];
      let inside = 0;
      for (let i = 0; i + 1 < way.length; i++) for (let t = 0; t < 1; t += 0.02) {
        const x = way[i]![0] + (way[i + 1]![0] - way[i]![0]) * t;
        const z = way[i]![1] + (way[i + 1]![1] - way[i]![1]) * t;
        if (Math.abs(x - TABLE.x) < TABLE.len / 2 && Math.abs(z - TABLE.z) < TABLE.w / 2) inside++;
        if (ROUND.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) inside++;
      }
      expect(inside, `${a.id} > ${b.id}`).toBe(0);
    }
  });
  it('who leaves the long table does not walk through the neighbours', () => {
    const w = new World(many(17));
    w.run(1);
    for (const seat of ['far0', 'near0', 'far3']) {
      const by = all(w).find((a) => a.spot?.id === seat)!;
      w.now_(by.id, waiting);
      let near = Infinity;
      w.until(() => {
        for (const o of all(w)) if (o !== by && o.spot && o.spot.seat === 'table') near = Math.min(near, dist(o, by));
        return by.spot !== null;
      }, 30);
      // along the row it was 0.06
      expect(near, seat).toBeGreaterThan(0.45);
    }
  });
  it('a busy quarter of an hour: hardly ever through somebody who sits or stands', () => {
    const w = new World(many(15), true, ['r0', 'r1', 'r2']);
    let s = 5;
    const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    const on = new Set<string>();
    let met = 0;
    let n = 0;
    w.run(900, () => {
      if (++n % 300 === 0) {
        const id = `a${String(Math.floor(rnd() * 15)).padStart(2, '0')}`;
        const p = [{}, waiting, delivered(w.now), { ...idle, statusSince: w.now - 30_000 }][Math.floor(rnd() * 4)]!;
        w.now_(id, p);
        if (p.delivery) w.sim.play('delivery', id);
      }
      for (const a of all(w)) if (a.way.length) for (const b of all(w)) {
        if (b === a || !b.spot) continue;
        const k = `${a.id} ${b.id}`;
        if (dist(a, b) >= 0.25) on.delete(k);
        else if (!on.has(k)) {
          on.add(k);
          met++;
        }
      }
    });
    // 60 before people were gone around
    expect(met).toBeLessThan(8);
  });
  it('never more than a few are looked for in one step, and nobody is forgotten', () => {
    const w = new World(many(30), true, ['r0', 'r1', 'r2', 'r3']);
    let made = w.sim.paths.made;
    let most = 0;
    const count = (): void => {
      most = Math.max(most, w.sim.paths.made - made);
      made = w.sim.paths.made;
    };
    w.run(1, count);
    const moments: (() => void)[] = [
      () => w.sim.gather(true), () => w.sim.gather(false),
      () => w.set(many(30).map((a, i) => (i < 12 ? agent(a.id, waiting) : a))),
      () => w.sim.walkMe(-1, 4), () => w.set(many(30)),
      () => { for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0); },
      () => w.set([...many(8), ...many(20, 'n')])
    ];
    for (const m of moments) {
      m();
      // the call itself looks for none
      expect(w.sim.paths.made).toBe(made);
      w.run(12, () => {
        count();
        for (const a of all(w)) if (a.seek && !a.outside) expect(w.sim.moving).toBe(true);
      });
      expect(all(w).some((a) => a.seek && !a.outside)).toBe(false);
    }
    expect(most).toBe(WAYS_A_STEP);
  });
});

describe('walking', () => {
  const straight = (dt: number): { v: number[]; s: number } => {
    const w = new World([]);
    w.run(1);
    w.sim.walkMe(3.5, 0.6);
    const v: number[] = [];
    let was = { x: w.me.x, z: w.me.z };
    const from = w.now;
    w.run(20, () => {
      v.push(w.me.v);
      // what it says is what they do (around a corner a little less)
      expect(dist(was, w.me)).toBeLessThanOrEqual(w.me.way.length ? w.me.v * dt + 1e-9 : 2.1 * dt);
      was = { x: w.me.x, z: w.me.z };
      return w.me.spot !== null;
    }, dt);
    return { v, s: (w.now - from) / 1000 };
  };
  it('begins and ends gently, in the same time at every rate', () => {
    for (const hz of [30, 60, 144]) {
      const { v } = straight(1 / hz);
      const top = Math.max(...v);
      expect(top).toBeCloseTo(2.1, 1);
      const up = (v.findIndex((q) => q > top * 0.9) + 1) / hz;
      const down = (v.length - v.findLastIndex((q) => q > top * 0.9) - 1) / hz;
      for (const s of [up, down]) {
        expect(s, `${hz}`).toBeGreaterThan(0.15);
        expect(s, `${hz}`).toBeLessThanOrEqual(0.4);
      }
      // never by leaps
      for (let i = 1; i < v.length - 1; i++) expect(Math.abs(v[i]! - v[i - 1]!)).toBeLessThan((2 * 2.1) / 0.36 / hz + 0.05);
    }
    expect(Math.abs(straight(1 / 60).s - straight(1 / 144).s)).toBeLessThan(0.03);
  });
  it('a foot that is down stays where it is', () => {
    for (const [who, play] of [['me', null], ['asks', waiting], ['works', {}]] as const) {
      for (const hz of [60, 144]) {
        const w = new World(who === 'me' ? [] : [agent('b')]);
        w.run(6);
        if (who === 'me') w.sim.walkMe(-0.5, 4.2);
        else w.set([agent('b'), agent('a', { ...play, staffId: 'x' })]);
        const a = who === 'me' ? w.me : w.a('a');
        const slid: number[] = [];
        let sum = 0;
        let was: { x: number; z: number; yaw: number; down: boolean; left: boolean } | null = null;
        w.run(12, () => {
          const top = who === 'me' ? 2.1 : who === 'asks' ? 1.7 : 1.35;
          if (a.outside || a.v < top * 0.99) {
            was = null;
            sum = 0;
            // (under the arch they only stop for a look)
            return a.spot !== null && a.spot === a.goal;
          }
          // the lower foot, in the world
          const left = a.pose[P.fly]! <= a.pose[P.fry]!;
          const z = a.pose[left ? P.flz : P.frz]! * a.scale;
          const now = { x: a.x + Math.sin(a.yaw) * z, z: a.z + Math.cos(a.yaw) * z, yaw: a.yaw, down: true, left };
          if (was && was.left === left && Math.abs(turn(was.yaw, a.yaw)) < 0.002) sum += dist(was, now);
          else {
            if (was && was.left !== left && sum > 0) slid.push(sum);
            sum = 0;
          }
          was = now;
          return a.spot !== null && a.spot === a.goal;
        }, 1 / hz);
        expect(slid.length, who).toBeGreaterThan(3);
        expect(Math.max(...slid), `${who} at ${hz}`).toBeLessThan(0.04);
      }
    }
  });
  it('bodies begin to turn softly too', () => {
    const w = new World([]);
    w.run(1);
    w.sim.walkMe(-0.5, 0.3);
    let was = w.me.yaw;
    let rate = 0;
    let most = 0;
    let jump = 0;
    w.run(8, () => {
      const r = turn(was, w.me.yaw) * 144;
      jump = Math.max(jump, Math.abs(r - rate));
      most = Math.max(most, Math.abs(r));
      rate = r;
      was = w.me.yaw;
    }, 1 / 144);
    expect(jump).toBeLessThan(most * 0.35);
  });
});

describe('what changes on the way is softened, only the steps are not', () => {
  const deg = 180 / Math.PI;
  /** head and shoulders to the side, from the body */
  const side = (a: Actor): number => (a.pose[P.headY]! + a.pose[P.torsoY]!) * deg;
  /** I press on a point `off` from where I face, and walk there or not: the most the head turns in one picture, and where it is after 0.2 s */
  const press = (walking: boolean, hz: number, off: number, then: boolean, before = 1.5): { most: number; after: number; swung: boolean } => {
    const w = new World([]);
    w.run(6);
    w.sim.walkMe(0.3, 6);
    w.run(walking ? before : 30, undefined, 1 / hz);
    expect(w.me.way.length > 0).toBe(walking);
    const at = [w.me.x + Math.sin(w.me.yaw + off) * 3, w.me.z + Math.cos(w.me.yaw + off) * 3] as const;
    let was = side(w.me);
    let most = 0;
    let way = 0;
    let swung = false;
    const each = (): void => {
      const now = side(w.me);
      most = Math.max(most, Math.abs(now - was));
      if (Math.abs(now) > 45) {
        if (way && Math.sign(now) !== way) swung = true;
        way = Math.sign(now);
      }
      was = now;
    };
    w.sim.lookMe(...at);
    w.run(0.2, each, 1 / hz);
    const after = was;
    if (then) w.sim.walkMe(...at);
    w.run(then ? 0.4 : 1.4, each, 1 / hz);
    return { most, after, swung };
  };
  it('my head turns to a point as softly on the way as standing, at every rate, and back as well', () => {
    for (const then of [true, false]) {
      const after: number[] = [];
      for (const [hz, limit] of [[60, 16], [144, 7]] as const) {
        const stands = press(false, hz, 1.9, then);
        const walks = press(true, hz, 1.9, then);
        expect(stands.most, `standing, ${hz}`).toBeLessThan(limit);
        expect(walks.most, `walking, ${hz}`).toBeLessThan(limit);
        // and it does turn
        expect(walks.after, `walking, ${hz}`).toBeGreaterThan(50);
        after.push(walks.after);
      }
      expect(Math.abs(after[0]! - after[1]!)).toBeLessThan(5);
    }
  });
  it('a point behind me: over one shoulder, not from one to the other where the way bends', () => {
    for (let i = 0; i < 40; i++) {
      const { most, swung } = press(true, 60, Math.PI + ((i % 5) - 2) * 0.03, false, 0.5 + i * 0.05);
      expect(most, `${i}`).toBeLessThan(16);
      expect(swung, `${i}`).toBe(false);
    }
  });
  it('who begins to hurry does not take a longer step from one picture to the next', () => {
    const leap = (hurry: boolean, i: number): number => {
      const w = new World([]);
      w.run(6);
      for (let k = 0; k < 4; k++) w.sim.touch('duck', 0, 0, 0);
      w.until(() => w.me.play?.kind === 'lap' && w.me.v > 1.3);
      w.run(1 + i / 40, undefined, 1 / 144);
      let was = Float32Array.from(w.me.pose);
      if (hurry) w.sim.walkMe(w.me.x + Math.sin(w.me.yaw) * 3, w.me.z + Math.cos(w.me.yaw) * 3);
      let most = 0;
      w.run(0.2, () => {
        for (const q of [P.hipY, P.flz, P.frz]) most = Math.max(most, Math.abs(w.me.pose[q]! - was[q]!));
        was = Float32Array.from(w.me.pose);
      }, 1 / 144);
      return most;
    };
    for (let i = 0; i < 24; i++) {
      expect(leap(false, i)).toBeLessThan(0.013);
      expect(leap(true, i), `${i}`).toBeLessThan(0.022);
    }
  });
});

describe('the gate', () => {
  const apart = (w: World, sec: number): number => {
    let near = Infinity;
    w.run(sec, () => pairs(w, (a, b) => {
      if (!a.spot && !b.spot) near = Math.min(near, dist(a, b));
    }));
    return near;
  };
  it('sessions that begin at once walk in one after the other', () => {
    for (const n of [2, 5, 12]) {
      const w = new World([agent('x')]);
      w.run(5);
      w.set([agent('x'), ...many(n, 'n')]);
      expect(all(w).filter((a) => a.outside).length).toBeGreaterThanOrEqual(n - 1);
      expect(w.sim.moving).toBe(true);
      let last = 0;
      const from = w.now;
      // each of them stops under the arch for a look, and the next one comes when they have gone on (V012 D2)
      w.run(1.7 * n + 3, () => {
        if (all(w).some((a) => a.outside)) last = (w.now - from) / 1000;
        expect(all(w).filter((a) => !a.outside && (a.play?.kind === 'arrive' || a.to?.id === 'arch')).length).toBeLessThanOrEqual(1);
      });
      expect(last).toBeLessThan(1.7 * n + 1.5);
      expect(last).toBeGreaterThan(1.1 * (n - 1));
      const v = new World([agent('x')]);
      v.run(5);
      v.set([agent('x'), ...many(n, 'n')]);
      // they part later, on the way
      expect(apart(v, 1.7 * n + 1.5)).toBeGreaterThan(0.4);
    }
  });
  it('helpers as well', () => {
    for (const n of [2, 3, 4]) {
      const w = new World([agent('lead')]);
      w.run(5);
      w.set([agent('lead'), ...Array.from({ length: n }, (_, i) => kid(`h${i}`))]);
      expect(apart(w, 12)).toBeGreaterThan(0.4);
      for (let i = 0; i < n; i++) expect(w.a(`h${i}`).spot?.id).toMatch(/^team0/);
    }
  });
  it('me before the others, then who needs me', () => {
    const w = new World([agent('x')]);
    w.run(5);
    w.meHere = false;
    w.set([agent('x')]);
    w.until(() => !w.sim.actors.has(ME_ID), 30);
    w.meHere = true;
    w.set([agent('x'), ...many(4, 'n').map((a) => agent(a.id, { staffId: a.id })), agent('w', { ...waiting, staffId: 'w' })]);
    const order: string[] = [];
    w.run(5, () => {
      for (const a of all(w)) if (!a.outside && a.id !== 'x' && !order.includes(a.id)) order.push(a.id);
    });
    expect(order.slice(0, 2)).toEqual([ME_ID, 'w']);
  });
  it('who is still outside is not lifted, not in the photo and not a guest; who goes again before the turn never came', () => {
    const w = new World([agent('x')]);
    w.run(5);
    w.set([agent('x'), ...many(4, 'n').map((a) => agent(a.id, { ...idle, staffId: a.id }))]);
    const out = all(w).filter((a) => a.outside);
    expect(out.length).toBe(3);
    expect(w.sim.lift(out[0]!.id)).toBe(false);
    w.sim.touch('basket', 0, 0, 0);
    w.sim.gather(true);
    for (const a of out) expect(a.play).toBeNull();
    w.set([agent('x')]);
    for (const a of out) expect(w.sim.actors.has(a.id)).toBe(false);
  });
  it('nobody has to wait who was there from the start, nor when everything is to be at once', () => {
    const w = new World(known(many(20)), true, ['r0', 'r1']);
    expect(all(w).some((a) => a.outside)).toBe(false);
    w.set(known([...many(20), ...many(6, 'n')]));
    w.sim.settle();
    for (const a of all(w)) {
      expect(a.outside).toBe(false);
      expect(a.spot).toBe(a.goal);
    }
  });
  it('a task handed to a newcomer still flies to them', () => {
    const w = new World([agent('x')]);
    w.run(5);
    w.set([agent('x'), agent('n')]);
    expect(w.sim.play('handover', 'n')).toBe(true);
    w.until(() => w.a('n').play?.kind === 'catch', 4);
    w.until(() => w.a('n').spot === w.a('n').home, 30);
  });
});

describe('the same person', () => {
  it('is there once, also when it comes out later who began the session', () => {
    const w = new World([], true, ['st', 'x']);
    w.run(5);
    const id = residentId('st');
    const was = w.a(id);
    // the program does not know yet who it is
    w.set([agent('s1')]);
    w.run(0.5);
    const from = { x: was.x, z: was.z };
    w.set([agent('s1', { staffId: 'st' })]);
    expect(w.a('s1')).toBe(was);
    expect(dist(was, from)).toBeLessThan(0.01);
    expect(w.sim.actors.has(id)).toBe(false);
    expect(all(w).some((a) => a.leaving)).toBe(false);
    expect(all(w).length).toBe(3);
    w.until(() => was.spot === was.home, 30);
  });
  it('… later, at the desk already: the seat stays theirs', () => {
    const w = new World([], true, ['st']);
    w.run(5);
    w.set([agent('s1')]);
    w.until(() => w.a('s1').spot !== null, 40);
    const home = w.a('s1').home;
    const other = w.a('s1');
    expect(vanished(w, () => w.set([agent('s1', { staffId: 'st' })]))).toEqual([]);
    expect(w.a('s1').home).toBe(home);
    // whoever sat there for them gets up and walks out
    expect(other.leaving).toBe(true);
    expect(other.level).toBe('calm');
    expect(all(w).filter((a) => !a.leaving).length).toBe(2);
    w.run(30, () => expect(twice(w)).toBe(false));
    expect(w.a('s1').spot).toBe(home);
    expect(all(w).length).toBe(2);
  });
  it('… and in the hand', () => {
    const w = new World([], true, ['st']);
    w.run(5);
    w.set([agent('s1')]);
    w.run(5);
    expect(w.sim.lift('s1')).toBe(true);
    w.sim.carry(0, 4);
    w.run(1);
    w.set([agent('s1', { staffId: 'st' })]);
    expect(all(w).length).toBe(2);
    w.run(0.5);
    expect(dist(w.a('s1'), { x: 0, z: 4 })).toBeLessThan(0.05);
  });
  it('one helper after the other: who was on the way out turns around', () => {
    const h = (i: number): Agents[number] => agent(`h${i}`, { kind: 'subagent', parentId: 'lead', staffId: 'in1' });
    const w = new World([agent('lead'), h(0)]);
    w.run(2);
    const a = w.a('h0');
    const at = a.goal;
    // in one update: they stay where they sit
    w.set([agent('lead'), h(1)]);
    expect(w.a('h1')).toBe(a);
    expect(a.spot).toBe(at);
    for (let i = 2; i < 12; i++) {
      w.set([agent('lead')]);
      w.run(0.5 + i * 0.4, () => expect(twice(w)).toBe(false));
      expect(a.leaving).toBe(true);
      w.set([agent('lead'), h(i)]);
      expect(w.a(`h${i}`)).toBe(a);
      w.run(20, () => expect(twice(w)).toBe(false));
      expect(a.spot?.id).toMatch(/^team0/);
    }
  });
  it('… also when it comes out later that it is them', () => {
    const w = new World([agent('lead'), agent('h0', { kind: 'subagent', parentId: 'lead', staffId: 'in1' })]);
    w.run(2);
    const a = w.a('h0');
    w.set([agent('lead')]);
    w.run(0.5);
    w.set([agent('lead'), kid('h1')]);
    // nobody comes in who then has to vanish
    w.run(2, () => expect(w.a('h1').outside).toBe(true));
    w.set([agent('lead'), agent('h1', { kind: 'subagent', parentId: 'lead', staffId: 'in1' })]);
    expect(w.a('h1')).toBe(a);
    w.run(20, () => expect(twice(w)).toBe(false));
  });
  it('… also when both change in one update, or the next one begins before the first ends', () => {
    const h = (id: string, staffId?: string): Agents[number] => agent(id, { kind: 'subagent', parentId: 'lead', staffId });
    for (const early of [0, 0.3, 1, 1.5])
      for (const late of [0.6, 1, 2, 2.2]) {
        if (late <= early) continue;
        const w = new World([agent('lead'), h('h0', 'in1')]);
        w.run(8);
        const a = w.a('h0');
        const say = `begins ${early} s before the end, known after ${late} s`;
        if (early) w.set([agent('lead'), h('h0', 'in1'), h('h1')]);
        w.run(early);
        w.set([agent('lead'), h('h1')]);
        w.run(late - early, () => expect(w.a('h1').outside, say).toBe(true));
        expect(vanished(w, () => w.set([agent('lead'), h('h1', 'in1')])), say).toEqual([]);
        expect(w.a('h1'), say).toBe(a);
        w.run(20, () => expect(twice(w)).toBe(false));
        expect(a.spot?.id).toMatch(/^team0/);
        expect(all(w).length).toBe(3);
      }
  });
  it('… also when it takes longer than anybody waits outside: they change over, nobody vanishes', () => {
    const h = (id: string, staffId?: string): Agents[number] => agent(id, { kind: 'subagent', parentId: 'lead', staffId });
    const w = new World([agent('lead'), h('h0', 'in1')]);
    w.run(8);
    const a = w.a('h0');
    w.set([agent('lead'), h('h1')]);
    w.run(3.5);
    const b = w.a('h1');
    expect(b.outside).toBe(false);
    expect(a.leaving).toBe(true);
    expect(vanished(w, () => w.set([agent('lead'), h('h1', 'in1')]))).toEqual([]);
    expect(w.a('h1')).toBe(a);
    expect(b.leaving).toBe(true);
    w.run(20, () => {
      expect(twice(w)).toBe(false);
      expect(vanished(w, () => w.run(0.03))).toEqual([]);
    });
    expect(all(w)).not.toContain(b);
    expect(a.spot?.id).toMatch(/^team0/);
  });
  it('a helper of whom nothing is known yet comes in at once when there is no other one', () => {
    const w = new World([agent('lead')]);
    w.run(5);
    w.set([agent('lead'), kid('h')]);
    expect(w.a('h').outside).toBe(false);
  });
  it('… during the photo: they are in it, and their place at the edge of it stays free', () => {
    const w = new World([...many(17), agent('s1')], true, ['st']);
    w.run(5);
    w.sim.gather(true);
    // more came than there is room for: the colleague is not in it
    const b = w.a(residentId('st'));
    const inIt = w.a('s1').play?.kind === 'photo' ? 's1' : 'a00';
    expect(b.play?.kind).not.toBe('photo');
    const { spot } = w.a(inIt).play!;
    const count = all(w).filter((a) => a.play?.kind === 'photo').length;
    w.set([...many(17), agent('s1')].map((a) => (a.id === inIt ? agent(inIt, { staffId: 'st' }) : a)));
    expect(w.a(inIt)).toBe(b);
    expect(b.play?.spot).toBe(spot);
    expect(all(w).filter((a) => a.play?.kind === 'photo').length).toBe(count);
    w.until(() => w.sim.gathered, 25);
    expect(b.spot).toBe(spot);
    w.sim.gather(false);
    w.run(25);
    expect(b.spot).toBe(b.home);
  });
  it('who is inside does not vanish for somebody who is still outside', () => {
    const w = new World([agent('x')], true);
    w.run(5);
    w.set([agent('x'), agent('s1')]);
    w.run(2);
    const a = w.a('s1');
    expect(a.outside).toBe(false);
    w.set([agent('x'), agent('s1'), agent('n1', { staffId: 'n1' }), agent('n2', { staffId: 'st' })]);
    expect(w.a('n2').outside).toBe(true);
    w.set([agent('x'), agent('s1', { staffId: 'st' }), agent('n1', { staffId: 'n1' })]);
    expect(w.a('s1')).toBe(a);
    expect(all(w).length).toBe(4);
  });
  it('a session goes to somebody else: both go on from where they are', () => {
    const who = (id: string, staffId: string): Agents[number] => agent(id, { staffId });
    const w = new World([who('a', 'st1')], true, ['st1', 'st2']);
    w.run(5);
    const [one, two] = [w.a('a'), w.a(residentId('st2'))];
    const was = [one, two].map((a) => ({ x: a.x, z: a.z }));
    w.set([who('a', 'st2')]);
    expect(w.a('a')).toBe(two);
    expect(w.a(residentId('st1'))).toBe(one);
    [one, two].forEach((a, i) => expect(dist(a, was[i]!)).toBeLessThan(0.01));
    w.run(25, () => expect(twice(w)).toBe(false));
    expect(two.spot).toBe(two.home);
    expect(two.pose[P.laptop]).toBeGreaterThan(0.8);
    // two sessions change their people
    w.set([who('a', 'st2'), who('b', 'st1')]);
    w.run(20);
    const seats = [one.home, two.home];
    w.set([who('a', 'st1'), who('b', 'st2')]);
    expect(w.a('a')).toBe(one);
    expect(w.a('b')).toBe(two);
    expect([one.home, two.home]).toEqual(seats);
    // … and the first one is not in the team any more
    w.set([who('b', 'st3')]);
    expect(w.a(residentId('st1'))).toBe(one);
    expect(all(w).length).toBe(4);
    w.run(20, () => expect(twice(w)).toBe(false));
  });
  it('… who is not one of the colleagues walks out', () => {
    const w = new World([agent('a', { staffId: 'st1' })], true, ['st2']);
    w.run(5);
    const [one, two] = [w.a('a'), w.a(residentId('st2'))];
    w.set([agent('a', { staffId: 'st2' })]);
    expect(w.a('a')).toBe(two);
    expect(one.leaving).toBe(true);
    w.until(() => !all(w).includes(one), 30);
    expect(all(w).length).toBe(2);
  });
  it('sits where they sat: a new session, a helper for a while, a break without one', () => {
    const who = (id: string): Agents[number] => agent(id, { staffId: 'st' });
    const w = new World([agent('p1'), agent('p2'), who('s1'), agent('p4')], true);
    w.run(1);
    const home = w.a('s1').home!;
    // better places get free, and somebody else comes
    w.set([who('s1'), agent('p4')]);
    w.run(30);
    w.set([who('s2'), agent('p4')]);
    expect(w.a('s2').home).toBe(home);
    w.set([who('s2'), kid('k', 's2'), agent('p4')]);
    w.run(10);
    expect(w.a('s2').goal!.id).toBe('team00');
    w.set([who('s2'), kid('k', 's2'), agent('p4'), agent('n')]);
    expect(w.a('n').home).not.toBe(home);
    w.set([who('s2'), agent('p4'), agent('n')]);
    w.run(40);
    expect(w.a('s2').spot).toBe(home);
  });
  it('keeps the seat over an hour without a session', () => {
    const w = new World([agent('p1'), agent('s1', { staffId: 'st' })], true, ['st']);
    w.run(1);
    const home = w.a('s1').home!;
    w.set([]);
    w.run(60);
    w.set([agent('p3')]);
    expect(w.a('p3').home).not.toBe(home);
    w.set([agent('p3'), agent('s2', { staffId: 'st' })]);
    expect(w.a('s2').home).toBe(home);
  });
  it('eats up when a session begins or ends during the picnic', () => {
    const w = new World([agent('s1', { ...idle, staffId: 'st' })], true, ['st']);
    w.run(1);
    w.sim.touch('basket', 0, 0, 0);
    w.run(1.5);
    const bread = w.foods().length;
    expect(bread).toBeGreaterThan(0);
    expect(w.a('s1').spot).toBeNull();
    w.set([]);
    const a = w.a(residentId('st'));
    expect(a.play?.kind).toBe('picnic');
    w.until(() => {
      if (!a.spot) expect(w.foods().length).toBe(bread);
      return a.spot !== null;
    }, 30);
    // they sit down, and reach for it
    w.run(2.2);
    expect(w.foods().length).toBe(bread - 1);
  });
});

describe('the park opens', () => {
  const rest = ['s0', 's1', 's2', 's3', 's4', 's5'];
  const at = (staff: boolean): Agents => [0, 1, 2].map((i) => agent(`n${i}`, { statusSince: NOW - 60_000, ...(staff ? { staffId: `s${i}` } : {}) }));
  it('who sits at work stays there when it comes out who they are, and was not on a bench meanwhile', () => {
    for (const late of [0.2, 0.5, 1.5, 2.3]) {
      const w = new World(at(false), true, rest);
      const seats = [0, 1, 2].map((i) => w.a(`n${i}`));
      const spots = seats.map((a) => a.spot);
      expect(spots).not.toContain(null);
      w.run(late, () => {
        expect(all(w).filter((a) => !a.outside).length).toBe(4);
        // the picture goes on, or nobody would see them come
        expect(w.sim.moving).toBe(true);
      });
      expect(vanished(w, () => w.set(at(true)))).toEqual([]);
      seats.forEach((a, i) => {
        expect(w.a(`n${i}`)).toBe(a);
        expect(a.spot).toBe(spots[i]);
      });
      // and the others are in place at once
      expect(all(w).length).toBe(7);
      for (const a of all(w)) expect(a.spot).toBe(a.goal);
      w.run(1);
      expect(w.sim.moving).toBe(false);
    }
  });
  it('nor do they walk in one by one when nobody can say who it is, or when the staff list comes later', () => {
    const w = new World(at(false), true, rest);
    w.until(() => all(w).every((a) => !a.outside), 3);
    for (const a of all(w)) expect(a.spot).toBe(a.goal);
    // a picture of them follows, although nobody moves
    expect(w.sim.moving).toBe(true);
    w.run(1);
    expect(w.sim.moving).toBe(false);

    const v = new World(at(true));
    v.run(1.5);
    v.come(rest);
    expect(all(v).length).toBe(7);
    for (const a of all(v)) expect(a.spot).toBe(a.goal);
    // later on they come through the gate
    v.run(5);
    v.come([...rest, 'new']);
    expect(v.a(residentId('new')).spot).toBeNull();
    const u = new World(at(true));
    u.run(5);
    u.come(rest);
    expect(all(u).filter((a) => a.outside).length).toBe(2);
  });
  it('the sessions a moment after the staff list: nobody is seen on a bench before', () => {
    const w = new World([], true, rest);
    w.run(0.1);
    expect(all(w).filter((a) => !a.outside)).toEqual([w.me]);
    w.set(at(true));
    for (const a of all(w)) expect(a.spot).toBe(a.goal);
    // without any session it takes no longer than that
    const v = new World([], true, rest);
    expect(v.until(() => all(v).every((a) => !a.outside), 3)).toBeLessThan(0.6);
  });
  it('with reduced motion as well', () => {
    const w = new World(at(false), true, rest);
    w.sim.settle();
    w.run(1.5, () => {
      w.sim.settle();
      expect(all(w).filter((a) => !a.outside).length).toBe(4);
    });
    w.set(at(true));
    w.sim.settle();
    expect(all(w).length).toBe(7);
    for (const a of all(w)) expect(a.spot).toBe(a.goal);
  });
  it('when it takes longer: they change over, nobody vanishes', () => {
    const w = new World(at(false), true, rest);
    w.run(3.5);
    expect(vanished(w, () => w.set(at(true)))).toEqual([]);
    w.run(30, () => {
      expect(twice(w)).toBe(false);
    });
    expect(all(w).length).toBe(7);
    for (const i of [0, 1, 2]) expect(w.a(`n${i}`).spot).toBe(w.a(`n${i}`).home);
  });
});

describe('the state says what is shown', () => {
  it('a greeting ends where the state has something to say', () => {
    for (const then of [waiting, failed, { unconfirmedSince: NOW }, {}, resting]) {
      const w = new World([], true, ['r']);
      w.run(5);
      const a = w.a(residentId('r'));
      w.sim.walkMe(a.x + Math.sin(a.yaw) * 1.1, a.z + Math.cos(a.yaw) * 1.1);
      w.until(() => a.waveTill > w.sim.t, 30);
      w.set([agent('s', { ...then, staffId: 'r' })]);
      expect(w.a('s')).toBe(a);
      expect(a.waveTill > w.sim.t).toBe(false);
    }
  });
  it('free is who has had nothing to do for a while: before that they neither greet me nor come to a picnic', () => {
    const w = new World([agent('a', { ...idle, statusSince: NOW })]);
    w.run(1);
    const a = w.a('a');
    w.sim.walkMe(a.x - Math.sin(a.yaw) * 1.1, a.z - Math.cos(a.yaw) * 1.1);
    w.sim.touch('basket', 0, 0, 0);
    w.run(12, () => {
      expect(a.play).toBeNull();
      expect(a.waveTill).toBe(0);
    });
    w.run(10);
    w.sim.touch('basket', 1, 0, 0);
    expect(a.play?.kind).toBe('picnic');
  });
  it('eight who wait all come to my table, and none stands in another', () => {
    const spots = PARK_MAP.ask;
    expect(spots.length).toBe(8);
    for (const a of spots) for (const b of [...spots, DROP, PARK_MAP.me!, ...PARK_MAP.desks, ...PARK_MAP.leisure, ...PARK_MAP.naps]) if (a !== b) expect(dist(a, b), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(0.55);
    const w = new World(many(12));
    w.run(1);
    w.set(many(12).map((a, i) => (i < 9 ? agent(a.id, waiting) : a)));
    w.run(20);
    const there = all(w).filter((a) => a.spot?.id.startsWith('ask'));
    expect(there.length).toBe(8);
    for (const a of there) expect(a.pose[P.paper]).toBeGreaterThan(0.5);
    // the ninth raises a hand at the desk
    const ninth = all(w).find((a) => a.level === 'waiting' && !there.includes(a))!;
    expect(ninth.spot).toBe(ninth.home);
    expect(ninth.pose[P.hry]).toBeGreaterThan(1);
  });
  it('eight around me as well, wherever I stand; the others raise a hand at their seat', () => {
    for (const [x, z] of [[0.3, 4.1], [3.6, 0.6], [7.2, 0.7]] as const) {
      const w = new World(spread(many(10)));
      w.run(1);
      w.sim.walkMe(x, z);
      w.until(() => w.me.spot?.id === 'mine', 30);
      w.set(spread(many(10)).map((a) => agent(a.id, { ...waiting, statusSince: w.now, project: a.project })));
      w.run(25);
      const there = all(w).filter((a) => a.spot?.id.startsWith('ask'));
      expect(there.length).toBe(8);
      for (const a of all(w)) if (a.level === 'waiting' && !there.includes(a)) {
        expect(a.spot).toBe(a.home);
        expect(a.pose[P.hry]).toBeGreaterThan(1);
      }
    }
  });
  it('lifted right after the start they walk home, they are not there at once', () => {
    const w = new World([], false, ['r']);
    const a = w.a(residentId('r'));
    w.run(0.3);
    w.sim.lift(a.id);
    w.sim.carry(6, 0.5);
    w.run(0.7);
    w.sim.drop();
    w.run(0.5);
    let was = { x: a.x, z: a.z };
    w.run(3, () => {
      expect(dist(was, a)).toBeLessThan(0.1);
      was = { x: a.x, z: a.z };
    });
  });
});

describe('a delivery while a helper asks something', () => {
  const ask = (w: World): Agents[number] => agent('h', { ...waiting, statusSince: w.now, kind: 'subagent', parentId: 'lead' });
  /** the answer comes; from then on it is seen in the hands, and then on the table */
  const brought = (w: World): void => {
    w.set([w.a('lead').snap, kid('h')]);
    let carried = false;
    w.until(() => {
      const a = w.a('lead');
      if (a.play?.kind === 'deliver' && !a.play.part && a.pose[P.folder]! > 0.8) carried = true;
      if (!carried) expect(w.props('folder').length).toBe(0);
      return w.sim.topFolder === 'lead';
    }, 40);
    expect(carried).toBe(true);
    expect(dist(w.a('lead'), DROP)).toBeLessThan(0.1);
  };
  it('waits until the lead is free again, however long that takes, and the picture is still meanwhile', () => {
    const w = new World([agent('lead'), kid('h')]);
    w.run(1);
    w.set([agent('lead', delivered(w.now)), ask(w)]);
    w.run(20, () => expect(w.props('folder').length).toBe(0));
    expect(w.a('lead').spot?.id).toMatch(/^ask/);
    expect(w.sim.moving).toBe(false);
    w.run(200, () => expect(w.props('folder').length).toBe(0), 1 / 5);
    expect(w.sim.moving).toBe(false);
    brought(w);
  });
  it('asked on the way to my table: it is brought afterwards', () => {
    const w = new World([agent('lead'), kid('h')]);
    w.run(1);
    w.set([agent('lead', delivered(w.now)), kid('h')]);
    w.run(1);
    expect(w.a('lead').play?.kind).toBe('deliver');
    w.set([w.a('lead').snap, ask(w)]);
    w.run(10, () => expect(w.props('folder').length).toBe(0));
    brought(w);
  });
  it('looked at meanwhile, or the session ends: nothing is left behind', () => {
    for (const then of [idle, null]) {
      const w = new World([agent('lead'), kid('h')]);
      w.run(1);
      w.set([agent('lead', delivered(w.now)), ask(w)]);
      w.run(5);
      w.set(then ? [agent('lead', then), kid('h')] : []);
      w.run(30, () => expect(w.props('folder').length).toBe(0));
      expect(w.sim.topFolder).toBeNull();
    }
  });
});

describe('after the photo', () => {
  it('everybody is back in the place they had', () => {
    for (let i = 0; i < 8; i++) {
      const w = new World(known([...many(10), agent('w', waiting), agent('l'), kid('h', 'l')]), true, ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7']);
      w.run(1);
      w.calm = true;
      const had = new Map(all(w).map((a) => [a.id, a.spot!.id]));
      w.sim.gather(true, (i / 8) * Math.PI * 2);
      w.until(() => w.sim.gathered, 20);
      w.run(5);
      w.sim.gather(false);
      w.run(25);
      expect(new Map(all(w).map((a) => [a.id, a.spot?.id]))).toEqual(had);
    }
  });
  it('two deliveries at once do not keep the picture moving', () => {
    const w = new World(many(6));
    w.run(1);
    w.set(many(6).map((a, i) => (i < 2 ? agent(a.id, delivered(w.now + i)) : a)));
    for (const a of many(2)) w.sim.play('delivery', a.id);
    w.run(1);
    w.sim.gather(true);
    w.until(() => w.sim.gathered, 25);
    w.run(1);
    expect(w.sim.moving).toBe(false);
    expect(w.props('folder').length).toBe(2);
  });
});

describe('time', () => {
  it('a folder is never in the hands and on the table at once', () => {
    const ids = many(30).map((a) => a.id);
    // so many that the last ones are still being carried when nobody is to wait any longer
    for (const n of [5, 6, 7, 8]) {
      const w = new World(many(30));
      w.run(1);
      const late = ids.slice(22, 22 + n);
      w.set(ids.map((id, i) => agent(id, late.includes(id) ? delivered(w.now + i) : {})));
      for (const id of late) w.sim.play('delivery', id);
      const walked = new Set<string>();
      w.run(100, () => {
        const by = all(w).find((a) => a.play?.kind === 'deliver' && !a.play.part);
        if (!by) return;
        walked.add(by.id);
        expect(w.sim.topFolder === by.id, `${n}`).toBe(false);
      });
      expect(walked.size).toBeGreaterThanOrEqual(5);
      expect(w.props('folder').length).toBe(Math.min(n, 6));
    }
  });
  it('a lead keeps the blanket for 15 s after the last helper left, however long the last update is ago', () => {
    for (const quiet of [2, 14, 60]) {
      const w = new World([agent('lead'), kid('k')]);
      w.run(quiet);
      w.set([agent('lead')]);
      w.run(14);
      expect(w.a('lead').goal!.id).toBe('team00');
      w.run(2);
      expect(w.a('lead').goal!.id).not.toMatch(/^team/);
    }
  });
  it('the clock of the computer is set back by an hour: nothing takes an hour longer', () => {
    const w = new World([agent('lead'), kid('k')], true, ['r0', 'r1']);
    w.now += 1e9;
    w.run(5);
    w.sim.touch('basket', 1, 0, 0);
    w.sim.walkMe(3.5, 0.6);
    w.until(() => w.me.spot !== null && all(w).some((a) => a.play?.kind === 'picnic' && a.play.part === 1), 20);
    w.set([agent('lead')]);
    w.run(1);
    w.now -= 3_600_000;
    w.run(70);
    expect(all(w).some((a) => a.play?.kind === 'picnic')).toBe(false);
    expect(w.me.spot).toBe(PARK_MAP.me);
    expect(w.a('lead').goal!.id).not.toMatch(/^team/);
  });
});

describe('the clock is set back by an hour', () => {
  /** somebody asks, failed or rested for `sec` when it happens */
  const back = (patch: Partial<Agents[number]>, sec: number): World => {
    const w = new World([agent('a')]);
    w.now += 1e9;
    w.run(1);
    w.now_('a', patch);
    w.run(sec);
    w.now -= 3_600_000;
    w.run(0.1);
    return w;
  };
  it('who sat down beside me stays there, now and an hour later, and costs no more than before', () => {
    const w = back(waiting, 130);
    const hip = w.a('a').pose[P.hipY]!;
    expect(w.sim.life(w.now)).toBe('slow');
    for (const pause of [5, 600, 2900, 60, 60, 60]) {
      w.run(pause, () => {
        expect(w.a('a').pose[P.hipY]).toBeCloseTo(hip, 1);
        expect(w.sim.life(w.now)).toBe('slow');
        w.set([w.a('a').snap]);
      }, pause > 100 ? 1 : 1 / 10);
    }
  });
  it('who began to wait just before still has their minute', () => {
    const w = back(waiting, 20);
    const hip = w.a('a').pose[P.hipY]!;
    w.run(35);
    expect(w.a('a').pose[P.hipY]).toBeCloseTo(hip, 1);
    expect(w.sim.life(w.now)).toBe('work');
    w.run(10);
    expect(w.a('a').pose[P.hipY]).toBeLessThan(hip - 0.1);
  });
  it('an error nobody looked at for long keeps its one slow puff', () => {
    const w = back(failed, 180);
    let puffs = 0;
    let was = 0;
    w.run(60, () => {
      const n = w.props('smoke').length;
      if (n > was) puffs++;
      was = n;
    });
    expect(puffs).toBeLessThanOrEqual(11);
  });
  it('nobody goes back to the desk an hour later who has nothing to do since', () => {
    const w = back({ status: 'idle', activity: 'none' }, 40);
    const at = w.a('a').goal!;
    expect(at.id).not.toMatch(/^(far|near|round)/);
    for (let i = 0; i < 480; i++) {
      w.run(10, undefined, 1);
      w.set([w.a('a').snap]);
      expect(w.a('a').goal, `${i * 10} s`).toBe(at);
    }
  });
});

describe('rows of flags', () => {
  it('a full row is no wider than the seat, and nearer to it than to any other', () => {
    const seats = [...PARK_MAP.desks, PARK_MAP.me!, ...PARK_MAP.teams.flat(), ...PARK_MAP.leisure, ...PARK_MAP.naps];
    const w = new World(spread(many(17).map((a) => agent(a.id, steps(8, 8)))));
    w.run(1);
    const flags = w.props('flag');
    expect(flags.length).toBe(17 * 8);
    const people = all(w).filter((a) => a !== w.me);
    // eight by eight, in the order of the roster
    const rows = Array.from({ length: 17 }, (_, i) => flags.slice(i * 8, i * 8 + 8));
    for (const row of rows) {
      const mid = { x: (row[0]!.x + row[7]!.x) / 2, z: (row[0]!.z + row[7]!.z) / 2 };
      expect(dist(row[0]!, row[7]!)).toBeLessThan(1.0);
      const nearest = [...seats].sort((p, q) => dist(p, mid) - dist(q, mid))[0]!;
      expect(people.some((a) => a.home === nearest), nearest.id).toBe(true);
    }
    // every row has a seat of its own, and the rows along the table do not run into one fence
    const own = rows.map((row) => [...seats].sort((p, q) => dist(p, { x: (row[0]!.x + row[7]!.x) / 2, z: (row[0]!.z + row[7]!.z) / 2 }) - dist(q, { x: (row[0]!.x + row[7]!.x) / 2, z: (row[0]!.z + row[7]!.z) / 2 }))[0]!.id);
    expect(new Set(own).size).toBe(17);
    for (let i = 0; i < 17; i++) for (let j = i + 1; j < 17; j++) for (const p of rows[i]!) for (const q of rows[j]!) expect(dist(p, q)).toBeGreaterThan(p.y || q.y ? 0.04 : 0.125);
  });
  it('are found one in a step, those at the tables before anybody needs them', () => {
    const w = new World([agent('x')]);
    // nothing goes on: the places for later are worked out
    w.run(3);
    w.set(spread([agent('x'), ...many(10).map((a) => agent(a.id, steps(2, 8)))]));
    expect(w.props('flag').length).toBe(20);
    // without that time: one more with every step, and none is forgotten
    const v = new World([]);
    v.set(spread(many(10).map((a) => agent(a.id, steps(2, 8)))));
    let had = v.props('flag').length;
    expect(had).toBeLessThanOrEqual(2);
    v.run(0.5, () => {
      const n = v.props('flag').length;
      expect(n - had).toBeLessThanOrEqual(2);
      had = n;
    });
    expect(had).toBe(20);
  });
});

describe('flags on a patch of the lawn', () => {
  it('are closer to whose they are than to the others who sit there', () => {
    const w = new World(['a', 'b', 'c', 'd', 'e', 'f'].flatMap((key) => [0, 1, 2, 3].map((i) => agent(`${key}${i}`, { ...steps(3, 8), project: { key, cwd: `/${key}`, name: key } }))));
    w.sim.settle();
    w.run(20);
    const rows = (w.sim as unknown as { plays: { flags: { sets: Map<string, { row: unknown; total: number }>; place(row: unknown, n: number, i: number): [number, number] } } }).plays.flags;
    const lawn = all(w).filter((a) => a.spot?.id.startsWith('glade'));
    expect(lawn.length).toBeGreaterThan(7);
    for (const a of lawn) {
      const s = rows.sets.get(a.id)!;
      const [[x0, z0], [x1, z1]] = [rows.place(s.row, s.total, 0), rows.place(s.row, s.total, s.total - 1)];
      const to = (b: Actor): number => Math.hypot(b.x - (x0 + x1) / 2, b.z - (z0 + z1) / 2);
      for (const b of lawn) if (b !== a) expect(to(b), `${a.id} ${b.id}`).toBeGreaterThan(to(a));
    }
  });
});

describe('the flags of somebody alone on a patch of the lawn', () => {
  it('do not stand close behind their own back, seen from the front', () => {
    const rows = new FlagRows(PARK_MAP) as unknown as { rowOf(s: Spot): { x: number; z: number; dx: number; dz: number; gap: number } };
    // on the second patch there is a tree and a path around it: three of eight at most, there is no better place
    for (const [zone, most] of PARK_MAP.zones.slice(-2).map((z, i) => [z, i ? 3 : 0] as const)) {
      const s = zone.seats[0]!;
      const row = rows.rowOf(s);
      const hidden = Array.from({ length: 8 }, (_, i) => (i - 3.5) * row.gap).filter((o) => {
        const [x, z] = [row.x + row.dx * o - s.x, row.z + row.dz * o - s.z];
        return x + z < 0 && x + z > -1.5 && Math.abs(x - z) < 0.4;
      });
      expect(hidden.length, zone.id).toBeLessThanOrEqual(most);
    }
  });
});

describe('nobody stands in a row of flags', () => {
  const lists = (n: number): Agents => many(n).map((a) => agent(a.id, { ...steps(4, 8), staffId: a.id }));
  const ask = (n: number): Agents => many(n, 'w').map((a) => agent(a.id, { ...waiting, staffId: a.id }));
  const nearest = (w: World, a: { x: number; z: number }): number => Math.min(9, ...w.props().filter((p) => p.kind === 'flag' || p.kind === 'stick').map((p) => dist(p, a)));
  it('neither who waits beside me nor I, wherever I am sent', () => {
    let full = 0;
    let n = 0;
    for (let x = -7; x <= 7; x += 0.8) for (let z = -6; z <= 7; z += 0.8) {
      const w = new World([...lists(12), ...ask(6)]);
      w.run(1);
      if (!w.sim.walkMe(x, z)) continue;
      w.sim.settle();
      expect(w.me.spot!.id).toBe('mine');
      const { ring } = (w.sim as unknown as { plays: { ring: { id: string; x: number; z: number }[] } }).plays;
      for (const p of [w.me, ...ring]) expect(nearest(w, p), `${x.toFixed(1)} ${z.toFixed(1)}`).toBeGreaterThanOrEqual(0.2);
      for (const p of ring) for (const q of ring) if (p !== q) expect(dist(p, q)).toBeGreaterThanOrEqual(0.55);
      n++;
      if (ring.length === 8) full++;
    }
    // and there is still room for eight nearly everywhere
    expect(full / n).toBeGreaterThan(0.8);
  });
  it('a click on a flag: I stand at the nearest free point beside the row', () => {
    const w = new World(lists(12));
    w.run(1);
    for (const f of [...w.props('flag'), ...w.props('stick')]) {
      expect(w.sim.walkMe(f.x, f.z)).toBe(true);
      expect(nearest(w, w.me.to!)).toBeGreaterThanOrEqual(0.2);
      expect(dist(w.me.to!, f)).toBeLessThan(1.6);
    }
  });
  it('nor does a row come up through somebody: the list comes later, or its owner does', () => {
    const plain = many(12).map((a) => agent(a.id, { staffId: a.id }));
    let taken = 0;
    for (const first of [plain, plain.slice(0, 2)]) for (let i = 0; i < 40; i++) {
      const s = PARK_MAP.desks[i % 10]!;
      const w = new World([...first, ...ask(6)]);
      // nothing goes on: the rows are found
      w.run(3);
      w.sim.walkMe(s.x + Math.sin(i * 0.7) * 1.1, s.z + Math.cos(i * 0.7) * 1.1);
      w.sim.settle();
      w.set([...lists(6 + (first === plain ? 6 : 0)), ...ask(6)]);
      w.sim.settle();
      if (all(w).some((a) => a.spot?.id.startsWith('askme'))) taken++;
      for (const a of all(w)) if (a === w.me || a.spot?.id.startsWith('askme')) expect(nearest(w, a), `${i} ${a.spot!.id}`).toBeGreaterThanOrEqual(0.2);
    }
    expect(taken).toBe(80);
  });
  it('nor who stands for the photo, unless a face would be hidden because of that', () => {
    for (let i = 0; i < 48; i++) {
      const w = new World(lists(12));
      w.run(1);
      w.sim.gather(true, (i / 48) * Math.PI * 2);
      for (const a of all(w)) if (a.play?.kind === 'photo') expect(nearest(w, a.to!), `${i}`).toBeGreaterThanOrEqual(0.2);
    }
  });
});

describe('coming to rest', () => {
  it('whoever arrives still has to sit down, also when they come from the right side: no pause before it', () => {
    let came = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const all = Array.from({ length: 24 }, (_, i) => agent(`a${seed}${i}`, idle));
      const w = new World(all, true, [], seed);
      w.run(3);
      w.set(all.map((a) => agent(a.id, { statusSince: w.now })));
      const there = new Set<string>();
      w.run(25, () => {
        for (const a of w.sim.actors.values()) {
          if (!a.spot) there.delete(a.id);
          else if (!there.has(a.id)) {
            there.add(a.id);
            came++;
            if (w.now > NOW + 3100) expect(a.settled, a.spot.id).toBe(false);
          }
        }
      });
    }
    expect(came).toBeGreaterThan(100);
  });
});

describe('standing next to a blanket', () => {
  it('… nor in one who found no room on it and waits on the lawn', () => {
    const kids = Array.from({ length: 7 }, (_, i) => kid(`h${i}`));
    for (let i = 0; i < 24; i++) {
      const w = new World([agent('lead'), ...kids]);
      w.calm = true;
      w.run(1);
      const h = w.a('h6');
      expect(h.goal!.id).toMatch(/^lawn/);
      w.set([agent('lead'), ...kids.map((k) => (k.id === 'h6' ? agent('h6', { ...waiting, kind: 'subagent', parentId: 'lead' }) : k)), ...many(2).map((a) => agent(a.id, waiting))]);
      const r = [0.8, 1.1, 1.4][i % 3]!;
      w.sim.walkMe(h.x + Math.sin((i / 24) * 6.283) * r, h.z + Math.cos((i / 24) * 6.283) * r);
      w.until(() => w.me.spot?.id === 'mine', 30);
      w.run(20);
      pairs(w, (a, b) => void (a.spot && b.spot && expect(dist(a, b), `${i}: ${a.id} ${a.spot.id}, ${b.id} ${b.spot.id}`).toBeGreaterThan(0.4)));
    }
  });
  it('nor on the place a lead comes back to when the question is answered; I do not either', () => {
    for (let i = 0; i < 60; i++) {
      const p = PARK_MAP.teams[i % 3]![0]!;
      const w = new World(['l0', 'l1', 'l2'].flatMap((l) => [agent(l, waiting), kid(`${l}k`, l)]));
      w.run(1);
      const r = 0.7 + (i % 7) * 0.2;
      w.sim.walkMe(p.x + Math.sin(i) * r, p.z + Math.cos(i) * r);
      w.until(() => w.me.spot?.id === 'mine', 30);
      const { ring } = (w.sim as unknown as { plays: { ring: { id: string; x: number; z: number }[] } }).plays;
      for (const t of PARK_MAP.teams.slice(0, 3)) for (const s of [...ring, w.me]) expect(dist(s, t[0]!), `${i}: ${s.id} ${t[0]!.id}`).toBeGreaterThan(0.5);
    }
  });
  it('nobody lies down where somebody comes back to after the photo', () => {
    const nap = PARK_MAP.naps[2]!;
    let near = 0;
    for (let i = 0; i < 24; i++) {
      const w = new World([...many(8).map((a) => agent(a.id, waiting)), ...many(3, 'n')]);
      w.run(1);
      const r = 0.95 + (i % 3) * 0.3;
      w.sim.walkMe(nap.x + Math.sin((i / 24) * 6.283) * r, nap.z + Math.cos((i / 24) * 6.283) * r);
      w.run(15);
      if (all(w).some((a) => a.goal!.id.startsWith('askme') && dist(a.goal!, nap) < 0.5)) near++;
      w.sim.gather(true);
      w.run(1);
      w.set([...many(8).map((a) => agent(a.id, waiting)), ...many(3, 'n').map((a) => agent(a.id, resting))]);
      w.sim.gather(false);
      const goals = all(w).map((a) => a.goal!);
      for (const p of goals) for (const q of goals) if (p !== q) expect(dist(p, q), `${i}: ${p.id} ${q.id}`).toBeGreaterThan(0.45);
    }
    expect(near).toBeGreaterThan(3);
  });
  it('nobody goes back to a place on the lawn where I stand by now', () => {
    const kids = Array.from({ length: 6 }, (_, i) => kid(`h${i}`));
    const w = new World([agent('lead'), ...kids, ...many(20)]);
    w.run(1);
    const h = w.a('h5');
    const had = h.goal!;
    expect(had.id).toMatch(/^lawn/);
    // there is room on the blanket now
    w.set([agent('lead'), ...kids.slice(1), ...many(20)]);
    w.run(15);
    expect(h.goal!.id).toMatch(/^team/);
    w.sim.walkMe(had.x, had.z);
    w.until(() => w.me.spot?.id === 'mine', 30);
    expect(dist(w.me, had)).toBeLessThan(0.3);
    // without a lead they go to places of their own
    w.set([...kids.slice(1), ...many(20)]);
    w.run(20);
    expect(h.spot).not.toBeNull();
    pairs(w, (a, b) => void (a.spot && b.spot && expect(dist(a, b), `${a.id} ${a.spot.id}, ${b.id} ${b.spot.id}`).toBeGreaterThan(0.4)));
  });
  it('nobody who comes to me with a request stands in a helper, also not in one who waits', () => {
    for (const p of PARK_MAP.teams.flatMap((t) => t.slice(1, 3)))
      for (const [dx, dz] of [[0.95, 0], [-0.95, 0], [0, 0.95], [0, -0.95], [1, 1], [-1, 1]] as const) {
        const w = new World([agent('lead'), kid('h0'), kid('h1'), kid('h2'), agent('l2'), kid('i0', 'l2'), agent('l3'), kid('j0', 'l3'), kid('j1', 'l3')].map((a) => (a.parentId ? agent(a.id, { ...waiting, kind: 'subagent', parentId: a.parentId }) : a)));
        w.calm = true;
        w.run(1);
        w.sim.walkMe(p.x + dx, p.z + dz);
        w.until(() => w.me.spot?.id === 'mine', 30);
        w.run(1);
        w.set([...w.sim.actors.values()].filter((a) => a.kind === 'agent').map((a) => a.snap).concat(many(4).map((a) => agent(a.id, waiting))));
        w.run(22);
        pairs(w, (a, b) => void (a.spot && b.spot && expect(dist(a, b), `${a.spot.id} ${b.spot.id}`).toBeGreaterThan(0.4)));
      }
  });
});

describe('a stroll', () => {
  it('does not stop where somebody with a request may stand in a moment', () => {
    let stood = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const w = new World([], true, Array.from({ length: 6 }, (_, i) => `r${i}`), seed);
      const { plays } = w.sim as unknown as { plays: { ring: { x: number; z: number }[]; walkMe(x: number, z: number): boolean } };
      w.run(1);
      const [x, z] = STROLLS[(seed * 5) % STROLLS.length]!;
      w.run(900, () => {
        // I stand next to one of the points people stroll to, again and again
        if (w.sim.t % 50 < 0.1) plays.walkMe(x + 1, z);
        for (const a of all(w)) {
          if (a.play?.kind !== 'stroll' || a.spot?.id !== 'stroll') continue;
          stood++;
          for (const p of w.me.spot?.id === 'mine' ? plays.ring : PARK_MAP.ask) expect(dist(p, a)).toBeGreaterThan(0.45);
        }
      }, 1 / 10);
    }
    expect(stood).toBeGreaterThan(20);
  });
  it('nobody new is given the place where somebody stands on theirs', () => {
    let stood = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const w = new World([], true, Array.from({ length: 8 }, (_, i) => `r${i}`), seed);
      const plays = (w.sim as unknown as { plays: { feet(): { x: number; z: number }[] } }).plays;
      w.run(600, () => {
        for (const a of all(w)) {
          if (a.spot?.id !== 'stroll') continue;
          stood++;
          expect(plays.feet().some((p) => dist(p, a) < 0.01)).toBe(true);
        }
      }, 1 / 10);
    }
    expect(stood).toBeGreaterThan(20);
  });
});
