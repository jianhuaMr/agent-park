/** (v0.1.2, V012 C6) the 动态 page: today, newest first, by the hour, five kinds of line only */
import { describe, expect, it } from 'vitest';
import type { CollabKind } from '@shared/collab';
import type { FeedItem, FeedKind } from '@shared/types';
import { buildActivity, SAME_WITHIN_MS, startOfLocalHour } from '../../../../src/renderer/src/ui/lib/activity';
import type { TodayRow } from '../../../../src/renderer/src/ui/lib/today';

const at = (h: number, m = 0): number => new Date(2026, 2, 4, h, m, 0, 0).getTime();
const NOW = at(15, 30);
const feed = (id: string, kind: FeedKind, when: number, agentId = 'a'): FeedItem => ({ id, at: when, agentId, agentName: 'A', level: 'info', kind, text: kind });
const record = (id: string, kind: CollabKind, when: number, agentId = 'a'): TodayRow => ({ id, kind, at: when, time: '', agentId, text: `record ${id}`, demo: false });
const flat = (hours: ReturnType<typeof buildActivity>): string[] => hours.flatMap((h) => h.rows.map((r) => r.id));

describe('buildActivity', () => {
  it('keeps the five kinds and nothing else', () => {
    const kinds: FeedKind[] = ['arrived', 'left', 'finished', 'waiting', 'error', 'subagent', 'tool', 'prompt'];
    const hours = buildActivity(kinds.map((k, i) => feed(k, k, at(14, i))), [], NOW);
    expect(hours.flatMap((h) => h.rows.map((r) => [r.feed?.kind, r.kind]))).toEqual([
      ['prompt', 'asked'],
      ['error', 'error'],
      ['waiting', 'came'],
      ['finished', 'finished']
    ]);
    const fromRecord = buildActivity([], [record('h', 'handover', at(9)), record('q', 'asksMe', at(10)), record('d', 'delivery', at(11)), record('w', 'workingWith', at(12)), record('ok', 'approved', at(13))], NOW);
    expect(fromRecord.flatMap((h) => h.rows.map((r) => r.kind))).toEqual(['delivered', 'came', 'asked']);
  });

  it('newest first, in sections by the hour', () => {
    const hours = buildActivity([feed('a', 'error', at(9, 5)), feed('b', 'error', at(14, 50)), feed('c', 'error', at(14, 10)), feed('d', 'error', at(9, 59))], [], NOW);
    expect(hours.map((h) => h.start)).toEqual([startOfLocalHour(at(14)), startOfLocalHour(at(9))]);
    expect(flat(hours)).toEqual(['f:b', 'f:c', 'f:d', 'f:a']);
  });

  it('only today', () => {
    const hours = buildActivity([feed('y', 'error', at(0) - 1000), feed('t', 'error', at(0) + 1000), feed('later', 'error', NOW + 3_600_000)], [record('old', 'delivery', at(0) - 5000)], NOW);
    expect(flat(hours)).toEqual(['f:t']);
  });

  it('what both sources tell is one line, the record\'s', () => {
    const hours = buildActivity(
      [feed('p', 'prompt', at(10) + 2000), feed('w', 'waiting', at(11) - 3000), feed('f', 'finished', at(12) + SAME_WITHIN_MS)],
      [record('h', 'handover', at(10)), record('q', 'asksMe', at(11)), record('d', 'delivery', at(12))],
      NOW
    );
    expect(flat(hours)).toEqual(['r:d', 'r:q', 'r:h']);
  });

  it('a line of the feed stays when the record tells of somebody else, another kind or another time', () => {
    const hours = buildActivity(
      [feed('other', 'prompt', at(10), 'b'), feed('kind', 'error', at(10)), feed('late', 'prompt', at(10) + SAME_WITHIN_MS + 1), feed('again', 'prompt', at(10) + SAME_WITHIN_MS + 2)],
      [record('h', 'handover', at(10))],
      NOW
    );
    expect(flat(hours).sort()).toEqual(['f:again', 'f:kind', 'f:late', 'f:other', 'r:h']);
  });
});
