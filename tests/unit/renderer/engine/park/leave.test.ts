/** Who has gone home: nothing to do for as long as the setting says, and nothing to say. */
import { describe, expect, it } from 'vitest';
import { idleSince, inPark, leavesAt } from '../../../../../src/renderer/src/engine/park/sim/leave';
import { agent, delivered, failed, idle, NOW, waiting } from './people';

const MIN = 60_000;
describe('leaving the park', () => {
  it('is for who has had nothing to do for so many minutes, to the minute', () => {
    const a = agent('a', { ...idle, statusSince: NOW });
    expect(leavesAt(a, undefined, 30)).toBe(NOW + 30 * MIN);
    expect(inPark(a, undefined, NOW + 30 * MIN - 1, 30)).toBe(true);
    expect(inPark(a, undefined, NOW + 30 * MIN, 30)).toBe(false);
    expect(inPark(a, undefined, NOW + 10 * MIN, 10)).toBe(false);
    expect(inPark(a, undefined, NOW + 119 * MIN, 120)).toBe(true);
  });
  it('is for nobody when the setting says they stay, or says nothing', () => {
    const a = agent('a', { ...idle, statusSince: 0 });
    for (const minutes of [0, undefined, -5, Number.NaN]) {
      expect(leavesAt(a, undefined, minutes)).toBeNull();
      expect(inPark(a, undefined, NOW * 1000, minutes)).toBe(true);
      expect(inPark(null, undefined, NOW * 1000, minutes)).toBe(true);
    }
  });
  it('is not for who works, waits, failed, or has handed in something nobody has looked at', () => {
    const long = { statusSince: 0, lastActivityAt: 0 };
    for (const a of [agent('a', long), agent('a', { ...waiting, ...long }), agent('a', { ...failed, ...long }), agent('a', { ...delivered(0), ...long }), agent('a', { ...idle, ...long, delivery: { at: 0, durationSec: 1, edits: 0, commands: 0 } }), agent('a', { status: 'waiting', waiting: { reason: 'unknown', certain: false }, ...long } as never)]) {
      expect(idleSince(a), a.status).toBeNull();
      expect(inPark(a, undefined, NOW * 1000, 10), a.status).toBe(true);
    }
    // looked at: from the moment they were done
    expect(leavesAt(agent('a', { status: 'done', activity: 'none', statusSince: NOW }), undefined, 10)).toBe(NOW + 10 * MIN);
  });
  it('counts a rest from the last thing they did, not from the moment it was called a rest', () => {
    const T = 50 * MIN;
    const a = agent('a', { status: 'resting', activity: 'none', statusSince: T, lastActivityAt: T - 20 * MIN });
    expect(idleSince(a)).toBe(T - 20 * MIN);
    expect(inPark(a, undefined, T, 30)).toBe(true);
    expect(inPark(a, undefined, T + 10 * MIN, 30)).toBe(false);
    // no such time is known: from the rest on
    expect(idleSince(agent('a', { status: 'resting', activity: 'none', statusSince: NOW, lastActivityAt: 0 }))).toBe(NOW);
  });
  it('goes by when a colleague without a session last worked; one who never did is not there', () => {
    expect(leavesAt(null, NOW, 30)).toBe(NOW + 30 * MIN);
    expect(inPark(null, NOW, NOW + 29 * MIN, 30)).toBe(true);
    expect(inPark(null, NOW, NOW + 31 * MIN, 30)).toBe(false);
    expect(inPark(null, undefined, NOW, 120)).toBe(false);
    expect(inPark(null, undefined, NOW, 0)).toBe(true);
  });
});
