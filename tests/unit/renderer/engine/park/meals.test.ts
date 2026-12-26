import { describe, expect, it } from 'vitest';
import { doneAt, eatenAt, eaterOf, eatPose, picks, WAYS } from '../../../../../src/renderer/src/engine/park/sim/eating';
import { newPose, P, poseAt } from '../../../../../src/renderer/src/engine/park/art/person';
import { BLOWS, GUST_S, Wind } from '../../../../../src/renderer/src/engine/park/sim/wind';
import { EMPTY_MS, ROLL_S, Rugs } from '../../../../../src/renderer/src/engine/park/sim/rugs';
import { residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { agent, dist, idle, NOW, World } from './people';

const names = Array.from({ length: 60 }, (_, i) => `s${i}`);
describe('how somebody eats', () => {
  it('the same person always the same way; among many people there is every way, and every favourite', () => {
    for (const n of names) expect(eaterOf(n)).toEqual(eaterOf(n));
    expect(new Set(names.map((n) => eaterOf(n).way)).size).toBe(WAYS.length);
    expect(new Set(names.map((n) => eaterOf(n).likes[0])).size).toBe(5);
    for (const n of names) expect(picks(eaterOf(n), [eaterOf(n).likes[0]!])).toBe(eaterOf(n).likes[1]);
  });
  it('it gets smaller with every bite, never larger, and is gone at the end; every way takes its own time', () => {
    const took = new Set<number>();
    for (const way of WAYS) {
      const e = eaterOf(names.find((n) => eaterOf(n).way === way)!);
      took.add(Math.round(doneAt(e) * 10));
      expect(doneAt(e)).toBeGreaterThan(6);
      expect(doneAt(e)).toBeLessThan(20);
      let left = 1;
      for (let s = 0.7; s < doneAt(e) + 1; s += 1 / 30) {
        const p = poseAt(newPose(), 'eat', 'ground', s, 0, 0.3);
        eatPose(p, e, s, s);
        expect(p.every(Number.isFinite)).toBe(true);
        expect(p[P.food]).toBeLessThanOrEqual(left + 1e-6);
        left = p[P.food]!;
        if (s > eatenAt(e)) expect(left).toBe(0);
      }
    }
    expect(took.size).toBeGreaterThanOrEqual(4);
  });
  const same = names.filter((n) => eaterOf(n).likes[0] === eaterOf(names[0]!).likes[0]).slice(0, 2);
  it('two with the same favourite reach for it together; one lets go and gets something else, the next time the other one', () => {
    const w = new World(same.map((s, i) => agent(`a${i}`, { ...idle, staffId: s })));
    w.run(1);
    const gave: string[] = [];
    for (let round = 0; round < 2; round++) {
      expect(w.sim.touch('basket', 0, 0, 0)).toBe(true);
      w.run(1.5);
      // only the one both want lies there
      expect(w.foods().length).toBe(1);
      const both = ['a0', 'a1'].map((id) => w.a(id));
      w.until(() => both.every((a) => a.spot?.id.startsWith('team0')), 30);
      w.until(() => w.foods().length === 2, 8);
      const first = both.find((a) => [P.food, P.apple, P.riceBall, P.cookie, P.melon].some((i) => a.pose[i]! > 0.5) || a.pose[P.torsoX]! > 0.2)!;
      gave.push(both.find((a) => a !== first)!.id);
      w.until(() => w.foods().length === 0, 8);
      w.until(() => both.every((a) => !a.play && a.spot !== null), 60);
      w.run(3);
    }
    expect(gave[0]).not.toBe(gave[1]);
  });
  const FOOD = [P.food, P.apple, P.riceBall, P.cookie, P.melon];
  const held = (w: World, id: string): number => FOOD.reduce((n, i) => n + w.a(id).pose[i]!, 0);
  const two = (): World => {
    const w = new World(same.map((s, i) => agent(`a${i}`, { ...idle, staffId: s })));
    w.run(1);
    return w;
  };
  /** two colleagues without a session have the idea themselves, and sit there with something for them */
  const [r0, r1] = same.map(residentId) as [string, string];
  const group = (): World => {
    const w = new World([], true, same);
    w.sim.settle();
    (w.sim.plays as unknown as { pastimes: { only: string | null } }).pastimes.only = 'picnic';
    w.until(() => [r0, r1].every((id) => w.a(id).play?.doing?.eats === true), 300);
    return w;
  };
  const called = (w: World): void => w.set([agent('x', { staffId: same[1], statusSince: w.now })]);
  it('a picnic of their own: one is called away, the other one eats up, and gets nothing more', () => {
    const w = group();
    w.until(() => held(w, r0) > 0.5, 12);
    called(w);
    let least = 1;
    w.until(() => {
      if (w.a(r0).play?.doing?.eats) least = Math.min(least, held(w, r0));
      return !w.a(r0).play?.doing?.eats;
    }, 40);
    expect(least).toBeCloseTo(0, 6);
    w.run(6);
    expect(w.foods().length).toBe(0);
    expect(w.props('lid').every((p) => p.pitch === 0)).toBe(true);
  });
  it('their basket is touched in the moment one of them is called away: the others get something', () => {
    const w = group();
    const { k } = w.a(r0).play!.doing!.group!;
    w.until(() => [r0, r1].every((id) => !w.a(id).play?.doing?.eats) && w.props('lid').every((p) => p.pitch === 0), 60);
    called(w);
    expect(w.a('x').spot).toBeNull();
    expect(() => w.sim.touch('basket', k, 0, 0)).not.toThrow();
    w.run(3);
    expect(w.a(r0).play?.doing?.eats).toBe(true);
  });
  it('who lets go is called away before the other thing is out of the basket: it does not come', () => {
    const w = two();
    w.sim.touch('basket', 0, 0, 0);
    const meals = (w.sim.plays as unknown as { meals: { of_: Map<unknown, { duel: { at: number | null; gives: { id: string } } | null }> } }).meals;
    const duel = [...meals.of_.values()][0]!.duel!;
    w.until(() => duel.at !== null, 30);
    w.until(() => w.sim.t > duel.at! + 1.6, 3);
    w.now_(duel.gives.id, { status: 'working' });
    let most = 0;
    w.run(6, () => void (most = Math.max(most, w.foods().length)));
    expect(most).toBeLessThanOrEqual(1);
  });
  it('a time that came to nothing does not count for whose turn it is', () => {
    const w = two();
    const meals = (w.sim.plays as unknown as { meals: { of_: Map<unknown, { duel: { gives: { id: string } } | null }> } }).meals;
    const gives = (): string => [...meals.of_.values()][0]!.duel!.gives.id;
    w.sim.touch('basket', 0, 0, 0);
    const first = gives();
    w.now_('a1', { status: 'working' });
    w.until(() => w.a('a0').play === null && w.props('lid').every((p) => p.pitch === 0), 60);
    w.now_('a1', idle);
    w.run(4);
    expect(w.sim.touch('basket', 0, 0, 0)).toBe(true);
    expect(gives()).toBe(first);
  });
  it('put in place at once in the middle of it, they have what they had, and as much of it', () => {
    const w = two();
    w.sim.touch('basket', 0, 0, 0);
    w.until(() => held(w, 'a0') > 0.1 && held(w, 'a0') < 0.8 && held(w, 'a1') > 0, 60);
    const was = FOOD.map((i) => w.a('a0').pose[i]!);
    w.a('a0').settled = false;
    w.sim.settle();
    FOOD.forEach((i, k) => expect(Math.abs(w.a('a0').pose[i]! - was[k]!)).toBeLessThan(0.3));
    // … and when both are at work by then, nothing of it is left
    w.now_('a0', { status: 'working' });
    w.now_('a1', { status: 'working' });
    w.sim.settle();
    expect(w.foods().length).toBe(0);
    expect(w.props('lid').every((p) => p.pitch === 0)).toBe(true);
  });
  it('focus mode, where the time of the park all but stands still: it is over by the clock', () => {
    for (const late of [false, true]) {
      const w = two();
      w.calm = !late;
      w.sim.touch('basket', 0, 0, 0);
      w.until(() => ['a0', 'a1'].every((id) => w.a(id).spot?.id.startsWith('team0')), 30);
      if (late) w.run(4);
      w.calm = true;
      for (let s = 0; s < 20; s++) {
        w.now += 1000;
        w.sim.step(1 / 60, w.now, true);
      }
      w.run(8);
      expect(w.a('a0').play).toBeNull();
      expect(w.foods().length).toBe(0);
      expect(w.sim.touch('basket', 0, 0, 0)).toBe(true);
    }
  });
  it('while they sit and eat, and while something lies there for nobody, it costs no more pictures than work', () => {
    const w = two();
    w.sim.touch('basket', 0, 0, 0);
    w.until(() => ['a0', 'a1'].every((id) => held(w, id) > 0.5), 60);
    // (what they took is just gone from the blanket)
    w.run(0.5);
    w.run(4, () => expect(w.sim.moving).toBe(false));
    expect(w.sim.life(w.now)).toBe('work');
    const v = new World([agent('b')]);
    v.run(1);
    v.sim.touch('basket', 0, 0, 0);
    v.run(2);
    v.run(3, () => expect(v.sim.moving).toBe(false));
    expect(v.foods().length).toBe(2);
    v.run(5);
    expect(v.foods().length).toBe(0);
  });
  it('both hands are over it while they look at each other, from whichever side', () => {
    const w = two();
    const hand = (id: string, [hx, hz]: [number, number]): { x: number; z: number } => {
      const q = w.a(id);
      const [x, z] = [q.pose[hx]! * q.scale, q.pose[hz]! * q.scale];
      return { x: q.x + x * Math.cos(q.yaw) + z * Math.sin(q.yaw), z: q.z - x * Math.sin(q.yaw) + z * Math.cos(q.yaw) };
    };
    const meals = (w.sim.plays as unknown as { meals: { of_: Map<unknown, { duel: { at: number | null; x: number; z: number } | null }> } }).meals;
    w.sim.touch('basket', 0, 0, 0);
    const duel = [...meals.of_.values()][0]!.duel!;
    w.until(() => duel.at !== null && w.sim.t > duel.at + 1.3, 40);
    for (const id of ['a0', 'a1']) expect(Math.min(dist(hand(id, [P.hrx, P.hrz]), duel), dist(hand(id, [P.hlx, P.hlz]), duel)), id).toBeLessThan(0.12);
    // … and what one of them gets is where the hand is that takes it
    w.until(() => w.sim.t > duel.at! + 1.9, 2);
    const it = w.foods()[0]!;
    expect(Math.min(...['a0', 'a1'].map((id) => dist(hand(id, [P.hrx, P.hrz]), it)))).toBeLessThan(0.15);
  });
  it('less motion, everybody put in place with every step: a basket nobody comes to opens all the same, and closes', () => {
    const w = new World([agent('b')]);
    w.calm = true;
    w.run(1);
    expect(w.sim.touch('basket', 0, 0, 0)).toBe(true);
    let there = 0;
    w.run(9, () => {
      w.sim.settle();
      if (w.foods().length) there++;
    });
    expect(there / 30).toBeGreaterThan(3);
    expect(w.foods().length).toBe(0);
  });
  it('one of the two is called to work meanwhile: the other one eats, and nothing stays there', () => {
    const w = new World(same.map((s, i) => agent(`a${i}`, { ...idle, staffId: s })));
    w.run(1);
    w.sim.touch('basket', 0, 0, 0);
    w.until(() => w.a('a0').spot?.id.startsWith('team0') === true, 30);
    w.now_('a1', { status: 'working' });
    w.until(() => w.a('a0').play === null, 45);
    w.run(8);
    expect(w.foods().length).toBe(0);
    expect(w.props('lid').every((p) => p.pitch === 0)).toBe(true);
  });
});

describe('the blankets', () => {
  it('roll out for whoever comes near, stay while somebody is on the way, and are rolled up when nobody was there for a while', () => {
    const r = new Rugs();
    let use: 'none' | 'far' | 'here' = 'none';
    let now = NOW;
    const run = (s: number): void => {
      for (let i = 0; i < s * 20; i++) r.step(1 / 20, (now += 50), (k) => (k === 2 ? use : 'none'));
    };
    run(1);
    expect([0, 1, 2, 3].map((k) => r.lies(k))).toEqual([true, false, false, false]);
    use = 'far';
    run(2);
    expect(r.lies(2)).toBe(false);
    use = 'here';
    run(ROLL_S + 0.1);
    expect([0, 1, 2, 3].map((k) => r.lies(k))).toEqual([true, false, true, false]);
    expect(r.busy).toBe(false);
    use = 'far';
    run(EMPTY_MS / 1000 + 5);
    expect(r.lies(2)).toBe(true);
    use = 'none';
    run(EMPTY_MS / 1000 - 1);
    expect(r.lies(2)).toBe(true);
    run(1.2);
    expect(r.busy).toBe(true);
    // it is just being rolled up when somebody sets out for it
    use = 'far';
    run(ROLL_S + 0.1);
    expect(r.lies(2)).toBe(true);
    use = 'none';
    run(EMPTY_MS / 1000 + 1 + ROLL_S);
    expect(r.lies(2)).toBe(false);
  });
});

describe('the wind', () => {
  it('goes from one side to the other, and is quite over afterwards; none while it may not', () => {
    const w = new Wind(3);
    let t = 0;
    for (; t < 200; t += 0.05) expect(w.step(t, NOW + t * 1000, false, true)).toBe(false);
    while (!w.step(t, NOW + t * 1000, true, true)) t += 0.05;
    const at = (d: number): number => {
      for (let s = 0; s < GUST_S; s += 0.02) if (w.at(BLOWS[0] * d, BLOWS[1] * d, t + s) > 0.05) return s;
      return Infinity;
    };
    expect(at(-8)).toBeLessThan(at(0));
    expect(at(0)).toBeLessThan(at(8));
    expect(w.at(9, -4, t + GUST_S)).toBe(0);
    // what is large goes along slowly: from rest, without a leap, and back to rest
    let last = 0;
    let most = 0;
    for (let s = 0; s <= GUST_S; s += 1 / 60) {
      const p = w.push(-3, 1, t + s);
      expect(Math.abs(p - last)).toBeLessThan(0.05);
      most = Math.max(most, p);
      last = p;
    }
    expect(most).toBeGreaterThan(0.6);
    expect(most).toBeLessThan(1.5);
    expect(last).toBe(0);
    w.step(t + GUST_S, NOW + (t + GUST_S) * 1000, true, true);
    expect(w.blows).toBe(false);
    expect(w.push(0, 0, t + 1)).toBe(0);
  });
  /** in the middle of a gust, everybody in a hat */
  const gust = (activity: 'writing' | 'reading'): World => {
    const w = new World([0, 1, 2, 3].map((i) => agent(`a${i}`, { activity })));
    w.sim.hats = () => true;
    w.until(() => w.sim.plays.wind.blows, 120);
    return w;
  };
  it('a hand goes to the hat, but not one that holds something', () => {
    for (const [activity, up] of [['writing', true], ['reading', false]] as const) {
      const w = gust(activity);
      let top = 0;
      w.run(GUST_S, () => {
        for (let i = 0; i < 4; i++) top = Math.max(top, w.a(`a${i}`).pose[P.hry]! - w.a(`a${i}`).pose[P.hipY]!);
      });
      expect(top > 0.6, activity).toBe(up);
    }
  });
  it('focus mode begins with the hands at the hats: they still come down in pictures', () => {
    const w = gust('writing');
    const up = (): number => Math.max(...[0, 1, 2, 3].map((i) => w.a(`a${i}`).pose[P.hry]! - w.a(`a${i}`).pose[P.hipY]!));
    w.until(() => up() > 0.65, 5);
    w.calm = true;
    w.run(0.05);
    expect(w.sim.moving).toBe(true);
    w.until(() => !w.sim.moving, 3);
    expect(up()).toBeLessThan(0.45);
  });
  it('nobody looks closely and nobody works: it does not blow, and nothing is drawn for it', () => {
    const w = new World([agent('i', idle)]);
    w.run(5);
    w.run(120, () => expect(w.sim.plays.wind.blows).toBe(false));
  });
});
