/** They care about me: what it takes, and that none of it happens too often. */
import { describe, expect, it } from 'vitest';
import { HELLO_EVERY_MS, HUFF_S, LIFTS, NOTICE_EVERY_MS, POINT_EVERY_MS, TREAT_AFTER_MS, TREAT_EVERY_MS } from '../../../../../src/renderer/src/engine/park/sim/care';
import type { Cup } from '../../../../../src/renderer/src/engine/park/sim/cups';
import { LONG_WORK_MS, SOME_WORK_MS } from '../../../../../src/renderer/src/engine/park/sim/moods';
import { Pastimes } from '../../../../../src/renderer/src/engine/park/sim/pastimes';
import type { Plays } from '../../../../../src/renderer/src/engine/park/sim/plays';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { PARK_MAP, TO_VIEWER } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, dist, failed, idle, resident, World } from './people';

const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const plays = (w: World): Plays => (w.sim as unknown as { plays: Plays }).plays;
const all = (w: World): Actor[] => [...w.sim.actors.values()];
const friends = (w: World): Actor[] => all(w).filter((a) => a.kind !== 'me');
/** nobody has anything of their own to do (the caring is not that) */
function quiet(n = 8, seed = 1): World {
  const w = new World([], true, names(n), seed);
  w.sim.settle();
  plays(w).pastimes.only = 'sapling';
  return w;
}
const waves = (w: World): Actor[] => friends(w).filter((a) => plays(w).gestures.of(a, w.sim.t)?.pose === 'waveBig');
const treats = (w: World): Actor | undefined => friends(w).find((a) => Pastimes.of(a)?.what === 'treat');
/** I sit down under the tree, or on the bench by the pond */
function sit(w: World, kind: 'ring' | 'bench' | 'blanket' = 'ring'): void {
  const i = PARK_MAP.perches.findIndex((p) => p.kind === kind);
  const s = PARK_MAP.perches[i]!.seats[kind === 'ring' ? 2 : 0]!;
  expect(w.sim.touch('perch', i, s.x, s.z)).toBe(true);
  w.until(() => w.me.spot?.id === 'mine', 40);
}

