/**
 * How many pieces of work were handed in today: turns of main sessions that ended normally with at
 * least one file verified on disk (docs/PARK.md, the group photo). One turn is one piece, however
 * many files it has; a turn that only answered in words is none. Demo people never come here (the
 * registry reports real turns only).
 *
 * Kept in staff.json, so a restart loses nothing: the turns of the day are replayed from the
 * transcripts, and `marks` says which of them are in already. That also makes the first day after
 * an update (or an installation) right: no marks yet, so today's turns are looked at once.
 *
 * PURE TS.
 */
import type { AgentId } from '@shared/types';
import { localDayKey } from './day';
import type { StaffFile } from './file';

export interface HandedIn {
  /** the local date it is about (YYYY-MM-DD) */
  day: string;
  /** session -> end of the last turn looked at, with files or without */
  marks: Record<AgentId, number>;
  /** the turns that handed in a file */
  done: { id: AgentId; at: number }[];
}

export interface EndedTurn {
  agentId: AgentId;
  endedAt: number;
  /** at least one file was verified */
  files: boolean;
  /** the same turn again (its reply arrived after it ended) */
  revision?: boolean;
}

const isToday = (at: number, now: number): boolean => Number.isFinite(at) && localDayKey(at) === localDayKey(now);
const current = (file: StaffFile, now: number): HandedIn | undefined => (file.handedIn?.day === localDayKey(now) ? file.handedIn : undefined);

/** a turn of today that was not looked at yet (its files are worth verifying) */
export function wantsToday(file: StaffFile, id: AgentId, endedAt: number, now: number): boolean {
  return isToday(endedAt, now) && endedAt > (current(file, now)?.marks[id] ?? Number.NEGATIVE_INFINITY);
}

/** Take a verified turn in. Returns whether something changed (the file is to be saved). */
export function countToday(file: StaffFile, t: EndedTurn, now: number): boolean {
  if (!isToday(t.endedAt, now)) return false;
  let h = current(file, now);
  if (t.revision) {
    // only the last turn of a session can be looked at again, as in reviseTurn
    if (!h || h.marks[t.agentId] !== t.endedAt) return false;
    const i = h.done.findIndex((d) => d.id === t.agentId && d.at === t.endedAt);
    if (i >= 0 === t.files) return false;
    if (t.files) addDone(h, t.agentId, t.endedAt);
    else h.done.splice(i, 1);
    return true;
  }
  if (!wantsToday(file, t.agentId, t.endedAt, now)) return false;
  if (!h) file.handedIn = h = { day: localDayKey(now), marks: {}, done: [] };
  h.marks[t.agentId] = t.endedAt;
  if (t.files) addDone(h, t.agentId, t.endedAt);
  return true;
}

/** a session branched off another one repeats its turns with the same times: the same piece of work */
function addDone(h: HandedIn, id: AgentId, at: number): void {
  if (!h.done.some((d) => d.at === at)) h.done.push({ id, at });
}

/** the number of the photo, 0 after midnight until something is handed in */
export function handedInToday(file: StaffFile, now: number): number {
  return current(file, now)?.done.length ?? 0;
}

/**
 * staff.json could not be read at first and now has been: what was counted meanwhile (`extra`)
 * goes into it, except the turns it knows already.
 */
export function mergeToday(file: StaffFile, extra: HandedIn | undefined, now: number): boolean {
  if (!extra || extra.day !== localDayKey(now)) return false;
  const h = current(file, now);
  if (!h) {
    file.handedIn = extra;
    return true;
  }
  const known = { ...h.marks };
  for (const d of extra.done) if (d.at > (known[d.id] ?? Number.NEGATIVE_INFINITY)) addDone(h, d.id, d.at);
  for (const [id, at] of Object.entries(extra.marks)) h.marks[id] = Math.max(at, h.marks[id] ?? at);
  return true;
}

const ENTRIES_MAX = 5_000;
const ID_MAX = 512;

/** what staff.json holds; undefined: not usable (counted again from today's transcripts) */
export function sanitizeHandedIn(v: unknown): HandedIn | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { day, marks, done } = v as Record<string, unknown>;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  if (!marks || typeof marks !== 'object' || Array.isArray(marks) || !Array.isArray(done)) return undefined;
  const okId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= ID_MAX;
  const okAt = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0;
  const out: HandedIn = { day, marks: {}, done: [] };
  for (const [id, at] of Object.entries(marks).slice(0, ENTRIES_MAX)) if (okId(id) && okAt(at)) out.marks[id] = at;
  for (const d of done.slice(0, ENTRIES_MAX) as unknown[]) {
    const { id, at } = (d ?? {}) as Record<string, unknown>;
    // one without its mark would be counted a second time by the next replay
    if (okId(id) && okAt(at) && at <= (out.marks[id] ?? 0)) addDone(out, id, at);
  }
  return out;
}
