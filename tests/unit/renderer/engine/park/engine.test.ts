/**
 * The engine of the park between its simulation and the graphics card, with a card that only writes
 * down what it is given: who and what is in a picture, and what is made while the island moves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addPhoto, applyNotes, emptyParkMemory, type MemoryNote, type ParkMemory } from '../../../../../src/shared/parkMemory';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import type { StaffDirectory, StaffInfo } from '../../../../../src/shared/staff';
import type { Drawable } from '../../../../../src/renderer/src/engine/park/render/gpu';
import type { OfficeBeat } from '../../../../../src/renderer/src/engine/api';
import { ParkEngine } from '../../../../../src/renderer/src/engine/park/engine';
import { ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { usedMemory } from '../../../../../src/renderer/src/mock/fakeMemory';
import { PHOTO_LINE } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { PARK_MAP, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { BIRDS_AFTER_S, BIRDS_STAY_S, CRUMBS_S, LEAF_ON_S, PERCH_STAYS_S, WAKE_S } from '../../../../../src/renderer/src/engine/park/sim/chains';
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
const card = vi.hoisted(() => ({ slow: 0, made: 0, freed: [] as unknown[], pictures: [] as unknown[] , sway: null as Float32Array | null}));
vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    lost = false;
    mesh(): unknown {
      return { n: ++card.made };
    }
    free(mesh: unknown): void {
      card.freed.push(mesh);
    }
    setStill(): void {}
    rest(): void {}
    mark(): () => boolean {
      const at = performance.now();
      return () => performance.now() - at >= card.slow;
    }
    destroy(): void {}
    render(w: number, h: number, _: unknown, list: readonly Drawable[], how: { unseen?: boolean; sway?: Float32Array | null }): { w: number; h: number } {
      if (!how.unseen) card.sway = how.sway ? how.sway.slice() : null;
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
  card.slow = 0;
  card.freed = [];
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
  constructor(o: { opening?: boolean; widget?: boolean; reducedMotion?: boolean; focusMode?: boolean; maxFps?: number; leaveMinutes?: number; pointerInput?: boolean; playsUnfocused?: boolean } = {}, readonly canvas = fakeCanvas(new Map(), 1424, 861)) {
    const { widget, ...rest } = o;
    this.e = new ParkEngine({ canvas, scene: widget ? 'widget' : 'office', locale: 'en', pointerInput: false, ...rest } as never);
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
    // each of them stops under the arch for a look before the next one comes
    await p.run(9, () => {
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
    await p.run(6, () => {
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
    // (one blanket lies there, the others are rolled up)
    expect([count('lid'), count('rugRoll'), count('rug')]).toEqual([1, 3, 0]);
    expect(count('duck')).toBeGreaterThan(1);
    expect(p.things.length).toBe(w.length);
    p.things.forEach((d, i) => expect(Math.hypot(d.x - w[i]!.x, d.z - w[i]!.z), w[i]!.kind).toBeLessThan(1e-4));
    // … each with a model of its own kind and colour
    const models = new Map<unknown, string>();
    p.things.forEach((d, i) => {
      const name = `${w[i]!.kind} ${['flag', 'rugRoll', 'pennant', 'tuft'].includes(w[i]!.kind) ? w[i]!.tint : ''}`;
      expect(models.get(d.mesh) ?? name).toBe(name);
      models.set(d.mesh, name);
    });
    // one step more, one flag more
    p.e.setAgents([at('x', list(5)), at('y', list(7))]);
    await p.run(2);
    expect(p.wanted.filter((q) => q.kind === 'flag').length).toBe(12);
    expect(p.things.length).toBe(p.wanted.length);
  });

  it('look the way the simulation says; only the flags and the boards of the projects turn with whoever looks', async () => {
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
      let [flags, signs] = [0, 0];
      p.things.forEach((d, i) => {
        const { kind, yaw } = w[i]!;
        if (kind === 'flag') flags++;
        if (kind === 'sign') signs++;
        expect(off(d.yaw, kind === 'flag' || kind === 'sign' ? yaw + orbit.yaw : yaw), `${kind} from ${deg}`).toBeLessThan(1e-4);
      });
      expect(flags).toBe(11);
      expect(signs).toBe(1);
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

  it('opens closer to the middle than the whole island is seen from, also when the page is laid out later; back is the whole island', async () => {
    const whole = new Park();
    const p = new Park({ opening: true });
    expect(p.e.getScale() / whole.e.getScale()).toBeCloseTo(1.45, 5);
    const late = new Park({ opening: true }, fakeCanvas(new Map(), 0, 0));
    Object.assign(late.canvas, { clientWidth: 1424, clientHeight: 861 });
    late.e.resize();
    expect(late.e.getScale()).toBeCloseTo(p.e.getScale(), 5);
    // it grows with its window as long as nobody has looked elsewhere …
    const small = new Park({ opening: true }, fakeCanvas(new Map(), 944, 520));
    Object.assign(small.canvas, { clientWidth: 1424, clientHeight: 861 });
    small.e.resize();
    expect(small.e.getScale()).toBeCloseTo(p.e.getScale(), 5);
    expect(small.e.getPose()).toEqual(p.e.getPose());
    // … and stays what somebody made of it
    small.e.setPose({ scale: small.e.getScale() * 1.2 }, 0);
    const own = small.e.getScale();
    Object.assign(small.canvas, { clientWidth: 1200, clientHeight: 800 });
    small.e.resize();
    expect(small.e.getScale()).toBeCloseTo(own, 5);
    p.e.resetView();
    await p.run(4);
    expect(p.e.getScale()).toBeCloseTo(whole.e.getScale(), 5);
  });
  it('a breath of wind moves the crowns and the pond, in no more pictures than somebody at work gets; before and after it they are as they were built', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(1);
    expect(card.sway).toBeNull();
    const { wind } = p.e.sim.plays;
    (wind as unknown as { from: number }).from = p.e.sim.t;
    expect(wind.blows).toBe(true);
    let far = 0;
    const n = card.pictures.length;
    await p.run(2, () => (far = Math.max(far, ...(card.sway ?? [0]).filter((_, i) => i % 4 === 0))));
    expect(card.pictures.length - n).toBeGreaterThan(20);
    expect(card.pictures.length - n).toBeLessThan(28);
    expect(far).toBeGreaterThan(0.03);
    expect(far).toBeLessThan(0.6);
    for (let i = 0; i < 10 && wind.blows; i++) await p.run(1);
    await p.run(1);
    expect(wind.blows).toBe(false);
    expect(card.sway).toBeNull();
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

describe('going home (V012 D3)', () => {
  const MIN = 60_000;
  const free = (id: string, ago: number, p: Partial<AgentSnapshot> = {}): AgentSnapshot => at(id, { status: 'idle', activity: 'none', statusSince: now() - ago, lastActivityAt: now() - ago, ...p });
  const here = (p: Park): string[] => [...p.e.sim.actors.values()].filter((a) => !a.leaving).map((a) => a.id).sort();

  it('who has had nothing to do for as long as the setting says walks out by the way out, when the time has come', async () => {
    const p = new Park({ leaveMinutes: 30 });
    p.e.setAgents([at('x'), free('f', 29 * MIN)]);
    await p.run(3);
    expect(here(p)).toEqual(['f', 'x']);
    const f = p.a('f');
    // nothing is told to the engine in the meantime: it wakes for it by itself
    await dom.advance(55_000);
    expect(f.leaving).toBe(false);
    await dom.advance(3_000);
    expect(f.leaving).toBe(true);
    expect(here(p)).toEqual(['x']);
    const [ox, oz] = PARK_MAP.exit!.outside;
    let [last, faded] = [{ x: f.x, z: f.z }, 0];
    for (let i = 0; i < 60 * 60 && p.e.sim.actors.has(f.id); i++) {
      await p.run(1 / 60);
      last = { x: f.x, z: f.z };
      const d = p.e.sim.actors.has(f.id) ? p.drawn(f) : undefined;
      if (d) {
        // what the simulation says of the paper is what the card is given
        expect(d.fade).toBeCloseTo(f.wash, 5);
        faded = Math.max(faded, d.fade);
      }
    }
    expect(p.e.sim.actors.has(f.id)).toBe(false);
    expect(Math.hypot(last.x - ox, last.z - oz)).toBeLessThan(0.2);
    expect(faded).toBeGreaterThan(0.7);
    // and they are back by the arch with the next thing to do
    p.e.setAgents([at('x'), at('f')]);
    // outside the arch, still paper
    const [gx, gz] = PARK_MAP.gate!.outside;
    expect(Math.hypot(p.a('f').x - gx, p.a('f').z - gz)).toBeLessThan(0.01);
    expect(p.a('f').wash).toBe(1);
    const fades: number[] = [];
    await p.run(4, () => {
      const d = p.drawn(p.a('f'));
      if (d) fades.push(d.fade);
    });
    expect(fades[0]).toBeGreaterThan(0.8);
    expect(fades.at(-1)).toBe(0);
    expect(Math.hypot(p.a('f').x - gx, p.a('f').z - gz)).toBeGreaterThan(1);
  });

  it('who is over the time when the park opens is simply not there', async () => {
    const p = new Park({ leaveMinutes: 30 });
    p.e.setAgents([at('x'), free('f', 31 * MIN), free('g', 12 * MIN)]);
    expect(here(p)).toEqual(['g', 'x']);
    await p.run(1);
    expect(here(p)).toEqual(['g', 'x']);
    expect(p.people.length).toBe(2);
  });

  it('nobody goes who has something to say or somebody to look after, and nobody at all when the setting is to stay', async () => {
    const long = 300 * MIN;
    const people = [
      free('unread', long, { status: 'done', delivery: { at: now() - long, durationSec: 5, edits: 1, commands: 0 } }),
      at('asks', { ...(waiting as Partial<AgentSnapshot>), statusSince: now() - long }),
      at('failed', { status: 'error', activity: 'none', statusSince: now() - long }),
      free('lead', long),
      at('helper', { kind: 'subagent', parentId: 'lead' }),
      at('works', { statusSince: now() - long }),
      free('free', long)
    ];
    const p = new Park({ leaveMinutes: 10 });
    p.e.setAgents(people);
    expect(here(p)).toEqual(['asks', 'failed', 'helper', 'lead', 'unread', 'works']);
    for (const minutes of [0, undefined]) {
      const q = new Park({ leaveMinutes: minutes });
      q.e.setAgents(people);
      expect(here(q)).toEqual(['asks', 'failed', 'free', 'helper', 'lead', 'unread', 'works']);
    }
  });

  it('counts for colleagues without a session by when they last worked', async () => {
    const dir = staff('near', 'far', 'never');
    (dir.staff[0] as { lastWorkedAt?: number }).lastWorkedAt = now() - 20 * MIN;
    (dir.staff[1] as { lastWorkedAt?: number }).lastWorkedAt = now() - 200 * MIN;
    const p = new Park({ leaveMinutes: 30 });
    p.e.setStaff(dir);
    p.e.setAgents([at('x')]);
    expect(here(p)).toEqual([residentId('near'), 'x'].sort());
    const q = new Park({ leaveMinutes: 0 });
    q.e.setStaff(dir);
    q.e.setAgents([at('x')]);
    expect(here(q)).toEqual([residentId('far'), residentId('near'), residentId('never'), 'x'].sort());
    // ten minutes later the one who was near has gone as well
    await dom.advance(10 * MIN + 1000);
    expect(here(p)).toEqual(['x']);
  });

  it('follows the setting when it is changed, at once', async () => {
    const p = new Park({ leaveMinutes: 0 });
    p.e.setAgents([at('x'), free('f', 45 * MIN)]);
    await p.run(1);
    expect(here(p)).toEqual(['f', 'x']);
    p.e.setOptions({ leaveMinutes: 120 });
    expect(here(p)).toEqual(['f', 'x']);
    p.e.setOptions({ leaveMinutes: 30 });
    expect(here(p)).toEqual(['x']);
    // (they walk: the park is open)
    expect(p.a('f').leaving).toBe(true);
    p.e.setOptions({ leaveMinutes: 0 });
    await p.run(0.1);
    expect(here(p)).toContain('f');
  });

  it('makes no picture for the wait, and leaves no timer behind', async () => {
    const p = new Park({ leaveMinutes: 30, reducedMotion: true });
    p.e.setAgents([at('x', { activity: 'thinking' }), free('f', 0)]);
    await p.run(2);
    const made = card.pictures.length;
    await dom.advance(29 * MIN);
    dom.frame();
    expect(card.pictures.length - made).toBeLessThan(3);
    expect(here(p)).toEqual(['f', 'x']);
    p.e.destroy();
    await dom.advance(5 * MIN);
    expect(card.pictures.length - made).toBeLessThan(3);
  });

  it('is not for the widget', () => {
    const p = new Park({ leaveMinutes: 10, widget: true });
    p.e.setAgents([at('x'), free('f', 600 * MIN)]);
    expect(here(p)).toEqual(['f', 'x']);
  });
});

describe('nobody watches (V012, when the island is alive)', () => {
  it('news that change nothing on the island cost no picture while nobody watches', async () => {
    const h = page();
    const p = new Park({ pointerInput: true });
    const since = now();
    const people = (text: string): AgentSnapshot[] => ['x', 'y'].map((id) => at(id, { statusSince: since, liveText: { text, at: now(), kind: 'text' } }));
    p.e.setAgents(people('0'));
    await p.run(20);
    h.say(h.win, 'blur');
    await p.run(4);
    const made = card.pictures.length;
    for (let i = 1; i <= 40; i++) {
      p.e.setAgents(people(`${i}`));
      await p.run(0.1);
    }
    // the first one may be compared with nothing yet
    expect(card.pictures.length - made).toBeLessThanOrEqual(1);
  });
  it('a new state while nobody watches is there at once: a few pictures, not a glide', async () => {
    const h = page();
    const p = new Park({ pointerInput: true });
    p.e.setAgents([at('x'), at('y')]);
    await p.run(20);
    h.say(h.win, 'blur');
    await p.run(4);
    const made = card.pictures.length;
    p.e.setAgents([at('x', { status: 'error', activity: 'none', lastError: 'no' }), at('y')]);
    await p.run(10);
    // it is shown, and its word goes again
    expect(card.pictures.length - made).toBeGreaterThanOrEqual(2);
    expect(card.pictures.length - made).toBeLessThanOrEqual(6);
    const still = card.pictures.length;
    await p.run(30);
    expect(card.pictures.length).toBe(still);
  });
  type Hears = Record<string, ((e: unknown) => void)[]>;
  /** the window and the page can be told that they lost the focus, or cannot be seen */
  const page = (): { win: Hears; doc: Hears; say: (on: Hears, type: string) => void } => {
    const [win, doc]: [Hears, Hears] = [{}, {}];
    const hear = (on: Hears) => ({ addEventListener: (t: string, f: (e: unknown) => void) => void (on[t] ??= []).push(f), removeEventListener: (t: string, f: (e: unknown) => void) => void (on[t] = (on[t] ?? []).filter((g) => g !== f)) });
    Object.assign(window, hear(win));
    Object.assign(document, hear(doc), { hasFocus: () => true });
    return { win, doc, say: (on, type) => (on[type] ?? []).forEach((f) => f({ type, timeStamp: performance.now() })) };
  };
  const walker = async (p: Park): Promise<Actor> => {
    p.e.setAgents([at('x')]);
    await p.run(3);
    p.e.setAgents([at('x'), at('n')]);
    await p.run(3);
    const n = p.a('n');
    expect(n.outside).toBe(false);
    expect(n.v).toBeGreaterThan(1);
    return n;
  };

  it('the window loses the focus: within three seconds everybody stands, and no picture is made any more', async () => {
    const h = page();
    const p = new Park({ pointerInput: true });
    const n = await walker(p);
    h.say(h.win, 'blur');
    expect(p.e.sim.watching).toBe(false);
    await p.run(2.95);
    expect(p.e.sim.moving).toBe(false);
    expect(p.e.sim.life(now())).toBe('none');
    expect(n.spot).toBeNull();
    await p.run(0.5);
    const made = card.pictures.length;
    const where = [n.x, n.z];
    await p.run(60);
    expect(card.pictures.length).toBe(made);
    expect(dom.rafs.size).toBe(0);
    expect([n.x, n.z]).toEqual(where);
    // back in front: on they go
    h.say(h.win, 'focus');
    expect(p.e.sim.watching).toBe(true);
    await p.run(1);
    expect(card.pictures.length).toBeGreaterThan(made + 30);
    expect(Math.hypot(n.x - where[0]!, n.z - where[1]!)).toBeGreaterThan(0.5);
  });

  it('loses the focus while everybody rests: who comes three seconds later is in place at once, nobody is seen on the way', async () => {
    const h = page();
    const p = new Park({ pointerInput: true });
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([]);
    await p.run(20);
    expect(p.e.sim.moving).toBe(false);
    expect(p.e.sim.life(now())).toBe('none');
    h.say(h.win, 'blur');
    await p.run(3.1);
    p.e.setAgents([at('n')]);
    expect(p.a('n').spot).not.toBeNull();
    expect(p.a('n').spot).toBe(p.a('n').home);
    expect(p.e.sim.moving).toBe(false);
    await p.run(1);
    const made = card.pictures.length;
    await p.run(20);
    expect(card.pictures.length).toBe(made);
  });

  it('the window cannot be seen: the same, and seen again it goes on', async () => {
    const h = page();
    const p = new Park({ pointerInput: true });
    const n = await walker(p);
    Object.assign(document, { hidden: true });
    h.say(h.doc, 'visibilitychange');
    expect(p.e.sim.watching).toBe(false);
    // (no picture is asked for while it cannot be seen, so no time passes for them either)
    const made = card.pictures.length;
    const where = [n.x, n.z];
    await p.run(30);
    expect(card.pictures.length).toBe(made);
    expect([n.x, n.z]).toEqual(where);
    Object.assign(document, { hidden: false });
    h.say(h.doc, 'visibilitychange');
    expect(p.e.sim.watching).toBe(true);
    await p.run(12);
    expect(n.spot).toBe(n.home);
  });

  it('back after ten minutes somebody waves, after nine nobody does', async () => {
    for (const [min, waves] of [[9, 0], [10, 1]] as const) {
      const h = page();
      const p = new Park({ pointerInput: true });
      p.e.setAgents([at('x', { status: 'idle', activity: 'none', statusSince: 0 }), at('n')]);
      await p.run(20);
      const said = vi.spyOn(p.e.sim, 'welcome');
      h.say(h.win, 'blur');
      const made = card.pictures.length;
      await p.run(4);
      vi.setSystemTime(Date.now() + min * 60_000);
      h.say(h.win, 'focus');
      expect(said.mock.calls.length, `${min} min`).toBe(waves);
      if (waves) expect(said.mock.calls[0]![0]).toBeCloseTo(p.e.orbit.yaw + Math.PI / 4, 6);
      await p.run(1);
      expect(card.pictures.length).toBeGreaterThan(made);
      p.e.destroy();
    }
  });

  it('a window that opens behind another one is not watched from the start', () => {
    page();
    Object.assign(document, { hasFocus: () => false });
    const p = new Park({ pointerInput: true });
    expect(p.e.sim.watching).toBe(false);
  });

  it('is not so for the widget and the second screen: they play on', async () => {
    for (const o of [{ widget: true, pointerInput: true }, { pointerInput: true, playsUnfocused: true }, { pointerInput: false }]) {
      const h = page();
      Object.assign(document, { hasFocus: () => false });
      const p = new Park(o);
      expect(p.e.sim.watching).toBe(true);
      h.say(h.win, 'blur');
      Object.assign(document, { hidden: false });
      expect(p.e.sim.watching).toBe(true);
    }
  });

  it('a mark over a head does not count the minutes: no picture for the clock alone; the widget says how long, and has one', async () => {
    const minutes = async (widget: boolean): Promise<number> => {
      page();
      Object.assign(document, { hasFocus: () => false });
      const p = new Park({ widget, pointerInput: !widget });
      p.e.setAgents([at('x', { status: 'waiting', waiting: { reason: 'permission', certain: true } })]);
      await p.run(100);
      const n = card.pictures.length;
      await p.run(130);
      return card.pictures.length - n;
    };
    expect(await minutes(false)).toBe(0);
    expect(await minutes(true)).toBeGreaterThan(0);
  }, 60_000);

  it('pastimes are for the window that is looked at; on the second screen a stroll is all there is, as before', () => {
    const wide = (p: Park): boolean => (p.e.sim as unknown as { plays: { pastimes: { wide: boolean } } }).plays.pastimes.wide;
    page();
    expect(wide(new Park({ pointerInput: true }))).toBe(true);
    expect(wide(new Park({ pointerInput: false }))).toBe(false);
  });

  it('the pointer over the picture says that somebody looks closely, and nobody moves because of it', async () => {
    const h = page();
    const canvas = fakeCanvas(new Map(), 1424, 861);
    const hears: Hears = {};
    Object.assign(canvas, { addEventListener: (t: string, f: (e: unknown) => void) => void (hears[t] ??= []).push(f), removeEventListener: () => undefined, style: {}, tabIndex: 0, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1424, height: 861 }) });
    const e = new ParkEngine({ canvas, scene: 'office', locale: 'en', reducedMotion: true } as never);
    open.push(e);
    e.setAgents([at('x', { activity: 'thinking' })]);
    for (let i = 0; i < 120; i++) await dom.wakeAfter(1000 / 60);
    expect(e.sim.attended(now())).toBe(false);
    h.say(hears, 'pointermove');
    expect(e.sim.attended(now())).toBe(true);
    expect(e.sim.attended(now() + 29_000)).toBe(true);
    expect(e.sim.attended(now() + 30_000)).toBe(false);
    expect(e.sim.moving).toBe(false);
  });
});

