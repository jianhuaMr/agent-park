/** What free people do of their own accord: how often, where, with whom, and that a state always comes first. */
import { describe, expect, it } from 'vitest';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';
import { BLANKETS, edge, GLADE, GLADES, PARK_MAP, PATH, PATH2, POND, ROUND, SAPLING_SPOT, toLine } from '../../../../../src/renderer/src/engine/park/world/map';
import { FLOWER_SPOTS, meeting, MEETINGS, onlooker, PHOTO_SPOTS, SKY, WATER_SPOTS } from '../../../../../src/renderer/src/engine/park/world/places';
import { ALONE, BOARD_MS, LASTS_MS, Pastimes, TOGETHER, type Group, type Thing } from '../../../../../src/renderer/src/engine/park/sim/pastimes';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Plays } from '../../../../../src/renderer/src/engine/park/sim/plays';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { agent, delivered, dist, failed, idle, Leisure, waiting, World } from './people';

const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const plays = (w: World): Plays => (w.sim as unknown as { plays: Plays }).plays;
const pose = (w: World, a: Actor): string => (w.sim as unknown as { poseNow(a: Actor): [string] }).poseNow(a)[0];
const own = (w: World): Pastimes => plays(w).pastimes;
const all = (w: World): Actor[] => [...w.sim.actors.values()];
/** a park in which nothing but this is ever begun, somebody looks on closely, and everybody has arrived */
function only(what: Thing, n = 8, seed = 1): World {
  const w = new World([], true, names(n), seed);
  w.sim.settle();
  own(w).only = what;
  return w;
}
/** … until somebody (or all of a group) is there */
function begun(w: World, what: Thing, max = 200): Actor[] {
  const at = (): Actor[] => all(w).filter((a) => Pastimes.there(a)?.what === what && (!Pastimes.of(a)!.group || Pastimes.of(a)!.group!.begun > 0));
  w.until(() => at().length > 0, max);
  return at();
}
const group = (w: World): Group => own(w).groups.find((g) => !Number.isNaN(g.begun))!;

describe('the places', () => {
  const paths = new PathFinder(PARK_MAP);
  const seats = [...PARK_MAP.leisure, ...PARK_MAP.zones.flatMap((z) => z.seats)];
  const spots = [SAPLING_SPOT, ...SKY, ...FLOWER_SPOTS, ...WATER_SPOTS, ...PHOTO_SPOTS, ...ROUND.map((_, k) => onlooker(k)), ...MEETINGS.flatMap((_, i) => meeting(i))];
  it('lie on open ground, on the island, off the main paths and the patches of the projects, clear of every seat', () => {
    for (const s of spots) {
      expect(paths.isOpen(s.x, s.z), s.id).toBe(true);
      expect(edge(PARK_MAP, s.x, s.z), s.id).toBeLessThan(0.96);
      expect(toLine(PATH, s.x, s.z), s.id).toBeGreaterThan(0.6);
      expect(toLine(PATH2, s.x, s.z), s.id).toBeGreaterThan(0.6);
      for (const g of GLADES) expect(Math.hypot(g[0] - s.x, g[1] - s.z), s.id).toBeGreaterThan(GLADE);
      for (const q of seats) expect(dist(q, s), `${s.id} ${q.id}`).toBeGreaterThan(0.45);
    }
    expect(new Set(spots.map((s) => s.id)).size).toBe(spots.length);
  });
  it('lying down there is room for the head and the feet, off the blankets', () => {
    for (const s of SKY) for (const d of [-0.9, -0.45, 0.6]) {
      const [x, z] = [s.x + Math.sin(s.yaw) * d, s.z + Math.cos(s.yaw) * d];
      expect(paths.isOpen(x, z), `${s.id} ${d}`).toBe(true);
      for (const b of BLANKETS) expect(Math.hypot(b.x - x, b.z - z)).toBeGreaterThan(b.r * 0.9);
    }
  });
  it('two who stand and talk are an arm apart and face each other, open to whoever looks', () => {
    MEETINGS.forEach((_, i) => {
      const [a, b] = meeting(i);
      expect(dist(a, b)).toBeCloseTo(0.92, 2);
      const to = Math.atan2(b.x - a.x, b.z - a.z);
      expect(Math.cos(a.yaw - to)).toBeGreaterThan(0.85);
      expect(Math.cos(b.yaw - to - Math.PI)).toBeGreaterThan(0.85);
    });
  });
  it('at the water they look over it', () => {
    for (const s of WATER_SPOTS) expect(Math.cos(s.yaw - Math.atan2(POND.x - s.x, POND.z - s.z))).toBeGreaterThan(0.99);
  });
});

