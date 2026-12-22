/** A dialog and the press on its backdrop: the second press of a double click does not close it. */
import { describe, expect, it } from 'vitest';
import { BACKDROP_GRACE_MS, closesOnBackdrop } from '../../../../src/renderer/src/ui/lib/backdrop';

describe('closesOnBackdrop', () => {
  it('not in the first 400 ms after the dialog appeared', () => {
    expect(BACKDROP_GRACE_MS).toBe(400);
    for (const ms of [0, 1, 120, 250, 399]) expect(closesOnBackdrop(1000, 1000 + ms), `${ms} ms`).toBe(false);
    for (const ms of [400, 401, 5000]) expect(closesOnBackdrop(1000, 1000 + ms), `${ms} ms`).toBe(true);
  });

  it('nor when the press was made before it appeared (a slow first picture)', () => {
    expect(closesOnBackdrop(1000, 940)).toBe(false);
    expect(closesOnBackdrop(Number.POSITIVE_INFINITY, 1e9)).toBe(false);
  });
});
