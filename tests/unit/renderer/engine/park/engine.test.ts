/**
 * The engine of the park between its simulation and the graphics card, with a card that only writes
 * down what it is given: who and what is in a picture, and what is made while the island moves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import type { StaffDirectory, StaffInfo } from '../../../../../src/shared/staff';
import type { Drawable } from '../../../../../src/renderer/src/engine/park/render/gpu';
import type { OfficeBeat } from '../../../../../src/renderer/src/engine/api';
import { ParkEngine } from '../../../../../src/renderer/src/engine/park/engine';
import { ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { PARK_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';
import type { Prop } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { agent, steps, waiting } from './people';

/** one thing of a picture: the object the engine gave, and what it was like then */
interface Seen {
  of: Drawable;
  mesh: unknown;
  person: boolean;
  x: number;
  z: number;
  /** which way its front looks, radians */
  yaw: number;
  fade: number;
}
const card = vi.hoisted(() => ({ made: 0, pictures: [] as unknown[] }));
vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    lost = false;
    mesh(): unknown {
      return { n: ++card.made };
    }
    free(): void {}
    setStill(): void {}
    destroy(): void {}
    render(w: number, h: number, _: unknown, list: readonly Drawable[], how: { unseen?: boolean }): { w: number; h: number } {
      if (!how.unseen) card.pictures.push(list.map((d): Seen => ({ of: d, mesh: d.mesh, person: d.bones !== undefined, x: d.model[12]!, z: d.model[14]!, yaw: Math.atan2(d.model[8]!, d.model[10]!), fade: d.fade ?? 0 })));
      return { w, h };
    }
  }
}));

let dom: FakeLoop;
let open: ParkEngine[] = [];
beforeEach(() => {
  dom = installFakeDom();
  // in the middle of a working day, wherever this runs
  vi.setSystemTime(new Date(2026, 5, 10, 11, 0, 0));
  Object.assign(window, { innerWidth: 1424 });
  card.made = 0;
  card.pictures = [];
});
afterEach(() => {
  for (const e of open) e.destroy();
  open = [];
  dom.restore();
});

/** a park with a clock of its own, 60 pictures a second */
class Park {
  readonly e: ParkEngine;
  constructor(o: { widget?: boolean; reducedMotion?: boolean; focusMode?: boolean; maxFps?: number } = {}) {
    const { widget, ...rest } = o;
    this.e = new ParkEngine({ canvas: fakeCanvas(new Map(), 1424, 861), scene: widget ? 'widget' : 'office', locale: 'en', pointerInput: false, ...rest } as never);
    open.push(this.e);
  }
  async run(sec: number, each?: () => void): Promise<void> {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      await dom.wakeAfter(1000 / 60);
      each?.();
    }
  }
  /** the picture made last */
  get picture(): Seen[] {
    return card.pictures[card.pictures.length - 1] as Seen[];
  }
  get people(): Seen[] {
    return this.picture.filter((d) => d.person);
  }
  get things(): Seen[] {
    return this.picture.filter((d) => !d.person);
  }
  /** what the simulation wants to be seen besides people, in its order */
  get wanted(): Prop[] {
    const out: Prop[] = [];
    this.e.sim.props(out);
    return out.filter((p) => p.fade < 1);
  }
  a(id: string): Actor {
    return this.e.sim.actors.get(id)!;
  }
  /** they are what is drawn at the place of this person */
  drawn(a: Actor): Seen | undefined {
    return this.people.find((d) => Math.hypot(d.x - a.x, d.z - a.z) < 1e-3);
  }
}
/** a flight of the picture over some way: it begins from rest, and no picture is far from the one before */
function softly(steps: readonly number[]): void {
  const way = steps.reduce((a, b) => a + b, 0);
  expect(way).toBeGreaterThan(1);
  expect(steps[0]! + steps[1]!).toBeLessThan(way / 20);
  expect(Math.max(...steps)).toBeLessThan(way / 12);
}
const now = (): number => Date.now();
const at = (id: string, p: Partial<AgentSnapshot> = {}): AgentSnapshot => agent(id, { statusSince: now(), lastActivityAt: now(), staffId: `p-${id}`, avatarSeed: [...id].reduce((h, c) => h * 31 + c.charCodeAt(0), 7), ...p });
const staff = (...ids: string[]): StaffDirectory => ({ staff: ids.map((id, i) => ({ id, name: id, seed: 100 + i, kind: 'staff', departmentId: 'd', presence: 'unbound' }) as unknown as StaffInfo), departments: [] }) as unknown as StaffDirectory;

