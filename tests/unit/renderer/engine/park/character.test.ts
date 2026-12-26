/** What people are like, and the feelings their work gives them. */
import { describe, expect, it } from 'vitest';
import { characterOf, TRAITS } from '../../../../../src/renderer/src/engine/park/sim/character';
import { habitOf } from '../../../../../src/renderer/src/engine/park/sim/life';
import { earned, HARD_WORK_S, LONG_WORK_MS, moodAfter, SOME_WORK_MS } from '../../../../../src/renderer/src/engine/park/sim/moods';
import type { AgentStatus } from '../../../../../src/shared/types';

const some = Array.from({ length: 400 }, (_, i) => `staff-${i}`);

describe('what somebody is like', () => {
  it('follows from who they are, and is the same every time', () => {
    for (const id of some.slice(0, 40)) {
      const c = { ...characterOf(id) };
      characterOf(`${id}x`);
      expect(characterOf(id)).toEqual(c);
      // the favourite is the habit they always had
      expect(c.favourite).toBe(habitOf(id));
    }
  });
  it('every trait lies between 0 and 1, and no two people are alike', () => {
    const all = some.map(characterOf);
    for (const c of all) for (const t of TRAITS) {
      expect(c[t]).toBeGreaterThanOrEqual(0);
      expect(c[t]).toBeLessThanOrEqual(1);
    }
    expect(new Set(all.map((c) => TRAITS.map((t) => c[t].toFixed(3)).join())).size).toBe(all.length);
    // there are some of each kind
    for (const t of TRAITS) {
      expect(all.filter((c) => c[t] < 0.3).length).toBeGreaterThan(40);
      expect(all.filter((c) => c[t] > 0.7).length).toBeGreaterThan(40);
    }
  });
  it('what they like best shows in what they are like', () => {
    const goes = { ducks: 'playful', nap: 'dreamy', mug: 'social', stroll: 'lively', book: 'bookish' } as const;
    for (const c of some.map(characterOf)) expect(c[goes[c.favourite]]).toBeGreaterThanOrEqual(0.6);
  });
});

describe('a feeling comes from something real', () => {
  const at = (status: AgentStatus, statusSince = 0): { status: AgentStatus; statusSince: number } => ({ status, statusSince });
  it('a stretch: only after twenty minutes at work without a break, and only when it is over; after three they lean back', () => {
    expect(moodAfter(at('working'), at('done', LONG_WORK_MS))).toBe('stretch');
    expect(moodAfter(at('working'), at('idle', LONG_WORK_MS))).toBe('stretch');
    expect(moodAfter(at('working'), at('done', LONG_WORK_MS - 1))).toBe('exhale');
    expect(moodAfter(at('working'), at('done', SOME_WORK_MS))).toBe('exhale');
    expect(moodAfter(at('working'), at('done', SOME_WORK_MS - 1))).toBeNull();
    for (const s of ['waiting', 'error', 'working'] as const) expect(moodAfter(at('working'), at(s, 10 * LONG_WORK_MS))).toBeNull();
  });
  it('relief: only out of an error', () => {
    for (const s of ['working', 'done'] as const) expect(moodAfter(at('error'), at(s, 5))).toBe('relief');
    // idle right after an error: it was stopped on the way, nothing is put right (docs/STATE-TABLE.md, `interrupt`)
    expect(moodAfter(at('error'), at('idle', 5))).toBeNull();
    expect(moodAfter(at('error'), at('error', 5))).toBeNull();
    expect(moodAfter(at('error'), at('waiting', 5))).toBeNull();
    expect(moodAfter(at('waiting'), at('working', 5))).toBeNull();
  });
  it('a cheer: only for what took ten minutes', () => {
    const d = (durationSec: number) => ({ delivery: { at: 0, durationSec, edits: 0, commands: 0 } });
    expect(earned(d(HARD_WORK_S))).toBe(true);
    expect(earned(d(HARD_WORK_S - 1))).toBe(false);
    expect(earned({})).toBe(false);
  });
});
