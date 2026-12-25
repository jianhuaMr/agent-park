/** Something in a hand or on a head: where the figure has it, wherever they stand and however they turn. */
import { describe, expect, it } from 'vitest';
import { B, HEAD_TOP, newPose, P, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import { apply } from '../../../../../src/renderer/src/engine/park/render/math';
import { heldAt, hold, type Holder } from '../../../../../src/renderer/src/engine/park/sim/hold';
import { PropList } from '../../../../../src/renderer/src/engine/park/sim/props';
import type { Prop } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { agent, World } from './people';

const body = (patch: Partial<Holder> = {}): Holder => {
  const pose = newPose();
  pose[P.hipY] = 0.6;
  [pose[P.hlx], pose[P.hly], pose[P.hlz]] = [0.2, 0.7, 0.25];
  [pose[P.hrx], pose[P.hry], pose[P.hrz]] = [-0.2, 0.9, 0.15];
  return { x: 0, y: 0, z: 0, yaw: 0, scale: 1, pose, ...patch };
};

describe('something held', () => {
  it('is in the hand it was given to, or between the two', () => {
    const a = body();
    expect(heldAt(a, 'left')).toMatchObject({ x: expect.closeTo(0.2), y: expect.closeTo(0.7), z: expect.closeTo(0.25), yaw: 0 });
    expect(heldAt(a, 'right')).toMatchObject({ x: expect.closeTo(-0.2), y: expect.closeTo(0.9), z: expect.closeTo(0.15) });
    expect(heldAt(a, 'hands', 0.035, 0.025)).toMatchObject({ x: expect.closeTo(0), y: expect.closeTo(0.835), z: expect.closeTo(0.225) });
  });
  it('goes with them: where they stand, how they turn, how tall they are, how high they hang', () => {
    const a = body({ x: 3, y: 0.5, z: -2, yaw: Math.PI / 2, scale: 0.8 });
    // turned a quarter to the left of the picture: what was ahead is to the right (+x), what was to their left is behind (-z)
    const q = heldAt(a, 'left');
    expect(q.x).toBeCloseTo(3 + 0.25 * 0.8);
    expect(q.y).toBeCloseTo(0.5 + 0.7 * 0.8);
    expect(q.z).toBeCloseTo(-2 - 0.2 * 0.8);
    expect(q.yaw).toBeCloseTo(Math.PI / 2);
  });
  it('sits on top of the head, where the figure has it: upright, bent over, and with the head turned', () => {
    const a = body();
    expect(heldAt(a, 'head')).toMatchObject({ x: expect.closeTo(0), y: expect.closeTo(0.6 + 0.02 + HEAD_TOP), z: expect.closeTo(0) });
    for (const [tx, hx, hy] of [[0.5, 0, 0], [0.3, 0.4, 0.6], [-0.2, 0.1, -0.9]] as const) {
      a.pose[P.torsoX] = tx;
      a.pose[P.headX] = hx;
      a.pose[P.headY] = hy;
      const bones = new Float32Array(16 * 32);
      setBones(bones, a.pose);
      const top = apply(bones.subarray(B.head * 16, B.head * 16 + 16), 0, 0.56, 0);
      const q = heldAt(a, 'head');
      expect([q.x, q.y, q.z].map((v, i) => Math.abs(v - top[i]!)).every((d) => d < 1e-5)).toBe(true);
      expect(q.yaw).toBeCloseTo(hy);
    }
    // bent forward it is ahead of the feet and lower
    a.pose[P.torsoX] = 0.6;
    a.pose[P.headX] = 0;
    expect(heldAt(a, 'head').z).toBeGreaterThan(0.2);
    expect(heldAt(a, 'head').y).toBeLessThan(0.6 + 0.02 + HEAD_TOP - 0.1);
  });
  it('is one prop in the list, as large as they are, and stays with somebody who walks', () => {
    const w = new World([agent('b')]);
    w.run(4);
    w.set([agent('b'), agent('a')]);
    const l = new PropList();
    const far: number[] = [];
    w.run(6, () => {
      const a = w.a('a');
      if (a.outside) return;
      const out: Prop[] = [];
      l.begin(out);
      hold(l, 'cup', a, 'right', { tint: 2, up: 0.02 });
      expect(out.length).toBe(1);
      expect(out[0]).toMatchObject({ kind: 'cup', tint: 2, scale: a.scale, fade: 0 });
      far.push(Math.hypot(out[0]!.x - a.x, out[0]!.z - a.z) / a.scale);
    });
    expect(far.length).toBeGreaterThan(50);
    // never further away than an arm is long
    expect(Math.max(...far)).toBeLessThan(0.6);
  });
});
