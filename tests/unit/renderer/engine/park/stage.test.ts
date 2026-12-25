import { describe, expect, it } from 'vitest';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { dot, ELEV, turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { Orbit, outlineOf } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { edge, DROP, GATE, LIDS, PARK_MAP, PILE, POND, WIDGET_MAP, ROUND, TO_VIEWER } from '../../../../../src/renderer/src/engine/park/world/map';
import { FLAG_SCALE } from '../../../../../src/renderer/src/engine/park/sim/flags';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';
import { agent, delivered, dist, failed, idle, known, NOW, steps, waiting, World, Leisure, spread } from './people';

const paths = new PathFinder(PARK_MAP);
const paper = (w: World, id: string): boolean => w.a(id).pose[P.paper]! > 0.5;
const ask = (id: string | undefined): boolean => id?.startsWith('ask') ?? false;

describe('I walk', () => {
  it('to the point on open ground, around things, and home after a minute', () => {
    const w = new World([]);
    expect(w.sim.walkMe(3.5, 0.6)).toBe(true);
    const r = PARK_MAP.rects[0]!;
    let through = 0;
    w.until(() => {
      // only the last step off my own seat is inside the table's outline
      if (w.me.z > r.z0 + 0.35 && w.me.z < r.z1 - 0.1 && w.me.x > r.x0 && w.me.x < r.x1) through++;
      return w.me.spot !== null;
    }, 20);
    expect(through).toBe(0);
    expect(dist(w.me, { x: 3.5, z: 0.6 })).toBeLessThan(0.01);
    w.run(1);
    expect(w.sim.moving).toBe(false);
    w.run(50);
    expect(dist(w.me, { x: 3.5, z: 0.6 })).toBeLessThan(0.01);
    w.run(30);
    expect(w.me.spot).toBe(PARK_MAP.me);
  });
  it('never into the water, a table or off the island', () => {
    const w = new World([agent('a')]);
    for (const [x, z] of [[POND.x, POND.z], [2.7, -1.75], [40, 40], [-3.7, -3.9], [w.a('a').x, w.a('a').z]] as const) {
      expect(w.sim.walkMe(x, z)).toBe(true);
      const to = w.me.to!;
      expect(paths.isOpen(to.x, to.z)).toBe(true);
      w.until(() => w.me.spot !== null, 30);
      expect(dist(w.me, to)).toBeLessThan(0.01);
      expect(dist(w.me, w.a('a'))).toBeGreaterThan(0.5);
    }
  });
  it('is not possible when I am away, nor in the widget', () => {
    expect(new World([], false).sim.walkMe(0, 0)).toBe(false);
    expect(new World([agent('a')], false, [], 1, WIDGET_MAP).sim.walkMe(0, 0)).toBe(false);
  });
  it('who waits comes along when I stand still, never while I walk; back to the table with me', () => {
    const w = new World([agent('a', waiting), agent('b', waiting), agent('c')]);
    w.run(1);
    const [a0, b0] = [w.a('a').goal, w.a('b').goal];
    expect(ask(a0!.id) && ask(b0!.id)).toBe(true);
    w.sim.walkMe(-1, 3.6);
    w.until(() => {
      expect(w.a('a').goal).toBe(a0);
      return w.me.spot !== null;
    });
    // somebody who starts to wait while I walk stays where they are
    w.until(() => ask(w.a('a').spot?.id) && ask(w.a('b').spot?.id) && w.a('a').goal !== a0);
    for (const id of ['a', 'b']) {
      expect(dist(w.a(id), w.me)).toBeLessThan(1.9);
      expect(dist(w.a(id), w.me)).toBeGreaterThan(0.6);
      expect(Math.abs(turn(w.a(id).spot!.yaw, Math.atan2(w.me.x - w.a(id).x, w.me.z - w.a(id).z)))).toBeLessThan(0.05);
    }
    expect(dist(w.a('a'), w.a('b'))).toBeGreaterThan(0.6);
    w.run(100);
    expect(w.me.spot).toBe(PARK_MAP.me);
    expect(PARK_MAP.ask).toContain(w.a('a').spot);
  });
  it('a request that begins while I walk waits for me to stop', () => {
    const w = new World([agent('a')]);
    w.run(1);
    w.sim.walkMe(-3.9, 5.2);
    w.run(0.5);
    w.now_('a', waiting);
    expect(w.a('a').goal).toBe(w.a('a').home);
    w.until(() => w.me.spot !== null);
    w.run(0.2);
    expect(w.a('a').goal!.id).toMatch(/^askme/);
  });
  it('and am greeted once by who has nothing to do, on the way', () => {
    const w = new World([], true, ['r0', 'r1', 'r2', 'r3', 'r4', 'r5']);
    w.run(0.5);
    // not the ones asleep
    const awake = [...w.sim.actors.values()].find((a) => a.kind === 'resident' && a.habit !== 'nap' && a.spot!.id.startsWith('bench'))!;
    const waves: number[] = [];
    let was = false;
    const watch = (): void => {
      const on = awake.waveTill > w.sim.t;
      if (on && !was) waves.push(w.now);
      was = on;
      if (on) expect(dist(awake, w.me)).toBeLessThan(4);
    };
    const beside = { x: awake.x + Math.sin(awake.yaw) * 0.9, z: awake.z + Math.cos(awake.yaw) * 0.9 };
    for (let i = 0; i < 3; i++) {
      w.sim.walkMe(beside.x, beside.z);
      w.run(9, watch);
      w.sim.walkMe(0, 2);
      w.run(9, watch);
    }
    expect(waves.length).toBeGreaterThan(0);
    for (let i = 1; i < waves.length; i++) expect(waves[i]! - waves[i - 1]!).toBeGreaterThanOrEqual(40_000);
  });
});

describe('a person in the hand', () => {
  it('hangs where the pointer is, lands on open ground, dusts off and walks back', () => {
    const w = new World([agent('a')]);
    w.run(0.5);
    const home = w.a('a').home!;
    expect(w.sim.lift('a')).toBe(true);
    w.sim.carry(-6.3, 2);
    w.run(1);
    expect(w.a('a').y).toBeGreaterThan(0.5);
    expect(dist(w.a('a'), POND)).toBeLessThan(0.05);
    expect(w.sim.moving).toBe(true);
    // the state changes and the plan runs: nobody pulls them away
    w.set([agent('a', waiting), agent('n')]);
    w.run(2);
    expect(dist(w.a('a'), POND)).toBeLessThan(0.05);
    w.now_('a', {});
    w.sim.drop();
    // from the middle of the water they glide to the shore
    expect(w.until(() => w.a('a').y === 0 && !w.a('a').air, 3)).toBeLessThan(1.6);
    expect(paths.isOpen(w.a('a').x, w.a('a').z)).toBe(true);
    const at = { x: w.a('a').x, z: w.a('a').z };
    w.run(0.8);
    expect(dist(w.a('a'), at)).toBe(0);
    w.until(() => w.a('a').spot === home);
  });
  it('after the drop they go where their state wants them now', () => {
    const w = new World([agent('a')]);
    w.sim.lift('a');
    w.sim.carry(0, 4);
    w.run(0.5);
    w.now_('a', waiting);
    w.sim.drop();
    w.until(() => ask(w.a('a').spot?.id));
  });
  it('never me, nobody unknown, nobody of the widget; never off the island', () => {
    const w = new World([agent('a')]);
    expect(w.sim.lift(ME_ID)).toBe(false);
    expect(w.sim.lift('x')).toBe(false);
    expect(new World([agent('a')], false, [], 1, WIDGET_MAP).sim.lift('a')).toBe(false);
    w.sim.lift('a');
    w.sim.carry(500, -300);
    w.run(2);
    expect(edge(PARK_MAP, w.a('a').x, w.a('a').z)).toBeLessThan(1);
  });
  it('a session that ends in the hand: down, and out through the gate', () => {
    const w = new World([agent('a'), agent('b')]);
    w.sim.lift('a');
    w.sim.carry(1, 1);
    w.run(0.5);
    w.set([agent('b')]);
    w.sim.carry(5, 5);
    w.run(3);
    expect(w.a('a').leaving).toBe(true);
    expect(w.a('a').y).toBe(0);
    w.until(() => !w.sim.actors.has('a'));
    expect(w.sim.lift('b')).toBe(true);
  });
  it('a session that starts while its person is in the hand stays in the hand', () => {
    const w = new World([], false, ['r']);
    w.run(0.5);
    w.sim.lift(residentId('r'));
    w.sim.carry(1, 1);
    w.run(1);
    w.set([agent('a', { staffId: 'r' })]);
    w.run(1);
    expect(dist(w.a('a'), { x: 1, z: 1 })).toBeLessThan(0.05);
    w.sim.drop();
    w.run(20);
    expect(w.a('a').spot).toBe(w.a('a').home);
  });
});

describe('the paper plane', () => {
  it('flies from me to them, is caught, read, and then the work begins', () => {
    const w = new World([agent('a')]);
    w.run(1);
    expect(w.sim.play('handover', 'a')).toBe(true);
    const [first] = w.props('plane');
    expect(dist(first!, w.me)).toBeLessThan(0.5);
    let last = first!;
    let far = 0;
    const s = w.until(() => {
      const p = w.props('plane')[0];
      if (!p) return true;
      far = Math.max(far, dist(p, last));
      last = p;
      return false;
    });
    expect(s).toBeGreaterThan(1.5);
    expect(s).toBeLessThan(2.5);
    // no jumps, and it ends in the hands
    expect(far).toBeLessThan(0.6);
    expect(dist(last, w.a('a'))).toBeLessThan(0.5);
    w.run(0.6);
    expect(paper(w, 'a')).toBe(true);
    w.run(1.6);
    expect(paper(w, 'a')).toBe(false);
    expect(w.a('a').pose[P.laptop]).toBeGreaterThan(0.9);
    expect(w.a('a').play).toBeNull();
  });
  it('comes from the gate when I am away, and goes around the big tree', () => {
    const w = new World([agent('a')], false);
    w.sim.play('handover', 'a');
    expect(dist(w.props('plane')[0]!, GATE)).toBeLessThan(0.5);
    // from a place behind the tree to one before it
    const v = new World([agent('a')]);
    v.sim.walkMe(-3.2, -7.6);
    v.until(() => v.me.spot !== null);
    v.sim.lift('a');
    v.sim.carry(-3.6, 0.4);
    v.run(1);
    v.sim.drop();
    v.run(1.7);
    v.a('a').way = [];
    v.sim.play('handover', 'a');
    v.run(2.3, () => {
      for (const p of v.props('plane')) expect(Math.hypot(p.x + 3.7, p.z + 3.9)).toBeGreaterThan(2);
    });
  });
  it('the state wins: nobody unfolds anything who waits by then', () => {
    const w = new World([agent('a')]);
    w.sim.play('handover', 'a');
    w.run(0.5);
    w.now_('a', { status: 'waiting', waiting: { reason: 'unknown', certain: false } } as never);
    w.run(1.4, () => expect(w.a('a').play).toBeNull());
    expect(w.sim.play('handover', 'a')).toBe(false);
    const v = new World([agent('a')]);
    v.sim.play('handover', 'a');
    v.until(() => v.a('a').play !== null);
    v.now_('a', waiting);
    expect(v.a('a').play).toBeNull();
    expect(v.sim.play('handover', 'nobody')).toBe(false);
    expect(new World([agent('a')], false, [], 1, WIDGET_MAP).sim.play('handover', 'a')).toBe(false);
  });
  it('is caught on the way to the desk, which goes on afterwards', () => {
    const w = new World([agent('a', idle)]);
    w.run(1);
    expect(w.a('a').free).toBe(true);
    w.now_('a', {});
    expect(w.sim.play('handover', 'a')).toBe(true);
    w.until(() => w.a('a').play?.kind === 'catch');
    // nobody stands still from one moment to the next
    w.run(0.4);
    const at = { ...w.a('a') };
    w.run(0.6);
    expect(dist(at, w.a('a'))).toBe(0);
    w.until(() => w.a('a').spot === w.a('a').home);
  });
});

describe('steps of the task list', () => {
  it('one flag or stick per step, beside the seat; the new flag pops up', () => {
    const w = new World([agent('a', steps(2, 5))]);
    expect(w.props('flag').length).toBe(2);
    expect(w.props('stick').length).toBe(3);
    w.run(1);
    expect(w.sim.moving).toBe(false);
    for (const p of [...w.props('flag'), ...w.props('stick')]) expect(dist(p, w.a('a'))).toBeLessThan(1.7);
    // at a table they are small, on the lawn as large as they always were
    const full = w.props('flag')[0]!.scale;
    expect(full).toBe(w.a('a').spot!.seat === 'table' ? 0.42 : FLAG_SCALE);
    w.now_('a', steps(3, 5));
    expect(w.sim.moving).toBe(true);
    w.run(0.1);
    expect(w.props('flag').map((p) => p.scale < 0.95 * full)).toEqual([false, false, true]);
    w.run(1);
    expect(w.props('flag').every((p) => p.scale === full)).toBe(true);
  });
  it('never more than eight, in proportion, full only when all is done', () => {
    const count = (d: number, n: number): [number, number] => {
      const w = new World([agent('a', steps(d, n))]);
      return [w.props('flag').length, w.props('stick').length];
    };
    expect(count(0, 20)).toEqual([0, 8]);
    expect(count(1, 40)).toEqual([1, 7]);
    expect(count(10, 20)).toEqual([4, 4]);
    expect(count(39, 40)).toEqual([7, 1]);
    expect(count(40, 40)).toEqual([8, 0]);
    expect(count(8, 8)).toEqual([8, 0]);
  });
  it('30 rows stand on free ground, clear of seats and of each other', () => {
    const w = new World(Array.from({ length: 30 }, (_, i) => agent(`a${i}`, steps(4, 8))));
    // their places are found one in a step
    w.run(1.2);
    const all = w.props('flag').concat(w.props('stick'));
    expect(all.length).toBe(240);
    const r = PARK_MAP.rects[0]!;
    for (const p of all) {
      if (p.y) continue;
      expect(edge(PARK_MAP, p.x, p.z)).toBeLessThan(0.95);
      expect(p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1).toBe(false);
      expect(dist(p, POND)).toBeGreaterThan(1.95);
      for (const a of w.sim.actors.values()) expect(dist(p, a), `${a.id} ${a.goal?.id}`).toBeGreaterThan(0.34);
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(dist(all[i]!, all[j]!)).toBeGreaterThan(all[i]!.y || all[j]!.y ? 0.04 : 0.09);
  });
  it('on a table they stand on it, and nobody who sits there hides their own from the front', () => {
    const w = new World(spread(Array.from({ length: 17 }, (_, i) => agent(`a${i}`, steps(4, 8)))));
    w.run(1);
    const all = [...w.props('flag'), ...w.props('stick')].filter((p) => p.y);
    const people = [...w.sim.actors.values()].filter((a) => a.spot?.seat === 'table' && a.kind !== 'me');
    expect(all.length).toBe(people.length * 8);
    for (const p of all) {
      const table = ROUND.map((c) => dist(c, p)).sort((x, y) => x - y)[0]!;
      const r = PARK_MAP.rects[0]!;
      expect(table < 0.62 || (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1)).toBe(true);
    }
    // whoever has their back to the front view
    for (const a of people.filter((q) => Math.cos(q.spot!.yaw - TO_VIEWER) < -0.9)) {
      const own = [...all].sort((p, q) => dist(p, a) - dist(q, a)).slice(0, 8);
      const clear = own.filter((p) => Math.abs((p.x - p.z - a.x + a.z) * Math.SQRT1_2) > 0.17);
      expect(clear.length, a.id).toBeGreaterThanOrEqual(7);
    }
  });
  it('go with the state: none while there is nothing to do, none left over from the turn before', () => {
    const w = new World([agent('a', { ...idle, ...steps(3, 3) })]);
    expect(w.props('flag').length).toBe(0);
    const v = new World([agent('a', { ...steps(3, 3), turnStartedAt: 1 })]);
    expect(v.props('flag').length).toBe(3);
    v.now_('a', { ...steps(3, 3), turnStartedAt: 2 });
    expect(v.props('flag').length).toBe(0);
    v.now_('a', { ...steps(0, 2, 'new'), turnStartedAt: 2 });
    expect(v.props('stick').length).toBe(2);
  });
});

describe('deliveries', () => {
  const seen = (w: World): number => w.props('folder').length;
  it('from before the park opened lie on my table at once, the newest on top', () => {
    const w = new World([agent('a', delivered(NOW - 5)), agent('b', delivered(NOW - 1)), agent('c', delivered(NOW - 9))]);
    expect(seen(w)).toBe(3);
    expect(w.sim.topFolder).toBe('b');
    expect(w.touches().some((t) => t.kind === 'folders')).toBe(true);
    const ys = w.props('folder').map((p) => p.y);
    expect([...ys].sort((p, q) => p - q)).toEqual(ys);
    for (const p of w.props('folder')) expect(dist(p, PILE)).toBeLessThan(0.05);
    w.run(1);
    // the mark stays, the paper is not in their hands any more
    expect(paper(w, 'a')).toBe(false);
    // looked at: what counts changes at once, the picture softly
    w.now_('b', idle);
    expect(w.sim.topFolder).toBe('a');
    w.run(0.8);
    expect(seen(w)).toBe(2);
    w.set([agent('c', delivered(NOW - 9))]);
    expect(w.sim.topFolder).toBe('c');
    w.run(0.8);
    expect(seen(w)).toBe(1);
    w.set([agent('c')]);
    expect(w.sim.topFolder).toBeNull();
    w.run(0.8);
    expect(seen(w)).toBe(0);
    expect(w.touches().some((t) => t.kind === 'folders')).toBe(false);
  });
  it('a live one is carried over, and only then lies there', () => {
    for (const first of ['moment', 'snapshot'] as const) {
      const w = new World([agent('a')]);
      w.run(1);
      if (first === 'moment') expect(w.sim.play('delivery', 'a')).toBe(true);
      w.now_('a', delivered());
      if (first === 'snapshot') expect(w.sim.play('delivery', 'a')).toBe(true);
      expect(seen(w)).toBe(0);
      w.until(() => {
        if (w.a('a').way.length) expect(w.a('a').play?.kind).toBe('deliver');
        return w.a('a').spot?.id === 'drop';
      });
      expect(seen(w)).toBe(0);
      expect(w.a('a').pose[P.folder]).toBeGreaterThan(0.5);
      expect(dist(w.a('a'), DROP)).toBeLessThan(0.01);
      w.run(0.8);
      expect(seen(w)).toBe(1);
      expect(w.sim.topFolder).toBe('a');
      w.until(() => w.a('a').spot === w.a('a').home);
      w.run(1);
      expect(w.a('a').level).toBe('delivered');
      expect(paper(w, 'a')).toBe(false);
      expect(w.sim.moving).toBe(false);
    }
  });
  it('without its live moment it is carried over as well, also when I am away', () => {
    const w = new World([agent('a')], false);
    w.now_('a', delivered());
    expect(seen(w)).toBe(0);
    expect(w.sim.moving).toBe(true);
    w.until(() => seen(w) === 1, 30);
    expect(w.a('a').play?.kind).toBe('deliver');
    expect(dist(w.a('a'), DROP)).toBeLessThan(0.01);
    expect(w.sim.play('delivery', 'a')).toBe(false);
  });
  it('two at once go one after the other', () => {
    const w = new World([agent('a'), agent('b')]);
    w.set([agent('a', delivered(NOW + 1)), agent('b', delivered(NOW + 2))]);
    w.sim.play('delivery', 'a');
    w.sim.play('delivery', 'b');
    w.run(50, () => {
      expect([...w.sim.actors.values()].filter((a) => a.play?.kind === 'deliver').length).toBeLessThan(2);
      return seen(w) === 2;
    });
    expect(seen(w)).toBe(2);
  });
  it('the state wins: whoever is asked something new on the way turns around', () => {
    const w = new World([agent('a')]);
    w.now_('a', delivered());
    w.sim.play('delivery', 'a');
    w.run(1);
    w.now_('a', {});
    expect(w.a('a').play).toBeNull();
    expect(w.a('a').goal).toBe(w.a('a').home);
    w.run(20);
    expect(seen(w)).toBe(0);
    expect(w.a('a').spot).toBe(w.a('a').home);
  });
  it('lifted on the way, or gone: the folder does not get lost', () => {
    const w = new World([agent('a')]);
    w.now_('a', delivered());
    w.sim.play('delivery', 'a');
    w.run(1);
    w.sim.lift('a');
    expect(seen(w)).toBe(1);
  });
  it('at most six are drawn', () => {
    const w = new World(Array.from({ length: 9 }, (_, i) => agent(`a${i}`, delivered(NOW + i))));
    expect(seen(w)).toBe(6);
    expect(w.sim.topFolder).toBe('a8');
  });
});

describe('waiting for long', () => {
  it('they sit down next to me after a minute, which costs only a few frames', () => {
    const w = new World([agent('a', waiting)]);
    w.run(55);
    expect(w.a('a').pose[P.hipY]).toBeGreaterThan(0.5);
    expect(paper(w, 'a')).toBe(true);
    expect(w.sim.life(w.now)).toBe('work');
    w.run(10);
    expect(w.a('a').pose[P.hipY]).toBeLessThan(0.3);
    expect(paper(w, 'a')).toBe(true);
    expect(w.sim.moving).toBe(false);
    expect(w.sim.life(w.now)).toBe('slow');
  });
  it('a guess stays in place', () => {
    const w = new World([agent('a', { status: 'waiting', waiting: { reason: 'unknown', certain: false } } as never)]);
    w.run(80);
    expect(w.a('a').spot).toBe(w.a('a').home);
    expect(paper(w, 'a')).toBe(false);
  });
});

describe('smoke', () => {
  it('up to three puffs over the laptop; the last ones fade when the trouble is over', () => {
    const w = new World([agent('a', failed)]);
    let most = 0;
    w.run(10, () => void (most = Math.max(most, w.props('smoke').length)));
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(3);
    for (const p of w.props('smoke')) expect(dist(p, w.a('a'))).toBeLessThan(0.8);
    w.now_('a', {});
    expect(w.props('smoke').length).toBeGreaterThan(0);
    expect(w.sim.moving).toBe(true);
    w.run(3.2);
    expect(w.props('smoke').length).toBe(0);
    expect(w.sim.moving).toBe(false);
  });
  it('one slow puff after two minutes without an answer', () => {
    const w = new World([agent('a', { ...failed, statusSince: NOW - 130_000 })]);
    let most = 0;
    let some = 0;
    let n = 0;
    w.run(30, () => {
      const k = w.props('smoke').length;
      most = Math.max(most, k);
      some += Math.min(1, k);
      n++;
    });
    expect(most).toBe(1);
    expect(some / n).toBeLessThan(0.6);
    expect(w.sim.life(w.now)).toBe('slow');
  });
  it('is all the widget gets', () => {
    const w = new World([agent('a', { ...failed, ...steps(1, 3) }), agent('b', delivered())], false, [], 1, WIDGET_MAP);
    w.run(3);
    expect(new Set(w.props().map((p) => p.kind))).toEqual(new Set(['smoke']));
    expect(w.touches()).toEqual([]);
    expect(w.sim.touch('tree', 0, 0, 0)).toBe(false);
    w.sim.gather(true);
    expect(w.sim.gathered).toBe(false);
    expect(paper(w, 'b')).toBe(true);
  });
});

describe('the photo', () => {
  const crowd = (): World => new World(known([agent('a'), agent('w', waiting), agent('l'), agent('h', { kind: 'subagent', parentId: 'l' }), agent('d', delivered())]), true, ['r0', 'r1']);
  it('everybody comes, looks to the viewer, with me in the middle; then back to what the states want', () => {
    const w = crowd();
    w.run(1);
    expect(w.sim.gathered).toBe(false);
    const yaw = 1.2;
    w.sim.gather(true, yaw);
    expect(w.sim.gathered).toBe(false);
    const s = w.until(() => w.sim.gathered, 20);
    expect(s).toBeLessThan(12);
    // the helpers go on with their work
    expect(w.a('h').play).toBeNull();
    const all = [...w.sim.actors.values()].filter((a) => !a.helper);
    expect(all.length).toBe(7);
    for (const a of all) {
      expect(Math.abs(turn(a.yaw, yaw))).toBeLessThan(0.05);
      expect(Math.hypot(a.x + 3.7, a.z + 3.9)).toBeLessThan(4.5);
      for (const b of all) if (a !== b) expect(dist(a, b)).toBeGreaterThan(0.5);
    }
    const side = (a: { x: number; z: number }): number => (a.x + 3.7) * Math.cos(yaw) - (a.z + 3.9) * Math.sin(yaw);
    expect(Math.abs(side(w.me))).toBeLessThan(0.2);
    expect(w.sim.moving).toBe(false);
    // turned: new places for it, me in the middle again
    w.sim.gather(true, yaw - 0.6);
    expect(w.sim.moving).toBe(true);
    w.until(() => w.sim.gathered, 5);
    expect(Math.abs(turn(w.me.yaw, yaw - 0.6))).toBeLessThan(0.05);
    // a state that changes does not spoil the picture
    w.now_('a', waiting);
    w.run(1);
    expect(w.a('a').play?.kind).toBe('photo');
    w.sim.gather(false);
    expect(w.sim.gathered).toBe(false);
    w.run(30);
    expect(ask(w.a('a').spot?.id) && ask(w.a('w').spot?.id)).toBe(true);
    expect(w.me.spot).toBe(PARK_MAP.me);
    expect(w.a('l').spot!.id).toBe('team00');
    for (const a of w.sim.actors.values()) expect(a.spot).toBe(a.goal);
  });
  it('holds up to 16 from any side, on open ground; the others stay', () => {
    for (let i = 0; i < 8; i++) {
      const w = new World(Array.from({ length: 24 }, (_, k) => agent(`a${k}`)));
      w.sim.gather(true, (i / 8) * Math.PI * 2);
      const who = [...w.sim.actors.values()].filter((a) => a.play?.kind === 'photo');
      expect(who.length).toBe(16);
      expect(who).toContain(w.me);
      for (const a of who) {
        expect(paths.isOpen(a.to!.x, a.to!.z)).toBe(true);
        for (const b of who) if (a !== b) expect(dist(a.to!, b.to!)).toBeGreaterThan(0.5);
      }
      w.until(() => w.sim.gathered, 20);
    }
  });
  it('who leaves meanwhile does not hold it up; an empty park is a picture too', () => {
    const w = new World([agent('a'), agent('b')]);
    w.sim.gather(true);
    w.run(1);
    w.set([agent('b')]);
    w.until(() => w.sim.gathered, 20);
    const e = new World([], false);
    e.sim.gather(true);
    expect(e.sim.gathered).toBe(true);
  });
  it('nothing else is played meanwhile', () => {
    const w = new World([agent('a')]);
    w.sim.gather(true);
    expect(w.sim.play('handover', 'a')).toBe(false);
    expect(w.sim.walkMe(0, 0)).toBe(false);
    expect(w.sim.lift('a')).toBe(false);
  });
});

describe('touching things', () => {
  it('trees: a few leaves and a bird or two, which leave the island; then it is still again', () => {
    const w = new World([agent('a', idle)]);
    const trees = w.touches().filter((t) => t.kind === 'tree');
    expect(trees.length).toBe(PARK_MAP.trees.length + 1);
    for (const tr of trees) {
      expect(w.sim.touch('tree', tr.index, tr.x, tr.z)).toBe(true);
      w.run(1);
      const birds = w.props('bird').length;
      expect(birds === 1 || birds === 2).toBe(true);
      expect(w.props('leaf').length).toBeGreaterThan(3);
      let last = w.props('bird');
      w.run(3, () => void (last = w.props('bird').length ? w.props('bird') : last));
      for (const b of last) expect(edge(PARK_MAP, b.x, b.z)).toBeGreaterThan(1);
      w.run(5);
      expect(w.props('leaf').length + w.props('bird').length).toBe(0);
    }
    expect(w.sim.touch('tree', 99, 0, 0)).toBe(false);
  });
  it('the birds of the big tree are seen: whole in the window for 2.5 s in the opening view, for 2 s from the other sides', () => {
    const orbit = new Orbit(PARK_MAP.bounds, outlineOf([sceneryMesh(PARK_MAP).verts, ...crownMeshes(PARK_MAP).map((c) => c.mesh.verts)]));
    // the canvas in windows of 1424 x 861, 1100 x 700, 1920 x 1080 beside the list, and of the first without the list
    const sizes = [[1044, 773], [720, 612], [1540, 992], [1424, 773]] as const;
    /** half a bird with open wings (m) */
    const wing = 0.3;
    for (let seed = 1; seed <= 40; seed++) {
      const w = new World([], true, [], seed);
      expect(w.sim.touch('tree', 0, 0, 0)).toBe(true);
      // the second bird comes 0.28 s after the first
      for (let s = 0.05; s < 2.78; s += 0.05) {
        w.run(0.05, undefined, 0.05);
        for (const b of w.props('bird')) {
          // over the heads
          expect(b.y).toBeGreaterThan(3);
          for (const yaw of s < 2 ? [0, 90, 180, 270] : [0])
            for (const [width, height] of yaw ? sizes.slice(0, 1) : sizes) {
              orbit.resize(width, height, 1);
              orbit.pose = { yaw: (yaw * Math.PI) / 180, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 };
              const { cam, x, y, scale } = orbit.view;
              const at = `seed ${seed}, ${s.toFixed(2)} s, ${yaw} degrees, ${width} px`;
              expect(Math.abs(dot([b.x, b.y, b.z], cam.r) - x) + wing, at).toBeLessThan(width / 2 / scale);
              expect(Math.abs(dot([b.x, b.y, b.z], cam.u) - y) + wing, at).toBeLessThan(height / 2 / scale);
            }
        }
      }
    }
  });
  it('the pond: rings, and the ducks come and go back to their round', () => {
    const w = new World([]);
    const to = { x: POND.x + 0.6, z: POND.z + 0.9 };
    expect(w.sim.touch('pond', 0, to.x, to.z)).toBe(true);
    w.run(0.9);
    expect(w.props('ripple').length).toBe(3);
    w.run(3);
    const [a, b] = w.props('duck');
    expect(dist(a!, to)).toBeLessThan(0.45);
    expect(dist(b!, to)).toBeLessThan(0.45);
    expect(dist(a!, b!)).toBeGreaterThan(0.35);
    w.run(25, () => {
      for (const d of w.props('duck')) expect(Math.hypot((d.x - POND.x) / POND.rx, (d.z - POND.z) / POND.rz)).toBeLessThan(0.95);
    });
    expect(w.sim.moving).toBe(false);
  });
  it('a duck, three quick times: it follows me for a round and goes home', () => {
    const w = new World([agent('a')]);
    const d = (): { x: number; z: number } => w.props('duckWalk')[0] ?? w.props('duck')[0]!;
    for (let i = 0; i < 3; i++) {
      w.sim.touch('duck', 0, d().x, d().z);
      w.run(3);
    }
    // too slow
    expect(w.props('duckWalk').length).toBe(0);
    for (let i = 0; i < 3; i++) {
      w.sim.touch('duck', 0, d().x, d().z);
      w.run(0.4);
    }
    w.until(() => w.props('duckWalk').length === 1, 10);
    let near = 0;
    let turnd = 0;
    let was: number | null = null;
    w.until(() => {
      if (w.props('duckWalk').length && dist(d(), w.me) < 1.4) {
        near++;
        const u = Math.atan2(d().x - POND.x, d().z - POND.z);
        if (was !== null) turnd += turn(was, u);
        was = u;
      }
      return w.props('duck').length === 2 && near > 0;
    }, 80);
    expect(near).toBeGreaterThan(200);
    expect(Math.abs(turnd)).toBeGreaterThan(Math.PI * 1.6);
    w.run(40);
    expect(w.me.spot).toBe(PARK_MAP.me);
    expect(w.sim.moving).toBe(false);
  });
  it('without me it walks around the pond by itself', () => {
    const w = new World([], false);
    for (let i = 0; i < 3; i++) w.sim.touch('duck', 1, 0, 0);
    let sum = 0;
    let was: number | null = null;
    w.run(50, () => {
      const p = w.props('duckWalk')[0];
      if (!p) return;
      expect(dist(p, POND)).toBeLessThan(4.2);
      const u = Math.atan2(p.x - POND.x, p.z - POND.z);
      if (was !== null) sum += turn(was, u);
      was = u;
    });
    expect(Math.abs(sum)).toBeGreaterThan(Math.PI * 1.9);
    expect(w.props('duck').length).toBe(2);
    expect(w.sim.moving).toBe(false);
  });
  it('a basket: the lid opens, the two nearest free people come, eat and go back', () => {
    const w = new World(known([agent('busy'), agent('i', idle)]), true, ['r0', 'r1', 'r2']);
    w.run(1);
    expect(w.props('lid').every((p) => p.pitch === 0)).toBe(true);
    expect(w.sim.touch('basket', 2, 0, 0)).toBe(true);
    expect(w.sim.touch('basket', 2, 0, 0)).toBe(false);
    w.run(1.5);
    // (the first blanket, and this one: it rolled out for them)
    expect(w.props('lid').length).toBe(2);
    expect(w.props('lid')[1]!.pitch).toBeLessThan(-1.5);
    expect(w.foods().length).toBe(2);
    const guests = [...w.sim.actors.values()].filter((a) => a.play?.kind === 'picnic');
    expect(guests.length).toBe(2);
    expect(guests).not.toContain(w.a('busy'));
    expect(guests).not.toContain(w.me);
    const d = Math.max(...guests.map((g) => dist(g.goal!, LIDS[2]!)));
    for (const a of w.sim.actors.values()) if (a.free && !guests.includes(a)) expect(dist(a, LIDS[2]!)).toBeGreaterThan(d - 0.01);
    w.until(() => guests.every((g) => g.spot?.id.startsWith('team2')));
    w.run(2.2);
    expect(w.foods().length).toBe(0);
    // one of the five things a basket gives, and not the same for both
    const eats = guests.map((g) => [P.food, P.apple, P.riceBall, P.cookie, P.melon].findIndex((i) => g.pose[i]! > 0.5));
    expect(eats).not.toContain(-1);
    expect(eats[0]).not.toBe(eats[1]);
    expect(w.sim.life(w.now)).toBe('work');
    w.run(45);
    for (const g of guests) expect(g.spot).toBe(g.goal);
    expect(w.props('lid').every((p) => p.pitch === 0)).toBe(true);
    expect(w.sim.touch('basket', 2, 0, 0)).toBe(true);
  });
  it('nobody free: the sandwiches go again and the lid closes; work calls a guest away', () => {
    const w = new World([agent('a')]);
    w.sim.touch('basket', 0, 0, 0);
    w.run(2);
    expect(w.foods().length).toBe(2);
    w.run(7);
    expect(w.foods().length).toBe(0);
    expect(w.sim.moving).toBe(false);
    const v = new World([agent('a', idle)]);
    v.run(1);
    v.sim.touch('basket', 1, 0, 0);
    v.run(1);
    v.now_('a', {});
    expect(v.a('a').play).toBeNull();
    v.run(25);
    expect(v.a('a').spot).toBe(v.a('a').home);
    expect(v.props('lid').every((p) => p.pitch === 0)).toBe(true);
  });
});

describe('habits', () => {
  const idlers = (n: number): World => new World([], true, Array.from({ length: n }, (_, i) => `p${i}`));
  it('belong to the person, not to the session', () => {
    const w = new World([agent('s1', { ...idle, staffId: 'x' }), agent('s2', { ...idle, staffId: 'x2' })]);
    const h = w.a('s1').habit;
    w.set([agent('s9', { ...idle, staffId: 'x' })]);
    expect(w.a('s9').habit).toBe(h);
    expect(new Set([...idlers(40).sim.actors.values()].filter((a) => a.kind !== 'me').map((a) => a.habit)).size).toBe(5);
  });
  // (docs/tasks/V012.md, E2: a stroll is one of many things now, and who is free has something to do most of the time)
  it('strolls and the rest: two at most walk for it, and most of the time nobody does', () => {
    const w = idlers(9);
    let still = 0;
    let n = 0;
    const l = new Leisure();
    const who = new Set<string>();
    w.run(600, () => {
      l.step(w);
      expect(l.walking).toBeLessThanOrEqual(2);
      for (const a of w.sim.actors.values()) if (a.play) who.add(a.id);
      n++;
      if (!w.sim.moving) still++;
    });
    expect(l.begun.length).toBeGreaterThan(3);
    expect(who.size).toBeGreaterThan(3);
    expect(still / n).toBeGreaterThan(0.5);
  });
  it('none when it is to be calm', () => {
    const w = idlers(6);
    w.calm = true;
    w.run(200, () => expect([...w.sim.actors.values()].some((a) => a.play)).toBe(false));
  });
  it('the state wins: a stroll ends where the work begins', () => {
    const w = new World([agent('a', idle)]);
    w.until(() => w.a('a').play?.kind === 'stroll', 200);
    w.run(2);
    w.now_('a', failed);
    expect(w.a('a').play).toBeNull();
    w.until(() => w.a('a').spot === w.a('a').home);
  });
});

describe('at once, and always the same', () => {
  it('settle puts everybody where they belong whatever was going on', () => {
    const w = new World(known([agent('a'), agent('w', waiting), agent('d')]), true, ['r0', 'r1']);
    w.run(1);
    w.sim.walkMe(0, 3.5);
    w.sim.play('handover', 'a');
    w.now_('d', delivered());
    w.sim.play('delivery', 'd');
    w.sim.touch('tree', 0, 0, 0);
    w.run(0.5);
    w.sim.settle();
    expect(w.sim.moving).toBe(false);
    expect(w.me.spot?.id).toBe('mine');
    expect(dist(w.a('w'), w.me)).toBeLessThan(1.9);
    expect(w.sim.topFolder).toBe('d');
    expect(w.props('plane').length + w.props('leaf').length).toBe(0);
    w.sim.gather(true);
    w.sim.settle();
    expect(w.sim.gathered).toBe(true);
    w.sim.gather(false);
    w.sim.settle();
    for (const a of w.sim.actors.values()) expect(a.spot).toBe(a.goal);
    // a person in the hand stays there
    w.sim.lift('a');
    w.sim.carry(0, 0);
    w.run(1);
    w.sim.settle();
    expect(dist(w.a('a'), { x: 0, z: 0 })).toBeLessThan(0.05);
    w.sim.drop();
    w.sim.settle();
    expect(w.a('a').spot).toBe(w.a('a').home);
    expect(w.a('a').y).toBe(0);
  });
  it('the same seed and the same moments give the same park', () => {
    const play = (): string => {
      const w = new World([agent('a'), agent('b', idle), agent('w', waiting)], true, ['r0', 'r1', 'r2', 'r3'], 5);
      w.run(3);
      w.sim.touch('tree', 0, 0, 0);
      w.sim.touch('basket', 1, 0, 0);
      w.run(5);
      w.sim.walkMe(-4, 4);
      for (let i = 0; i < 3; i++) w.sim.touch('duck', 0, 0, 0);
      w.run(90);
      return JSON.stringify([[...w.sim.actors.values()].map((a) => [a.id, a.x, a.z, a.yaw]), w.props()]);
    };
    expect(play()).toBe(play());
  });
  it('ten minutes of everything: no holes in the numbers, nobody in the water, and peace afterwards', () => {
    const w = new World([agent('a')], true, ['r0', 'r1', 'r2', 'r3', 'r4']);
    let s = 12345;
    const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    const states = [{}, waiting, failed, idle, { status: 'resting', activity: 'none' } as const, steps(2, 6)];
    const some = (): ReturnType<typeof agent>[] =>
      Array.from({ length: 8 }, (_, i) => i).filter(() => rnd() < 0.8).map((i) => (rnd() < 0.2 ? agent(`a${i}`, delivered(NOW + Math.floor(rnd() * 5))) : agent(`a${i}`, { ...states[Math.floor(rnd() * states.length)]!, ...(rnd() < 0.3 ? { staffId: `r${i}` } : {}) })));
    for (let i = 0; i < 300; i++) {
      const id = `a${Math.floor(rnd() * 8)}`;
      const [x, z] = [rnd() * 20 - 10, rnd() * 18 - 9];
      switch (Math.floor(rnd() * 14)) {
        case 0: w.set(some()); break;
        case 1: w.sim.walkMe(x, z); break;
        case 2: w.sim.lift(id); break;
        case 3: w.sim.carry(x, z); break;
        case 4: w.sim.drop(); break;
        case 5: w.sim.play('handover', id); break;
        case 6: w.sim.play('delivery', id); break;
        case 7: w.sim.gather(rnd() < 0.3, rnd() * 6); break;
        case 8: w.sim.touch('basket', Math.floor(rnd() * 4), x, z); break;
        case 9: for (let k = 0; k < 3; k++) w.sim.touch('duck', Math.floor(rnd() * 2), x, z); break;
        case 10: w.sim.touch('pond', 0, x, z); break;
        case 11: w.sim.touch('tree', Math.floor(rnd() * 10), x, z); break;
        case 12: w.meHere = rnd() < 0.8; w.set(some()); break;
        case 13: if (rnd() < 0.2) w.sim.settle(); break;
      }
      w.run(2, undefined, 1 / 15);
      for (const a of w.sim.actors.values()) {
        expect([a.x, a.y, a.z, a.yaw, ...a.pose].every(Number.isFinite)).toBe(true);
        expect(edge(PARK_MAP, a.x, a.z)).toBeLessThan(1.1);
      }
      for (const p of w.props()) {
        expect([p.x, p.y, p.z, p.yaw, p.pitch, p.roll, p.scale, p.fade].every(Number.isFinite)).toBe(true);
        expect(p.fade).toBeGreaterThanOrEqual(0);
        expect(p.fade).toBeLessThanOrEqual(1);
      }
      const to = [...w.sim.actors.values()].filter((a) => a.to && !a.leaving).map((a) => a.to!);
      for (const p of to) for (const q of to) if (p !== q && p.id !== 'stroll' && q.id !== 'stroll' && p.id !== 'lap' && q.id !== 'lap') expect(dist(p, q), `${p.id} ${q.id}`).toBeGreaterThan(0.25);
      expect(new Set(to).size).toBe(to.length);
    }
    w.sim.drop();
    w.sim.gather(false);
    w.meHere = true;
    w.set([agent('a')]);
    w.calm = true;
    w.run(130);
    expect(w.sim.moving).toBe(false);
    for (const a of w.sim.actors.values()) expect(a.spot, a.id).toBe(a.goal);
  });
});
