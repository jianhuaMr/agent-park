import { describe, expect, it } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { meSnapshot, ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { newPose, poseAt, setBones, type PoseName } from '../../../../../src/renderer/src/engine/park/art/person';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import { ParkSim, poseFor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { edge, PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';

const NOW = 1_000_000;
function agent(id: string, patch: Partial<AgentSnapshot> = {}): AgentSnapshot {
  return {
    id, sessionId: id, kind: 'main', origin: 'cli', displayName: id, avatarSeed: 7, project: { key: 'p', cwd: '/p', name: 'p' }, status: 'working', activity: 'writing',
    statusSince: NOW, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, counters: { toolCalls: 0, edits: 0, commands: 0, errors: 0, turns: 0 }, createdAt: 0, lastActivityAt: NOW, ...patch
  };
}
const me = { id: ME_ID, snap: meSnapshot({ name: 'me', seed: 1, present: true }) };
const waiting = { status: 'waiting', waiting: { reason: 'permission', certain: true } } as Partial<AgentSnapshot>;
const run = (s: ParkSim, sec: number, from = NOW): void => {
  for (let t = 0; t < sec; t += 1 / 30) s.step(1 / 30, from + t * 1000, false);
};
const goals = (s: ParkSim): string[] => [...s.actors.values()].filter((a) => a.goal).map((a) => a.goal!.id);

describe('park sim', () => {
  it('gives every one of 60 people a place of their own on the island', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set(Array.from({ length: 60 }, (_, i) => agent(`a${i}`)), [], me, NOW);
    expect(s.actors.size).toBe(61);
    expect(new Set(goals(s)).size).toBe(61);
    for (const a of s.actors.values()) expect(edge(PARK_MAP, a.x, a.z)).toBeLessThan(1);
  });
  it('a certain wait walks to me; a guess stays where it is; back to work afterwards', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set([agent('a'), agent('b')], [], me, NOW);
    const desk = s.actors.get('a')!.goal!.id;
    s.set([agent('a', waiting), agent('b', { status: 'waiting', waiting: { reason: 'unknown', certain: false } })], [], me, NOW);
    expect(s.actors.get('a')!.goal!.id).toMatch(/^ask/);
    expect(s.actors.get('b')!.goal!.id).not.toMatch(/^ask/);
    run(s, 25);
    expect(s.actors.get('a')!.spot?.id).toMatch(/^ask/);
    s.set([agent('a'), agent('b')], [], me, NOW);
    expect(s.actors.get('a')!.goal!.id).toBe(desk);
  });
  it('nobody walks to an absent me', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set([agent('a', waiting)], [], null, NOW);
    expect(goals(s)[0]).not.toMatch(/^ask/);
  });
  it('helpers sit with their lead; more helpers than places still all have one', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const kids = Array.from({ length: 8 }, (_, i) => agent(`h${i}`, { kind: 'subagent', parentId: 'lead' }));
    s.set([agent('lead'), ...kids], [], null, NOW);
    expect(s.actors.get('lead')!.goal!.id).toBe('team00');
    expect(new Set(goals(s)).size).toBe(9);
    expect(goals(s).filter((g) => g.startsWith('team0')).length).toBe(6);
  });
  it('idle people leave their desk only after a while', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set([agent('a', { status: 'idle', activity: 'none' })], [], null, NOW);
    const desk = s.actors.get('a')!.goal!.id;
    s.step(0.03, NOW + 5_000, false);
    expect(s.actors.get('a')!.goal!.id).toBe(desk);
    s.step(0.03, NOW + 21_000, false);
    expect(PARK_MAP.leisure.map((l) => l.id)).toContain(s.actors.get('a')!.goal!.id);
  });
  it('who leaves walks out and is gone; newcomers walk in through the gate', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set([agent('a')], [], null, NOW);
    s.set([agent('b')], [], null, NOW);
    expect(s.actors.get('a')!.leaving).toBe(true);
    expect([s.actors.get('b')!.x, s.actors.get('b')!.z]).toEqual([...PARK_MAP.gate!.outside]);
    run(s, 40);
    expect(s.actors.has('a')).toBe(false);
    expect(s.actors.get('b')!.spot).not.toBeNull();
    expect(s.moving).toBe(false);
  });
  it('a lead whose team is done never shares a place with who came meanwhile', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const kid = agent('h', { kind: 'subagent', parentId: 'lead' });
    s.set([agent('lead')], [], null, NOW);
    s.set([agent('lead'), kid], [], null, NOW);
    s.set([agent('lead'), kid, agent('n')], [], null, NOW);
    s.set([agent('lead'), agent('n')], [], null, NOW);
    s.step(0.03, NOW + 20_000, false);
    expect(s.actors.get('lead')!.goal!.id).not.toMatch(/^team/);
    expect(new Set(goals(s)).size).toBe(2);
  });
  it('nobody moves because of somebody else: helpers, sleepers, people who wait', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const kid = (i: number): AgentSnapshot => agent(`h${i}`, { kind: 'subagent', parentId: 'lead' });
    const rest = { status: 'resting', activity: 'none' } as Partial<AgentSnapshot>;
    const of = (...ids: string[]): (string | undefined)[] => ids.map((i) => s.actors.get(i)?.goal?.id);
    s.set([agent('lead'), kid(1), kid(2), kid(3), agent('r1', rest), agent('r2', rest), agent('r3', rest), agent('w1', waiting), agent('w2', waiting)], [], me, NOW);
    const before = of('h2', 'h3', 'r2', 'r3', 'w2');
    s.set([agent('lead'), kid(2), kid(3), agent('r1'), agent('r2', rest), agent('r3', rest), agent('w1'), agent('w2', waiting)], [], me, NOW);
    expect(of('h2', 'h3', 'r2', 'r3', 'w2')).toEqual(before);
    expect(new Set(goals(s)).size).toBe(goals(s).length);
  });
  it('a session starts and ends without its person leaving or arriving', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const resident = { id: residentId('st'), snap: agent(residentId('st'), { status: 'idle', activity: 'none' }) };
    s.set([], [resident], null, NOW);
    s.set([], [resident], null, NOW + 10_000);
    const was = s.actors.get(resident.id)!;
    const at = [was.x, was.z];
    s.set([agent('a', { staffId: 'st' })], [], null, NOW + 11_000);
    expect([...s.actors.keys()]).toEqual(['a']);
    expect([s.actors.get('a')!.x, s.actors.get('a')!.z]).toEqual(at);
    s.set([], [resident], null, NOW + 12_000);
    expect([...s.actors.keys()]).toEqual([resident.id]);
    expect(s.actors.get(resident.id)!.leaving).toBe(false);
  });
  it('who was there before the park opened is in place at once, also when the staff list comes first', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const resident = { id: residentId('st'), snap: agent(residentId('st'), { status: 'idle', activity: 'none' }) };
    s.set([], [resident], null, NOW, false);
    s.set([agent('a', { staffId: 'st' }), agent('b', waiting)], [], null, NOW);
    s.set([agent('a', { staffId: 'st' }), agent('b', waiting)], [], me, NOW);
    expect([...s.actors.keys()].sort()).toEqual(['a', 'b', ME_ID].sort());
    expect(s.actors.get('a')!.spot).not.toBeNull();
    expect(s.actors.get(ME_ID)!.spot).not.toBeNull();
  });
  it('rest costs no frames, and a request open for long only a few', () => {
    const s = new ParkSim(PARK_MAP, 1);
    s.set([agent('a', { status: 'resting', activity: 'none' })], [], me, NOW);
    expect(s.life(NOW)).toBe('none');
    s.set([agent('a', waiting)], [], me, NOW);
    expect(s.life(NOW)).toBe('work');
    expect(s.life(NOW + 180_000)).toBe('slow');
  });
  it('the widget shows the most urgent people and counts the others', () => {
    const s = new ParkSim(WIDGET_MAP, 1);
    s.set([...Array.from({ length: 7 }, (_, i) => agent(`a${i}`)), agent('w', waiting)], [], null, NOW);
    expect(s.actors.size).toBe(5);
    expect(s.actors.has('w')).toBe(true);
    expect(s.folded.length).toBe(3);
    // somebody folded becomes urgent and takes a place
    const out = s.folded[0]!.agent.id;
    s.set([...Array.from({ length: 7 }, (_, i) => agent(`a${i}`, `a${i}` === out ? waiting : {})), agent('w', waiting)], [], null, NOW);
    expect(s.actors.has(out)).toBe(true);
    expect(new Set(goals(s)).size).toBe(5);
  });
});

