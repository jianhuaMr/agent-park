/** A short run of chaos.ts; longer ones by hand with other seeds. */
import { describe, expect, it } from 'vitest';
import { chaos } from './chaos';

describe('whatever happens', () => {
  it('nobody jumps, floats, stands in somebody or in a table, and in the end all is still', () => {
    const runs = [[0, 10], [1, 30], [15, 144], [15, 30, 'calm'], [30, 30], [15, 10, 'reduced'], [15, 30, 'remembers']] as const;
    runs.forEach(([people, hz, mode], i) => {
      const r = chaos({ people, hz, seconds: hz > 100 ? 40 : 90, seed: 11 + i, wild: 2, calm: mode === 'calm', reduced: mode === 'reduced', remembers: mode === 'remembers' });
      expect(r.found, `${people} people, ${hz} steps a second`).toEqual([]);
      expect(r.still).not.toBeNull();
      expect(r.still).toBeLessThan(45);
    });
  });
});