describe('ten minutes and more in the park', () => {
  const kinds = new Map<string, number>();
  const went = { steps: 0, moving: 0 };
  it.each([[6, 1], [10, 2], [15, 3]])('%i free people: two at most are on their way, nothing takes too short or too long, and nobody stands in somebody else', (n, seed) => {
    const w = new World([], true, names(n), seed);
    w.sim.settle();
    const l = new Leisure();
    const since = new Map<Actor, { d: object; at: number }>();
    let [steps, moving, k] = [0, 0, 0];
    w.run(1200, () => {
      if (k++ % 20 === 0) w.sim.attend(w.now);
      l.step(w);
      steps++;
      if (w.sim.moving) moving++;
      const under = all(w).filter((a) => a.play?.kind === 'stroll' || (a.play?.kind === 'pastime' && a.v > 0));
      expect(under.length).toBeLessThanOrEqual(2);
      for (const a of all(w)) {
        const d = Pastimes.there(a);
        const was = since.get(a);
        if (was && was.d !== d) {
          since.delete(a);
          // over: it took as long as it should (a friend who had to go may end it sooner, but here nobody has to)
          const took = w.now - was.at;
          expect(took, `${(was.d as { what: string }).what} ${took}`).toBeGreaterThanOrEqual(40_000);
          expect(took, `${(was.d as { what: string }).what} ${took}`).toBeLessThanOrEqual(LASTS_MS[1] + 60_000);
        }
        if (d && !since.has(a)) since.set(a, { d, at: w.now });
        // two who are under way for their own pleasure do not walk through each other
        if (a.v > 0.2) for (const b of under) if (b !== a && b.v > 0.2) expect(dist(a, b), `${a.play?.doing?.what} ${b.play?.doing?.what}`).toBeGreaterThan(0.4);
        if (d && a.spot && k % 10 === 0) for (const b of all(w)) if (b !== a && b.spot) expect(dist(a, b), `${a.spot.id} ${b.spot.id}`).toBeGreaterThan(0.45);
      }
    }, 1 / 20);
    for (const b of l.begun) kinds.set(b.what, (kinds.get(b.what) ?? 0) + 1);
    const mean = l.gaps.reduce((s, g) => s + g, 0) / l.gaps.length;
    expect(mean).toBeGreaterThanOrEqual(18_000);
    expect(mean).toBeLessThanOrEqual(34_000);
    went.steps += steps;
    went.moving += moving;
  }, 120_000);
  it('with the pointer over the picture there is a good deal of coming and going, and still time in which there is none', () => {
    // over all of them: from one afternoon to the next it differs by a tenth and more
    expect(went.steps).toBeGreaterThan(70_000);
    expect(went.moving / went.steps).toBeLessThan(0.62);
  });
  it('there is a bit of everything, and no one thing outdoes the rest', () => {
    const n = [...kinds.values()].reduce((s, k) => s + k, 0);
    expect(n).toBeGreaterThan(70);
    // (there are no photos on the line and no young tree in this park)
    for (const what of [...ALONE.filter((q) => q !== 'photos' && q !== 'sapling'), ...TOGETHER]) expect(kinds.get(what) ?? 0, what).toBeGreaterThan(0);
    for (const [what, k] of kinds) expect(k / n, what).toBeLessThan(0.2);
  });
});

describe('only a few are here', () => {
  it('somebody watches closely: one alone has something new every minute, two or three nearly as often as many do', () => {
    // nothing takes less than 45 s, so that one alone cannot do it more often than about every 50 s
    for (const [n, most] of [[1, 60_000], [2, 55_000], [3, 42_000]] as const) {
      const gaps: number[] = [];
      for (const seed of [1, 2, 3]) {
        const w = new World([], true, names(n), seed);
        w.sim.settle();
        const l = new Leisure();
        let k = 0;
        w.run(1200, () => {
          if (k++ % 20 === 0) w.sim.attend(w.now);
          l.step(w);
        }, 1 / 15);
        gaps.push(...l.gaps);
      }
      const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      expect(mean, `${n}`).toBeGreaterThanOrEqual(20_000);
      expect(mean, `${n}`).toBeLessThanOrEqual(most);
    }
  });
});