describe('a coffee for me', () => {
  it('only when I sit there for a while: two cups come, one for me, and they sit down beside me', () => {
    const w = quiet();
    sit(w);
    const s = w.until(() => treats(w) !== undefined, 80);
    expect(s * 1000).toBeGreaterThan(TREAT_AFTER_MS);
    const a = treats(w)!;
    const cups = (): number => w.props('cup').length + [a, w.me].filter((q) => q.pose[P.mug]! > 0.5).length;
    w.until(() => a.spot?.id === 'offer', 40);
    expect(dist(a, w.me)).toBeLessThan(1.1);
    // two cups all the time from here on
    w.until(() => {
      expect(cups()).toBe(2);
      return a.spot !== null && a.spot.id.startsWith('tree');
    }, 20);
    w.run(2);
    expect(cups()).toBe(2);
    expect(dist(a, w.me)).toBeLessThan(1.1);
    expect(w.me.pose[P.mug]).toBeGreaterThan(0.9);
    // a while together, then home
    const stay = w.until(() => Pastimes.of(a)?.home === true, 120);
    expect(stay).toBeGreaterThan(35);
    w.until(() => !a.play, 40);
    w.run(1);
    expect(w.me.pose[P.mug]).toBeLessThan(0.1);
    expect(w.props('cup')).toHaveLength(0);
  });
  it('not again for ten minutes', () => {
    const w = quiet();
    const at: number[] = [];
    let was: Actor | undefined;
    // (after a few minutes I go back to my table by myself)
    for (let i = 0; i < 11; i++) {
      sit(w);
      w.run(195, () => {
        const a = treats(w);
        if (a && !was) at.push(w.now);
        was = a;
      }, 1 / 10);
    }
    expect(at.length).toBeGreaterThan(1);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(TREAT_EVERY_MS);
  });
  it('I get up before it is there: they turn round; while I sit with it: it was nice', () => {
    const w = quiet();
    sit(w);
    w.until(() => (treats(w)?.v ?? 0) > 0.5, 80);
    const a = treats(w)!;
    w.sim.walkMe(5, 3);
    w.until(() => !a.play, 40);
    expect(a.spot).toBe(a.goal);
    w.run(1);
    expect(w.props('cup')).toHaveLength(0);
    const v = quiet();
    sit(v);
    v.until(() => treats(v)?.spot?.id.startsWith('tree') === true, 120);
    const b = treats(v)!;
    v.run(3);
    v.sim.walkMe(5, 3);
    v.run(1);
    // my cup stands where I sat, and they take it along
    expect(v.me.pose[P.mug]).toBeLessThan(0.05);
    expect(v.props('cup').some((c) => Math.abs(c.y - 0.43) < 0.02)).toBe(true);
    expect(v.until(() => !b.play, 40)).toBeLessThan(30);
    v.run(1);
    expect(v.props('cup')).toHaveLength(0);
  });
  it('they stand to my side with it, not between me and whoever looks: my face and the cup can be seen', () => {
    for (const yaw of [TO_VIEWER, TO_VIEWER + 1, TO_VIEWER - 1, TO_VIEWER + Math.PI]) for (const kind of ['ring', 'blanket'] as const) {
      const w = quiet();
      w.sim.attend(w.now, yaw);
      sit(w, kind);
      w.until(() => treats(w)?.spot?.id === 'offer', 120);
      const a = treats(w)!;
      const [x, z] = [a.x - w.me.x, a.z - w.me.z];
      const front = x * Math.sin(yaw) + z * Math.cos(yaw);
      if (front > 0) expect(Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)), `${kind} ${yaw}`).toBeGreaterThan(0.4);
      expect(Math.hypot(x, z)).toBeLessThan(1.1);
      if (kind !== 'ring' || yaw !== TO_VIEWER) continue;
      // and they sit down on that side of me: not across me
      const side = (): number => Math.sign((a.x - w.me.x) * Math.cos(w.me.yaw) - (a.z - w.me.z) * Math.sin(w.me.yaw));
      const at = side();
      w.until(() => a.spot?.id.startsWith('tree') === true, 40);
      expect(side()).toBe(at);
    }
  });
  it('on a blanket as well: they sit down on it beside me, and my cup stands on it when I am off', () => {
    const w = quiet();
    sit(w, 'blanket');
    w.until(() => treats(w)?.spot?.id.startsWith('team') === true, 140);
    const a = treats(w)!;
    w.run(2);
    expect(dist(a, w.me)).toBeLessThan(1.25);
    expect(w.me.pose[P.mug]).toBeGreaterThan(0.9);
    expect(a.pose[P.mug]).toBeGreaterThan(0.9);
    w.sim.walkMe(5, 1.2);
    w.run(1);
    expect(w.props('cup').some((c) => c.y < 0.06)).toBe(true);
    w.until(() => !a.play, 40);
    w.run(1);
    expect(w.props('cup')).toHaveLength(0);
  });
  it('not at my own place: around it people work', () => {
    const w = quiet();
    w.run(120);
    expect(treats(w)).toBeUndefined();
  });
  it('I get up at any moment after I was given mine: never two cups in one hand', () => {
    for (let wait = 0; wait < 1.2; wait += 0.15) {
      const w = quiet();
      sit(w);
      w.until(() => treats(w) !== undefined && Pastimes.of(treats(w)!)!.n === 2, 140);
      const a = treats(w)!;
      w.run(wait);
      w.sim.walkMe(5, 3);
      const { list } = plays(w).cups as unknown as { list: Cup[] };
      w.until(() => {
        const hands = list.flatMap((c) => ('a' in c.at ? [`${c.at.a.id} ${c.at.hand}`] : []));
        expect(new Set(hands).size, `${wait}`).toBe(hands.length);
        return !a.play;
      }, 60);
    }
  });
  it('work calls them away with the cups in their hands: nothing stays behind', () => {
    const w = new World(names(6).map((id) => agent(id, { ...idle, staffId: id })));
    w.sim.settle();
    plays(w).pastimes.only = 'sapling';
    sit(w);
    w.until(() => treats(w)?.spot?.id === 'offer', 120);
    const a = treats(w)!;
    w.now_(a.id, {});
    expect(a.play).toBeNull();
    w.run(1);
    expect(w.props('cup')).toHaveLength(0);
    w.until(() => a.spot === a.home, 40);
    expect(a.pose[P.mug]).toBeLessThan(0.05);
    expect(w.me.pose[P.mug]).toBeLessThan(0.05);
  });
});

