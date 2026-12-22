/** Feet, poses and faces: nobody glides, nothing leaps, nobody hides anybody. All people made up. */
import { describe, expect, it } from 'vitest';
import { P, poseAt, newPose } from '../../../../../src/renderer/src/engine/park/art/person';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { habitPose } from '../../../../../src/renderer/src/engine/park/sim/life';
import { PHOTO_PITCH_MIN } from '../../../../../src/renderer/src/engine/park/sim/photo';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { LIDS } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, delivered, dist, failed, idle, waiting, World } from './people';

const many = (n: number): ReturnType<typeof agent>[] => Array.from({ length: n }, (_, i) => agent(`a${String(i).padStart(2, '0')}`));
/** foot 0 (left) or 1 in the park, by the pose alone; y = height over the ground */
const foot = (a: Actor, i: 0 | 1): { x: number; y: number; z: number } => {
  const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
  const [x, z] = [a.pose[P.flx + i * 3]! * a.scale, a.pose[P.flz + i * 3]! * a.scale];
  return { x: a.x + x * c + z * s, y: a.y + a.pose[P.fly + i * 3]!, z: a.z - x * s + z * c };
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