describe('the second screen', () => {
  it.each([1, 3, 10])('%i free people: a stroll every one to two minutes and nothing else, and most of the time no picture at all', (n) => {
    const w = new World([], true, names(n));
    w.sim.leisure(false);
    w.sim.settle();
    const l = new Leisure();
    let [all_, none] = [0, 0];
    w.run(1200, () => {
      l.step(w);
      all_++;
      if (!w.sim.moving && w.sim.life(w.now) === 'none') none++;
    }, 1 / 15);
    expect(new Set(l.begun.map((b) => b.what))).toEqual(new Set(['stroll']));
    expect(none / all_).toBeGreaterThanOrEqual(0.7);
  });
  it('two minutes of quiet from the end of a stroll to the next, whatever the pointer does; who rests stays where they are', () => {
    const w = new World([], true, names(10));
    w.sim.leisure(false);
    w.set([agent('r', { ...idle, status: 'resting', staffId: 'r' })]);
    w.sim.settle();
    let [end, least, n, on] = [-Infinity, Infinity, 0, false];
    w.run(1800, () => {
      w.sim.attend(w.now);
      const walks = all(w).some((a) => a.play?.kind === 'stroll');
      if (walks && !on && end > 0) n++, (least = Math.min(least, w.now - end));
      if (!walks && on) end = w.now;
      on = walks;
      expect(w.a('r').play).toBeNull();
    }, 1 / 15);
    expect(n).toBeGreaterThan(4);
    expect(least).toBeGreaterThanOrEqual(120_000);
  });
});

describe('I walk by', () => {
  it('who is free waves with the face to me; not who sleeps, plays with others, lies down or has their hands full', () => {
    let waves = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = new World([], true, names(11).map((id) => `${id}${seed}`), seed);
      w.run(6);
      const passed = new Map<Actor, boolean>();
      const waved = new Set<Actor>();
      for (const a of all(w).filter((q) => q.kind === 'resident')) {
        w.sim.walkMe(a.x + 0.4, a.z + 0.4);
        const was = new Map(all(w).map((b) => [b, b.waved]));
        let k = 0;
        w.run(40, () => {
          for (const b of all(w)) {
            if (b === w.me) continue;
            const d = Pastimes.of(b);
            const busy = pose(w, b) === 'nap' || (d !== null && (d.group !== null || d.pose === 'sky' || d.pose === 'crouch' || d.pose === 'toss'));
            if (w.me.v > 0 && dist(b, w.me) < 1.25) passed.set(b, (passed.get(b) ?? false) || busy);
            if (b.waved !== was.get(b)) waved.add(b);
            const left = b.waveTill - w.sim.t;
            if (left < 0.7 || left > 0.8) continue;
            waves++;
            expect(Math.abs(turn(b.yaw + b.pose[P.torsoY]! + b.pose[P.headY]!, Math.atan2(w.me.x - b.x, w.me.z - b.z))), `${seed} ${b.id}`).toBeLessThan((25 * Math.PI) / 180);
          }
          return ++k > 5 && w.me.way.length === 0 && w.me.v === 0;
        }, 1 / 60);
        w.run(1.2);
      }
      for (const [b, busy] of passed) if (!busy) expect(waved.has(b), `${seed} ${b.id}`).toBe(true);
    }
    expect(waves).toBeGreaterThan(20);
  });
});

