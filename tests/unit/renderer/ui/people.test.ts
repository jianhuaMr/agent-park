/** (v0.1.2, V012 A2, C4–C5) the 同事 page: groups, their order, the tool filter, the search, the corner's numbers */
import { describe, expect, it } from 'vitest';
import { buildRoster } from '@shared/attention';
import type { AgentSnapshot } from '@shared/types';
import { makeFakeAgent } from '../../../../src/renderer/src/mock/fakeAgents';
import {
  buildPeople,
  cornerCounts,
  effectiveFilter,
  entryOf,
  isFolded,
  nextAtLevel,
  peopleIds,
  toolsSeen
} from '../../../../src/renderer/src/ui/lib/people';

const NOW = 1_765_000_000_000;
const agent = (id: string, extra: Partial<AgentSnapshot> = {}): AgentSnapshot => makeFakeAgent({ id, ...extra }, NOW);

const cast = (): AgentSnapshot[] => [
  agent('calm'),
  agent('busy', { status: 'working' }),
  agent('silent', { status: 'working', unconfirmedSince: NOW - 1000 }),
  agent('guess', { status: 'waiting', waiting: { reason: 'permission', certain: false } }),
  agent('gone', { status: 'offline', lastActivityAt: NOW - 9_000_000 }),
  agent('gone-later', { status: 'offline', lastActivityAt: NOW - 1_000_000 }),
  agent('handed', { status: 'done', delivery: { at: NOW - 5000, durationSec: 30, edits: 1, commands: 0 } }),
  agent('broken', { status: 'error' }),
  agent('wait-new', { status: 'waiting', statusSince: NOW - 10_000, waiting: { reason: 'question', certain: true } }),
  agent('wait-old', { status: 'waiting', statusSince: NOW - 90_000, waiting: { reason: 'permission', certain: true } }),
  agent('codex:x', { status: 'working', statusSince: NOW - 500_000 })
];
const people = (list: AgentSnapshot[], opts: Parameters<typeof buildPeople>[2] = { locale: 'zh-CN' }): ReturnType<typeof buildPeople> =>
  buildPeople(Object.fromEntries(list.map((a) => [a.id, a])), list.map((a) => a.id), opts);

describe('buildPeople', () => {
  it('groups by what people need, in the fixed order, and leaves empty groups out', () => {
    const groups = people(cast());
    expect(groups.map((g) => g.level)).toEqual(['waiting', 'error', 'delivered', 'working', 'maybeWaiting', 'unconfirmed', 'calm', 'offline']);
    expect(people([agent('calm'), agent('busy', { status: 'working' })]).map((g) => g.level)).toEqual(['working', 'calm']);
  });

  it('orders a group like the roster: waited longest first, longest-running first, gone latest first', () => {
    const by = Object.fromEntries(people(cast()).map((g) => [g.level, g.rows.map((r) => r.agent.id)]));
    expect(by.waiting).toEqual(['wait-old', 'wait-new']);
    expect(by.working).toEqual(['codex:x', 'busy']);
    expect(by.offline).toEqual(['gone-later', 'gone']);
  });

  it('somebody silent is never in the working group', () => {
    const by = Object.fromEntries(people(cast()).map((g) => [g.level, g.rows.map((r) => r.agent.id)]));
    expect(by.working).not.toContain('silent');
    expect(by.unconfirmed).toEqual(['silent']);
  });

  it('helpers stand under their lead, and a helper who needs the person lifts the lead', () => {
    const lead = agent('lead', { status: 'working' });
    const quiet = agent('k1', { kind: 'subagent', parentId: 'lead', status: 'working' });
    const asks = agent('k2', { kind: 'subagent', parentId: 'lead', status: 'waiting', waiting: { reason: 'permission', certain: true } });
    const groups = people([lead, quiet, asks]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ level: 'waiting' });
    expect(groups[0]?.rows[0]?.helpers.map((h) => h.id)).toEqual(['k1', 'k2']);
    expect(groups[0]?.rows[0]?.urgentChild?.id).toBe('k2');
    // a helper whose lead is unknown is a row of their own
    expect(people([quiet])[0]?.rows[0]?.agent.id).toBe('k1');
  });

  it('a helper who left stands under a lead who left too', () => {
    const lead = agent('lead', { status: 'offline' });
    const kid = agent('kid', { kind: 'subagent', parentId: 'lead', status: 'offline' });
    const groups = people([lead, kid]);
    expect(groups[0]?.rows.map((r) => r.agent.id)).toEqual(['lead']);
    expect(groups[0]?.rows[0]?.helpers.map((h) => h.id)).toEqual(['kid']);
  });

  it('filters by tool', () => {
    const rows = (filter: 'all' | 'claude' | 'codex'): string[] => people(cast(), { locale: 'zh-CN', filter }).flatMap((g) => g.rows.map((r) => r.agent.id));
    expect(rows('codex')).toEqual(['codex:x']);
    expect(rows('claude')).not.toContain('codex:x');
    expect(rows('all')).toHaveLength(cast().length);
  });

  it('the search keeps a lead whose helper matches', () => {
    const lead = agent('lead', { status: 'working' });
    const kid = agent('needle', { kind: 'subagent', parentId: 'lead', status: 'working' });
    const other = agent('other');
    expect(people([lead, kid, other], { locale: 'zh-CN', query: 'needle' }).flatMap((g) => g.rows.map((r) => r.agent.id))).toEqual(['lead']);
    expect(people([lead, kid, other], { locale: 'zh-CN', query: 'nothing-like-it' })).toEqual([]);
  });
});

