/** (v0.1.2, V012 A6) the notes over the canvas: finished turns two at a time, the rest folded into one line */
import { describe, expect, it } from 'vitest';
import type { FeedKind } from '@shared/types';
import { addToast, DONE_MS, isDone, lifeOf, MORE_ID, NOTE_MS, type ToastLike } from '../../../../src/renderer/src/store/toasts';

const note = (id: string, kind?: FeedKind, at = 0): ToastLike => ({ id, at, ...(kind ? { feed: { kind } } : {}) });
const fold = (more: number, at: number): ToastLike => ({ id: MORE_ID, at, more });
const push = (list: ToastLike[], ...more: ToastLike[]): ToastLike[] => more.reduce((l, t) => addToast(l, t, fold), list);
const ids = (list: ToastLike[]): string[] => list.map((t) => (t.more !== undefined ? `+${t.more}` : t.id));

describe('addToast', () => {
  it('a finished turn is said, and goes by itself after 4 seconds; the others stay as long as before', () => {
    expect(DONE_MS).toBe(4000);
    expect(lifeOf(note('d', 'finished'))).toBe(DONE_MS);
    expect(lifeOf(fold(3, 0))).toBe(DONE_MS);
    expect(lifeOf(note('w', 'waiting'))).toBe(NOTE_MS);
    expect(lifeOf(note('plain'))).toBe(NOTE_MS);
    expect(isDone(note('e', 'error'))).toBe(false);
  });

  it('two finished turns are shown each', () => {
    expect(ids(push([], note('d1', 'finished'), note('d2', 'finished')))).toEqual(['d2', 'd1']);
  });

  it('a third folds the others into one line: never more than two finished notes at once', () => {
    const three = push([], note('d1', 'finished'), note('d2', 'finished'), note('d3', 'finished', 7));
    expect(ids(three)).toEqual(['d3', '+2']);
    expect(three[1]?.at).toBe(7); // the line starts over
    const five = push(three, note('d4', 'finished'), note('d5', 'finished'));
    expect(ids(five)).toEqual(['d5', '+4']);
  });

  it('once the folded line has gone, counting starts again', () => {
    const three = push([], note('d1', 'finished'), note('d2', 'finished'), note('d3', 'finished'));
    const later = three.filter((t) => t.id !== MORE_ID);
    expect(ids(push(later, note('d4', 'finished')))).toEqual(['d4', 'd3']);
  });

  it('somebody waiting and an error are shown as before: three at most, the oldest goes', () => {
    const list = push([], note('w1', 'waiting'), note('e1', 'error'), note('w2', 'waiting'), note('p'));
    expect(ids(list)).toEqual(['p', 'w2', 'e1']);
  });

  it('the two kinds do not push each other out', () => {
    const list = push([], note('w1', 'waiting'), note('d1', 'finished'), note('d2', 'finished'), note('d3', 'finished'), note('e1', 'error'), note('w2', 'waiting'));
    expect(ids(list)).toEqual(['w2', 'e1', 'd3', '+2', 'w1']);
  });

  it('the same note twice is one note', () => {
    expect(ids(push([], note('w1', 'waiting'), note('w1', 'waiting')))).toEqual(['w1']);
  });
});