describe('people outside the gate', () => {
  it('are not drawn: five who come at once are never one figure', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(5);
    p.e.setAgents([at('x'), ...[0, 1, 2, 3, 4].map((i) => at(`n${i}`))]);
    const [gx, gz] = PARK_MAP.gate!.outside;
    let [near, most, waited] = [Infinity, 0, 0];
    await p.run(5, () => {
      const inside = [...p.e.sim.actors.values()].filter((a) => !a.outside);
      waited = Math.max(waited, p.e.sim.actors.size - inside.length);
      const { people } = p;
      most = Math.max(most, people.length);
      expect(people.length).toBeLessThanOrEqual(inside.length);
      const there = people.filter((d) => Math.hypot(d.x - gx, d.z - gz) < 3);
      there.forEach((d, i) => there.slice(0, i).forEach((q) => (near = Math.min(near, Math.hypot(d.x - q.x, d.z - q.z)))));
    });
    expect(waited).toBe(4);
    expect(most).toBe(6);
    expect(near).toBeGreaterThan(0.3);
  });

  it('cannot be found on the picture: no box, no hit, no name', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(5);
    p.e.setAgents([at('x'), ...[0, 1, 2].map((i) => at(`n${i}`, waiting))]);
    await p.run(0.1);
    const out = [...p.e.sim.actors.values()].filter((a) => a.outside);
    expect(out.length).toBe(2);
    const [gx, gz] = PARK_MAP.gate!.outside;
    // whoever was let in has gone on: what is under the pointer at the gate is nobody
    const [x, y] = p.e.orbit.toScreen(gx, 0.5, gz);
    const h = p.e.pick(x, y);
    if (h?.kind === 'person') expect(p.a(h.id).outside).toBe(false);
    for (const a of out) expect(p.e.agentScreenRect(a.id)).toBeNull();
    expect(p.e.agentScreenRect('x')).not.toBeNull();
    await p.run(4);
    for (const a of out) expect(p.e.agentScreenRect(a.id)).not.toBeNull();
  });

  it('have their model ready when they come in', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(5);
    p.e.setAgents([at('x'), at('n0'), at('n1'), at('n2')]);
    const last = [...p.e.sim.actors.values()].filter((a) => a.outside).at(-1)!;
    let made = -1;
    await p.run(3, () => {
      if (last.outside) made = card.made;
      else expect(p.drawn(last)).toBeDefined();
    });
    expect(last.outside).toBe(false);
    // nothing was sent to the card any more once they were in
    expect(card.made).toBe(made);
  });

  it('are followed from the moment they are in, softly', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(5);
    p.e.setAgents([at('x'), at('n0'), at('n1'), at('n2')]);
    const last = [...p.e.sim.actors.values()].filter((a) => a.outside).at(-1)!;
    p.e.setPose({ scale: 90 });
    await p.run(0.5);
    const was = { x: p.e.orbit.view.x, y: p.e.orbit.view.y };
    p.e.focus(last.id);
    p.e.follow(last.id);
    let from = was;
    const steps: number[] = [];
    await p.run(4, () => {
      const { x, y } = p.e.orbit.view;
      if (last.outside) expect([x, y]).toEqual([was.x, was.y]);
      else steps.push(Math.hypot(x - from.x, y - from.y));
      from = { x, y };
    });
    expect(last.outside).toBe(false);
    // the place that is kept in the middle is theirs
    expect(Math.hypot(p.e.getPose().x - last.x, p.e.getPose().z - last.z)).toBeLessThan(0.01);
    softly(steps);
  });
});

