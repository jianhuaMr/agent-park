/** The pointer, the plays and the photo: exact to the hand, soft for the eye, and still at the end. */
import { describe, expect, it, vi } from 'vitest';
import { newPose, P } from '../../../../../src/renderer/src/engine/park/art/person';
import { turn } from '../../../../../src/renderer/src/engine/park/render/math';
import { hiddenFaces, PHOTO_PITCH_MIN, type Shape } from '../../../../../src/renderer/src/engine/park/sim/photo';
import { Flight } from '../../../../../src/renderer/src/engine/park/sim/lift';
import { pull, spring } from '../../../../../src/renderer/src/engine/park/sim/spring';
import { edge, PARK_MAP, PILE, POND, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { agent, delivered, dist, failed, idle, known, NOW, steps, waiting, World, Leisure } from './people';

/** open ground where nobody has a place */
const LAWN = { x: 0, z: 4 };
const lifted = (x = LAWN.x, z = LAWN.z, hz = 60): World => {
  const w = new World([agent('a')]);
  w.run(1);
  expect(w.sim.lift('a')).toBe(true);
  w.sim.carry(x, z);
  w.run(1, undefined, 1 / hz);
  return w;
};
/** carries on with `v` m/s to the right for a while */
const pullRight = (w: World, v: number, hz: number, n = hz / 4): number => {
  let { x } = w.a('a');
  for (let i = 0; i < n; i++) {
    x += v / hz;
    w.sim.carry(x, LAWN.z);
    w.run(0.5 / hz, undefined, 1 / hz);
  }
  return x;
};

describe('a spring', () => {
  it('comes to rest without swinging over, the same in few steps and in many', () => {
    const ends = [1, 7, 60].map((n) => {
      const s = spring(1);
      for (let i = 0; i < n; i++) {
        pull(s, 0, 12, 0.5 / n);
        expect(s.at).toBeGreaterThan(0);
      }
      return s.at;
    });
    for (const e of ends) expect(e).toBeCloseTo(ends[0]!, 9);
    expect(ends[0]).toBeLessThan(0.02);
  });
});

describe('in the hand', () => {
  it('is where the hand is, at any speed, at once', () => {
    for (const hz of [60, 144]) {
      const w = lifted(LAWN.x, LAWN.z, hz);
      const a = w.a('a');
      for (let i = 1; i <= hz / 3; i++) {
        const x = LAWN.x - (6 * i) / hz;
        w.sim.carry(x, LAWN.z);
        expect([a.x, a.z]).toEqual([x, LAWN.z]);
        w.run(0.5 / hz, undefined, 1 / hz);
        expect([a.x, a.z]).toEqual([x, LAWN.z]);
      }
      expect(a.y).toBeCloseTo(0.55, 3);
    }
  });
  it('goes up softly, and the legs trail behind the hand', () => {
    const w = new World([agent('a')]);
    w.run(1);
    const a = w.a('a');
    w.sim.lift('a');
    let was = 0;
    w.run(0.4, () => {
      expect(a.y).toBeGreaterThanOrEqual(was);
      expect(a.y - was).toBeLessThan(4 / 60);
      expect(a.y).toBeLessThan(0.551);
      was = a.y;
    }, 1 / 60);
    expect(was).toBeGreaterThan(0.5);
  });
  it('the legs trail behind the hand, softly, and hang straight again when it stops', () => {
    const f = new Flight(0, 0, 0);
    const legs = (yaw: number): { x: number; z: number } => {
      const p = newPose();
      f.bend(p, yaw);
      expect(p[P.flx]).toBe(p[P.frx]);
      expect(p[P.flz]).toBe(p[P.frz]);
      // from the body's own direction to the park's
      return { x: p[P.flx]! * Math.cos(yaw) + p[P.flz]! * Math.sin(yaw), z: p[P.flz]! * Math.cos(yaw) - p[P.flx]! * Math.sin(yaw) };
    };
    let was = 0;
    let x = 0;
    for (let i = 0; i < 40; i++) {
      f.carry((x += 2 / 60), 0);
      f.step(1 / 60);
      const l = legs(1);
      expect(Math.abs(l.x - was)).toBeLessThan(0.02);
      was = l.x;
    }
    expect(was).toBeLessThan(-0.1);
    expect(was).toBeGreaterThan(-0.21);
    for (const yaw of [0, 1, 2.5, -1.8]) {
      expect(legs(yaw).x).toBeCloseTo(was, 5);
      expect(legs(yaw).z).toBeCloseTo(0, 5);
    }
    for (let i = 0; i < 90; i++) f.step(1 / 60);
    expect(Math.abs(legs(1).x)).toBeLessThan(0.002);
  });
  it('let go they keep the speed of that moment', () => {
    const w = lifted(-1, LAWN.z, 144);
    const from = pullRight(w, 3, 144);
    const a = w.a('a');
    w.sim.drop();
    let was = { x: a.x, v: 3 };
    w.run(2, () => {
      const v = (a.x - was.x) * 144;
      expect(Math.abs(v - was.v)).toBeLessThan(0.5);
      // no way back
      expect(v).toBeGreaterThan(-0.01);
      was = { x: a.x, v };
      return !a.air;
    }, 1 / 144);
    expect(a.y).toBe(0);
    expect(a.x - from).toBeGreaterThan(0.15);
    expect(a.x - from).toBeLessThan(0.5);
  });
  it('straight down when the hand is still, and never through the ground', () => {
    const w = lifted();
    const a = w.a('a');
    w.sim.drop();
    let was = a.y;
    const from = w.now;
    w.run(1, () => {
      expect(a.y).toBeLessThanOrEqual(was);
      expect(a.y).toBeGreaterThanOrEqual(0);
      was = a.y;
      return a.air === null;
    }, 1 / 60);
    expect((w.now - from) / 1000).toBeLessThan(0.45);
    expect(dist(a, LAWN)).toBeLessThan(0.05);
  });
  it('over the water, the tree or the edge they glide to open ground and land there', () => {
    for (const [x, z] of [[POND.x, POND.z], [TREE.x, TREE.z], [9, 0], [2.7, -1.75]] as const) {
      const w = lifted(x, z);
      const a = w.a('a');
      w.sim.drop();
      let was = { x: a.x, z: a.z };
      let air = 0;
      w.run(4, () => {
        expect(dist(a, was) * 60).toBeLessThan(4);
        was = { x: a.x, z: a.z };
        expect(w.sim.moving).toBe(true);
        air += 1 / 60;
        return !a.air;
      }, 1 / 60);
      expect(air).toBeLessThan(2);
      expect(w.sim.paths.isOpen(a.x, a.z)).toBe(true);
    }
  });
  it('from far out beyond the edge, where the hand held them, they are back on the grass soon and without a leap', () => {
    // what a hand over the front edge wants from low down; a corner; outside the gate, where the way in begins
    for (const [x, z] of [[11, 10], [12.5, 0], [-5.1, 8.6], [-13, -6]] as const) {
      const w = lifted();
      const a = w.a('a');
      w.sim.carry(x, z, true);
      expect([a.x, a.z]).toEqual([x, z]);
      w.run(0.5, undefined, 1 / 60);
      expect([a.x, a.z]).toEqual([x, z]);
      w.sim.drop();
      let [air, was, v] = [0, { x: a.x, z: a.z }, 0];
      w.run(4, () => {
        const now = dist(a, was) * 60;
        // from a standstill, and never a jump of the speed
        expect(Math.abs(now - v)).toBeLessThan(0.8);
        [v, was] = [now, { x: a.x, z: a.z }];
        air += 1 / 60;
        return !a.air;
      }, 1 / 60);
      expect(air).toBeLessThan(2.2);
      expect(a.y).toBe(0);
      expect(edge(PARK_MAP, a.x, a.z)).toBeLessThan(0.96);
      expect(w.sim.paths.isOpen(a.x, a.z)).toBe(true);
    }
  });
  it('they sink in every step of the way there, and do not come down before they are there', () => {
    for (const hz of [60, 144])
      for (const [x, z] of [[POND.x, POND.z], [2.7, -1.75], [0, 9.5], [11, 10], [12.5, 0], [-5.1, 8.6]] as const) {
        const w = lifted();
        const a = w.a('a');
        w.sim.carry(x, z, true);
        w.run(0.5, undefined, 1 / hz);
        w.sim.drop();
        const to = { x: a.air!.to![0], z: a.air!.to![1] };
        const whole = dist(a, to);
        expect(whole).toBeGreaterThan(0.4);
        let was = a.y;
        let [half, slides] = [NaN, NaN];
        w.run(4, () => {
          if (a.y > 0) expect(a.y, `from ${x}, ${z}`).toBeLessThan(was - 1e-6);
          if (Number.isNaN(slides) && a.y < 0.01) slides = dist(a, to);
          if (Number.isNaN(half) && dist(a, to) < whole / 2) half = a.y;
          was = a.y;
          return !a.air;
        }, 1 / hz);
        expect(a.y).toBe(0);
        // nearly a straight line, not only a hair in every step
        expect(half, `from ${x}, ${z}`).toBeLessThan(0.4);
        // … and then there is hardly any way left that the feet would slide over the grass
        expect(slides, `from ${x}, ${z}`).toBeLessThan(0.04);
      }
  });
  it('comes down on the island also when every place there is taken', () => {
    const w = lifted();
    w.sim.carry(12, 9, true);
    w.run(0.2, undefined, 1 / 60);
    vi.spyOn((w.sim as unknown as { plays: { clearOf(): boolean } }).plays, 'clearOf').mockReturnValue(false);
    w.sim.drop();
    w.run(3, undefined, 1 / 60);
    expect(w.a('a').y).toBe(0);
    expect(edge(PARK_MAP, w.a('a').x, w.a('a').z)).toBeLessThan(1);
  });
  it('put down on somebody: beside them, with no head in the other', () => {
    const w = new World([agent('a', { status: 'idle' }), agent('b', { status: 'idle' })]);
    w.sim.settle();
    w.run(1);
    const b = w.a('b');
    for (const [dx, dz] of [[0, 0], [0.25, 0.1], [-0.2, 0.3]] as const) {
      expect(w.sim.lift('a')).toBe(true);
      w.sim.carry(b.x + dx, b.z + dz);
      w.run(1, undefined, 1 / 60);
      w.sim.drop();
      w.until(() => !w.a('a').air, 5);
      expect(dist(w.a('a'), b)).toBeGreaterThan(0.54);
      w.run(1);
    }
  });
  it('is the same at 60 and at 144 steps a second', () => {
    const ways = [60, 144].map((hz) => {
      const w = lifted(-1, LAWN.z, hz);
      const a = w.a('a');
      pullRight(w, 2, hz);
      w.sim.drop();
      const out: number[] = [];
      // both have a step at every twelfth of a second
      for (let i = 0; i < 6; i++) {
        for (let k = 0; k < hz / 12; k++) w.run(0.5 / hz, undefined, 1 / hz);
        out.push(a.x, a.y);
      }
      return out;
    });
    ways[0]!.forEach((v, i) => expect(Math.abs(v - ways[1]![i]!)).toBeLessThan(0.02));
  });
  it('caught again on the way down: no jump, and up again', () => {
    const w = lifted();
    const a = w.a('a');
    w.sim.drop();
    w.run(0.12, undefined, 1 / 60);
    let was = a.y;
    expect(was).toBeGreaterThan(0.05);
    expect(was).toBeLessThan(0.45);
    expect(w.sim.lift('a')).toBe(true);
    expect(a.y).toBe(was);
    w.run(1, () => {
      expect(Math.abs(a.y - was)).toBeLessThan(4.5 / 60);
      was = a.y;
    }, 1 / 60);
    expect(a.y).toBeCloseTo(0.55, 2);
  });
});

describe('a click on the ground', () => {
  const spot = { x: 3, z: 5 };
  it('I look there in the next picture, and turn to it; nothing else happens', () => {
    const w = new World([agent('a')]);
    w.run(1);
    const from = { x: w.me.x, z: w.me.z };
    const head = w.me.pose[P.headY]!;
    const yaw = w.me.yaw;
    expect(w.sim.lookMe(spot.x, spot.z)).toBe(true);
    expect(w.sim.moving).toBe(true);
    w.run(0.02, undefined, 1 / 60);
    expect(Math.abs(w.me.pose[P.headY]! - head) + Math.abs(w.me.yaw - yaw)).toBeGreaterThan(0.05);
    w.run(4);
    expect(dist(w.me, from)).toBe(0);
    expect(w.me.pose[P.headY]).toBeCloseTo(head, 1);
    expect(w.sim.moving).toBe(false);
  });
  it('standing, the whole body turns to it', () => {
    const w = new World([]);
    w.run(1);
    w.sim.walkMe(0, 4);
    w.until(() => w.me.spot?.id === 'mine');
    const to = { x: w.me.x - Math.sin(w.me.yaw) * 2, z: w.me.z - Math.cos(w.me.yaw) * 2 };
    w.sim.lookMe(to.x, to.z);
    w.run(0.9);
    expect(Math.abs(turn(w.me.yaw, Math.atan2(to.x - w.me.x, to.z - w.me.z)))).toBeLessThan(0.3);
  });
  it('taken back: I am at my place again, and nobody noticed', () => {
    const w = new World([agent('a', waiting)]);
    w.run(20);
    const ask = w.a('a').spot;
    w.sim.lookMe(spot.x, spot.z);
    w.run(0.24);
    w.sim.walkMe(spot.x, spot.z);
    w.run(0.4);
    expect(w.me.way.length).toBeGreaterThan(0);
    expect(w.sim.recallMe()).toBe(true);
    w.until(() => w.me.spot === PARK_MAP.me, 5);
    w.run(2);
    expect(w.a('a').spot).toBe(ask);
    expect(w.sim.recallMe()).toBe(false);
  });
  it('taken back: on the way to somewhere, I go on there', () => {
    const w = new World([]);
    w.run(1);
    w.sim.walkMe(0, 4);
    w.run(1);
    const goal = w.me.goal!;
    w.sim.walkMe(-5, -6);
    w.run(0.3);
    expect(w.sim.recallMe()).toBe(true);
    w.until(() => w.me.spot !== null, 20);
    expect(w.me.spot).toBe(goal);
  });
  it('taken back: where I stood, with those who stood around me', () => {
    const w = new World([agent('a', waiting), agent('b', waiting)]);
    w.run(1);
    w.sim.walkMe(0, 4);
    w.until(() => w.a('a').spot?.id.startsWith('askme') === true && w.a('b').spot?.id.startsWith('askme') === true);
    w.run(1);
    const [mine, a, b] = [w.me.spot, w.a('a').spot, w.a('b').spot];
    w.sim.walkMe(4, 5);
    w.run(0.3);
    w.sim.recallMe();
    w.run(8);
    expect([w.me.spot, w.a('a').spot, w.a('b').spot]).toEqual([mine, a, b]);
  });
  it('only the walk of this click is taken back, not one from before', () => {
    const w = new World([]);
    w.run(1);
    w.sim.walkMe(0, 4);
    w.run(0.5);
    const goal = w.me.goal;
    // a double click whose first press only made me look
    w.sim.lookMe(-5, -6);
    w.run(0.1);
    expect(w.sim.recallMe()).toBe(true);
    expect(w.me.goal).toBe(goal);
    w.run(3);
    expect(w.sim.recallMe()).toBe(false);
    expect(w.me.goal).toBe(goal);
  });
});

describe('paper planes', () => {
  it('at most three in the air; the work of the others simply begins', () => {
    const w = new World(Array.from({ length: 8 }, (_, i) => agent(`a${i}`)));
    w.run(1);
    const flew = Array.from({ length: 8 }, (_, i) => w.sim.play('handover', `a${i}`));
    expect(flew.filter(Boolean).length).toBe(3);
    w.run(0.3);
    expect(w.props('plane').length).toBe(3);
    w.run(1);
    expect(w.a('a7').pose[P.laptop]).toBe(1);
  });
  it('nobody types before theirs is there; a request comes before it', () => {
    const done = { ...idle, statusSince: NOW };
    const w = new World([agent('a', done), agent('b', done)]);
    w.run(1);
    for (const id of ['a', 'b']) {
      w.now_(id, {});
      expect(w.sim.play('handover', id)).toBe(true);
    }
    w.run(0.6, () => {
      expect(w.a('a').pose[P.laptop]).toBeLessThan(0.05);
      expect(w.a('a').pose[P.paper]).toBeLessThan(0.05);
    });
    expect(w.props('plane').length).toBe(2);
    w.now_('b', failed);
    w.run(0.7);
    expect(w.a('b').pose[P.laptop]).toBeGreaterThan(0.9);
    w.run(8);
    expect(w.a('a').pose[P.laptop]).toBeGreaterThan(0.95);
  });
  it('none in focus mode', () => {
    const w = new World([agent('a')]);
    w.calm = true;
    w.run(1);
    expect(w.sim.play('handover', 'a')).toBe(false);
    expect(w.props('plane').length).toBe(0);
  });
});

describe('folders', () => {
  it('a turn without files is brought too, and no moment is needed for it', () => {
    const w = new World([agent('a')]);
    w.run(2);
    w.now_('a', { status: 'done', activity: 'none', delivery: { at: w.now, durationSec: 5, edits: 0, commands: 0 } });
    let carried = false;
    w.until(() => {
      if (w.a('a').play?.kind === 'deliver') carried = true;
      if (w.props('folder').length) expect(dist(w.a('a'), PILE)).toBeLessThan(1);
      return w.props('folder').length === 1;
    }, 30);
    expect(carried).toBe(true);
  });
  it('from before the park opened, or from while nobody looked: on the table at once', () => {
    const w = new World([agent('a'), agent('b', delivered(NOW - 60_000))]);
    expect(w.props('folder').length).toBe(1);
    w.run(2);
    // hidden for ten seconds
    w.now += 10_000;
    w.now_('a', delivered(w.now - 5000));
    expect(w.props('folder').length).toBe(2);
    expect(w.a('a').play).toBeNull();
  });
  it('looked at, it fades and the ones above it sink; put down, it does not jump', () => {
    const w = new World([agent('a', delivered(NOW - 5)), agent('b', delivered(NOW - 4)), agent('c')]);
    w.run(1);
    const look = (): Map<number, { y: number; fade: number }> => new Map(w.props('folder').map((p, i) => [Math.round(p.yaw * 1e6) || i, { y: p.y, fade: p.fade }]));
    const soft = (sec: number): void => {
      let was = look();
      w.run(sec, () => {
        const now = look();
        for (const [k, p] of now) {
          const q = was.get(k);
          if (q) expect(Math.abs(p.fade - q.fade)).toBeLessThan(0.35);
          if (q) expect(Math.abs(p.y - q.y)).toBeLessThan(0.02);
        }
        for (const [k, q] of was) if (!now.has(k)) expect(q.fade).toBeGreaterThan(0.6);
        was = now;
      }, 1 / 144);
    };
    w.now_('a', idle);
    expect(w.props('folder').length).toBe(2);
    expect(w.sim.topFolder).toBe('b');
    expect(w.sim.moving).toBe(true);
    soft(1);
    expect(w.props('folder').length).toBe(1);
    expect(w.props('folder')[0]!.y).toBe(PILE.y);
    w.now_('c', delivered(w.now));
    w.until(() => w.props('folder').length === 2, 30);
    // out of the hands of who brought it
    let was = w.props('folder')[1]!;
    w.run(1, () => {
      const p = w.props('folder')[1]!;
      expect(Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z)).toBeLessThan(0.05);
      was = p;
    }, 1 / 144);
    expect(dist(was, PILE)).toBeLessThan(0.05);
  });
});

