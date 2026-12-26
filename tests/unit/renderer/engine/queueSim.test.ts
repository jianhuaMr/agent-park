import { describe, expect, it } from 'vitest';
import { buildRoster } from '../../../../src/shared/attention';
import type { AgentSnapshot } from '../../../../src/shared/types';
import { makeFakeAgent } from '../../../../src/renderer/src/mock/fakeAgents';
import { BODIES, inLine, LENGTHS, QueueSim, SHORTEN_AFTER, SIGN_ROOM, type Person } from '../../../../src/renderer/src/engine/park/queue/sim';

const NOW = 1_800_000_000_000;
type Kind = 'work' | 'wait' | 'maybe' | 'error' | 'done' | 'idle' | 'rest' | 'silent';
const as = (id: string, kind: Kind, since = 0): AgentSnapshot =>
  makeFakeAgent(
    {
      id,
      status: kind === 'wait' || kind === 'maybe' ? 'waiting' : kind === 'error' ? 'error' : kind === 'work' || kind === 'silent' ? 'working' : kind === 'rest' ? 'resting' : 'idle',
      ...(kind === 'wait' || kind === 'maybe' ? { waiting: { reason: 'permission' as const, certain: kind === 'wait' } } : {}),
      ...(kind === 'done' ? { delivery: { at: NOW - since, durationSec: 60, edits: 1, commands: 0 } } : {}),
      ...(kind === 'silent' ? { unconfirmedSince: NOW - 60_000 } : {}),
      statusSince: NOW - since
    },
    NOW
  );
const run = (s: QueueSim, sec: number, quiet = false, each?: () => void): void => {
  for (let t = 0; t < sec; t += 1 / 15) {
    s.step(1 / 15, NOW, quiet);
    each?.();
  }
};
const until = (s: QueueSim, quiet = false): void => {
  for (let i = 0; i < 600 && s.moving; i++) s.step(1 / 15, NOW, quiet);
};
const line = (s: QueueSim): string[] =>
  [...s.people.values()]
    .filter((p) => p.slot >= 0 && !p.leaving)
    .sort((a, b) => a.x - b.x)
    .map((p) => p.id);
/** nobody who stands is in anybody else */
const apart = (s: QueueSim): void => {
  const at = [...s.people.values()].filter((p) => p.to === null).sort((a, b) => a.x - b.x);
  for (let i = 1; i < at.length; i++) expect(at[i]!.x - at[i - 1]!.x, `${at[i - 1]!.id} ${at[i]!.id}`).toBeGreaterThan(0.72);
  for (const p of at) {
    expect(p.x).toBeGreaterThan(0.3);
    expect(p.x).toBeLessThan(s.length - (s.folded.length ? SIGN_ROOM - 0.3 : 0.3));
  }
};

describe('the little queue: order', () => {
  it('whoever needs the user stands in line in the order of shared/attention.ts, most urgent at the front', () => {
    const cast = [as('w', 'work'), as('d', 'done', 5000), as('m', 'maybe', 9000), as('e', 'error', 1000), as('new', 'wait', 1000), as('old', 'wait', 8000), as('i', 'idle')];
    const s = new QueueSim();
    s.set(cast, true);
    expect(line(s)).toEqual(['old', 'new', 'e', 'd']);
    expect(line(s)).toEqual(buildRoster(cast).filter((x) => inLine(x.level)).map((x) => x.agent.id));
    expect(s.front?.id).toBe('old');
    expect([...s.people.values()].filter((p) => p.slot >= 0).map((p) => p.doing).sort()).toEqual(['deliver', 'error', 'present', 'present']);
    // a guess: not in the line, no hand, no work
    expect(s.people.get('m')!.doing).toBe('still');
    apart(s);
  });
});

describe('the little queue: coming and going', () => {
  it('somebody who starts to need the user runs up; the others move up when the front is answered', () => {
    const s = new QueueSim();
    s.set([as('a', 'wait', 9000), as('b', 'maybe', 5000), as('c', 'work'), as('d', 'work')], true);
    expect(s.moving).toBe(false);
    s.set([as('a', 'wait', 9000), as('b', 'maybe', 5000), as('c', 'wait', 0), as('d', 'work')], true);
    const c = s.people.get('c')!;
    expect(c.doing).toBe('run');
    expect(s.people.get('d')!.doing).not.toBe('run');
    until(s);
    expect(line(s)).toEqual(['a', 'c']);
    apart(s);
    // answered: back to work, the line closes up toward the front
    const x = c.x;
    s.set([as('a', 'work'), as('b', 'maybe', 5000), as('c', 'wait', 3000), as('d', 'work')], true);
    expect(s.people.get('a')!.doing).toBe('carry');
    until(s);
    expect(line(s)).toEqual(['c']);
    expect(c.x).toBeLessThan(x);
    expect(s.people.get('a')!.doing).toBe('type');
    apart(s);
  });

  it('a new session walks in at the far end, an ended one walks out and is gone', () => {
    const s = new QueueSim();
    s.set([as('a', 'work')], true);
    s.set([as('a', 'work'), as('b', 'work')], true);
    const b = s.people.get('b')!;
    expect(b.x).toBeGreaterThan(s.length);
    until(s);
    expect(b.x).toBeLessThan(s.length);
    s.set([as('a', 'work')], true);
    expect(b.leaving).toBe(true);
    until(s);
    expect([...s.people.keys()]).toEqual(['a']);
  });

  it('everybody is in place at once when the widget opens', () => {
    const s = new QueueSim();
    s.set([as('a', 'wait'), as('b', 'work'), as('c', 'rest')], true);
    expect(s.moving).toBe(false);
    expect(s.people.get('c')!.doing).toBe('nap');
  });
});