describe('a place to sit under the pointer (V012 D4)', () => {
  it('is found where nothing else is: the basket on a blanket is the basket, the cloth beside it is a seat', async () => {
    const p = new Park();
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([at('x')]);
    await p.run(2);
    const touches: { kind: string; index: number; x: number; y: number; z: number; r: number }[] = [];
    p.e.sim.touches(touches as never);
    const at2 = (t: { x: number; y: number; z: number }): [number, number] => {
      const [x, y] = p.e.orbit.toScreen(t.x, t.y, t.z);
      return [x, y];
    };
    const basket = touches.find((t) => t.kind === 'basket' && t.index === 0)!;
    const over = p.e.pick(...at2(basket)) as { kind: string; touch?: { kind: string; index: number } };
    expect(over.touch).toMatchObject({ kind: 'basket', index: 0 });
    const cloth = touches.filter((t) => t.kind === 'perch' && t.index === 3).sort((a, b) => Math.hypot(b.x - basket.x, b.z - basket.z) - Math.hypot(a.x - basket.x, a.z - basket.z))[0]!;
    const seat = p.e.pick(...at2(cloth)) as { kind: string; touch?: { kind: string; index: number } };
    expect(seat.touch).toMatchObject({ kind: 'perch', index: 3 });
    // a bench as well, and my own seat
    for (const index of [0, 1, 2, 7]) {
      const t = touches.find((q) => q.kind === 'perch' && q.index === index)!;
      const h = p.e.pick(...at2(t)) as { kind: string; touch?: { kind: string; index: number } };
      if (h.kind === 'touch') expect(h.touch!.kind === 'perch' ? h.touch!.index : -1, `${index}`).toBe(index);
      else expect(h.kind, `${index}`).toBe('person');
    }
  });
});