describe('a person', () => {
  it('stays the same figure when their session begins: nobody is drawn at a place twice, or slides', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    p.e.setStaff(staff('bo', 'cy'));
    await p.run(6);
    const [bo, cy] = [p.a(residentId('bo')), p.a(residentId('cy'))];
    const figure = p.drawn(bo)!.of;
    const other = p.drawn(cy)!.of;
    // the session of the one goes to the other later on
    p.e.setAgents([at('x'), at('s1', { staffId: 'bo' })]);
    await p.run(0.1);
    expect(p.a('s1')).toBe(bo);
    expect(p.drawn(bo)!.of).toBe(figure);
    p.e.setAgents([at('x'), at('s1', { staffId: 'cy' })]);
    await p.run(0.1);
    expect(p.a('s1')).toBe(cy);
    expect(p.drawn(cy)!.of).toBe(other);
    expect(p.drawn(bo)!.of).toBe(figure);
    expect(p.people.length).toBe(p.e.sim.actors.size);
  });

  /** the way they go in each picture, from the first one in which they move */
  async function way(p: Park, id: string, go: () => void, sec = 1.6): Promise<number[]> {
    const steps: number[] = [];
    let { x, z } = p.a(id);
    go();
    await p.run(sec, () => {
      const a = p.a(id);
      steps.push(Math.hypot(a.x - x, a.z - z));
      ({ x, z } = a);
    });
    return steps.slice(steps.findIndex((s) => s > 0));
  }
  /** it begins with a small step, and none after it is held back */
  function evenly(steps: readonly number[]): void {
    const usual = steps[40]!;
    expect(usual).toBeGreaterThan(0.005);
    expect(steps[0]! / usual).toBeLessThan(0.3);
    for (let i = 1; i < 12; i++) expect(steps[i]! / steps[i - 1]!).toBeGreaterThan(0.9);
  }

  it('set out with a step as long as one picture, however long nothing moved before', async () => {
    const p = new Park();
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([at('x', { status: 'resting', activity: 'none' })]);
    await p.run(20);
    for (const [x, z] of [[0.3, 4.1], [4, 4.5]] as const) {
      await p.run(10);
      const before = card.pictures.length;
      await p.run(4.6);
      expect(card.pictures.length).toBe(before);
      evenly(await way(p, ME_ID, () => {
        p.e.sim.walkMe(x, z);
        p.e.select(null);
      }));
    }
    // somebody of whom there is news, and I, who go home by myself after a minute
    evenly(await way(p, 'x', () => p.e.setAgents([at('x', waiting)]), 4));
    p.e.setAgents([]);
    evenly(await way(p, ME_ID, () => undefined, 60));
  });

  it('are as quick as before while others work: only the picture in which somebody sets out is a short one', async () => {
    const p = new Park();
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([at('x')]);
    await p.run(30);
    const steps = vi.spyOn(p.e.sim, 'step');
    await p.run(2);
    // at work: a dozen pictures a second, each of them as long as it lasts
    const slow = steps.mock.calls.map(([dt]) => dt);
    expect(slow.length).toBeLessThan(40);
    expect(slow.reduce((s, d) => s + d, 0)).toBeGreaterThan(1.8);
    steps.mockClear();
    evenly(await way(p, ME_ID, () => {
      p.e.sim.walkMe(0.3, 4.1);
      p.e.select(null);
    }));
    expect(steps.mock.calls.reduce((s, [dt]) => s + dt, 0)).toBeGreaterThan(1.5);
    // a late one on the way takes no time from them
    steps.mockClear();
    await dom.wakeAfter(50);
    expect(steps.mock.calls).toHaveLength(1);
    expect(steps.mock.calls[0]![0]).toBeCloseTo(0.05, 3);
  });

  it('are as quick as elsewhere on the second screen, with its fewer pictures', async () => {
    const p = new Park({ maxFps: 20 });
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([at('x', { status: 'resting', activity: 'none' })]);
    await p.run(30);
    const steps = vi.spyOn(p.e.sim, 'step');
    p.e.setAgents([at('x', waiting)]);
    await p.run(2);
    expect(p.a('x').way.length).toBeGreaterThan(0);
    const dts = steps.mock.calls.map(([dt]) => dt);
    expect(dts.length).toBeLessThan(44);
    expect(dts[0]).toBeCloseTo(1 / 60, 3);
    expect(dts.reduce((s, d) => s + d, 0)).toBeGreaterThan(1.8);
  });

  it('is followed by the name of the session: the camera goes over softly when somebody else has it', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    p.e.setStaff(staff('bo', 'cy'));
    await p.run(6);
    p.e.setAgents([at('x'), at('s1', { staffId: 'bo' })]);
    // near enough for the island to go beyond the edge: only then the middle of the picture is theirs
    p.e.setPose({ scale: 90 });
    p.e.follow('s1');
    const told: unknown[] = [];
    p.e.on('follow', (id) => told.push(id));
    await p.run(8);
    const bo = p.a('s1');
    expect(p.e.getPose().x).toBeCloseTo(bo.x, 2);
    p.e.setAgents([at('x'), at('s1', { staffId: 'cy' })]);
    const cy = p.a('s1');
    expect(cy).not.toBe(bo);
    let { x, y } = p.e.orbit.view;
    const steps: number[] = [];
    await p.run(12, () => {
      const v = p.e.orbit.view;
      steps.push(Math.hypot(v.x - x, v.y - y));
      ({ x, y } = v);
    });
    expect(p.e.getPose().x).toBeCloseTo(cy.x, 2);
    softly(steps);
    expect(told).toEqual([]);
  });
});

