/**
 * (v0.1.2) The 动态 page of the panel: today, newest first, hour by hour (docs/tasks/V012.md C6).
 * Only five kinds of line: a job handed over, a colleague who came to ask, a delivery, an error,
 * a finished turn. Pure (unit-tested).
 *
 * Two sources tell of the same day: the collaboration record (what the person and a colleague
 * did together, worded by ui/lib/today.ts) and the live feed. Where both tell of the same thing
 * the record's line is kept: it also says how a request ended.
 */
import type { CollabKind } from '@shared/collab';
import type { AgentId, FeedItem, FeedKind } from '@shared/types';
import { startOfLocalDay, type TodayRow } from './today';

export type ActivityKind = 'asked' | 'came' | 'delivered' | 'error' | 'finished';

export interface ActivityRow {
  id: string;
  at: number;
  kind: ActivityKind;
  agentId: AgentId | null;
  /** from the record: already worded */
  text?: string;
  /** from the feed: worded where it is shown (its look depends on it too) */
  feed?: FeedItem;
  demo?: boolean;
}

export interface ActivityHour {
  /** the first millisecond of the hour, local time */
  start: number;
  rows: ActivityRow[];
}

const FROM_FEED: Partial<Record<FeedKind, ActivityKind>> = { prompt: 'asked', waiting: 'came', finished: 'finished', error: 'error' };
const FROM_RECORD: Partial<Record<CollabKind, ActivityKind>> = { handover: 'asked', asksMe: 'came', delivery: 'delivered' };
/** the feed's word for what the record calls … */
const SAME: Partial<Record<ActivityKind, ActivityKind>> = { asked: 'asked', came: 'came', delivered: 'finished' };
/** the two sources date the same thing this far apart at most */
export const SAME_WITHIN_MS = 120_000;

export function startOfLocalHour(at: number): number {
  const d = new Date(at);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

export function buildActivity(feed: readonly FeedItem[], record: readonly TodayRow[], now: number): ActivityHour[] {
  const dayStart = startOfLocalDay(now);
  const today = (at: number): boolean => at >= dayStart && at <= now + 60_000;

  const rows: ActivityRow[] = [];
  for (const r of record) {
    const kind = FROM_RECORD[r.kind];
    if (kind && today(r.at)) rows.push({ id: `r:${r.id}`, at: r.at, kind, agentId: r.agentId, text: r.text, ...(r.demo ? { demo: true } : {}) });
  }
  const recorded = rows.slice();
  const told = (kind: ActivityKind, agentId: AgentId, at: number): boolean =>
    recorded.some((r) => SAME[r.kind] === kind && r.agentId === agentId && Math.abs(r.at - at) <= SAME_WITHIN_MS);
  for (const f of feed) {
    const kind = FROM_FEED[f.kind];
    if (!kind || !today(f.at) || told(kind, f.agentId, f.at)) continue;
    rows.push({ id: `f:${f.id}`, at: f.at, kind, agentId: f.agentId, feed: f });
  }
  rows.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));

  const hours: ActivityHour[] = [];
  for (const r of rows) {
    const start = startOfLocalHour(r.at);
    const last = hours[hours.length - 1];
    if (last && last.start === start) last.rows.push(r);
    else hours.push({ start, rows: [r] });
  }
  return hours;
}