describe('the pond', () => {
  it('one touch, one wave: always three rings from one point', () => {
    const w = new World([]);
    w.run(1);
    for (let i = 1; i <= 6; i++) {
      w.sim.touch('pond', 0, POND.x + 0.1 * i, POND.z);
      w.run(0.05);
    }
    w.run(0.6);
    const at = new Map<string, number>();
    for (const p of w.props('ripple')) at.set(p.x.toFixed(2), (at.get(p.x.toFixed(2)) ?? 0) + 1);
    expect(at.size).toBe(6);
    for (const n of at.values()) expect(n).toBe(3);
  });
});

describe('the photo from any side', () => {
  const crowd = (n: number): World => new World(known(Array.from({ length: n }, (_, i) => agent(`a${i}`, i % 5 ? {} : waiting))), true, ['r0', 'r1', 'r2', 'r3']);
  it('helpers do not come; me and the main colleagues first', () => {
    const w = new World(known([agent('l'), agent('h', { kind: 'subagent', parentId: 'l' }), ...Array.from({ length: 13 }, (_, i) => agent(`a${i}`))]), true, ['r0', 'r1']);
    w.run(1);
    w.sim.gather(true);
    const who = [...w.sim.actors.values()].filter((a) => a.play?.kind === 'photo').map((a) => a.id);
    expect(who.length).toBe(16);
    expect(who).not.toContain('h');
    expect(who.filter((id) => id.startsWith('a')).length).toBe(13);
  });
  it('nobody is hidden from where they were placed for; new places when asked for another side', () => {
    const w = crowd(15);
    w.run(1);
    const press: number[] = [];
    for (const yaw of [0.8, 0.8 + Math.PI, 2.1]) {
      const t = performance.now();
      w.sim.gather(true, yaw);
      press.push(performance.now() - t);
      expect(w.sim.gathered).toBe(false);
      w.until(() => w.sim.gathered, 20);
      w.run(1);
      expect(w.sim.hiddenFaces(yaw, PHOTO_PITCH_MIN)).toBe(0);
      expect(w.sim.hiddenFaces(yaw + Math.PI, PHOTO_PITCH_MIN)).toBeGreaterThan(0);
      for (const a of w.sim.actors.values()) if (a.play?.kind === 'photo') expect(Math.abs(turn(a.yaw, yaw))).toBeLessThan(0.05);
    }
    // a frame of a fast display has 6.9 ms
    expect(press.sort((p, q) => p - q)[1]).toBeLessThan(4);
  });
  it('a little to the side they only turn their heads', () => {
    const w = crowd(5);
    w.run(1);
    w.sim.gather(true, 1);
    w.until(() => w.sim.gathered, 20);
    const at = [...w.sim.actors.values()].map((a) => [a.x, a.z]);
    w.sim.lookTo(1.2);
    expect(w.sim.moving || !w.sim.gathered).toBe(true);
    w.run(1.5);
    expect(w.sim.gathered).toBe(true);
    expect([...w.sim.actors.values()].map((a) => [a.x, a.z])).toEqual(at);
    for (const a of w.sim.actors.values()) if (a.play) expect(Math.abs(turn(a.yaw, 1.2))).toBeLessThan(0.05);
  });
  it('with somebody in the hand: they are put down, and come', () => {
    const w = lifted(POND.x, POND.z);
    w.sim.gather(true);
    expect(w.sim.lift('a')).toBe(false);
    w.until(() => w.sim.gathered, 20);
    expect(w.a('a').y).toBe(0);
  });
  it('counts a face behind a head, a body or the trunk, and none that is seen', () => {
    const at = (x: number, z: number): Shape => ({ x, z, hip: 0.56, scale: 1 });
    const level = 0;
    expect(hiddenFaces([at(0, 0)], [], 0, level)).toBe(0);
    expect(hiddenFaces([at(0, 0), at(0, 1)], [], 0, level)).toBe(1);
    expect(hiddenFaces([at(0, 0)], [at(0, 1)], 0, level)).toBe(1);
    // beside each other, from the side, from above
    expect(hiddenFaces([at(0, 0), at(0.66, 0)], [], 0, level)).toBe(0);
    expect(hiddenFaces([at(0, 0), at(0.66, 0)], [], Math.PI / 2, level)).toBe(1);
    expect(hiddenFaces([at(0, 0), at(0, 1)], [], 0, 1)).toBe(0);
    expect(hiddenFaces([at(TREE.x, TREE.z - 1)], [], 0, 0.3)).toBe(1);
    expect(hiddenFaces([at(TREE.x, TREE.z + 1)], [], 0, 0.3)).toBe(0);
  });
});