describe('the small things', () => {
  const list = (done: number): Partial<AgentSnapshot> => steps(done, 8) as Partial<AgentSnapshot>;

  it('are all drawn, each one where the simulation has it: flags, lids, ducks', async () => {
    const p = new Park({ reducedMotion: true });
    p.e.setAgents([at('x', list(4)), at('y', list(7))]);
    await p.run(1);
    const w = p.wanted;
    const count = (k: string): number => w.filter((q) => q.kind === k).length;
    expect([count('flag'), count('stick')]).toEqual([11, 5]);
    expect(count('lid')).toBeGreaterThan(1);
    expect(count('duck')).toBeGreaterThan(1);
    expect(p.things.length).toBe(w.length);
    p.things.forEach((d, i) => expect(Math.hypot(d.x - w[i]!.x, d.z - w[i]!.z), w[i]!.kind).toBeLessThan(1e-4));
    // … each with a model of its own kind and colour
    const models = new Map<unknown, string>();
    p.things.forEach((d, i) => {
      const name = `${w[i]!.kind} ${w[i]!.kind === 'flag' ? w[i]!.tint : ''}`;
      expect(models.get(d.mesh) ?? name).toBe(name);
      models.set(d.mesh, name);
    });
    // one step more, one flag more
    p.e.setAgents([at('x', list(5)), at('y', list(7))]);
    await p.run(2);
    expect(p.wanted.filter((q) => q.kind === 'flag').length).toBe(12);
    expect(p.things.length).toBe(p.wanted.length);
  });

  it('look the way the simulation says; only the flags turn on their sticks with whoever looks', async () => {
    const p = new Park({ reducedMotion: true });
    p.e.setAgents([at('x', list(4)), at('y', list(7))]);
    await p.run(1);
    /** from `a` to `b`, the short way */
    const off = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const { orbit } = p.e;
    // from the front everything is as it was drawn: nothing at all is added
    expect(orbit.yaw).toBe(0);
    for (const deg of [0, 45, 90, 180, 270, 400]) {
      p.e.setPose({ yaw: (deg * Math.PI) / 180 });
      await p.run(0.5);
      const w = p.wanted;
      expect(p.things.length).toBe(w.length);
      let flags = 0;
      p.things.forEach((d, i) => {
        const { kind, yaw } = w[i]!;
        if (kind === 'flag') flags++;
        expect(off(d.yaw, kind === 'flag' ? yaw + orbit.yaw : yaw), `${kind} from ${deg}`).toBeLessThan(1e-4);
      });
      expect(flags).toBe(11);
    }
  });

  it('stand there without a picture being painted for them', async () => {
    const p = new Park({ reducedMotion: true });
    p.e.setAgents([at('x', list(4)), at('y', list(7))]);
    await p.run(3);
    const n = card.pictures.length;
    await p.run(10);
    expect(card.pictures.length).toBe(n);
    expect(p.wanted.length).toBeGreaterThan(20);
  });

  it('stay away from the small island', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([at('x', list(4)), at('y', { ...list(7), status: 'waiting', waiting: { reason: 'permission', certain: true } } as Partial<AgentSnapshot>)]);
    await p.run(2);
    expect(p.people.length).toBe(2);
    expect(p.things.length).toBe(p.wanted.length);
    expect(p.wanted.filter((q) => q.kind !== 'smoke')).toEqual([]);
  });

  // free time of the page is given by hand here: what is made in it can be told from what a picture makes
  for (const how of ['between two pictures', 'when it stands']) {
    it(`whose model is missing while the island moves are left out, made ${how}, and come through softly`, async () => {
      const free: (() => void)[] = [];
      const spare = { timeRemaining: () => 0, didTimeout: true };
      vi.stubGlobal('requestIdleCallback', (f: (d: unknown) => void) => free.push(() => f(spare)));
      const give = (): void => free.splice(0).forEach((f) => f());
      const p = new Park();
      p.e.setAgents([at('x'), at('y')]);
      await p.run(6);
      const made = card.made;
      p.e.setPose({ yaw: 2 }, 1000);
      await p.run(0.2);
      p.e.setAgents([at('x', list(4)), at('y')]);
      await p.run(0.4);
      const flags = (): number => p.wanted.filter((q) => q.kind === 'flag' || q.kind === 'stick').length;
      expect(flags()).toBe(8);
      expect(p.things.length).toBe(p.wanted.length - 8);
      expect(card.made).toBe(made);
      const before = new Set(p.things.map((d) => d.mesh));
      const seen: number[] = [];
      const gone = async (sec: number): Promise<void> => p.run(sec, () => {
        const l = p.things.filter((d) => !before.has(d.mesh));
        seen.push(l.length ? Math.max(...l.map((d) => d.fade)) : 1);
      });
      if (how === 'when it stands') await gone(4);
      else {
        // the free time comes, the island still turns
        for (let i = 0; i < 40; i++) {
          give();
          await gone(1 / 60);
        }
        expect(p.e.orbit.busy).toBe(true);
        await gone(2);
      }
      expect(seen[seen.length - 1]).toBe(0);
      expect(p.things.length).toBe(p.wanted.length);
      // nothing pops up: in no picture much more of them than in the one before
      seen.forEach((f, i) => i && expect(seen[i - 1]! - f, `${i}`).toBeLessThan(0.12));
      expect(seen.filter((f) => f > 0 && f < 1).length).toBeGreaterThan(8);
    });
  }
});

