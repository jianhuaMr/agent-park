/** Feet, poses and faces: nobody glides, nothing leaps, nobody hides anybody. All people made up. */
import { describe, expect, it } from 'vitest';
import { B, P, poseAt, newPose, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { habitPose } from '../../../../../src/renderer/src/engine/park/sim/life';
import { PHOTO_PITCH_MIN } from '../../../../../src/renderer/src/engine/park/sim/photo';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { LIDS, type Pt } from '../../../../../src/renderer/src/engine/park/world/map';
import { WAYS_A_STEP } from '../../../../../src/renderer/src/engine/park/world/path';
import { agent, delivered, dist, failed, idle, waiting, World } from './people';

const many = (n: number): ReturnType<typeof agent>[] => Array.from({ length: n }, (_, i) => agent(`a${String(i).padStart(2, '0')}`));
/** foot 0 (left) or 1 in the park, by the pose alone; y = height over the ground */
const foot = (a: Actor, i: 0 | 1): { x: number; y: number; z: number } => {
  const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
  const [x, z] = [a.pose[P.flx + i * 3]! * a.scale, a.pose[P.flz + i * 3]! * a.scale];
  return { x: a.x + x * c + z * s, y: a.y + a.pose[P.fly + i * 3]!, z: a.z - x * s + z * c };
};
/** the same feet as they are drawn: where the bones of the legs end. A leg that is too short for the pose does not get there */
const SHIN = 0.28;
const bones = new Float32Array(MAX_BONES * 16);
const drawn = (a: Actor): { x: number; z: number }[] => {
  setBones(bones, a.pose);
  const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
  return [B.shinL, B.shinR].map((b) => {
    const [x, , z] = [0, 1, 2].map((q) => (bones[b * 16 + 12 + q]! - bones[b * 16 + 4 + q]! * SHIN) * a.scale) as [number, number, number];
    return { x: a.x + x * c + z * s, z: a.z - x * s + z * c };
  });
};
/** follows the drawn feet of somebody, step by step: how far the one that is down has come from where it was put */
const slides = (): ((a: Actor) => number) => {
  let [down, at] = [-1, { x: 0, z: 0 }];
  return (a) => {
    const [l, r] = [a.pose[P.fly]!, a.pose[P.fry]!];
    const low = l === r ? down : l < r ? 0 : 1;
    const f = drawn(a);
    if (low !== down || low < 0) [down, at] = [low, f[Math.max(0, low)]!];
    return dist(f[Math.max(0, low)]!, at);
  };
};
/** the largest move of a hand against the hips, a foot or the hips from one picture to the next */
const PARTS = [[P.hlx, P.hly, P.hlz], [P.hrx, P.hry, P.hrz], [P.flx, P.fly, P.flz], [P.frx, P.fry, P.frz], [P.hipY]];
const leap = (a: Actor, was: Float32Array): number => {
  const hips = a.pose[P.hipY]! - was[P.hipY]!;
  return Math.max(...PARTS.map((part) => Math.hypot(...part.map((q) => a.pose[q]! - was[q]! - (q === P.hly || q === P.hry ? hips : 0)))));
};

describe('feet', () => {
  it('one that is down stays where it is, whatever they do: off, around corners, sitting down, turning, for the photo', () => {
    for (const hz of [60, 144]) {
      const w = new World(many(9), true, ['r0', 'r1', 'r2']);
      w.run(3, undefined, 1 / hz);
      const last = new Map<Actor, { feet: ReturnType<typeof foot>[]; low: number; pose: Float32Array }>();
      const news = [waiting, delivered(w.now), idle, failed, {}];
      let [k, steps, metres] = [0, 0, 0];
      w.run(75, () => {
        if (++k % (hz * 2) === 0) w.now_(`a0${(k / hz / 2) % 9}`, news[(k / hz / 2) % 5]!);
        if (k % (hz * 11) === 0) w.sim.walkMe(((k * 7) % 9) - 4, 2 + ((k * 3) % 5));
        if (k % (hz * 13) === 0) w.sim.lookMe(-6, -5);
        if (k === hz * 50) w.sim.gather(true, 2);
        if (k === hz * 60) w.sim.gather(false);
        for (const a of w.sim.actors.values()) {
          if (a.outside) continue;
          const feet = [foot(a, 0), foot(a, 1)];
          const low = feet[0]!.y === feet[1]!.y ? -1 : feet[0]!.y < feet[1]!.y ? 0 : 1;
          const was = last.get(a);
          if (was) {
            const moved = feet.map((f, i) => dist(f, was.feet[i]!));
            // the lower one, or both: at least one of them bears the body
            if (low < 0) expect(Math.min(...moved), `${a.id} ${k}`).toBeLessThan(1e-4);
            else if (low === was.low) expect(moved[low], `${a.id} ${k}`).toBeLessThan(1e-4);
            else steps++;
            metres += a.v / hz;
            if (hz === 144) expect(leap(a, was.pose), `${a.id} ${k}`).toBeLessThan(0.06);
          }
          last.set(a, { feet, low, pose: Float32Array.from(a.pose) });
        }
      }, 1 / hz);
      expect(metres).toBeGreaterThan(60);
      // and they do step: about twice a metre, and where they turn
      expect(steps).toBeGreaterThan(metres * 2);
      expect(steps).toBeLessThan(metres * 9);
    }
  }, 30_000);
  it('are drawn where they stand also when I am sent sharply elsewhere on the way: the body gets slower for it', () => {
    const ways = [[[0.3, 4.1], [4, 6.2]], [[4, 6.2], [-3.9, 6.2]]] as const;
    let back = 0;
    for (const deg of [60, 90, 120, 150, 180]) {
      for (const [from, to] of ways) {
        for (const at of [0.4, 0.48, 0.56, 0.64, 0.72, 0.8]) {
          for (const side of [-1, 1]) {
            const ends = [60, 144].map((hz) => {
              const w = new World([]);
              w.run(1);
              w.sim.walkMe(from[0], from[1]);
              w.until(() => w.me.v > 0);
              w.until(() => w.me.v === 0);
              w.sim.walkMe(to[0], to[1]);
              w.run(at, undefined, 1 / hz);
              const a = w.me;
              const top = a.v;
              const [x, z] = a.way[0]!;
              const old = Math.atan2(x - a.x, z - a.z);
              const dir = old + (side * deg * Math.PI) / 180;
              const start = { x: a.x, z: a.z };
              w.sim.walkMe(a.x + Math.sin(dir) * 2.5, a.z + Math.cos(dir) * 2.5);
              const slid = slides();
              let was = { x: a.x, z: a.z };
              let [vx, vz] = [Math.sin(old) * top, Math.cos(old) * top];
              let [t, slow, quick, on] = [0, 0, 0, 0];
              w.run(1, () => {
                t += 1 / hz;
                expect(slid(a), `${deg} ${side} ${at} at ${hz}`).toBeLessThan(0.04);
                // never from full speed one way to full speed another way from one picture to the next (4.2 m/s for straight back)
                const [wx, wz] = [(a.x - was.x) * hz, (a.z - was.z) * hz];
                expect(Math.hypot(wx - vx, wz - vz), `${deg} ${side} ${at} at ${hz}`).toBeLessThan(3.1);
                [vx, vz, was] = [wx, wz, { x: a.x, z: a.z }];
                if (a.v < top * 0.9) slow = t;
                else if (slow && !quick) quick = t;
                on = Math.max(on, (a.x - start.x) * Math.sin(old) + (a.z - start.z) * Math.cos(old));
              }, 1 / hz);
              return { top, slow, quick, on };
            });
            for (const e of ends) if (deg === 180 && e.top > 2) {
              // a stop and a start, each as short as ever, and not far beyond the point
              back++;
              expect(e.quick).toBeGreaterThan(0.3);
              expect(e.quick).toBeLessThan(0.5);
              expect(e.on).toBeLessThan(0.25);
            }
          }
        }
      }
    }
    expect(back).toBeGreaterThan(20);
  }, 30_000);
  it('… and in a busy park, wherever everybody is sent', () => {
    for (const hz of [60, 144]) {
      const w = new World(many(9), true, ['r0', 'r1', 'r2']);
      w.run(3, undefined, 1 / hz);
      const by = new Map<Actor, (a: Actor) => number>();
      const news = [waiting, idle, failed, {}];
      let [k, metres] = [0, 0];
      w.run(120, () => {
        k++;
        if (k % Math.round(hz * 1.5) === 0) w.now_(`a0${(k * 5) % 9}`, (k / hz) % 4 < 1 ? delivered(w.now) : news[k % 4]!);
        if (k % Math.round(hz * 0.7) === 0) {
          const q = (k / hz) * 2.4;
          if (k % 5) w.sim.walkMe(w.me.x + Math.sin(q) * 2.5, w.me.z + Math.cos(q) * 2.5);
          else w.sim.recallMe();
        }
        // the photo is opened and closed, sooner and later
        const q = k % (hz * 20);
        if (q === hz * 15) w.sim.gather(true, k / hz);
        if (q === Math.round(hz * (16 + ((k / hz) % 3)))) w.sim.gather(false);
        for (const a of w.sim.actors.values()) {
          if (a.outside) continue;
          if (!by.has(a)) by.set(a, slides());
          expect(by.get(a)!(a), `${a.id} ${k} at ${hz}`).toBeLessThan(0.04);
          metres += a.v / hz;
        }
      }, 1 / hz);
      expect(metres).toBeGreaterThan(300);
    }
  }, 30_000);
  it('a corner of the way they are on is walked at full speed, wherever a step ends', () => {
    // a step that ends well before the corner, just before it, on it or behind it
    for (const hz of [60, 144]) for (const rest of [0.012, 0.0009, 0.0005, 0, -0.0005, -0.006]) {
      const w = new World([]);
      w.run(1);
      w.sim.walkMe(0.3, 4.1);
      w.until(() => w.me.v > 0);
      w.until(() => w.me.v === 0);
      w.sim.walkMe(-3.9, 6.2);
      w.run(0.5, undefined, 1 / hz);
      const a = w.me;
      expect(a.v).toBeGreaterThan(2.05);
      const far = (a.v / hz) * 6 + rest;
      const dir = Math.atan2(a.way[0]![0] - a.x, a.way[0]![1] - a.z);
      const [x, z] = [a.x + Math.sin(dir) * far, a.z + Math.cos(dir) * far];
      // to the side, at a right angle
      a.way = [[x, z], [x + Math.cos(dir) * 1.5, z - Math.sin(dir) * 1.5]];
      w.run(0.3, () => expect(a.v, `${rest} at ${hz}`).toBeGreaterThan(2.05), 1 / hz);
      expect(a.way.length).toBe(1);
    }
  });
  /** no quicker to a stop than this (m/s²), whoever they are */
  const BRAKE = (2 * 2.3) / 0.36;
  /** the last bit of a way is walked this fast, and ends at once */
  const LAST = 0.15 * 2.3;
  /** watches somebody who is on the way: the foot that is down, and that they do not stop from full speed */
  const smooth = (a: Actor, hz: number, where: string): (() => void) => {
    const slid = slides();
    let v = a.v;
    return () => {
      expect(slid(a), `${where} ${a.id} at ${hz}`).toBeLessThan(0.04);
      if (!a.air) expect(v - a.v, `${where} ${a.id} at ${hz}`).toBeLessThan((a.v ? BRAKE / hz : LAST + BRAKE / 2 / hz) + 1e-6);
      v = a.v;
    };
  };
  it('… and when the photo is closed while everybody is on the way: nobody stops dead until their new way is found', () => {
    for (const hz of [60, 144]) for (const seed of [1, 2, 3]) for (const after of [0.5, 1, 1.25, 2, 3]) {
      const w = new World(many(9), true, ['r0', 'r1', 'r2'], seed);
      w.run(6, undefined, 1 / hz);
      w.sim.gather(true, 0.8);
      w.run(after, undefined, 1 / hz);
      const on = [...w.sim.actors.values()].filter((a) => a.v > 0);
      if (after < 2) expect(on.length).toBeGreaterThan(WAYS_A_STEP);
      const all = [...w.sim.actors.values()].map((a) => smooth(a, hz, `${seed} ${after}`));
      w.sim.gather(false, 0.8);
      w.run(3, () => all.forEach((f) => f()), 1 / hz);
    }
  }, 30_000);
  it('… and when somebody gets up and sets out backwards while one foot is just being lifted', () => {
    for (const hz of [60, 144]) for (const news of [waiting, failed, idle, {}]) for (let k = 0; k < 14; k++) {
      const w = new World(many(9), true, ['r0', 'r1', 'r2']);
      w.run(6, undefined, 1 / hz);
      for (let i = 0; i < 9; i++) w.now_(`a0${i}`, i % 2 ? news : delivered(w.now));
      w.run(k / 60, undefined, 1 / hz);
      const all = [...w.sim.actors.values()].map((a) => smooth(a, hz, `${k}`));
      w.sim.gather(true, 0.8 + k);
      w.run(1.2, () => all.forEach((f) => f()), 1 / hz);
    }
  }, 30_000);
  it('… and when there is no room ahead to get slower: they do it on the way they were on', () => {
    // [from, how long, to]: on the way close past the water, a table, the trunk
    const ways: readonly (readonly [Pt, number, Pt])[] = [[[-3.4, -7.2], 2.36, [8, 3.7]], [[2.06, -6.1], 0.886, [-2.15, 8.95]], [[6.06, -6.08], 2.225, [8.2, 4.11]], [[5.75, -7.81], 2.257, [6.05, -0.36]], [[-2.42, 3.83], 1.018, [6.21, 8.28]]] as const;
    for (const hz of [60, 144]) {
      for (const [from, sec, to] of ways) {
        const w = new World([]);
        w.run(1);
        w.sim.walkMe(...from);
        w.run(sec, undefined, 1 / hz);
        const see = smooth(w.me, hz, `${from} ${to}`);
        w.sim.walkMe(...to);
        w.run(1.2, see, 1 / hz);
      }
      // and here and there and everywhere
      for (let i = 0; i < 25; i++) {
        const w = new World([]);
        w.run(1);
        w.sim.walkMe(Math.sin(i * 2.4) * 9, Math.cos(i * 2.4) * 8);
        w.until(() => w.me.v > 2);
        const see = smooth(w.me, hz, String(i));
        for (let n = 1; n < 12; n++) {
          w.sim.walkMe(Math.sin(i * 2.4 + n * 1.9) * (3 + ((n * 5) % 7)), Math.cos(i * 2.4 + n * 1.9) * (3 + ((n * 3) % 6)));
          w.run(0.35 + ((n * 7) % 5) * 0.2, see, 1 / hz);
        }
      }
    }
  }, 30_000);
  it('who may no longer walk so fast stays on the way, and does not miss a corner close by', () => {
    for (const hz of [60, 144]) for (const near of [0.05, 0.19, 0.3]) {
      const w = new World([agent('a')]);
      w.run(5);
      w.sim.gather(true, 0.8);
      const a = w.a('a');
      w.until(() => a.v > 2.29);
      const dir = Math.atan2(a.way[0]![0] - a.x, a.way[0]![1] - a.z);
      w.sim.gather(false, 0.8);
      a.to = a.goal;
      a.seek = false;
      const at = { x: a.x + Math.sin(dir) * near, z: a.z + Math.cos(dir) * near };
      a.way = [[at.x, at.z], [at.x + Math.cos(dir) * 2, at.z - Math.sin(dir) * 2]];
      const see = smooth(a, hz, String(near));
      w.run(0.6, () => {
        see();
        const on = (a.x - at.x) * Math.sin(dir) + (a.z - at.z) * Math.cos(dir);
        expect(on, `${near} at ${hz}`).toBeLessThan(1e-6);
        expect(a.v, `${near} at ${hz}`).toBeGreaterThan(1.3);
      }, 1 / hz);
      expect(dist(a, at)).toBeGreaterThan(0.5);
    }
  });
  it('come to stand where the pose has them, and the picture is still then', () => {
    const w = new World([agent('a')]);
    w.run(3);
    w.sim.walkMe(0.3, 4.1);
    w.until(() => w.me.v > 1);
    w.until(() => w.me.way.length === 0);
    for (const [x, z] of [[-6, -5], [6, 5]] as const) {
      let [steps, up] = [0, false];
      w.run(0.3, undefined, 1 / 60);
      w.sim.lookMe(x, z);
      // they turn round on the spot, with a few steps
      w.run(0.95, () => {
        const lifted = Math.max(foot(w.me, 0).y, foot(w.me, 1).y) > 0.06;
        if (lifted && !up) steps++;
        up = lifted;
      }, 1 / 60);
      expect(steps).toBeGreaterThanOrEqual(2);
      expect(steps).toBeLessThanOrEqual(5);
    }
    w.run(3);
    expect(w.me.settled).toBe(true);
    const want = poseAt(newPose(), 'stand', 'stand', 0, 0, 0);
    for (const i of [P.flx, P.flz, P.frx, P.frz]) expect(Math.abs(w.me.pose[i]! - want[i]!)).toBeLessThan(0.03);
    const w2 = new World([agent('a')]);
    w2.run(3);
    w2.now_('a', waiting);
    w2.until(() => w2.a('a').spot === w2.a('a').goal);
    w2.now_('a', {});
    w2.run(12);
    // at the table again: both feet in front of the seat
    expect(w2.a('a').pose[P.flz]).toBeGreaterThan(0.25);
    expect(w2.a('a').pose[P.frz]).toBeGreaterThan(0.2);
  });
  it('who comes through the gate is on their feet from the first picture on', () => {
    const w = new World([agent('b')]);
    w.run(6);
    w.set([agent('b'), agent('n', { staffId: 'n' })]);
    const a = w.a('n');
    let seen = 0;
    w.run(1, () => {
      if (a.outside) return;
      seen++;
      expect(a.pose[P.hipY]).toBeGreaterThan(0.5);
    }, 1 / 60);
    expect(seen).toBeGreaterThan(10);
  });
});

describe('poses', () => {
  it('begin to change as softly as they end: a raised hand that is lowered to walk', () => {
    const w = new World([agent('a')]);
    w.run(5);
    w.now_('a', waiting);
    w.run(12);
    const a = w.a('a');
    const hand = (): number => a.pose[P.hry]! - a.pose[P.hipY]!;
    const high = hand();
    expect(high).toBeGreaterThan(0.6);
    w.now_('a', {});
    let was = high;
    const by: number[] = [];
    w.run(0.6, () => {
      by.push(Math.abs(hand() - was));
      was = hand();
    }, 1 / 144);
    expect(high - was).toBeGreaterThan(0.5);
    expect(Math.max(...by)).toBeLessThan(0.05);
    expect(by[0]!).toBeLessThan(Math.max(...by) * 0.4);
  });
});

describe('the photo', () => {
  it('when new places were taken no face stays hidden, however many sit around the tree', () => {
    for (const [work, rest] of [[24, 0], [30, 6]] as const) {
      const w = new World(many(work), true, Array.from({ length: rest }, (_, i) => `p${i}`));
      w.run(9);
      for (let i = 0; i < 24; i++) {
        const yaw = Math.PI / 4 + (i / 24) * Math.PI * 2;
        w.sim.gather(true, yaw);
        w.until(() => w.sim.gathered, 25);
        for (const pitch of [0, 0.04, 0.14, 0.25, 0.5]) expect(w.sim.hiddenFaces(yaw, PHOTO_PITCH_MIN + pitch), `${work} ${i} ${pitch}`).toBe(0);
        const who = [...w.sim.actors.values()].filter((a) => a.play?.kind === 'photo');
        expect(who.length).toBe(16);
        for (const a of who) {
          expect(Math.abs(turn(a.yaw, yaw))).toBeLessThan(0.05);
          for (const b of w.sim.actors.values()) if (b !== a) expect(dist(a, b)).toBeGreaterThan(0.45);
        }
      }
    }
  }, 30_000);
});

describe('somebody who naps (V011.md, 27)', () => {
  it('sleeps on when I come by, and does not wave; else they are as free as the others: a picnic wakes them', () => {
    const w = new World([], true, Array.from({ length: 11 }, (_, i) => `p1${i}`));
    w.run(6);
    const asleep = (a: Actor): boolean => a.kind === 'resident' && a.free && !a.play && a.spot !== null && habitPose(a.habit, a.spot.seat) === 'nap';
    const naps = [...w.sim.actors.values()].filter(asleep);
    expect(naps.length).toBeGreaterThan(0);
    let waves = 0;
    for (const a of naps) {
      let near = Infinity;
      w.sim.walkMe(a.x + 0.4, a.z + 0.4);
      w.run(12, () => {
        if (w.me.v > 0) near = Math.min(near, dist(a, w.me));
        for (const b of w.sim.actors.values()) if (b.waveTill > w.sim.t) waves++;
        expect(a.waveTill).toBeLessThanOrEqual(w.sim.t);
        expect(a.waved).toBe(-Infinity);
        // the eyes stay closed (unless they set out by themselves)
        if (asleep(a)) expect(a.pose[P.blink]).toBeLessThan(0.2);
      });
      expect(near).toBeLessThan(1.25);
    }
    // the others do
    expect(waves).toBeGreaterThan(0);

    const v = new World([], true, Array.from({ length: 11 }, (_, i) => `p1${i}`));
    v.run(6);
    const guests = LIDS.flatMap((_, k) => {
      v.sim.touch('basket', k, 0, 0);
      return [...v.sim.actors.values()].filter((a) => a.play?.kind === 'picnic');
    });
    expect(guests.some((a) => a.habit === 'nap')).toBe(true);
    // and they are in the photo
    v.sim.gather(true);
    for (const a of v.sim.actors.values()) if (a.habit === 'nap') expect(a.play?.kind).toBe('photo');
  });
});