describe('how many pictures (V012, when the island is alive: as it was)', () => {
  const made = async (p: Park, sec: number): Promise<number> => {
    const before = card.pictures.length;
    await p.run(sec);
    return (card.pictures.length - before) / sec;
  };
  it('at most twelve a second while people only do something where they are', async () => {
    const p = new Park();
    p.e.setAgents([at('x'), at('y'), at('z', { activity: 'thinking' })]);
    await p.run(10);
    expect(p.e.sim.moving).toBe(false);
    const rate = await made(p, 10);
    expect(rate).toBeGreaterThan(5);
    expect(rate).toBeLessThanOrEqual(12.2);
  });
  it('every one of the display while somebody walks: in by the arch, and out by the way out', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(10);
    p.e.setAgents([at('x'), at('n')]);
    await p.run(0.2);
    expect(await made(p, 0.4)).toBeGreaterThan(58);
    expect(p.a('n').v).toBeGreaterThan(0);
    // on from the arch
    await p.run(2);
    expect(await made(p, 1.5)).toBeGreaterThan(58);
    expect(p.a('n').v).toBeGreaterThan(1);
    // somebody who goes
    await p.run(12);
    p.e.setAgents([at('x')]);
    await p.run(3);
    expect(await made(p, 2)).toBeGreaterThan(58);
  });
  it('none at all when nobody is there, and when those who are have nothing to do and stay where they are', async () => {
    const p = new Park();
    p.e.setAgents([]);
    await p.run(3);
    expect(await made(p, 30)).toBe(0);
    expect(dom.rafs.size).toBe(0);
    const q = new Park({ reducedMotion: true });
    q.e.setAgents([at('a', { status: 'idle', activity: 'none', statusSince: now() - 600_000 }), at('b', { status: 'idle', activity: 'none', statusSince: now() - 600_000 })]);
    await q.run(3);
    expect(await made(q, 30)).toBe(0);
  });
});