describe('park poses', () => {
  it('never shows work without evidence', () => {
    const snap = agent('a');
    expect(poseFor({ kind: 'agent', snap, level: 'unconfirmed' }, 'table')).toBe('still');
    expect(poseFor({ kind: 'agent', snap, level: 'waiting' }, 'stand')).toBe('raise');
    expect(poseFor({ kind: 'agent', snap, level: 'maybeWaiting' }, 'stand')).toBe('mayAsk');
  });
  it('gives finite bones for every pose and seat', () => {
    const b = new Float32Array(16 * MAX_BONES);
    for (const n of ['stand', 'walk', 'type', 'think', 'read', 'raise', 'raiseOn', 'mayAsk', 'nod', 'exhale', 'error', 'hold', 'still', 'rest', 'nap', 'mug'] as PoseName[])
      for (const seat of ['stand', 'bench', 'table', 'ground'] as const) {
        setBones(b, poseAt(newPose(), n, seat, 3.3, 1.2, 0.4));
        expect(b.every(Number.isFinite)).toBe(true);
      }
  });
});

describe('park ways', () => {
  it('reaches every place from the gate without crossing a table', () => {
    const f = new PathFinder(PARK_MAP);
    const [r] = PARK_MAP.rects;
    for (const s of [...PARK_MAP.desks, ...PARK_MAP.ask, ...PARK_MAP.leisure, ...PARK_MAP.teams.flat()]) {
      const way = [PARK_MAP.gate!.inside, ...f.find(PARK_MAP.gate!.inside, [s.x, s.z])];
      for (let i = 0; i + 2 < way.length; i++)
        for (let t = 0; t <= 1; t += 0.05) {
          const x = way[i]![0] + (way[i + 1]![0] - way[i]![0]) * t;
          const z = way[i]![1] + (way[i + 1]![1] - way[i]![1]) * t;
          expect(x > r!.x0 && x < r!.x1 && z > r!.z0 && z < r!.z1).toBe(false);
        }
    }
  });
});