describe('at the pond', () => {
  it('somebody near points out a duck to me, and not again within two minutes', () => {
    const w = quiet(10);
    const points = (): boolean => friends(w).some((a) => plays(w).gestures.of(a, w.sim.t)?.pose === 'point');
    const at: number[] = [];
    let was = false;
    for (let i = 0; i < 12; i++) {
      // to the water and off again
      for (const [x, z] of [[-4.6, 3.4], [0, 3.4]] as const) {
        w.sim.walkMe(x, z);
        w.run(12, () => {
          const is = points();
          if (is && !was && (!at.length || w.now - at.at(-1)! > 5000)) at.push(w.now);
          was = is;
        });
      }
    }
    expect(at.length).toBeGreaterThan(1);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(POINT_EVERY_MS - 1500);
  });
});

describe('back after a long time', () => {
  it('one or two wave to me, each once, and then it is quiet again', () => {
    const w = quiet();
    w.run(1);
    w.sim.welcome(TO_VIEWER);
    const seen = new Set<Actor>();
    w.run(4, () => waves(w).forEach((a) => seen.add(a)));
    expect(seen.size).toBeGreaterThan(0);
    expect(seen.size).toBeLessThanOrEqual(2);
    for (const a of seen) if (a.spot!.seat === 'stand') expect(Math.cos(a.yaw - TO_VIEWER)).toBeGreaterThan(-1);
    w.run(2);
    expect(w.sim.moving).toBe(false);
  });
  it('not again within ten minutes, not when it is to be calm, and nobody drops their work for it', () => {
    const w = quiet();
    w.run(1);
    const go = (v: World): number => {
      let n = 0;
      v.sim.welcome(TO_VIEWER);
      v.run(4, () => void (n = Math.max(n, waves(v).length)));
      return n;
    };
    expect(go(w)).toBeGreaterThan(0);
    expect(go(w)).toBe(0);
    w.now += HELLO_EVERY_MS - 20_000;
    expect(go(w)).toBe(0);
    w.now += 20_000;
    expect(go(w)).toBeGreaterThan(0);
    const calm = quiet();
    calm.calm = true;
    calm.run(1);
    expect(go(calm)).toBe(0);
    expect(calm.sim.moving).toBe(false);
    const busy = new World(names(5).map((id) => agent(id, { staffId: id })));
    busy.sim.settle();
    expect(go(busy)).toBe(0);
  });
});

describe('the pointer', () => {
  const free = (w: World): Actor => friends(w).find((a) => a.habit !== 'nap' && a.spot !== null)!;
  it('rests on somebody: they look up, and the same one not again for twenty seconds', () => {
    const w = quiet();
    w.run(1);
    const a = free(w);
    const yaw = a.yaw + 0.6;
    expect(w.sim.notice(a.id, yaw)).toBe(true);
    w.run(0.8);
    const turned = a.yaw + a.pose[P.headY]!;
    expect(Math.cos(turned - yaw)).toBeGreaterThan(0.95);
    expect(a.pose[P.headX]).toBeLessThan(-0.1);
    expect(w.sim.notice(a.id, yaw)).toBe(false);
    w.run(3);
    expect(w.sim.moving).toBe(false);
    w.run(NOTICE_EVERY_MS / 1000 - 5);
    expect(w.sim.notice(a.id, yaw)).toBe(false);
    w.run(2);
    expect(w.sim.notice(a.id, yaw)).toBe(true);
  });
  it('who works, sleeps or is me does not, nor anybody when it is to be calm or nobody watches', () => {
    const w = new World([agent('a', { staffId: 'a' })], true, ['b']);
    w.sim.settle();
    w.run(1);
    expect(w.sim.notice('a', 0)).toBe(false);
    expect(w.sim.notice(w.me.id, 0)).toBe(false);
    expect(w.sim.notice('nobody', 0)).toBe(false);
    const b = resident('b').id;
    w.sim.live(false);
    expect(w.sim.notice(b, 0)).toBe(false);
    w.sim.live(true);
    w.calm = true;
    w.run(0.1);
    expect(w.sim.notice(b, 0)).toBe(false);
  });
  it(`lifted ${LIFTS} times within a minute: hands on the hips for two seconds, looking at me; else only the dust is brushed off`, () => {
    const w = quiet();
    w.run(1);
    const a = free(w);
    const lift = (): string | undefined => {
      expect(w.sim.lift(a.id)).toBe(true);
      w.run(0.4);
      w.sim.carry(0.3, 4.2);
      w.run(0.8);
      w.sim.drop(TO_VIEWER);
      w.until(() => a.air === null, 5);
      w.run(0.2);
      return a.play?.kind;
    };
    expect(lift()).toBe('dust');
    expect(lift()).toBe('dust');
    expect(lift()).toBe('huff');
    w.run(0.8);
    expect(Math.cos(a.yaw - TO_VIEWER)).toBeGreaterThan(0.9);
    w.run(HUFF_S);
    expect(a.play?.kind).not.toBe('huff');
    // it is forgotten: they count from the beginning. From lift to lift: how long they hang in the air is no matter
    w.run(61, undefined, 0.1);
    for (const [wait, hold, want] of [[0, 1, 'dust'], [24, 1, 'dust'], [21, 14, 'huff']] as const) {
      w.run(wait);
      expect(w.sim.lift(a.id)).toBe(true);
      w.run(hold);
      w.sim.drop(TO_VIEWER);
      w.until(() => a.air === null, 5);
      w.run(0.1);
      expect(a.play?.kind).toBe(want);
    }
    w.run(HUFF_S + 1);
    expect(lift()).toBe('dust');
    // and three times in a quarter of an hour are not too often
    w.run(61, undefined, 0.1);
    for (let i = 0; i < 4; i++) {
      expect(lift()).toBe('dust');
      w.run(35, undefined, 0.1);
    }
  });
});