describe('a moment of the record', () => {
  const task = (id: string, live = true): OfficeBeat => ({ kind: 'handover', agentId: id, live });
  const planes = (p: Park): Prop[] => p.wanted.filter((q) => q.kind === 'plane');
  /** at work for a while, in a park that is painted because of that alone */
  const office = async (o?: ConstructorParameters<typeof Park>[0], ...ids: string[]): Promise<Park> => {
    const p = new Park(o);
    p.e.setAgents((ids.length ? ids : ['x', 'y']).map((id) => at(id)));
    await p.run(6);
    return p;
  };

  it('a task that was just given flies over as a paper plane, in the very next picture, and lands in their hands', async () => {
    const p = await office();
    const before = p.things.length;
    expect(p.e.beat(task('x'))).toBe(true);
    await p.run(1 / 30);
    expect(planes(p).length).toBe(1);
    expect(p.things.length).toBe(before + 1);
    const x = p.a('x');
    let last = planes(p)[0]!;
    await p.run(3, () => (last = planes(p)[0] ?? last));
    expect(planes(p)).toEqual([]);
    expect(Math.hypot(last.x - x.x, last.z - x.z)).toBeLessThan(0.6);
    expect(p.things.length).toBe(before);
  });

  it('flies also when nothing was painted before it came', async () => {
    const p = new Park();
    p.e.setAgents([at('x', { status: 'resting', activity: 'none' })]);
    await p.run(30);
    const n = card.pictures.length;
    await p.run(0.5);
    expect(card.pictures.length).toBe(n);
    expect(p.e.beat(task('x'))).toBe(true);
    await p.run(1);
    expect(card.pictures.length).toBeGreaterThan(n + 50);
    expect(planes(p).length).toBe(1);
  });

  it('history is not played, nor what the states say by themselves, nor a task for somebody who is not there', async () => {
    const p = await office();
    for (const b of [task('x', false), task('nobody'), { kind: 'asksMe', agentId: 'x', live: true, reason: 'question' }, { kind: 'approved', agentId: 'x', live: true }] as OfficeBeat[]) expect(p.e.beat(b), b.kind).toBe(false);
    await p.run(0.2);
    expect(planes(p)).toEqual([]);
    expect(p.a('x').play).toBeNull();
  });

  it('nor anything on the small island, in focus mode or with less motion', async () => {
    for (const o of [{ widget: true }, { focusMode: true }, { reducedMotion: true }]) {
      const p = await office(o);
      expect(p.e.beat(task('x')), JSON.stringify(o)).toBe(false);
      await p.run(0.2);
      expect(planes(p)).toEqual([]);
    }
  });

  it('three at a time, on the second screen as well; the work of the others simply begins', async () => {
    for (const o of [{}, { maxFps: 20 }]) {
      const p = await office(o, 'a', 'b', 'c', 'd', 'e');
      expect(['a', 'b', 'c', 'd', 'e'].map((id) => p.e.beat(task(id)))).toEqual([true, true, true, false, false]);
      await p.run(0.2);
      expect(planes(p).length).toBe(3);
    }
  });
});

