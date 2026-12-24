/**
 * How many pieces of work were handed in today: turns of main sessions that ended normally with at
 * least one file verified on disk (docs/PARK.md, the group photo). One turn is one piece, however
 * many files it has; a turn that only answered in words is none. Demo people never come here (the
 * registry reports real turns only).
 *
 * What the person asked for once is one turn here, by a prompt or by a slash command (which is no
 * prompt anywhere else, docs/STATE-TABLE.md §4). It is known by where it began, never by its end: the model may go on by itself after an end
 * (a task in the background is done), and a live signal and the transcript give the same end
 * different times. Its piece belongs to the day it was first handed in.
 *
 * Kept in staff.json, so a restart loses nothing: the turns of the day are replayed from the
 * transcripts, and `marks` says which of them are in already. That also makes the first day after
 * an update (or an installation) right: no marks yet, so today's turns are looked at once.
 * Which pieces are today's is asked of their own times whenever the number is wanted, so
 * midnight and another time zone need no work here; older ones are kept for a week, because
 * their turn may still go on.
 *
 * PURE TS.
 */
import type { AgentId } from '@shared/types';
import { REGISTRY_TIMING } from '../model/config';
import { localDayKey } from './day';
import type { StaffFile } from './file';

/** a turn: the time of its prompt or command (or of the first thing seen of it) up to its latest end */
interface Span {
  from: number;
  to: number;
  /** `from` is the time the person asked, not of a line somewhere in the middle */
  prompted?: true;
}

export interface HandedIn {
  /** session -> the last turn looked at; `in`: it is in `done` */
  marks: Record<AgentId, Span & { in?: true }>;
  /** the turns that handed in a file, `at` that time */
  done: { id: AgentId; from: number; at: number; prompted?: true }[];
}

export interface EndedTurn {
  agentId: AgentId;
  /** when it began: its prompt or command as the transcript dates it, else the first thing seen; absent: not known */
  startedAt?: number;
  /** `startedAt` is the time of a prompt or a command */
  prompted?: boolean;
  endedAt: number;
  /** the first end that had something to hand in, when the turn went on after it */
  handedInAt?: number;
  /** at least one file was verified */
  files: boolean;
  /** the same turn again (its reply arrived after it ended) */
  revision?: boolean;
}

const KEEP_MS = 7 * 86_400_000;

const DAY_AT_MOST_MS = 26 * 3_600_000;
const isToday = (at: number, now: number): boolean => Math.abs(now - at) < DAY_AT_MOST_MS && localDayKey(at) === localDayKey(now);

/** a turn of today that was not looked at yet (its files are worth verifying) */
export function wantsToday(file: StaffFile, id: AgentId, endedAt: number, now: number): boolean {
  return isToday(endedAt, now) && endedAt > (file.handedIn?.marks[id]?.to ?? Number.NEGATIVE_INFINITY);
}

/** Take a verified turn in. Returns whether something changed (the file is to be saved). */
export function countToday(file: StaffFile, t: EndedTurn, now: number): boolean {
  if (!isToday(t.endedAt, now)) return false;
  const h = file.handedIn ?? { marks: {}, done: [] };
  if (!take(h, t)) return false;
  forgetOld(h, now);
  file.handedIn = h;
  return true;
}

function take(h: HandedIn, t: EndedTurn): boolean {
  const id = t.agentId;
  const last = h.marks[id];
  if (t.revision) {
    // only the last turn of a session can be looked at again, as in reviseTurn
    if (!last || last.to !== t.endedAt || !!last.in === t.files) return false;
    if (t.files) add(h, id, last, t.endedAt);
    else {
      const i = h.done.findIndex((d) => d.id === id && d.at === t.endedAt);
      if (i < 0) return false; // handed in at an earlier end: that stays true
      h.done.splice(i, 1);
      delete last.in;
    }
    return true;
  }
  if (last && t.endedAt <= last.to) return false; // it, or one before it
  const next: Span = { from: t.startedAt ?? t.endedAt, to: t.endedAt, ...(t.prompted ? { prompted: true } : {}) };
  // looked at before an end it had already: nothing was there then, so it is this end that hands in
  const at = t.handedInAt !== undefined && t.handedInAt > (last?.to ?? Number.NEGATIVE_INFINITY) ? t.handedInAt : t.endedAt;
  const mark = (h.marks[id] = last && goesOn(last, next) ? { ...last, to: next.to } : next);
  if (t.files) add(h, id, mark, at);
  return true;
}