describe('what their work does to them', () => {
  const pose = (w: World, id: string): string | null => plays(w).gestures.of(w.a(id), w.sim.t)?.pose ?? null;
  it('twenty minutes at it and done: they stretch first, then set out; ten: they lean back; a short piece of work: they set out', () => {
    for (const [ms, want] of [[LONG_WORK_MS, 'stretch'], [LONG_WORK_MS / 2, 'exhale'], [SOME_WORK_MS / 2, null]] as const) {
      const w = new World([agent('a', { staffId: 'a' })]);
      w.sim.settle();
      w.run(1);
      w.now += ms;
      w.sim.step(0, w.now, false);
      w.now_('a', { ...idle, statusSince: w.now });
      w.run(0.4);
      expect(pose(w, 'a')).toBe(want);
      if (want) expect(w.a('a').spot).toBe(w.a('a').home);
      w.until(() => w.a('a').spot === w.a('a').goal && !pose(w, 'a'), 200);
    }
  });
  it('out of an error: relief, right at the desk with the laptop open; and it does not keep them from the next thing', () => {
    const w = new World([agent('a', { staffId: 'a', ...failed })]);
    w.sim.settle();
    w.run(1);
    w.now_('a', {});
    w.run(0.5);
    expect(pose(w, 'a')).toBe('relief');
    expect(w.a('a').spot).toBe(w.a('a').home);
    expect(w.a('a').pose[P.laptop]).toBeGreaterThan(0.9);
    w.run(1.5);
    expect(pose(w, 'a')).toBeNull();
  });
  it('… but no laptop is open while their next task is still in the air', () => {
    const w = new World([agent('a', { staffId: 'a', ...failed })]);
    w.sim.settle();
    w.run(1);
    w.now_('a', {});
    expect(w.sim.play('handover', 'a')).toBe(true);
    w.run(0.7);
    expect(pose(w, 'a')).toBe('relief');
    expect(w.props('plane')).toHaveLength(1);
    expect(w.a('a').pose[P.laptop]).toBeLessThan(0.15);
  });
  it('a long piece of work on my table: a small cheer before they go, turned to whoever looks; a short one: a nod', () => {
    for (const [durationSec, want] of [[900, 'cheer'], [100, 'nod']] as const) {
      const w = new World([agent('a', { staffId: 'a' })]);
      w.sim.settle();
      w.run(1);
      w.now_('a', { status: 'done', activity: 'none', delivery: { at: w.now, durationSec, edits: 1, commands: 0 } });
      const shown = new Set<string | null>();
      w.run(60, () => {
        const p = w.a('a').play;
        if (p?.kind !== 'deliver' || p.part !== 3) return;
        shown.add(plays(w).pose(w.a('a'), w.now));
        expect(Math.cos(w.a('a').yaw - plays(w).viewer)).toBeGreaterThan(0.8);
      });
      expect([...shown]).toEqual([want]);
      expect(w.a('a').play?.kind).not.toBe('deliver');
      expect(w.sim.topFolder).not.toBeNull();
    }
  });
  it('nothing of it with less motion', () => {
    const w = new World([agent('a', { staffId: 'a', ...failed })]);
    w.calm = true;
    w.sim.settle();
    w.run(1);
    w.now_('a', {});
    w.run(0.3, () => expect(pose(w, 'a')).toBeNull());
  });
});