describe('pictures a second', () => {
  /** what the engine keeps to itself and the eye sees: something is on its way */
  interface Inner {
    gliding: boolean;
    fading: boolean;
    tags: { list: { a: Actor; talk: { at: number } }[] };
  }
  const inner = (p: Park): Inner => p.e as unknown as Inner;
  const said = (text: string): Partial<AgentSnapshot> => ({ liveText: { text, at: now(), kind: 'text' } }) as Partial<AgentSnapshot>;
  const states: Partial<AgentSnapshot>[] = [{ activity: 'thinking' }, { activity: 'reading' }, { status: 'done', activity: 'none' }, { activity: 'writing' }, waiting as Partial<AgentSnapshot>];
  const five = [0, 1, 2, 3, 4].map((i) => `n${i}`);

  /** news of somebody twice a second: poses change, words come and go. The most pictures of any second, and what was going on */
  async function busy(p: Park, sec: number): Promise<{ most: number; walked: number; glided: number }> {
    let people = five.map((id) => at(id));
    p.e.setAgents(people);
    await p.run(4);
    const when: number[] = [];
    let [seen, frame, walked, glided] = [card.pictures.length, 0, 0, 0];
    await p.run(sec, () => {
      if (++frame % 29 === 0) {
        const i = Math.round(frame / 29);
        people = people.map((a, k) => (k === i % 5 ? at(a.id, { ...states[(i + Math.floor(i / 5)) % states.length], ...said(`words ${i}`) }) : a));
        p.e.setAgents(people);
      }
      for (; seen < card.pictures.length; seen++) when.push(frame);
      if (p.e.sim.moving) walked++;
      if (inner(p).gliding) glided++;
    });
    const inSecond = Array.from({ length: frame - 60 }, (_, i) => when.filter((f) => f > i && f <= i + 60).length);
    return { most: Math.max(...inSecond), walked, glided };
  }

  for (const [where, o, cap] of [
    ['the small island', { widget: true }, 15],
    ['the second screen', { maxFps: 20 }, 20]
  ] as const)
    it(`${where}: ${cap} at most, whether people move or words do, and also when news come`, async () => {
      const p = new Park(o);
      const r = await busy(p, 12);
      expect(r.most).toBeLessThanOrEqual(cap);
      // it had something to show
      expect(r.glided).toBeGreaterThan(60);
      expect(r.walked).toBeGreaterThan(60);
      expect(r.most).toBeGreaterThan(cap - 3);
    });

  for (const [where, o] of [
    ['the small island', { widget: true }],
    ['the second screen with less motion', { maxFps: 15, reducedMotion: true }]
  ] as const)
    it(`${where}: a stream of news does not go beyond it either, and a single one is there at once`, async () => {
      const p = new Park(o);
      const people = (text: string): AgentSnapshot[] => five.map((id) => at(id, said(text)));
      p.e.setAgents(people('0'));
      await p.run(4);
      let n = card.pictures.length;
      for (let i = 0; i < 40; i++) {
        p.e.setAgents(people(`${i}`));
        await p.run(3 / 60);
      }
      expect(card.pictures.length - n).toBeGreaterThan(24);
      expect(card.pictures.length - n).toBeLessThanOrEqual(31);
      // nobody works, nothing moves: the next one waits for nothing
      p.e.setAgents(five.map((id) => at(id, { status: 'done', activity: 'none' })));
      await p.run(6);
      n = card.pictures.length;
      await p.run(2);
      expect(card.pictures.length).toBe(n);
      p.e.setAgents(five.map((id) => at(id, id === 'n0' ? (waiting as Partial<AgentSnapshot>) : { status: 'done', activity: 'none' })));
      await p.run(2 / 60);
      expect(card.pictures.length).toBe(n + 1);
    });

  // the timer of the engine ends before its time, so on a quick display a picture could come too soon
  for (const hz of [60, 75, 120, 144, 165, 240])
    it(`a display of ${hz} Hz: a stream of news stays within the number on both, in pictures that come evenly`, async () => {
      for (const [o, cap] of [
        [{ widget: true }, 15],
        [{ maxFps: 20 }, 20],
        [{ maxFps: 15, reducedMotion: true }, 15]
      ] as const) {
        const p = new Park(o);
        p.e.setAgents(five.map((id) => at(id)));
        await p.run(4);
        const when: number[] = [];
        let seen = card.pictures.length;
        let told = 0;
        for (let i = 1; i <= 4 * hz; i++) {
          if ((i * 1000) / hz >= told * 33) {
            told++;
            p.e.setAgents(five.map((id, k) => at(id, { ...states[(told + k) % states.length], ...said(`${told}`) })));
          }
          await dom.wakeAfter(1000 / hz);
          for (; seen < card.pictures.length; seen++) when.push(i);
        }
        const inSecond = when.map((f) => when.filter((g) => g > f - hz && g <= f).length);
        const what = `${JSON.stringify(o)}: ${when.length} in 4 s`;
        expect(Math.max(...inSecond), what).toBeLessThanOrEqual(cap);
        // never more than one picture of the display later than it may
        const gaps = when.slice(1).map((f, i) => f - when[i]!);
        expect(Math.max(...gaps.slice(2)), what).toBeLessThanOrEqual(Math.ceil(hz / cap - 1e-6));
        p.e.destroy();
      }
    });

  it('the small island in a hand that keeps still: news do not go beyond it, and the next pull is seen at once', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents(five.map((id) => at(id)));
    await p.run(4);
    p.e.grab();
    for (let i = 0; i < 10; i++) {
      p.e.pull(3);
      await p.run(1 / 60);
    }
    await p.run(2);
    expect(p.e.orbit.busy).toBe(false);
    let n = card.pictures.length;
    await p.run(2, () => p.e.setAgents(five.map((id) => at(id, said(`${now()}`)))));
    expect(card.pictures.length - n).toBeGreaterThan(24);
    expect(card.pictures.length - n).toBeLessThanOrEqual(31);
    n = card.pictures.length;
    for (let i = 0; i < 5; i++) {
      p.e.pull(3);
      await p.run(1 / 60);
    }
    expect(card.pictures.length - n).toBe(5);
  });

  it('the main window: every one of the display while somebody walks', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(6);
    p.e.setAgents([at('x'), at('y')]);
    await p.run(0.5);
    const n = card.pictures.length;
    await p.run(1);
    expect(p.e.sim.moving).toBe(true);
    expect(card.pictures.length - n).toBe(60);
  });

  it('the small island under a hand: every one of the display, from the first pull until it has run out', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents(five.map((id) => at(id)));
    await p.run(4);
    let n = card.pictures.length;
    const yaw = p.e.getYaw();
    p.e.grab();
    for (let i = 0; i < 60; i++) {
      p.e.pull(3);
      // somebody has news meanwhile
      if (i === 20) p.e.setAgents(five.map((id) => at(id, said('meanwhile'))));
      await p.run(1 / 60);
    }
    expect(card.pictures.length - n).toBe(60);
    expect(Math.abs(p.e.getYaw() - yaw)).toBeGreaterThan(0.3);
    p.e.release();
    n = card.pictures.length;
    let on = 0;
    while (p.e.orbit.busy && on < 120) {
      await p.run(1 / 60);
      on++;
    }
    expect(on).toBeGreaterThan(10);
    expect(card.pictures.length - n).toBeGreaterThanOrEqual(on);
  });

  it('fewer pictures are no slower words: they come and go in the same time as in the main window', async () => {
    /** seconds until the words of somebody are there, and until they have gone again */
    const times = async (o: ConstructorParameters<typeof Park>[0]): Promise<[number, number]> => {
      const p = new Park(o);
      p.e.setAgents([at('x')]);
      await p.run(8);
      const talk = (): number => inner(p).tags.list.find((t) => t.a.id === 'x')?.talk.at ?? 0;
      const until = async (done: () => boolean): Promise<number> => {
        let t = 0;
        for (; !done() && t < 5; t += 1 / 60) await p.run(1 / 60);
        return t;
      };
      expect(talk()).toBe(0);
      p.e.setAgents([at('x', waiting as Partial<AgentSnapshot>)]);
      const come = await until(() => talk() > 0.95);
      await p.run(3);
      expect(talk()).toBe(1);
      p.e.setAgents([at('x')]);
      return [come, await until(() => talk() < 0.05)];
    };
    const main = await times({});
    for (const o of [{ maxFps: 20 }, { maxFps: 15 }, { widget: true }]) {
      const slow = await times(o);
      // later by no more than the picture before and the one it is seen in
      slow.forEach((t, i) => expect(t - main[i]!, `${JSON.stringify(o)} ${i ? 'go' : 'come'}: ${t} against ${main[i]}`).toBeLessThan(2.1 / 15));
      slow.forEach((t) => expect(t).toBeGreaterThan(1 / 15));
    }
  });
});
