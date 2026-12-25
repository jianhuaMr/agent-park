/** Somebody is back after a week or more (V012 G5): who waves, who comes, and that nothing of it costs anybody their work. */
import { describe, expect, it } from 'vitest';
import { emptyParkMemory, type ParkMemory } from '../../../../../src/shared/parkMemory';
import { heldAt } from '../../../../../src/renderer/src/engine/park/sim/hold';
import { Pastimes } from '../../../../../src/renderer/src/engine/park/sim/pastimes';
import type { Plays } from '../../../../../src/renderer/src/engine/park/sim/plays';
import { MEET_WITHIN_MS } from '../../../../../src/renderer/src/engine/park/sim/reunion';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { agent, dist, idle, NOW, resident, waiting, World } from './people';

const DAY = 86_400_000;
const plays = (w: World): Plays => (w.sim as unknown as { plays: Plays }).plays;
/** p2 was here with p1 on most days, then with p3 and p4 */
function memory(away: number): ParkMemory {
  const m = emptyParkMemory();
  m.days = ['1970-01-01'];
  const people = { p1: 1, p2: 1, p3: 1, p4: 1, x: away };
  for (const [id, d] of Object.entries(people)) m.people[id] = { first: '1970-01-01', last: NOW - d * DAY, visits: 9, with: id === 'x' ? { p2: 3, p1: 8, p3: 6, p4: 1 } : { x: 3 } };
  return m;
}
/** four free colleagues, and nobody does anything of their own accord */
function park(m: ParkMemory | null, rest = ['p1', 'p2', 'p3', 'p4'], seed = 1): World {
  const w = new World([], true, rest, seed);
  w.sim.remember(m);
  plays(w).pastimes.only = 'treat';
  w.until(() => w.sim.actors.size > rest.length && [...w.sim.actors.values()].every((a) => a.spot !== null && !a.play), 60);
  // whoever is there when the park opens has not come in
  w.run(5);
  return w;
}
const waves = (w: World): string[] => [...w.sim.actors.values()].filter((a) => plays(w).gestures.of(a, w.sim.t)?.pose === 'waveBig').map((a) => a.id);
const p = (id: string): string => resident(id).id;
const fives = (w: World): Actor[] => [...w.sim.actors.values()].filter((a) => Pastimes.there(a)?.pose === 'highFive');
/** x comes in; everybody who waved within the next seconds */
function comes(w: World, patch = {}): Set<string> {
  w.set([agent('x', { ...idle, statusSince: w.now, staffId: 'x', ...patch })]);
  const seen = new Set<string>();
  w.run(12, () => waves(w).forEach((id) => seen.add(id)));
  return seen;
}

describe('back after a long time', () => {
  it.each([[7, 2], [30, 2], [6, 0], [1, 0]])('after %i days %i friends wave', (days, n) => {
    const w = park(memory(days));
    const seen = comes(w);
    expect(seen.size).toBe(n);
    // those who were here with them most often
    if (n) expect([...seen].sort()).toEqual([p('p1'), p('p3')].sort());
  });
  it('without a memory nobody does, and nobody who was never here is missed', () => {
    expect(comes(park(null)).size).toBe(0);
    const m = memory(30);
    delete m.people['x'];
    expect(comes(park(m)).size).toBe(0);
  });
  it('free at once: the best friend comes up, their hands meet, and they talk; once', () => {
    const w = park(memory(20));
    comes(w);
    w.until(() => fives(w).length === 2, 120);
    const [a, b] = fives(w) as [Actor, Actor];
    expect([a.id, b.id].sort()).toEqual([p('p1'), 'x'].sort());
    let near = Infinity;
    const hand = (q: Actor): { x: number; y: number; z: number } => ({ ...heldAt(q, 'right', 0, 0.03, { x: 0, y: 0, z: 0, yaw: 0 }) });
    w.run(1, () => {
      const [q, r] = [hand(a), hand(b)];
      near = Math.min(near, Math.hypot(q.x - r.x, q.y - r.y, q.z - r.z));
      expect(dist(a, b)).toBeGreaterThan(0.5);
    });
    expect(near).toBeLessThan(0.11);
    w.until(() => ['talk', 'listen', 'laugh'].includes(Pastimes.there(a)?.pose ?? ''), 10);
    const s = w.until(() => !a.play && !b.play, 200);
    expect(s).toBeGreaterThan(5);
    w.run(200, () => void expect(fives(w)).toHaveLength(0));
  });
  it('they come in to work: they work, and are met the first time they have nothing to do', () => {
    const w = park(memory(20));
    expect(comes(w, { status: 'working', activity: 'writing' }).size).toBe(2);
    const x = w.a('x');
    w.until(() => x.spot === x.goal, 40);
    w.run(120, () => {
      expect(x.play).toBeNull();
      expect(fives(w)).toHaveLength(0);
    });
    w.now_('x', { status: 'idle', activity: 'none' });
    w.until(() => fives(w).includes(x), 1500);
  });
  it('who likes to nap is awake until then', () => {
    const w = park(memory(20));
    comes(w, { status: 'working', activity: 'writing' });
    const x = w.a('x');
    w.until(() => x.spot === x.goal, 40);
    x.habit = 'nap';
    w.now_('x', { status: 'idle', activity: 'none' });
    w.until(() => fives(w).includes(x), 200);
    // and then they nap as ever
    w.until(() => !x.play && x.spot !== null && (plays(w) as unknown as { naps(a: Actor): boolean }).naps(x), 400);
  });
  it('… but only on the same day', () => {
    const w = park(memory(20));
    comes(w, { status: 'working', activity: 'writing' });
    w.now += MEET_WITHIN_MS;
    w.run(1);
    w.now_('x', { status: 'idle', activity: 'none' });
    w.run(1000, () => void expect(fives(w)).toHaveLength(0), 0.1);
  });
  it('something needs me on the way to it: they are off at once, and the friend goes home', () => {
    const w = park(memory(20));
    comes(w);
    const x = w.a('x');
    const f = w.a(p('p1'));
    w.until(() => Pastimes.of(f)?.group != null, 120);
    w.now_('x', waiting);
    w.run(0.1);
    expect(x.play).toBeNull();
    expect(x.to?.id.startsWith('ask')).toBe(true);
    w.until(() => x.spot === x.goal, 40);
    w.until(() => !f.play && f.spot === f.goal, 60);
  });
  it('in quiet they come in as ever, and nothing is made up for later', () => {
    const w = park(memory(20));
    w.calm = true;
    expect(comes(w).size).toBe(0);
    w.run(60, () => void expect(fives(w)).toHaveLength(0));
  });
});