/** While nothing moves the park looks at the clock once a second, and its own time all but stands still. */
describe('waits on a quiet island take as long as they say', () => {
  interface Inside {
    pastimes: { only: string };
    ducks: { list: { mode: string }[] };
    stroll(a: Actor): boolean;
    naps(a: Actor): boolean;
    chains: { leaf: { a: Actor; part: string } | null; flock: unknown; crumbs: unknown[]; lone: { bird: { mode: string } } | null; beg: { duck: number } | null; perchAt: number | null; rnd: () => number };
  }
  const inside = (p: Park): Inside => (p.e.sim as unknown as { plays: Inside }).plays;
  const wake = (p: Park): void => (p.e as unknown as { wake(): void }).wake();
  /** the window that is looked at, with these colleagues in it who do nothing of their own accord */
  async function quiet(...ids: string[]): Promise<Park> {
    Object.assign(window, { addEventListener: () => undefined, removeEventListener: () => undefined });
    Object.assign(document, { addEventListener: () => undefined, removeEventListener: () => undefined, hasFocus: () => true });
    const p = new Park({ pointerInput: true });
    p.e.setAgents([]);
    p.e.setStaff(staff(...ids));
    p.e.setMe({ name: 'me', present: true } as never);
    inside(p).pastimes.only = 'sapling';
    await p.run(20);
    return p;
  }
  /** seconds until it is so, `max` at most; how many pictures were made on the way */
  async function until(p: Park, max: number, done: () => boolean): Promise<{ s: number; pictures: number }> {
    const [t0, n] = [now(), card.pictures.length];
    for (let i = 0; i < max * 60 && !done(); i++) await p.run(1 / 60);
    expect(done(), `within ${max} s`).toBe(true);
    return { s: (now() - t0) / 1000, pictures: card.pictures.length - n };
  }
  const luck = (p: Park, ...u: number[]): void => {
    let i = 0;
    inside(p).chains.rnd = () => u[i++ % u.length]!;
  };
  it('a bird that sits there alone', async () => {
    const p = await quiet();
    const c = inside(p).chains;
    c.perchAt = 0;
    await until(p, 5, () => c.lone !== null);
    const { s } = await until(p, 130, () => c.lone === null);
    expect(s).toBeGreaterThan(PERCH_STAYS_S[0] - 2);
    expect(s).toBeLessThan(PERCH_STAYS_S[1] + 10);
  });
  it('a stop on a stroll', async () => {
    const p = await quiet('p1');
    const a = p.a(residentId('p1'));
    expect(inside(p).stroll(a)).toBe(true);
    wake(p);
    const stands = (): boolean => a.play?.kind === 'stroll' && a.play.part === 1 && a.spot !== null;
    let n = 0;
    for (; n < 3; n++) {
      await until(p, 40, () => stands() || !a.play);
      if (!a.play) break;
      const { s } = await until(p, 20, () => !stands());
      expect(s).toBeGreaterThan(1.5);
      expect(s).toBeLessThan(6);
    }
    expect(n).toBeGreaterThan(0);
    await until(p, 60, () => !a.play);
  });
  it('crumbs, with birds and without', async () => {
    for (const birds of [true, false]) {
      const p = await quiet('p1', 'p2');
      const c = inside(p).chains;
      luck(p, ...(birds ? [0.8, 0.3, 0.6, 0.1, 0.95, 0.45] : [0.99]));
      p.e.sim.touch('basket', 1, 0, 0);
      wake(p);
      await until(p, 200, () => c.crumbs.length > 0);
      if (birds) {
        expect((await until(p, 60, () => c.flock !== null)).s).toBeLessThan(BIRDS_AFTER_S[1] + 25);
        expect((await until(p, 60, () => c.flock === null)).s).toBeLessThan(BIRDS_STAY_S[1] + 3);
      }
      expect((await until(p, CRUMBS_S + 10, () => c.crumbs.length === 0)).s).toBeLessThan(CRUMBS_S + 5);
    }
  }, 30_000);
  it('a leaf in the hair of somebody asleep: it wakes them, or falls off in the end', async () => {
    for (const wakes of [true, false]) {
      const p = await quiet(...(wakes ? Array.from({ length: 9 }, (_, i) => `p${i}`) : []));
      if (!wakes) {
        p.e.setAgents(Array.from({ length: 6 }, (_, i) => at(`r${i}`, { status: 'resting', activity: 'none', statusSince: 0 })));
        await p.run(40);
      }
      const { chains: c } = inside(p);
      luck(p, 0.3);
      p.e.sim.touch('tree', 0, TREE.x, TREE.z);
      wake(p);
      expect(c.leaf).not.toBeNull();
      const { a } = c.leaf!;
      await until(p, 5, () => c.leaf!.part === 'on');
      const { s } = await until(p, LEAF_ON_S + 5, () => (wakes ? !inside(p).naps(a) : c.leaf?.part !== 'on'));
      expect(s).toBeGreaterThan(wakes ? WAKE_S[0] - 1 : LEAF_ON_S - 1);
      expect(s).toBeLessThan(wakes ? WAKE_S[1] + 3 : LEAF_ON_S + 3);
    }
  }, 30_000);
  it('a duck that stands before somebody and asks costs no more than somebody who works', async () => {
    const p = await quiet('p1', 'p2', 'p3');
    const { chains: c, ducks, pastimes } = inside(p);
    pastimes.only = 'feed';
    luck(p, 0.1);
    let [asks, pictures, last, since] = [0, 0, 0, 0];
    for (let i = 0; i < 400 * 60 && asks < 180; i++) {
      await p.run(1 / 60);
      // (it has come ashore and turned to them a second ago, and nobody walks)
      const stands = c.beg !== null && ducks.list[c.beg.duck]!.mode === 'ask' && [...p.e.sim.actors.values()].every((a) => !a.way.length);
      since = stands ? since + 1 : 0;
      if (since > 60) {
        asks++;
        pictures += card.pictures.length - last;
      }
      last = card.pictures.length;
    }
    expect(asks).toBeGreaterThan(60);
    expect(pictures / (asks / 60)).toBeLessThanOrEqual(13);
  }, 30_000);
});