describe('a state comes first', () => {
  const free = (n: number): World => {
    const w = new World(names(n).map((id) => agent(id, { ...idle, staffId: id })), true);
    w.sim.settle();
    return w;
  };
  it.each([...ALONE.filter((q) => q !== 'photos' && q !== 'sapling'), ...TOGETHER])('%s is dropped at once when work begins, and within 25 s they are at it', (what) => {
    const w = free(7);
    own(w).only = what;
    let a!: Actor;
    if (what === 'stroll') {
      w.until(() => all(w).some((q) => q.play?.kind === 'stroll'), 120);
      a = all(w).find((q) => q.play?.kind === 'stroll')!;
      w.run(3);
    } else a = begun(w, what)[0]!;
    w.now_(a.id, {});
    expect(a.play).toBeNull();
    expect(w.until(() => a.spot !== null && a.spot === a.home, 40)).toBeLessThan(25);
    w.run(1);
    expect(a.pose[P.mug]).toBeLessThan(0.05);
  });
  it('everybody at once is called to work, wherever they are: all of them sit there within 40 s', () => {
    const w = free(10);
    w.run(150, () => w.sim.attend(w.now));
    expect(all(w).filter((a) => a.play?.kind === 'pastime').length).toBeGreaterThan(4);
    w.set(names(10).map((id) => agent(id, { statusSince: w.now, staffId: id })));
    expect(all(w).some((a) => a.play)).toBe(false);
    w.run(0.1);
    expect(own(w).groups).toHaveLength(0);
    expect(w.until(() => all(w).every((a) => a.kind === 'me' || a.spot === a.home), 60)).toBeLessThan(40);
  });
  it('a question or an error is no reason to finish the coffee either', () => {
    for (const patch of [waiting, failed]) {
      const w = free(6);
      own(w).only = 'coffee';
      const a = begun(w, 'coffee')[0]!;
      w.now_(a.id, patch);
      expect(a.play).toBeNull();
      w.until(() => a.spot !== null && a.spot === a.goal, 40);
    }
  });
  it('one of two has to go: the other one looks after them for a moment and goes home', () => {
    for (const what of TOGETHER) {
      const w = free(2);
      own(w).only = what;
      const [a, b] = begun(w, what) as [Actor, Actor];
      expect(b, what).toBeDefined();
      w.now_(a.id, {});
      w.run(0.2);
      // (who still has something to eat finishes it first)
      expect(own(w).groups).toHaveLength(what === 'picnic' ? 1 : 0);
      own(w).only = 'music';
      expect(Pastimes.of(b)?.look, what).toBe(a);
      // the table is theirs no longer
      expect(w.until(() => b.play?.kind !== 'pastime' || Pastimes.of(b)!.what !== what, 60)).toBeLessThan(what === 'picnic' ? 45 : 25);
      expect(b.spot).toBe(b.goal);
    }
  });
  it('who still reads somewhere else when it begins is not there yet: they set out, and it goes on', () => {
    let seen = 0;
    for (const what of ['picnic', 'chess'] as const) for (let n = 4; n < 9; n++) {
      const w = free(n);
      own(w).only = 'book';
      let a: Actor | undefined;
      w.run(120, () => (a = all(w).find((q) => Pastimes.there(q)?.what === 'book')) !== undefined);
      if (!a) continue;
      own(w).only = what;
      // the way is not clear when they have the idea
      const { sim } = w;
      sim.meets = () => true;
      const g = (own(w) as unknown as { invite(a: Actor, what: Thing): boolean }).invite(a, what) && own(w).groups.at(-1)!;
      sim.meets = Object.getPrototypeOf(sim).meets as typeof sim.meets;
      if (!g || !g.waits.includes(a)) continue;
      seen++;
      expect(() => w.run(40)).not.toThrow();
    }
    expect(seen).toBeGreaterThan(2);
  });
  /** a group of which nobody is there yet: all of them are under way */
  function onTheWay(what: Thing): { w: World; g: Group } {
    for (let seed = 1; seed < 12; seed++) {
      const w = new World(names(4).map((id) => agent(id, { ...idle, staffId: id })), true, [], seed);
      w.sim.settle();
      own(w).only = what;
      let g: Group | undefined;
      try {
        w.until(() => (g = own(w).groups.find((q) => q.waits.length === 0 && q.who.every((a) => !a.spot))) !== undefined, 120);
      } catch {
        continue;
      }
      // nothing new of it afterwards
      own(w).only = 'sapling';
      return { w, g: g! };
    }
    throw new Error(`${what}: never all of them under way`);
  }
  it.each(TOGETHER)('%s: one has to go while all of them are still under way: the others turn round, nobody sits there alone', (what) => {
    const { w, g } = onTheWay(what);
    const [a, ...rest] = [...g.who] as [Actor, ...Actor[]];
    const left = rest.slice(0, 1);
    for (const o of [a, ...rest.slice(1)]) w.now_(o.id, {});
    w.run(40, () => {
      for (const b of left) expect(Pastimes.there(b)?.what, what).toBeUndefined();
    });
    for (const b of left) {
      expect(b.play).toBeNull();
      expect(b.spot).toBe(b.goal);
    }
    expect(w.props('cup')).toHaveLength(0);
  });
  it('… also when nobody watches just then: no longer there than it takes to get up', () => {
    const { w, g } = onTheWay('coffee');
    const [a, b] = g.who as [Actor, Actor];
    w.until(() => b.way.length === 1 && Math.hypot(b.way[0]![0] - b.x, b.way[0]![1] - b.z) < 0.5, 40);
    w.sim.live(false);
    w.now_(a.id, {});
    w.run(5);
    w.sim.live(true);
    expect(w.until(() => b.play === null, 60)).toBeLessThan(30);
    expect(b.spot).toBe(b.goal);
  });
  it('… and a project that comes to that table has it to itself', () => {
    const { w, g } = onTheWay('coffee');
    const [a, b] = g.who as [Actor, Actor];
    w.now_(a.id, {});
    w.run(15);
    const team = (key: string, id: string) => agent(id, { statusSince: w.now, project: { key, cwd: `/${key}`, name: key } });
    w.set([...names(4).filter((id) => id !== a.id).map((id) => agent(id, { ...idle, staffId: id })), agent(a.id, { staffId: a.id, statusSince: w.now }), team('q', 'x'), team('r', 'u')]);
    w.run(40);
    const at = [a.id, 'x', 'u'].map((id) => w.a(id).spot?.id ?? '');
    expect(at.some((s) => s.startsWith('round'))).toBe(true);
    expect(b.spot?.id.startsWith('round')).toBe(false);
  });
  it('somebody whose place is at that table comes to work: they get up', () => {
    const w = new World(names(5).map((id) => agent(id, { ...idle, staffId: id })), true);
    w.sim.settle();
    own(w).only = 'chess';
    const [a] = begun(w, 'chess') as [Actor];
    const table = a.spot!.id.slice(0, 6);
    // a project of its own gets the free table
    w.set([...names(5).map((id) => agent(id, { ...idle, staffId: id })), ...['x', 'y', 'z'].map((id) => agent(id, { project: { key: 'q', cwd: '/q', name: 'q' } }))]);
    w.run(40);
    const at = ['x', 'y', 'z'].map((id) => w.a(id).spot!.id);
    for (const p of all(w)) if (Pastimes.there(p)?.what === 'chess') expect(at.some((s) => s.startsWith(p.spot!.id.slice(0, 6)))).toBe(false);
    expect(table).toMatch(/^round/);
  });
});

