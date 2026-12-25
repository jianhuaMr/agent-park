/**
 * Who has gone home (pure): somebody with nothing to do for as long as the setting says leaves the park,
 * and is back with the next task. Nobody leaves who has something to say: a delivery nobody looked at, a
 * request, an error, work that cannot be confirmed.
 */
import type { AgentSnapshot } from '../../../../../shared/types';

/** what of a session counts for it */
export type Idler = Pick<AgentSnapshot, 'status' | 'statusSince' | 'delivery'> & Partial<Pick<AgentSnapshot, 'lastActivityAt'>>;

/**
 * Since when (epoch ms) somebody has had nothing to do; null: they have, or have something to say.
 * `session`: theirs, null without one; then `lastActiveAt` counts, the last time their record says they worked
 * (never: since ever)
 */
export function idleSince(session: Idler | null, lastActiveAt?: number): number | null {
  if (!session) return lastActiveAt ?? -Infinity;
  if ((session.status !== 'idle' && session.status !== 'done' && session.status !== 'resting') || session.delivery) return null;
  // a rest only begins after a while without anything to do
  const worked = session.lastActivityAt;
  return session.status === 'resting' && worked !== undefined && worked > 0 ? Math.min(session.statusSince, worked) : session.statusSince;
}

/** when they go (epoch ms); null: not as things are. `minutes`: the setting, 0 or none = everybody stays */
export function leavesAt(session: Idler | null, lastActiveAt: number | undefined, minutes: number | undefined): number | null {
  if (!minutes || !(minutes > 0)) return null;
  const since = idleSince(session, lastActiveAt);
  return since === null ? null : since + minutes * 60_000;
}

/** whether they are in the park at `now` */
export function inPark(session: Idler | null, lastActiveAt: number | undefined, now: number, minutes: number | undefined): boolean {
  const at = leavesAt(session, lastActiveAt, minutes);
  return at === null || now < at;
}
