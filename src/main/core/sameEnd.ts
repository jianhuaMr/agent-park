/**
 * (v0.1.6) One end of a turn, told by two clocks: a hook is dated by its arrival, the transcript by itself,
 * and after a restart only the transcript is left. PURE TS.
 */
export const END_JITTER_MS = 2_000;

/**
 * Is the turn that ended at `endedAt` one that `mark` (an end noted before) already covers? Up to the mark: yes.
 * A little after it: only when it had begun before the mark — a quick turn that follows began after it.
 */
export function coveredBy(mark: number, endedAt: number, startedAt?: number): boolean {
  return endedAt <= mark || (startedAt !== undefined && startedAt < mark && endedAt - mark <= END_JITTER_MS);
}
