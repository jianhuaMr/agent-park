/**
 * A feeling that something real gave (pure; docs/tasks/V012.md, E5). It is read out of two snapshots of
 * the same session, one after the other, and of nothing else: nobody is tired or glad without a reason
 * the user can see as well.
 */
import type { AgentSnapshot } from '../../../../../shared/types';
import { ONCE } from '../art/person';

/** at work without a break for this long, and done: they stretch first */
export const LONG_WORK_MS = 20 * 60_000;
/** … and for this long: they lean back for a moment */
export const SOME_WORK_MS = 3 * 60_000;
/** what took this long to make: a small cheer once it lies on my table */
export const HARD_WORK_S = 10 * 60;

export type Mood = 'stretch' | 'exhale' | 'relief';
export const MOOD_S: Readonly<Record<Mood, number>> = { stretch: ONCE.stretch, exhale: ONCE.exhale, relief: ONCE.relief };
type State = Pick<AgentSnapshot, 'status' | 'statusSince'>;

export function moodAfter(was: State, is: State): Mood | null {
  if (was.status === is.status) return null;
  const over = is.status === 'done' || is.status === 'idle';
  const took = is.statusSince - was.statusSince;
  if (was.status === 'working' && over && took >= SOME_WORK_MS) return took >= LONG_WORK_MS ? 'stretch' : 'exhale';
  // not when it is only idle: then somebody stopped it, and nothing was put right (docs/STATE-TABLE.md)
  if (was.status === 'error' && (is.status === 'done' || is.status === 'working')) return 'relief';
  return null;
}
/** the folder they just put down was hard work */
export const earned = (snap: Pick<AgentSnapshot, 'delivery'>): boolean => (snap.delivery?.durationSec ?? 0) >= HARD_WORK_S;