describe('what the island remembers (V012 G)', () => {
  const memory = (): ParkMemory => usedMemory(60, now(), [{ staffId: 'p-x', project: 'p' }]);
  const park = (o: { widget?: boolean; reducedMotion?: boolean; pointerInput?: boolean; memory?: ParkMemory | null } = {}): Park => {
    Object.assign(window, { addEventListener: () => undefined, removeEventListener: () => undefined });
    Object.assign(document, { addEventListener: () => undefined, removeEventListener: () => undefined, hasFocus: () => true });
    return new Park({ pointerInput: true, ...o });
  };
  const hung = (p: Park): Seen[] => PHOTO_LINE.flatMap((q) => p.things.filter((d) => Math.hypot(d.x - q.x, d.z - q.z) < 1e-3));

  it('six photos hang there, one after the other, and none is made twice', async () => {
    const p = park({ memory: memory() });
    p.e.setAgents([at('x')]);
    await p.run(4);
    const many = (card.pictures as Seen[][]).map((l) => PHOTO_LINE.filter((q) => l.some((d) => Math.hypot(d.x - q.x, d.z - q.z) < 1e-3)).length);
    expect(many.at(-1)).toBe(6);
    // (one picture is drawn unseen in between)
    many.slice(1).forEach((n, i) => expect(n - many[i]!).toBeLessThan(3));
    expect(many[0]).toBeLessThan(2);
    const { made } = card;
    await p.run(3);
    expect(card.made).toBe(made);
    expect(new Set(hung(p).map((d) => d.mesh)).size).toBe(6);
  });
  it('with less motion all six come as well, and then nothing more is drawn', async () => {
    const p = park({ memory: memory(), reducedMotion: true });
    p.e.setAgents([at('x')]);
    await p.run(4);
    expect(hung(p)).toHaveLength(6);
    const n = card.pictures.length;
    await p.run(3);
    expect(card.pictures.length).toBe(n);
  });
  it('a new photo: the oldest one is taken down and given back, the others only move on', async () => {
    const m = memory();
    const p = park({ memory: m });
    p.e.setAgents([at('x')]);
    await p.run(4);
    const before = hung(p).map((d) => d.mesh);
    const { made } = card;
    p.e.setOptions({ memory: addPhoto(m, { ...m.photos[0]!, id: 'zzzzzzzz-00000001', at: now() }).memory });
    await p.run(2);
    const after = hung(p).map((d) => d.mesh);
    expect(after).toHaveLength(6);
    expect(after.slice(1)).toEqual(before.slice(0, 5));
    expect(card.freed).toEqual([before[5]]);
    expect(card.made).toBe(made + 1);
    p.e.setOptions({ memory: null });
    await p.run(1);
    expect(hung(p)).toHaveLength(0);
    expect(card.freed).toHaveLength(7);
  });
  it('a photo is found under the pointer, and a click on it asks the page for it', async () => {
    const m = memory();
    const p = park({ memory: m, reducedMotion: true });
    p.e.setAgents([at('x')]);
    await p.run(4);
    const got: string[] = [];
    p.e.on('openPhoto', (id) => void got.push(id));
    const list: { kind: string; index: number; x: number; y: number; z: number }[] = [];
    p.e.sim.touches(list as never);
    let found = 0;
    for (const t of list.filter((q) => q.kind === 'photo')) {
      const [x, y] = p.e.orbit.toScreen(t.x, t.y, t.z);
      const h = p.e.pick(x, y) as { kind: string; touch?: { kind: string; index: number } } | null;
      // (somebody may stand in front of one)
      if (h?.touch?.kind !== 'photo') continue;
      found++;
      expect(h.touch.index).toBe(t.index);
      (p.e as unknown as { touch(h: unknown, e: unknown): void }).touch(h, { clientX: x, clientY: y });
      expect(got.pop()).toBe(p.e.sim.photos[t.index]!.id);
    }
    expect(found).toBeGreaterThan(3);
  });
  it('is not for the widget and the second screen: nothing hangs there, and nothing is told', async () => {
    for (const o of [{ widget: true }, { pointerInput: false }]) {
      const p = park({ ...o, memory: memory() });
      const told = vi.fn();
      p.e.on('remembered', told);
      p.e.setAgents([at('x')]);
      await p.run(10);
      expect(hung(p)).toHaveLength(0);
      expect(p.things.length).toBe(p.wanted.length);
      expect(p.e.sim.photos).toHaveLength(0);
      p.e.destroy();
      expect(told).not.toHaveBeenCalled();
    }
  });
  it('what is new is told a few times a minute at most, and the last of it when the park is closed', async () => {
    let m = memory();
    const p = park({ memory: m });
    const told: MemoryNote[][] = [];
    p.e.on('remembered', (notes) => {
      told.push(notes);
      m = applyNotes(m, notes, now());
      p.e.setOptions({ memory: m });
    });
    p.e.setAgents([at('x')]);
    await p.run(3);
    expect(told).toHaveLength(0);
    await p.run(3);
    expect(told).toHaveLength(1);
    expect(told[0]!.map((n) => n.kind)).toEqual(expect.arrayContaining(['came', 'zone']));
    await p.run(60);
    expect(told.length).toBeLessThan(5);
    expect(told.flat().filter((n) => n.kind === 'seat')).toHaveLength(1);
    p.e.setAgents([at('x'), at('y')]);
    await p.run(2.5);
    const before = told.length;
    p.e.destroy();
    expect(told.length).toBe(before + 1);
    expect(told.at(-1)!.some((n) => n.kind === 'came' && n.staffId === 'p-y')).toBe(true);
    await dom.advance(20_000);
    expect(told.length).toBe(before + 1);
  });
  it('emptied: what was not told yet is not told either, and who is here came today', async () => {
    const p = park({ memory: memory() });
    const told: MemoryNote[] = [];
    p.e.on('remembered', (notes) => void told.push(...notes));
    p.e.setAgents([at('x'), at('y')]);
    await p.run(3);
    p.e.setAgents([at('x')]);
    await p.run(1);
    expect(told).toEqual([]);
    p.e.setOptions({ memory: emptyParkMemory() });
    const from = now();
    await p.run(20);
    expect(told.filter((n) => n.kind === 'came')).toEqual([{ kind: 'came', staffId: 'p-x', at: expect.any(Number) as number, with: [] }]);
    expect(told.every((n) => !('at' in n) || n.at >= from)).toBe(true);
  });
  it('coming back with nothing new to be seen, it asks for no picture; and telling makes none', async () => {
    const m = memory();
    const p = park({ memory: m, reducedMotion: true });
    p.e.setAgents([at('a', { status: 'idle', activity: 'none', statusSince: now() - 600_000 })]);
    await p.run(12);
    const made = card.pictures.length;
    const told = vi.fn();
    p.e.on('remembered', told);
    p.e.setOptions({ memory: applyNotes(m, [{ kind: 'seen', staffId: 'p-x', at: now() }], now()) });
    await p.run(5);
    expect(card.pictures.length).toBe(made);
    expect(dom.rafs.size).toBe(0);
    // … and with something to see it does
    p.e.setOptions({ memory: addPhoto(m, { ...m.photos[0]!, id: 'zzzzzzzz-00000002', at: now() }).memory });
    await p.run(1);
    expect(card.pictures.length).toBeGreaterThan(made);
  });
  it('null, or none given: as before, without an error', async () => {
    for (const o of [{ memory: null }, {}]) {
      const p = park(o);
      const told = vi.fn();
      p.e.on('remembered', told);
      p.e.setAgents([at('x')]);
      await p.run(8);
      expect(hung(p)).toHaveLength(0);
      p.e.destroy();
      expect(told).not.toHaveBeenCalled();
    }
  });
});

