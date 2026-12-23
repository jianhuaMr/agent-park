/** When a click on the ground sends me, on a clock of its own (view/click.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroundClick } from '../../../../../src/renderer/src/engine/park/view/click';

const [A, B] = [{ x: 1, z: 2 }, { x: 3, z: 4 }];
let did: string[] = [];
const say = (what: string): boolean => did.push(what) > 0;
const click = (): GroundClick => new GroundClick({ look: (x, z) => say(`look ${x} ${z}`), walk: (x, z) => say(`walk ${x} ${z}`), back: () => say('back') });
beforeEach(() => {
  vi.useFakeTimers();
  did = [];
});
afterEach(() => void vi.useRealTimers());

describe('a click on the ground', () => {
  it('looks with the press, and goes 240 ms after it was let go of, to where it was let go of', () => {
    const c = click();
    c.press(A);
    c.counted(1);
    expect(did).toEqual(['look 1 2']);
    vi.advanceTimersByTime(1000);
    c.letGo(B);
    vi.advanceTimersByTime(239);
    expect(did).toEqual(['look 1 2']);
    vi.advanceTimersByTime(1);
    expect(did).toEqual(['look 1 2', 'walk 3 4']);
    vi.advanceTimersByTime(5000);
    expect(did.length).toBe(2);
  });

  it('a second press takes back what the first one began, early or late, and begins nothing itself', () => {
    for (const ms of [100, 400]) {
      const c = click();
      did = [];
      c.press(A);
      c.counted(1);
      c.letGo(A);
      vi.advanceTimersByTime(ms);
      c.press(A);
      c.counted(2);
      c.letGo(A);
      vi.advanceTimersByTime(1000);
      expect(did).toEqual(ms < 240 ? ['look 1 2', 'back'] : ['look 1 2', 'walk 1 2', 'back']);
      // … and a third one has nothing left to take back
      c.press(A);
      c.counted(3);
      c.letGo(A);
      vi.advanceTimersByTime(1000);
      expect(did.length).toBe(ms < 240 ? 2 : 3);
    }
  });

  it('a pair on something else leaves the walk before it alone', () => {
    const c = click();
    c.press(A);
    c.counted(1);
    c.letGo(A);
    vi.advanceTimersByTime(300);
    for (const n of [1, 2]) {
      c.press(null);
      c.counted(n);
      c.letGo(null);
    }
    expect(did).toEqual(['look 1 2', 'walk 1 2']);
  });

  it('another single press, a pull, something else under the release, or whoever cancels it: nobody goes', () => {
    const ends: ((c: GroundClick) => void)[] = [
      (c) => c.press(null),
      (c) => c.pulled(),
      (c) => c.letGo(null),
      (c) => c.cancel(),
      (c) => (c.letGo(A), c.press(null)),
      (c) => (c.letGo(A), c.cancel())
    ];
    for (const end of ends) {
      const c = click();
      did = [];
      c.press(A);
      c.counted(1);
      end(c);
      c.letGo(null);
      vi.advanceTimersByTime(1000);
      expect(did.filter((d) => d !== 'back')).toEqual(['look 1 2']);
    }
  });

  it('a finger: the system counts the tap only after it is over', () => {
    const c = click();
    c.press(A);
    c.letGo(A);
    c.counted(1);
    vi.advanceTimersByTime(300);
    expect(did).toEqual(['look 1 2', 'walk 1 2']);
    c.press(A);
    c.letGo(A);
    c.counted(2);
    vi.advanceTimersByTime(1000);
    expect(did).toEqual(['look 1 2', 'walk 1 2', 'back']);
  });

  it('a finger that pulls is never counted: the walk from the tap before it goes on, one that has not begun does not', () => {
    for (const ms of [100, 300, 1000]) {
      const c = click();
      did = [];
      c.press(A);
      c.letGo(A);
      c.counted(1);
      vi.advanceTimersByTime(ms);
      c.press(B);
      c.pulled();
      c.letGo(null);
      vi.advanceTimersByTime(2000);
      expect(did, `${ms} ms after the tap`).toEqual(ms < 240 ? ['look 1 2', 'back'] : ['look 1 2', 'walk 1 2']);
      // the next pair of taps is one again
      did = [];
      for (const n of [1, 2]) {
        c.press(B);
        c.letGo(B);
        c.counted(n);
        vi.advanceTimersByTime(300);
      }
      expect(did).toEqual(['look 3 4', 'walk 3 4', 'back']);
    }
  });

  it('when I am not there I am not sent, and nothing is taken back', () => {
    const [walk, back] = [vi.fn(() => false), vi.fn(() => false)];
    const c = new GroundClick({ look: () => false, walk, back });
    c.press(A);
    c.counted(1);
    c.letGo(A);
    vi.advanceTimersByTime(300);
    c.press(A);
    c.counted(2);
    expect(walk).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });
});
