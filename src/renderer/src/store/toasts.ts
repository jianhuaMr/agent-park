/**
 * (v0.1.2) Which notes float over the canvas at once (docs/tasks/V012.md A6). Pure (unit-tested).
 *
 * Somebody who waits and something that failed are shown as before, a few at a time. A finished
 * turn is said too, but quietly: it goes by itself after `DONE_MS`, at most `DONE_LIMIT` of them
 * are up, and what does not fit is folded into one line, "又有 N 件完成".
 */
import type { FeedKind } from '@shared/types';

export const NEEDS_LIMIT = 3;
export const DONE_LIMIT = 2;
/** a finished turn's note stays this long */
export const DONE_MS = 4000;
/** every other note */
export const NOTE_MS = 6000;
export const MORE_ID = 'done:more';

export interface ToastLike {
  id: string;
  at: number;
  feed?: { kind: FeedKind };
  /** the folded line: this many finished turns besides the ones shown */
  more?: number;
}

export function isDone(t: ToastLike): boolean {
  return t.more !== undefined || t.feed?.kind === 'finished';
}

export function lifeOf(t: ToastLike): number {
  return isDone(t) ? DONE_MS : NOTE_MS;
}

/** Newest first. `fold` makes the folded line (the caller knows the rest of a toast's fields). */
export function addToast<T extends ToastLike>(list: readonly T[], t: T, fold: (more: number, at: number) => T): T[] {
  const rest = list.filter((x) => x.id !== t.id);
  if (!isDone(t)) {
    const needs = rest.filter((x) => !isDone(x)).slice(0, NEEDS_LIMIT - 1);
    return [t, ...rest.filter((x) => isDone(x) || needs.includes(x))];
  }
  const shown = rest.filter((x) => isDone(x) && x.more === undefined);
  const folded = rest.find((x) => x.more !== undefined);
  if (!folded && shown.length < DONE_LIMIT) return [t, ...rest];
  const more = (folded?.more ?? 0) + shown.length;
  return [t, fold(more, t.at), ...rest.filter((x) => !isDone(x))];
}