/**
 * Is `next`, which ended later, the turn `last` going on? Two prompts tell it by their times (a
 * live signal and the transcript date the same one a little apart). Without a prompt — a long
 * transcript is read from its last part only — it is the same when it began before that end.
 */
function goesOn(last: Span, next: Span): boolean {
  return last.prompted && next.prompted ? Math.abs(next.from - last.from) <= REGISTRY_TIMING.promptCrossSourceMs : next.from < last.to;
}

function add(h: HandedIn, id: AgentId, mark: HandedIn['marks'][AgentId], at: number): void {
  if (mark.in) return;
  mark.in = true;
  // a session branched off another one repeats its lines with the same times: the same piece of work
  if (h.done.some((d) => d.at === at || (d.id !== id && d.prompted && mark.prompted && d.from === mark.from))) return;
  h.done.push({ id, from: mark.from, at, ...(mark.prompted ? { prompted: true } : {}) });
}

function forgetOld(h: HandedIn, now: number): void {
  for (const [id, m] of Object.entries(h.marks)) if (now - m.to > KEEP_MS) delete h.marks[id];
  h.done = h.done.filter((d) => now - d.at <= KEEP_MS);
}

/** the number of the photo, 0 after midnight until something is handed in */
export function handedInToday(file: StaffFile, now: number): number {
  return file.handedIn?.done.filter((d) => isToday(d.at, now)).length ?? 0;
}

/**
 * staff.json could not be read at first and now has been: what was counted meanwhile (`extra`)
 * goes into it, except the turns it knows already.
 */
export function mergeToday(file: StaffFile, extra: HandedIn | undefined, now: number): boolean {
  if (!extra) return false;
  const h = file.handedIn ?? { marks: {}, done: [] };
  const turns: EndedTurn[] = [
    ...extra.done.map((d) => ({ agentId: d.id, startedAt: d.from, endedAt: d.at, files: true, prompted: d.prompted })),
    ...Object.entries(extra.marks).map(([agentId, m]) => ({ agentId, startedAt: m.from, endedAt: m.to, files: !!m.in, prompted: m.prompted }))
  ].sort((a, b) => a.endedAt - b.endedAt);
  let changed = false;
  for (const t of turns) changed = take(h, t) || changed;
  if (!changed) return false;
  forgetOld(h, now);
  file.handedIn = h;
  return true;
}

const ENTRIES_MAX = 5_000;
const ID_MAX = 512;

/** what staff.json holds; undefined: not usable (counted again from today's transcripts) */
export function sanitizeHandedIn(v: unknown): HandedIn | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { marks, done } = v as Record<string, unknown>;
  if (!marks || typeof marks !== 'object' || Array.isArray(marks) || !Array.isArray(done)) return undefined;
  const okId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= ID_MAX;
  const okAt = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(at) && at > 0;
  const out: HandedIn = { marks: {}, done: [] };
  for (const [id, m] of Object.entries(marks).slice(0, ENTRIES_MAX)) {
    const { from, to, prompted, in: isIn } = (m ?? {}) as Record<string, unknown>;
    if (okId(id) && okAt(from) && okAt(to)) out.marks[id] = { from, to, ...(prompted === true ? { prompted } : {}), ...(isIn === true ? { in: true } : {}) };
  }
  for (const d of done.slice(0, ENTRIES_MAX) as unknown[]) {
    const { id, from, at, prompted } = (d ?? {}) as Record<string, unknown>;
    // one without its mark would be counted a second time by the next replay
    if (!okId(id) || !okAt(from) || !okAt(at) || at > (out.marks[id]?.to ?? 0) || out.done.some((x) => x.at === at)) continue;
    out.done.push({ id, from, at, ...(prompted === true ? { prompted } : {}) });
  }
  return out;
}
