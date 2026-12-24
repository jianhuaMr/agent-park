/** Two ways at the same time: whether they lead through each other. */
import { describe, expect, it } from 'vitest';
import { APART, meet, type Walk } from '../../../../../src/renderer/src/engine/park/sim/meet';

const walk = (x: number, z: number, way: [number, number][], v = 1): Walk => ({ x, z, way, v });

describe('meet', () => {
  it('head on, across at the same time, and right behind somebody', () => {
    const other = walk(0, 0, [[10, 0]]);
    expect(meet(walk(10, 0, [[0, 0]]), other)).toBe(true);
    expect(meet(walk(5, 5, [[5, -5]]), other)).toBe(true);
    expect(meet(walk(-0.4, 0, [[9, 0]]), other)).toBe(true);
  });
  it('not at another time, not side by side with room between, and not a good way behind', () => {
    const other = walk(0, 0, [[10, 0]]);
    expect(meet(walk(5, 9, [[5, -5]]), other)).toBe(false);
    expect(meet(walk(0, APART + 0.1, [[10, APART + 0.1]]), other)).toBe(false);
    expect(meet(walk(-1.5, 0, [[9, 0]]), other)).toBe(false);
  });
  it('catching up with somebody slower counts, and corners do', () => {
    expect(meet(walk(-2, 0, [[9, 0]], 2), walk(0, 0, [[10, 0]], 0.9))).toBe(true);
    expect(meet(walk(4, 8, [[4, 4], [0, 4]]), walk(-4, 4, [[4, 4]]))).toBe(true);
  });
  it('once one of them is there it is over: who sits is gone around (world/path.ts)', () => {
    expect(meet(walk(5, 0, [[1, 0]]), walk(0, 0, [[1, 0]]))).toBe(false);
    expect(meet(walk(0, 0, []), walk(0, 0, [[1, 0]]))).toBe(false);
  });
});