describe('a graphics card that needs half a second for a picture', () => {
  /** as after a movement on such a card: the pictures come as rarely as it needs them to */
  const slow = async (): Promise<Park> => {
    const p = new Park();
    await p.run(3);
    card.slow = 450;
    (p.e as unknown as { breath: { behind: boolean } }).breath.behind = true;
    return p;
  };
  it('the island has come to rest: one more picture or two, not five that become clear bit by bit', async () => {
    const p = await slow();
    p.e.turnBy(1);
    let rest = 0;
    await p.run(12, () => {
      if (p.e.orbit.busy) rest = card.pictures.length;
    });
    expect(rest).toBeGreaterThan(0);
    expect(card.pictures.length - rest).toBeLessThanOrEqual(3);
  });
  it('nobody watches any more: the last picture comes long before the three seconds are over', async () => {
    const p = new Park();
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([]);
    // (while the park opens everybody is at their place at once)
    await p.run(8);
    expect(p.e.sim.walkMe(-6, 5.5)).toBe(true);
    const inside = p.e as unknown as { breath: { behind: boolean }; watch(front: boolean): void; watched: boolean; wake(): void };
    inside.wake();
    await p.run(1);
    card.slow = 450;
    inside.breath.behind = true;
    inside.watched = true;
    inside.watch(false);
    let [n, last] = [card.pictures.length, 0];
    for (let t = 1; t <= 60; t++) {
      await p.run(0.1);
      if (card.pictures.length > n) [n, last] = [card.pictures.length, t / 10];
    }
    expect(p.a('@me').way.length, 'there is still a way to go').toBeGreaterThan(0);
    expect(last).toBeGreaterThan(0);
    expect(last).toBeLessThan(1.5);
  });
});
