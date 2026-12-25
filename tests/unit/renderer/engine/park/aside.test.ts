import { describe, expect, it } from 'vitest';
import { aside, EASY, ROOM, runsInto, type Body } from '../../../../../src/renderer/src/engine/park/sim/aside';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';
import { BUSHES, EXIT, PARK_MAP, STONES, type Pt } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, delivered, dist, failed, idle, waiting, World } from './people';

const open = (): boolean => true;
const stands = (x: number, z: number): Body => ({ x, z, way: [], v: 0, room: ROOM });
const walks = (x: number, z: number, to: Pt, v = 1.35): Body => ({ x, z, way: [to], v, room: ROOM });

describe('who walks looks ahead', () => {
  it('nobody in the way, or somebody who goes the same way in front as fast: it stays as it is', () => {
    expect(aside(0, 0, [[0, 5]], 1.35, [], open)).toBeNull();
    expect(aside(0, 0, [[0, 5]], 1.35, [stands(1, 2)], open)).toBeNull();
    expect(aside(0, 0, [[0, 5]], 1.35, [walks(0, 0.8, [0, 9])], open)).toBeNull();
  });
  it('around somebody who stands there or comes along, and on to the same place', () => {
    for (const o of [stands(0, 2), walks(0, 4, [0, -4]), walks(-2, 2, [3, 2])]) {
      const way = aside(0, 0, [[0, 5]], 1.35, [o], open) as Pt[];
      expect(Array.isArray(way)).toBe(true);
      expect(way[way.length - 1]).toEqual([0, 5]);
      expect(runsInto(0, 0, way, 1.35, [o])).toBeNull();
    }
  });
  it('no room beside: they let somebody pass who walks, and do not wait for somebody who stands', () => {
    const shut = (): boolean => false;
    expect(aside(0, 0, [[0, 5]], 1.35, [walks(-1.5, 1.5, [4, 1.5])], shut)).toBe(EASY);
    expect(aside(0, 0, [[0, 5]], 1.35, [stands(0, 2)], shut)).toBeNull();
  });
  it('only where the ground is open', () => {
    const way = aside(0, 0, [[0, 5]], 1.35, [stands(0, 2)], (a, b) => a[0] >= -0.01 && b[0] >= -0.01) as Pt[];
    for (const [x] of way) expect(x).toBeGreaterThanOrEqual(0);
  });
  it('too close already: away from each other is no meeting', () => {
    expect(runsInto(0, 0, [[0, 5]], 1.35, [stands(0, -0.2)])).toBeNull();
  });
});

describe('nobody walks through anything', () => {
  it('bushes, stones, the boards and the posts are in the way, and the ground around the pond stays open', () => {
    const paths = new PathFinder(PARK_MAP);
    for (const [x, z] of [...BUSHES, ...STONES]) expect(paths.isOpen(x, z), `${x} ${z}`).toBe(false);
    for (const [x, z] of [...PARK_MAP.zones.filter((z) => z.id.startsWith('round')).map((z) => [z.sign.x, z.sign.z]), ...EXIT.posts.map((p) => [p.x, p.z])]) expect(paths.isOpen(x!, z!), `${x} ${z}`).toBe(false);
  });
  it('twelve busy minutes with fourteen people and two photos: as good as nobody walks through anybody', () => {
    const N = 14;
    const w = new World(Array.from({ length: N }, (_, i) => agent(`a${i}`)), true, [], 3);
    let s = 236;
    const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    let n = 0;
    let through = 0;
    let met = new Set<string>();
    w.run(720, () => {
      n++;
      if (n % 300 === 0) w.now_(`a${Math.floor(rnd() * N)}`, [{}, waiting, delivered(w.now), idle, failed][Math.floor(rnd() * 5)]!);
      if (n % 9000 === 6000) w.sim.gather(true, 0.8);
      if (n % 9000 === 6900) w.sim.gather(false);
      const all = [...w.sim.actors.values()].filter((a) => !a.outside && !a.air);
      const now = new Set<string>();
      for (const a of all) for (const b of all) {
        if (a.id >= b.id || dist(a, b) >= 0.28) continue;
        now.add(`${a.id} ${b.id}`);
        if (!met.has(`${a.id} ${b.id}`)) through++;
      }
      met = now;
    });
    expect(through).toBeLessThan(8);
  });
});
