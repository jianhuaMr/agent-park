/**
 * (v0.1.2) The 同事 page of the panel: everybody, filtered by tool and by the search, in groups by
 * what they need from the person (docs/tasks/V012.md C4–C5). Pure (unit-tested).
 *
 * The groups and the order within one are the roster's (`@shared/attention`): a lead and their
 * helpers are one person, at the more urgent of their levels. People who work by the last
 * evidence but have been silent stand in a group of their own: they are never counted as working.
 */
import { buildRoster, type AttentionLevel, type RosterEntry } from '@shared/attention';
import { PROVIDERS, providerOf, type Provider } from '@shared/provider';
import { sourceOf, type SourceKind } from '@shared/sources';
import type { AgentId, AgentSnapshot, Locale } from '@shared/types';
import { matchesQuery } from '../../store/selectors';

export type ToolFilter = 'all' | Provider;

/** the groups, top to bottom; an empty one is not shown */
export const PEOPLE_GROUPS: readonly AttentionLevel[] = ['waiting', 'error', 'delivered', 'working', 'maybeWaiting', 'unconfirmed', 'calm', 'offline'];

/** folded until opened */
export const FOLDED_BY_DEFAULT: ReadonlySet<AttentionLevel> = new Set<AttentionLevel>(['offline']);

export interface PersonRow {
  agent: AgentSnapshot;
  /** the level the row is drawn at: the lead's own, or a helper's when that one needs the person */
  level: AttentionLevel;
  /** the helper that needs the person, when it is them */
  urgentChild?: AgentSnapshot;
  /** helpers that are here, in the order they came */
  helpers: AgentSnapshot[];
}

export interface PeopleGroup {
  level: AttentionLevel;
  rows: PersonRow[];
}

/** the tools somebody here was started with, in the order they are always listed */
export function toolsSeen(agents: readonly AgentSnapshot[]): Provider[] {
  const seen = new Set(agents.map((a) => providerOf(a.sessionId)));
  return PROVIDERS.filter((p) => seen.has(p));
}

/** a filter for a tool nobody uses any more shows everybody */
export function effectiveFilter(filter: ToolFilter, agents: readonly AgentSnapshot[]): ToolFilter {
  return filter !== 'all' && toolsSeen(agents).includes(filter) ? filter : 'all';
}

export function isFolded(level: AttentionLevel, folded: Readonly<Record<string, boolean>>): boolean {
  return folded[level] ?? FOLDED_BY_DEFAULT.has(level);
}

function rowOf(e: RosterEntry): PersonRow {
  return { agent: e.agent, level: e.level, helpers: e.children, ...(e.urgentChild ? { urgentChild: e.urgentChild } : {}) };
}

export function buildPeople(
  agents: Readonly<Record<AgentId, AgentSnapshot>>,
  order: readonly AgentId[],
  opts: { query?: string; filter?: ToolFilter; locale: Locale }
): PeopleGroup[] {
  const all = order.map((id) => agents[id]).filter((a): a is AgentSnapshot => !!a);
  const filter = effectiveFilter(opts.filter ?? 'all', all);
  const query = opts.query ?? '';
  const ofTool = (a: AgentSnapshot): boolean => filter === 'all' || providerOf(a.sessionId) === filter;
  const hit = (a: AgentSnapshot): boolean => matchesQuery(a, query, opts.locale);
  // a lead stays when one of their helpers is what was searched for
  const keep = (r: PersonRow): boolean => ofTool(r.agent) && (hit(r.agent) || r.helpers.some(hit));

  const here = buildRoster(all).map(rowOf).filter(keep);
  // gone for today: latest first; a helper whose lead is gone too stands under them
  const gone = all.filter((a) => a.status === 'offline');
  const goneIds = new Set(gone.map((a) => a.id));
  const under = (a: AgentSnapshot): boolean => a.kind === 'subagent' && !!a.parentId && goneIds.has(a.parentId);
  const away = gone
    .filter((a) => !under(a))
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.id.localeCompare(b.id))
    .map((agent): PersonRow => ({ agent, level: 'offline', helpers: gone.filter((k) => under(k) && k.parentId === agent.id) }))
    .filter(keep);

  const groups: PeopleGroup[] = [];
  for (const level of PEOPLE_GROUPS) {
    const rows = level === 'offline' ? away : here.filter((r) => r.level === level);
    if (rows.length > 0) groups.push({ level, rows });
  }
  return groups;
}

/** ids top to bottom, leads only, skipping folded groups (the `[` and `]` keys) */
export function peopleIds(groups: readonly PeopleGroup[], folded: Readonly<Record<string, boolean>>): AgentId[] {
  return groups.filter((g) => !isFolded(g.level, folded)).flatMap((g) => g.rows.map((r) => r.agent.id));
}

/** where the session runs, when the session says so: nothing is written for an unknown one */
export function entryOf(a: Pick<AgentSnapshot, 'entrypoint' | 'origin'>): Exclude<SourceKind, 'unknown' | 'demo'> | null {
  const s = sourceOf(a);
  return s === 'unknown' || s === 'demo' ? null : s;
}

/**
 * The counter of the corner jumps to its people one after the other: the one who has waited
 * longest first, then, pressed again, the next (round again after the last).
 */
export function nextAtLevel(roster: readonly RosterEntry[], level: AttentionLevel, current: AgentId | null): AgentId | null {
  const ids = roster.filter((e) => e.level === level).map((e) => e.urgentChild?.id ?? e.agent.id);
  if (ids.length === 0) return null;
  const i = current ? ids.indexOf(current) : -1;
  return ids[(i + 1) % ids.length] ?? null;
}

/** the numbers of the corner, in this order, and only those that are not zero */
export const CORNER_LEVELS = ['waiting', 'error', 'delivered', 'working', 'maybeWaiting'] as const;
export type CornerLevel = (typeof CORNER_LEVELS)[number];

export function cornerCounts(roster: readonly RosterEntry[]): { level: CornerLevel; n: number }[] {
  return CORNER_LEVELS.map((level) => ({ level, n: roster.filter((e) => e.level === level).length })).filter((c) => c.n > 0);
}