describe('a quiet park', () => {
  // (docs/tasks/V012.md, "when the island is alive" and E2, in place of V011 E.9: who is free always has something to do, and
  // what they do where they are costs as few pictures as work does. Nothing goes anywhere most of the time)
  it('with nobody at the pointer: somebody finds something else every one to two minutes, never more than two walk for it, and most of the time nobody does', () => {
    for (const n of [1, 5, 10, 15]) {
      const w = new World([], true, Array.from({ length: n }, (_, i) => `r${i}`), n);
      w.run(60);
      let moved = 0;
      let all = 0;
      let most = 0;
      const l = new Leisure();
      w.run(3600, () => {
        all++;
        l.step(w);
        most = Math.max(most, l.walking);
        if (w.sim.moving) moved++;
      }, 1 / 10);
      const mean = l.gaps.reduce((a, b) => a + b, 0) / l.gaps.length;
      expect(mean, `${n} people`).toBeGreaterThanOrEqual(60_000);
      expect(mean, `${n} people`).toBeLessThanOrEqual(120_000);
      expect(most, `${n} people`).toBeLessThanOrEqual(2);
      expect(1 - moved / all, `${n} people`).toBeGreaterThan(0.5);
    }
  });
});

describe('reduced motion', () => {
  const step = (w: World): void => {
    w.now += 1000 / 60;
    w.sim.step(1 / 60, w.now, true);
    w.sim.settle();
    expect(w.sim.moving).toBe(false);
  };
  it('shows results only', () => {
    const w = new World([agent('a', steps(1, 3)), agent('b'), agent('c', idle)]);
    w.sim.settle();
    step(w);
    const c = w.a('c');
    w.now_('a', delivered(w.now));
    w.now_('b', waiting);
    w.now_('c', {});
    w.sim.settle();
    w.sim.play('delivery', 'a');
    expect(w.sim.play('handover', 'c')).toBe(false);
    step(w);
    expect(w.props('folder').map((p) => p.y)).toEqual([PILE.y]);
    expect(w.a('b').spot?.id.startsWith('ask')).toBe(true);
    expect(w.a('b').pose[P.paper]).toBeGreaterThan(0.95);
    expect(c.spot).toBe(c.goal);
    expect(c.pose[P.laptop]).toBeGreaterThan(0.95);
    // a basket stays open for a moment and shuts then
    for (const t of w.touches()) if (t.kind !== 'basket') w.sim.touch(t.kind, t.index, t.x, t.z);
    w.sim.lookMe(0, 5);
    const head = w.me.pose[P.headY]!;
    step(w);
    expect(Math.abs(w.me.pose[P.headY]! - head)).toBeLessThan(0.01);
    for (const kind of ['plane', 'leaf', 'bird', 'ripple', 'duckWalk'] as const) expect(w.props(kind).length, kind).toBe(0);
    w.sim.walkMe(0, 4);
    step(w);
    expect(w.me.spot?.id).toBe('mine');
    w.sim.gather(true, 2);
    step(w);
    expect(w.sim.gathered).toBe(true);
    w.sim.gather(false);
    step(w);
    for (const a of w.sim.actors.values()) expect(a.spot).toBe(a.goal);
  });
  it('the hand still carries, and lets go at once', () => {
    const w = new World([agent('a')]);
    w.sim.settle();
    const a = w.a('a');
    w.sim.lift('a');
    for (const x of [0, 0.4, 1.1]) {
      w.sim.carry(x, LAWN.z);
      w.now += 1000 / 60;
      w.sim.step(1 / 60, w.now, true);
      w.sim.settle();
      expect([a.x, a.y, a.z]).toEqual([x, 0.55, LAWN.z]);
    }
    w.sim.drop();
    step(w);
    expect(a.y).toBe(0);
    expect(a.spot).toBe(a.goal);
  });
});
