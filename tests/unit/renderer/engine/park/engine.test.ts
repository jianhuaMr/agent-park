/**
 * The engine of the park between its simulation and the graphics card, with a card that only writes
 * down what it is given: who and what is in a picture, and what is made while the island moves.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import type { StaffDirectory, StaffInfo } from '../../../../../src/shared/staff';
import type { Drawable } from '../../../../../src/renderer/src/engine/park/render/gpu';
import { ParkEngine } from '../../../../../src/renderer/src/engine/park/engine';
import { residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import { PARK_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';
import { agent, waiting } from './people';

/** one thing of a picture: the object the engine gave, and what it was like then */
interface Seen {
  of: Drawable;
  mesh: unknown;
  person: boolean;
  x: number;
  z: number;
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
      if (!how.unseen) card.pictures.push(list.map((d): Seen => ({ of: d, mesh: d.mesh, person: d.bones !== undefined, x: d.model[12]!, z: d.model[14]!, fade: d.fade ?? 0 })));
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
  constructor(o: { widget?: boolean } = {}) {
    this.e = new ParkEngine({ canvas: fakeCanvas(new Map(), 1424, 861), scene: o.widget ? 'widget' : 'office', locale: 'en', pointerInput: false } as never);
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
