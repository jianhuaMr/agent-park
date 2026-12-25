import { describe, expect, it } from 'vitest';
import { newPose, poseAt } from '../../../../../src/renderer/src/engine/park/art/person';
import { CUP_S, Cups } from '../../../../../src/renderer/src/engine/park/sim/cups';
import type { PropList } from '../../../../../src/renderer/src/engine/park/sim/props';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';

const somebody = (yaw: number): Actor => ({ x: 0, z: 0, y: 0, yaw, scale: 1, lift: 0, pose: poseAt(newPose(), 'stand', 'stand', 0, 0, 0), drift: newPose() }) as unknown as Actor;

describe('the handle of a cup', () => {
  it('does not jump from hand to table to another hand', () => {
    const [a, b] = [somebody(3), somebody(-2)];
    const cups = new Cups();
    const yaws: number[] = [];
    let t = 0;
    const run = (s: number): void => {
      for (const end = t + s; t < end; t += 1 / 60) {
        cups.step(t, () => true);
        cups.draw(t, { put: (_k: string, _x: number, _y: number, _z: number, yaw: number) => yaws.push(yaw) } as unknown as PropList);
      }
    };
    const cup = cups.give(a, 'right', t);
    run(0.2);
    // in the right hand it is the figure's own
    expect(yaws).toHaveLength(0);
    cups.move(cup, { x: 0, y: 0.7, z: 0.4 }, t);
    run(CUP_S + 0.5);
    expect(yaws[0]).toBeCloseTo(3);
    expect(yaws.at(-1)).toBeCloseTo(3);
    cups.move(cup, { a: b, hand: 'right' }, t);
    run(CUP_S * 0.99);
    expect(Math.cos(yaws.at(-1)! + 2)).toBeGreaterThan(0.99);
    // the short way round, a little in every picture
    for (let i = 1; i < yaws.length; i++) expect(Math.abs(yaws[i]! - yaws[i - 1]!)).toBeLessThan(0.12);
  });
});