describe('nothing of it', () => {
  it('with less motion, or while nobody watches', () => {
    for (const quiet of [(w: World) => (w.calm = true), (w: World) => w.sim.live(false)]) {
      const w = new World([], true, names(9));
      w.sim.settle();
      quiet(w);
      w.run(300, () => expect(all(w).some((a) => a.play)).toBe(false), 0.1);
      expect(w.sim.moving).toBe(false);
      expect(w.sim.life(w.now)).toBe('none');
    }
  });
  it('less motion from now on: everybody goes home and the park stands still', () => {
    const w = new World([], true, names(9));
    w.run(120, () => w.sim.attend(w.now));
    expect(all(w).some((a) => a.play)).toBe(true);
    w.calm = true;
    w.run(0.1);
    expect(all(w).some((a) => a.play)).toBe(false);
    w.run(30);
    for (const a of all(w)) expect(a.spot).toBe(a.goal);
    expect(w.sim.life(w.now)).toBe('none');
    expect(w.props('cup')).toHaveLength(0);
  });
  it('the window goes behind another one: they stay as they are, and no picture is needed', () => {
    const w = new World([], true, names(9));
    w.run(120, () => w.sim.attend(w.now));
    w.sim.live(false);
    w.run(4);
    expect(w.sim.moving).toBe(false);
    expect(w.sim.life(w.now)).toBe('none');
    const at = all(w).map((a) => [a.x, a.z]);
    w.run(200, undefined, 0.1);
    expect(all(w).map((a) => [a.x, a.z])).toEqual(at);
    w.sim.live(true);
    w.run(60);
    for (const a of all(w)) expect(Number.isFinite(a.x)).toBe(true);
  });
});