describe('the little queue: room', () => {
  it('nobody stands in anybody, in any mix, also after an hour of strolling', () => {
    const kinds: Kind[] = ['wait', 'work', 'idle', 'error', 'done', 'rest', 'work', 'maybe', 'silent', 'work'];
    for (let n = 1; n <= 10; n++) {
      for (let shift = 0; shift < 10; shift++) {
        const s = new QueueSim(n * 31 + shift);
        s.set(Array.from({ length: n }, (_, i) => as(`p${i}`, kinds[(i * 3 + shift) % 10]!, i * 1000)), true);
        apart(s);
        for (let i = 0; i < 10; i++) {
          run(s, 36);
          until(s);
          apart(s);
        }
      }
    }
  });

  it('at most one stroller at a time, and long pauses between the walks', () => {
    const s = new QueueSim(3);
    s.set([as('a', 'work'), as('b', 'work'), as('c', 'idle')], true);
    let moving = 0;
    let frames = 0;
    run(s, 600, false, () => {
      const n = [...s.people.values()].filter((p: Person) => p.to !== null).length;
      expect(n).toBeLessThanOrEqual(1);
      moving += n;
      frames++;
    });
    expect(moving).toBeGreaterThan(0);
    expect(moving / frames).toBeLessThan(0.4);
  });

  it('seven people have a place; of more, six and a sign, whoever needs the user first', () => {
    const s = new QueueSim();
    const crowd = (n: number, hot: number): AgentSnapshot[] => Array.from({ length: n }, (_, i) => as(`p${String(i).padStart(2, '0')}`, i >= n - hot ? 'wait' : 'work', i * 1000));
    s.set(crowd(7, 1), true);
    expect(s.people.size).toBe(BODIES);
    expect(s.folded).toEqual([]);
    const t = new QueueSim();
    t.set(crowd(20, 2), true);
    expect(t.people.size).toBe(BODIES - 1);
    expect(t.folded).toHaveLength(14);
    expect(t.folded.some((e) => e.level === 'waiting')).toBe(false);
    const u = new QueueSim();
    u.set(crowd(20, 9), true);
    expect(line(u)).toHaveLength(6);
    expect(u.folded.filter((e) => e.level === 'waiting')).toHaveLength(3);
    apart(u);
  });

  it('people who have a place keep it when nothing about them changes', () => {
    const s = new QueueSim();
    const w = Array.from({ length: 9 }, (_, i) => as(`p${i}`, 'work', i * 1000));
    s.set(w, true);
    const shown = [...s.people.keys()].sort();
    s.set(w.map((a, i) => ({ ...a, statusSince: NOW - (9 - i) * 1000, turnStartedAt: NOW - (9 - i) * 1000 })), true);
    expect([...s.people.values()].filter((p) => !p.leaving).map((p) => p.id).sort()).toEqual(shown);
  });

  it('the ground grows at once and gets shorter only much later', () => {
    const s = new QueueSim();
    const crew = (n: number): AgentSnapshot[] => Array.from({ length: n }, (_, i) => as(`p${i}`, 'work', i));
    s.set(crew(2), true);
    expect(s.length).toBe(LENGTHS[0]);
    s.set(crew(5), true);
    expect(s.length).toBe(LENGTHS[1]);
    s.set(crew(2), true);
    run(s, SHORTEN_AFTER - 5);
    expect(s.length).toBe(LENGTHS[1]);
    run(s, 10);
    expect(s.length).toBe(LENGTHS[0]);
  });
});

describe('the little queue: frame rates', () => {
  const at = (cast: AgentSnapshot[], quiet = false): QueueSim => {
    const s = new QueueSim();
    s.set(cast, true, quiet);
    return s;
  };
  it('15 while somebody walks, little at rest, 2 for a long wait, nothing when all are calm', () => {
    expect(at([as('a', 'idle'), as('b', 'rest')]).pace(NOW, false, 15)).toBe(0);
    expect(at([as('a', 'work')]).pace(NOW, false, 15)).toBe(5);
    expect(at([as('a', 'wait', 1000)]).pace(NOW, false, 15)).toBe(6);
    expect(at([as('a', 'wait', 300_000), as('b', 'idle')]).pace(NOW, false, 15)).toBe(2);
    const s = at([as('a', 'work'), as('b', 'idle')]);
    s.set([as('a', 'wait'), as('b', 'idle')], true);
    expect(s.pace(NOW, false, 15)).toBe(15);
    expect(at([]).next(false)).toBe(Infinity);
  });
  it('reduced motion and focus mode: everybody is still, only a new wait comes running', () => {
    const s = at([as('a', 'work'), as('b', 'work'), as('c', 'idle')], true);
    expect(s.pace(NOW, true, 15)).toBe(0);
    expect(s.next(true)).toBe(Infinity);
    const xs = [...s.people.values()].map((p) => p.x);
    run(s, 120, true);
    expect([...s.people.values()].map((p) => p.x)).toEqual(xs);
    s.set([as('a', 'work'), as('b', 'wait'), as('c', 'idle')], true, true);
    expect([...s.people.values()].filter((p) => p.to !== null).map((p) => p.id)).toEqual(['b']);
    until(s, true);
    expect(line(s)).toEqual(['b']);
  });
});
