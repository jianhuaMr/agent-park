/** The made-up memory of the playground and the browser mock: one the main process could have written. */
import { describe, expect, it } from 'vitest';
import { activeDays, daysAway, hungPhotos, sanitizeParkMemory, seatDaysOf } from '@shared/parkMemory';
import { usedMemory } from '../../../../src/renderer/src/mock/fakeMemory';
import { readMockParams } from '../../../../src/renderer/src/mock/params';

const NOW = new Date(2031, 2, 10, 12).getTime();
const people = Array.from({ length: 9 }, (_, i) => ({ staffId: `s${i}`, ...(i < 7 ? { project: `p${i % 2}` } : {}) }));

describe('an island in use for a while', () => {
  it.each([1, 7, 60])('of %i days is a memory that is let in as it is', (days) => {
    const m = usedMemory(days, NOW, people);
    expect(sanitizeParkMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(activeDays(m)).toBe(days);
  });
  it('after two months: six photos, seats of their own, no two at one', () => {
    const m = usedMemory(60, NOW, people, { staffId: 's8', days: 12 });
    expect(hungPhotos(m)).toHaveLength(6);
    const seats = Object.values(m.people).flatMap((p) => (p.seat ? [p.seat] : []));
    expect(seats).toHaveLength(7);
    expect(new Set(seats).size).toBe(7);
    expect(seatDaysOf(m, 's0')).toBeGreaterThan(5);
    expect(daysAway(m, 's8', NOW)).toBe(12);
    expect(daysAway(m, 's0', NOW)).toBe(1);
  });
  it('a new one is empty', () => {
    expect(activeDays(usedMemory(0, NOW, people))).toBe(0);
    expect(usedMemory(0, NOW, people).people).toEqual({});
  });
  it('is asked for in the address', () => {
    expect(readMockParams('?mock=1&memory=60').memoryDays).toBe(60);
    expect(readMockParams('?mock=1').memoryDays).toBeUndefined();
  });
});