describe('how much it costs', () => {
  it('sitting, standing and talking is worth as many pictures as work, not more', () => {
    for (const what of ['music', 'book', 'mug', 'flowers', 'chat', 'coffee', 'chess'] as const) {
      const w = only(what, 7, 3);
      const [a] = begun(w, what, 300) as [Actor];
      let [n, still] = [0, 0];
      w.run(35, () => {
        if (Pastimes.there(a)?.what !== what) return;
        // (the others may walk)
        if (all(w).some((q) => q.v > 0 || !q.spot)) return;
        n++;
        if (!w.sim.moving) still++;
        expect(w.sim.life(w.now)).toBe('work');
      });
      if (n > 90) expect(still / n, what).toBeGreaterThan(what === 'coffee' ? 0.6 : 0.75);
    }
  });
});

describe('together', () => {
  it('chess: a board stands on the table, one thinks and moves, then the other', () => {
    const w = only('chess', 4);
    begun(w, 'chess');
    const g = group(w);
    expect(w.props('board').length).toBeGreaterThan(0);
    const moved: string[] = [];
    let was: string | null = null;
    w.run(60, () => {
      const now = g.who.find((a) => Pastimes.of(a)?.pose === 'chessMove')?.id ?? null;
      if (now && now !== was) moved.push(now);
      was = now;
    });
    expect(moved.length).toBeGreaterThan(2);
    for (let i = 1; i < moved.length; i++) expect(moved[i]).not.toBe(moved[i - 1]);
  });
  it('the board stays for three minutes after them, and somebody plays on; then it goes', () => {
    const w = only('chess', 2);
    begun(w, 'chess');
    const g = group(w);
    w.until(() => !own(w).groups.includes(g), 200);
    own(w).only = 'music';
    const s = w.until(() => w.props('board').length === 0, 300);
    expect(s).toBeGreaterThan(BOARD_MS / 1000 - 1);
    expect(s).toBeLessThan(BOARD_MS / 1000 + 2);
    // … and with people who would like to, it is that same table again
    const v = only('chess', 2);
    begun(v, 'chess');
    const first = group(v);
    v.until(() => !own(v).groups.includes(first), 200);
    v.until(() => own(v).groups.length > 0, 170);
    expect(own(v).groups[0]!.k).toBe(first.k);
    expect(v.props('board')).toHaveLength(1);
  });
  it('now and then a third one looks on', () => {
    let seen = 0;
    for (const seed of [1, 2, 3]) {
      const w = only('chess', 5, seed);
      w.run(500, () => {
        const g = own(w).groups.find((q) => q.watcher?.spot);
        if (!g) return;
        seen++;
        expect(g.watcher!.spot!.id).toBe(`onlooker${g.k}`);
        return true;
      }, 1 / 15);
    }
    expect(seen).toBeGreaterThan(0);
  });
  it('coffee: each has one cup, in the hand or on the table, never both and never none', () => {
    const w = only('coffee', 5);
    begun(w, 'coffee');
    const g = group(w);
    let onTable = 0;
    w.run(40, () => {
      if (!own(w).groups.includes(g)) return;
      const cups = w.props('cup');
      const inHand = g.who.filter((a) => a.pose[P.mug]! > 0.5).length;
      onTable += cups.length;
      expect(cups.length + inHand).toBe(g.who.length);
    });
    expect(onTable).toBeGreaterThan(0);
  });
  it('picnic: something for each out of the basket, not the same for two, and it goes from the blanket to the hand', () => {
    const w = only('picnic', 6);
    begun(w, 'picnic');
    const g = group(w);
    w.until(() => w.foods().length === g.who.length, 5);
    const kinds = w.foods().map((f) => f.kind);
    expect(new Set(kinds).size).toBe(g.who.length);
    w.until(() => w.foods().length === 0, 5);
    expect(g.who.every((a) => Pastimes.of(a)!.pose === 'eat')).toBe(true);
    // my touch on the basket: once more something for all of them
    w.until(() => g.who.every((a) => Pastimes.of(a)!.pose !== 'eat') && w.props('lid').every((p) => p.pitch === 0), 40);
    w.run(2);
    expect(w.sim.touch('basket', g.k, 0, 0)).toBe(true);
    w.run(1.2);
    expect(w.foods().length).toBe(g.who.length);
  });
  it('talk: one speaks and the others listen, taking turns', () => {
    const w = only('chat', 6);
    begun(w, 'chat');
    const g = group(w);
    const spoke = new Set<string>();
    w.run(30, () => {
      if (!own(w).groups.includes(g)) return;
      const s = g.who.filter((a) => Pastimes.of(a)!.pose === 'talk');
      expect(s.length).toBeLessThanOrEqual(1);
      if (s[0]) spoke.add(s[0].id);
    });
    expect(spoke.size).toBe(2);
  });
  it('talk: I come up to them, they look at me and make room, and that not again within a minute', () => {
    const w = only('chat', 6);
    let g!: Group;
    w.until(() => (g = own(w).groups.find((q) => q.k >= 0 && !Number.isNaN(q.begun))!) !== undefined, 400);
    own(w).only = 'music';
    const [a, b] = g.who as [Actor, Actor];
    w.run(2);
    const apart = dist(a, b);
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    expect(w.sim.walkMe(mid.x + 0.7, mid.z + 0.7)).toBe(true);
    w.until(() => g.near, 40);
    expect(Pastimes.of(a)!.look).toBe(w.me);
    expect(Pastimes.of(b)!.look).toBe(w.me);
    w.run(1.5);
    expect(dist(a, b)).toBeGreaterThan(apart + 0.35);
    const met = g.met;
    w.sim.walkMe(mid.x + 4, mid.z - 1);
    w.run(4);
    w.sim.walkMe(mid.x + 0.7, mid.z + 0.7);
    w.run(8);
    if (own(w).groups.includes(g)) expect(g.met).toBe(met);
  });
});