describe('tools, folding, entry', () => {
  it('lists the tools somebody uses, in the fixed order', () => {
    expect(toolsSeen([agent('agy:1'), agent('plain'), agent('codex:1')])).toEqual(['claude', 'codex', 'antigravity']);
    expect(toolsSeen([agent('plain')])).toEqual(['claude']);
  });

  it('a filter for a tool nobody uses any more shows everybody', () => {
    expect(effectiveFilter('codex', [agent('plain')])).toBe('all');
    expect(effectiveFilter('codex', [agent('codex:1')])).toBe('codex');
  });

  it('only "not in the park" starts folded; a choice made by hand wins', () => {
    expect(isFolded('offline', {})).toBe(true);
    expect(isFolded('working', {})).toBe(false);
    expect(isFolded('offline', { offline: false })).toBe(false);
    expect(isFolded('calm', { calm: true })).toBe(true);
  });

  it('the keys walk through leads only and skip folded groups', () => {
    const groups = people(cast());
    const ids = peopleIds(groups, {});
    expect(ids[0]).toBe('wait-old');
    expect(ids).not.toContain('gone');
    expect(peopleIds(groups, { offline: false })).toContain('gone');
    expect(peopleIds(groups, { waiting: true })[0]).toBe('broken');
  });

  it('writes where the session runs only when the session says so', () => {
    expect(entryOf({ origin: 'cli' })).toBeNull();
    expect(entryOf({ origin: 'cli', entrypoint: 'cli' })).toBe('terminal');
    expect(entryOf({ origin: 'cli', entrypoint: 'claude-desktop' })).toBe('desktop');
    expect(entryOf({ origin: 'demo', entrypoint: 'cli' })).toBeNull();
  });
});

describe('the corner', () => {
  it('shows only the numbers that are not zero, in the fixed order', () => {
    expect(cornerCounts(buildRoster(cast()))).toEqual([
      { level: 'waiting', n: 2 },
      { level: 'error', n: 1 },
      { level: 'delivered', n: 1 },
      { level: 'working', n: 2 },
      { level: 'maybeWaiting', n: 1 }
    ]);
    expect(cornerCounts(buildRoster([agent('calm'), agent('gone', { status: 'offline' })]))).toEqual([]);
  });

  it('a press goes to the one who waited longest, the next press to the next, and round again', () => {
    const roster = buildRoster(cast());
    expect(nextAtLevel(roster, 'waiting', null)).toBe('wait-old');
    expect(nextAtLevel(roster, 'waiting', 'calm')).toBe('wait-old');
    expect(nextAtLevel(roster, 'waiting', 'wait-old')).toBe('wait-new');
    expect(nextAtLevel(roster, 'waiting', 'wait-new')).toBe('wait-old');
    expect(nextAtLevel(buildRoster([agent('calm')]), 'waiting', null)).toBeNull();
  });

  it('goes to the helper who made the lead wait', () => {
    const lead = agent('lead', { status: 'working' });
    const asks = agent('kid', { kind: 'subagent', parentId: 'lead', status: 'waiting', waiting: { reason: 'permission', certain: true } });
    expect(nextAtLevel(buildRoster([lead, asks]), 'waiting', null)).toBe('kid');
  });
});
