/** Work that waits for a free moment, models made once, and the system's switch for less motion. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { personMesh } from '../../../../../src/renderer/src/engine/park/art/person';
import { atOnce, Later, whenIdle, type Chore } from '../../../../../src/renderer/src/engine/park/later';
import { lookKey, personModel, personNow } from '../../../../../src/renderer/src/engine/park/people';
import { packing } from '../../../../../src/renderer/src/engine/park/render/pack';
import { Less } from '../../../../../src/renderer/src/engine/park/view/less';

describe('later', () => {
  let clock = 0;
  beforeEach(() => {
    clock = 0;
    vi.useFakeTimers();
    vi.stubGlobal('performance', { now: () => clock });
    vi.stubGlobal('requestIdleCallback', (f: (d: IdleDeadline) => void) => setTimeout(() => f({ didTimeout: false, timeRemaining: () => 10 }), 1));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const chore = (name: string, ms: number[], log: string[]): Chore =>
    (function* () {
      for (const m of ms) {
        clock += m;
        log.push(name);
        yield;
      }
    })();

  it('takes small steps: none goes on beyond 4 ms', () => {
    const q = new Later();
    const log: string[] = [];
    q.add(chore('a', [1, 1, 1, 1, 1, 1, 1, 1], log));
    vi.advanceTimersByTime(1);
    expect(clock).toBeLessThanOrEqual(4);
    expect(log.length).toBeGreaterThan(1);
    vi.advanceTimersByTime(20);
    expect(log).toHaveLength(8);
  });

  it('nothing but newcomers while an island moves; the rest after that', () => {
    const q = new Later();
    const log: string[] = [];
    const [one, two] = [{}, {}];
    q.moves(one, true);
    q.moves(two, true);
    q.add(chore('face', [1], log));
    q.add(chore('person', [1], log), true);
    vi.advanceTimersByTime(500);
    expect(log).toEqual(['person']);
    q.moves(one, false);
    vi.advanceTimersByTime(500);
    expect(log).toEqual(['person']);
    q.moves(two, false);
    vi.advanceTimersByTime(500);
    expect(log).toEqual(['person', 'face']);
  });

  it('lets the graphics card finish, and goes on after a failure', () => {
    const q = new Later();
    const log: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    q.add((function* (): Chore {
      log.push('drawn');
      yield 'card';
      log.push('read');
      throw new Error('no');
    })());
    q.add(chore('next', [0], log));
    vi.advanceTimersByTime(20);
    expect(log).toEqual(['drawn']);
    vi.advanceTimersByTime(60);
    expect(log).toEqual(['drawn', 'read', 'next']);
  });

  it('a page without free time gets its work done all the same', () => {
    vi.stubGlobal('requestIdleCallback', (f: (d: IdleDeadline) => void) => setTimeout(() => ((clock += 16), f({ didTimeout: true, timeRemaining: () => 0 })), 16));
    let n = 0;
    whenIdle(() => n++, 4);
    vi.advanceTimersByTime(40);
    expect(n).toBe(0);
    vi.advanceTimersByTime(60);
    expect(n).toBe(1);
  });
});

describe('the models of people', () => {
  const look = (seed: number): ReturnType<typeof appearanceFor> => appearanceFor(seed, 'main');
  it('piece by piece they are the same as at once, and made only once', () => {
    const a = look(31);
    let pieces = 0;
    const g = personModel(a);
    for (;;) {
      const r = g.next();
      if (!r.done) {
        pieces++;
        continue;
      }
      const whole = atOnce(packing(personMesh(a)));
      expect([r.value.count, r.value.round, r.value.lines]).toEqual([whole.count, whole.round, whole.lines]);
      expect(r.value.strokes).toEqual(whole.strokes);
      expect(personNow(a)).toBe(r.value);
      break;
    }
    expect(pieces).toBeGreaterThan(3);
    expect(personModel(a).next().done).toBe(true);
  });
  it('are not kept for ever', () => {
    const first = personNow(look(1));
    for (let s = 100; s < 160; s++) personNow(look(s));
    expect(personNow(look(1))).not.toBe(first);
    expect(lookKey(look(1))).not.toBe(lookKey(look(2)));
  });
});

describe('less motion', () => {
  afterEach(() => void vi.unstubAllGlobals());
  it('the switch of the system counts at once, and is let go of at the end', () => {
    let on = false;
    const heard = new Set<() => void>();
    vi.stubGlobal('window', { matchMedia: () => ({ get matches() { return on; }, addEventListener: (_: string, f: () => void) => heard.add(f), removeEventListener: (_: string, f: () => void) => heard.delete(f) }) });
    let told = 0;
    const l = new Less(false, () => told++);
    expect(l.on).toBe(false);
    on = true;
    heard.forEach((f) => f());
    expect([l.on, told]).toEqual([true, 1]);
    on = false;
    l.chosen = true;
    expect(l.on).toBe(true);
    l.destroy();
    expect(heard.size).toBe(0);
  });
  it('works where there is no such switch', () => {
    vi.stubGlobal('window', {});
    expect(new Less(true, () => undefined).on).toBe(true);
    expect(new Less(false, () => undefined).on).toBe(false);
  });
});