describe('talk, and I am beside them when it is over', () => {
  it('they come back from where they stepped aside at a walk, not at once', () => {
    let seen = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = only('chat', 6, seed);
      let g!: Group;
      w.until(() => (g = own(w).groups.find((q) => q.k >= 0 && !Number.isNaN(q.begun))!) !== undefined, 600);
      own(w).only = 'sapling';
      const who = [...g.who];
      w.run(2);
      w.sim.walkMe((who[0]!.x + who[1]!.x) / 2 + 0.7, (who[0]!.z + who[1]!.z) / 2 + 0.7);
      w.until(() => g.near, 40);
      w.run(1.5);
      const aside = who.every((a) => Pastimes.of(a)!.aside === 1);
      // it is over while I stand there
      g.till = w.now;
      const was = new Map(who.map((a) => [a, [a.x, a.z] as const]));
      w.run(6, () => {
        for (const a of who) {
          const [x, z] = was.get(a)!;
          if (a.spot) expect(Math.hypot(a.x - x, a.z - z), `${seed}`).toBeLessThan(0.02);
          was.set(a, [a.x, a.z]);
        }
      });
      if (aside) seen++;
    }
    expect(seen).toBeGreaterThan(1);
  });
});

describe('alone', () => {
  it('a stone skips over the water and leaves rings; it never comes down on a duck', () => {
    const w = only('stones', 6);
    begun(w, 'stones');
    let seen = 0;
    w.run(40, () => {
      for (const s of w.props('stone')) {
        seen++;
        if (s.y < 0.05) for (const d of plays(w).ducks.list) expect(Math.hypot(d.x - s.x, d.z - s.z)).toBeGreaterThan(0.2);
      }
    });
    expect(seen).toBeGreaterThan(0);
  });
  it('crumbs: the ducks come to them, and go on when there is nothing more', () => {
    const w = only('feed', 3);
    begun(w, 'feed');
    w.until(() => w.props('crumbs').some((c) => c.y < 0.02), 20);
    const c = w.props('crumbs')[0]!;
    w.run(6);
    for (const d of plays(w).ducks.list) expect(Math.hypot(d.x - c.x, d.z - c.z)).toBeLessThan(1.2);
    own(w).only = 'music';
    w.until(() => plays(w).ducks.list.every((d) => d.mode === 'round'), 200);
  });
  it('the photos and the young tree only when there are any', () => {
    const w = only('photos', 3);
    w.run(120);
    expect(all(w).some((a) => a.play)).toBe(false);
    plays(w).photos = true;
    expect(begun(w, 'photos')[0]!.spot!.id).toMatch(/^photos/);
    own(w).only = 'sapling';
    const v = only('sapling', 3);
    v.run(60);
    expect(all(v).some((a) => a.play)).toBe(false);
    plays(v).sapling = { id: 'sapling', x: 0.35, z: 4.3, yaw: 0, seat: 'stand' };
    const [a] = begun(v, 'sapling') as [Actor];
    v.run(2);
    expect(a.spot!.id).toBe('sapling');
    expect(Pastimes.of(a)!.pose).toBe('crouch');
  });
  it('lying on the grass: down over sitting, and up the same way', () => {
    const w = only('sky', 3);
    const [a] = begun(w, 'sky') as [Actor];
    const seen: string[] = [];
    w.until(() => {
      const p = Pastimes.there(a)?.pose;
      if (p && seen.at(-1) !== p) seen.push(p);
      return !Pastimes.there(a);
    }, 200);
    expect(seen.slice(-3)).toEqual(['sitBack', 'sky', 'sitBack']);
  });
});

it('a clock that jumps back does not leave them where they are for ever', () => {
  const w = new World([], true, names(8));
  w.run(90, () => w.sim.attend(w.now));
  w.now -= 3 * 3_600_000;
  const l = new Leisure();
  w.run(400, () => {
    w.sim.attend(w.now);
    l.step(w);
  }, 1 / 15);
  expect(l.begun.length).toBeGreaterThan(4);
});

describe('who has had nothing to do for long', () => {
  it('naps between two things, but gets up again and again', () => {
    const w = new World([], true, []);
    w.set(names(6).map((id) => agent(id, { status: 'resting', activity: 'none', statusSince: 0 })));
    w.sim.settle();
    const up = new Set<string>();
    w.run(600, () => {
      for (const a of all(w)) if (Pastimes.there(a) || a.play?.kind === 'stroll') up.add(a.id);
    });
    expect(up.size).toBeGreaterThanOrEqual(5);
  });
});

describe('who has finished, and nobody has looked at it yet', () => {
  const work = (): World => {
    const w = new World([0, 1, 2, 3].map((i) => agent(`a${i}`)));
    w.sim.settle();
    w.run(5);
    return w;
  };
  it('brings the folder, goes back, and after a minute finds something else to do; the state stays what it is', () => {
    const w = work();
    w.now_('a1', delivered(w.now));
    const from = w.now;
    let [first, played] = [0, 0];
    w.run(600, () => {
      const a = w.a('a1');
      expect(a.level).toBe('delivered');
      if (!first && a.free) first = w.now - from;
      if (a.free) expect(plays(w).pile.has('a1')).toBe(true);
      if (Pastimes.there(a) || a.play?.kind === 'stroll') played++;
    });
    expect(first).toBeGreaterThanOrEqual(60_000);
    expect(first).toBeLessThan(70_000);
    expect(played).toBeGreaterThan(0);
  });
  it('new work: back to their own seat at once', () => {
    const w = work();
    const seat = w.a('a1').home!.id;
    w.now_('a1', delivered(w.now));
    w.until(() => Pastimes.there(w.a('a1')) !== null, 600);
    w.now_('a1', {});
    expect(plays(w).idle(w.a('a1'))).toBe(false);
    w.until(() => w.a('a1').spot?.id === seat, 60);
    expect(w.a('a1').play).toBeNull();
  });
  it('one more delivery meanwhile is brought over like the first', () => {
    const w = work();
    w.now_('a1', delivered(w.now));
    w.until(() => Pastimes.there(w.a('a1')) !== null, 600);
    w.now_('a1', delivered(w.now));
    expect(plays(w).idle(w.a('a1'))).toBe(false);
    w.until(() => w.a('a1').play?.kind === 'deliver', 10);
    w.until(() => plays(w).pile.has('a1'), 60);
  });
  it('on the second screen they stay where they are', () => {
    const w = work();
    w.sim.leisure(false);
    w.now_('a1', delivered(w.now));
    w.run(300, () => expect(w.a('a1').free).toBe(false));
  });
});

describe('at a seat that is their own', () => {
  it('it ends there, too: they are home already', () => {
    const w = new World([], true, names(1), 1);
    w.sim.settle();
    const a = all(w)[0]!;
    a.goal = a.spot;
    own(w).go(a, 'chess', a.spot);
    expect(Pastimes.there(a)).not.toBeNull();
    expect(own(w).leave(a)).toBe(true);
    expect(a.play).toBeNull();
  });
});
