/**
 * What the hand finds in the park, and what the pointer looks like over it: people, things that can be
 * touched, the ground; also when it is not the pointer that moved, but the island under it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { ParkEngine, type Picked } from '../../../../../src/renderer/src/engine/park/engine';
import { crownMeshes, joined } from '../../../../../src/renderer/src/engine/park/art/scenery';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Touch, TouchKind } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { Shape } from '../../../../../src/renderer/src/engine/park/view/shape';
import { FRONT, type Camera } from '../../../../../src/renderer/src/engine/park/render/math';
import { LIDS, PARK_MAP, PILE, POND, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';
import { agent, delivered } from './people';

const card = vi.hoisted(() => ({ pictures: 0 }));
vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    lost = false;
    mesh = (): unknown => ({});
    free(): void {}
    setStill(): void {}
    destroy(): void {}
    render(w: number, h: number, _: unknown, __: unknown, how: { unseen?: boolean }): { w: number; h: number } {
      if (!how.unseen) card.pictures++;
      return { w, h };
    }
  }
}));

const DEG = Math.PI / 180;
const now = (): number => Date.now();
const at = (id: string, p: Partial<AgentSnapshot> = {}): AgentSnapshot => agent(id, { statusSince: now(), lastActivityAt: now(), staffId: `p-${id}`, avatarSeed: 7, ...p });

let dom: FakeLoop;
let open: ParkEngine[] = [];
/** what is on top of the page at a place, if it is not the canvas */
let over: unknown = null;
beforeEach(() => {
  dom = installFakeDom();
  vi.setSystemTime(new Date(2026, 5, 10, 11, 0, 0));
  Object.assign(window, { innerWidth: 1424 });
  card.pictures = 0;
  over = null;
});
afterEach(() => {
  for (const e of open) e.destroy();
  open = [];
  dom.restore();
});

type On = Record<string, ((e: unknown) => void)[]>;
const hears = (on: On): { addEventListener: (type: string, f: (e: unknown) => void) => void; removeEventListener: () => void } => ({ addEventListener: (type, f) => void (on[type] ??= []).push(f), removeEventListener: () => {} });

/** a park with a mouse of its own, 60 pictures a second */
class Park {
  readonly e: ParkEngine;
  readonly canvas: HTMLCanvasElement;
  /** what the page was told */
  readonly told: (string | null)[] = [];
  private readonly on: On = {};
  private readonly page: On = {};
  private x = 0;
  private y = 0;
  constructor(o: { widget?: boolean; reducedMotion?: boolean } = {}) {
    this.canvas = Object.assign(fakeCanvas(new Map(), o.widget ? 260 : 1424, o.widget ? 200 : 861), hears(this.on), { focus: () => {} });
    Object.assign(window, hears(this.page));
    Object.assign(document, { elementFromPoint: () => over ?? this.canvas });
    this.e = new ParkEngine({ canvas: this.canvas, scene: o.widget ? 'widget' : 'office', locale: 'en', reducedMotion: o.reducedMotion } as never);
    this.e.on('hover', (id) => this.told.push(id));
    open.push(this.e);
  }
  async run(sec: number, each?: () => void): Promise<void> {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      await dom.wakeAfter(1000 / 60);
      each?.();
    }
  }
  private send(on: On, type: string, more: object = {}): void {
    const e = { clientX: this.x, clientY: this.y, pointerId: 1, button: 0, buttons: 0, shiftKey: false, ctrlKey: false, deltaMode: 0, deltaY: 0, target: this.canvas, timeStamp: dom.now, preventDefault: () => {}, ...more };
    for (const f of on[type] ?? []) f(e);
  }
  move([x, y]: readonly [number, number], buttons = 0): void {
    [this.x, this.y] = [x, y];
    this.send(this.on, 'pointermove', { buttons });
  }
  press(): void {
    this.send(this.on, 'pointerdown', { buttons: 1 });
  }
  letGo(): void {
    this.send(this.page, 'pointerup');
  }
  wheel(deltaY: number): void {
    this.send(this.on, 'wheel', { deltaY });
  }
  out(): void {
    this.send(this.on, 'pointerleave');
  }
  get cursor(): string {
    return this.canvas.style.cursor ?? '';
  }
  to(x: number, y: number, z: number): [number, number] {
    return this.e.orbit.toScreen(x, y, z);
  }
  pick(x: number, y: number, z: number): Picked | null {
    return this.e.pick(...this.to(x, y, z));
  }
  get touches(): Touch[] {
    const out: Touch[] = [];
    this.e.sim.touches(out);
    return out.map((t) => ({ ...t }));
  }
  a(id: string): Actor {
    return this.e.sim.actors.get(id)!;
  }
  /** the middle of somebody */
  on1(id: string): [number, number] {
    const r = this.e.agentScreenRect(id)!;
    return [r.x + r.width / 2, r.y + r.height * 0.6];
  }
  look(yaw: number, pitch = 34): void {
    this.e.setPose({ yaw: yaw * DEG, pitch: pitch * DEG });
    this.e.step(0);
  }
}
/** a park at rest: nobody works, nobody goes for a walk while it is watched */
async function quiet(...ids: string[]): Promise<Park> {
  const p = new Park({ reducedMotion: true });
  p.e.setAgents(ids.map((id) => at(id)));
  await p.run(3);
  return p;
}
const name = (h: Picked | null): string => (!h ? 'none' : h.kind === 'touch' ? `${h.touch.kind} ${h.touch.index}` : h.kind);

describe('under the pointer', () => {
  it('ducks, wherever they swim, from every side: only what stands before them is found instead', async () => {
    const p = new Park();
    await p.run(1);
    let [ducks, before] = [0, 0];
    for (let sec = 0; sec < 60; sec += 5) {
      await p.run(5);
      for (const pitch of [16, 34, 66]) {
        for (let yaw = 0; yaw < 360; yaw += 30) {
          p.look(yaw, pitch);
          for (const d of p.touches.filter((t) => t.kind === 'duck')) {
            const h = p.pick(d.x, d.y, d.z);
            if (name(h) === `duck ${d.index}`) ducks++;
            else {
              before++;
              // never the water, and never the ground beside it
              expect(h?.kind === 'touch' && (h.touch.kind === 'tree' || h.touch.kind === 'duck'), `${name(h)} at ${sec} s from ${yaw}, ${pitch}`).toBe(true);
              expect(p.e.orbit.near(h!.kind === 'touch' ? h!.touch.x : 0, h!.kind === 'touch' ? h!.touch.z : 0)).toBeGreaterThan(p.e.orbit.near(d.x, d.z));
            }
          }
        }
      }
    }
    expect(ducks).toBeGreaterThan(700);
    expect(before).toBeLessThan(ducks / 5);
  });

  it('the water as far as it reaches, with the very point of it; the dry bank is lawn', async () => {
    const p = await quiet();
    let [wet, dry] = [0, 0];
    for (const yaw of [0, 90, 180, 270]) {
      p.look(yaw);
      for (let a = 0; a < 360; a += 15) {
        const place = (k: number): [number, number] => [POND.x + Math.cos(a * DEG) * POND.rx * k, POND.z + Math.sin(a * DEG) * POND.rz * k];
        const [wx, wz] = place(0.96);
        const [gx, gz] = place(1.05);
        const [w, g] = [p.pick(wx, 0, wz), p.pick(gx, 0, gz)];
        // a crown or a duck in front of it has the word
        if (w?.kind === 'touch' && w.touch.kind === 'pond') {
          wet++;
          expect(Math.hypot(w.x - wx, w.z - wz)).toBeLessThan(1e-6);
        } else expect(name(w)).toMatch(/^(duck|tree)/);
        if (g?.kind === 'ground') dry++;
        else expect(name(g)).toMatch(/^(duck|tree)/);
      }
    }
    expect(wet).toBeGreaterThan(75);
    expect(dry).toBeGreaterThan(75);
  });

  it('every basket, and the pile on my table as long as something lies there', async () => {
    const p = await quiet();
    for (const yaw of [0, 90, 180, 270]) {
      p.look(yaw);
      LIDS.forEach((l, i) => expect(name(p.pick(l.x, l.y, l.z)), `from ${yaw}`).toBe(`basket ${i}`));
      expect(name(p.pick(PILE.x, PILE.y, PILE.z))).not.toMatch(/^folders/);
    }
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([at('x', delivered(now()) as Partial<AgentSnapshot>)]);
    await p.run(1);
    p.look(0);
    expect(p.e.sim.topFolder).toBe('x');
    expect(name(p.pick(PILE.x, PILE.y, PILE.z))).toBe('folders 0');
  });

  it('a tree is all that is drawn of it: the tips of the crown and the trunk, and nothing beside them', async () => {
    const p = await quiet();
    const fir = PARK_MAP.trees.findIndex((t) => t.kind === 'pine');
    const f = PARK_MAP.trees[fir]!;
    for (const yaw of [0, 120, 240]) {
      p.look(yaw);
      expect(name(p.pick(TREE.x, 0.9, TREE.z)), `the big trunk from ${yaw}`).toBe('tree 0');
      expect(name(p.pick(TREE.x, 5.4, TREE.z)), `the big crown from ${yaw}`).toBe('tree 0');
    }
    // the fir on its own, from the side: a cone. As far from its middle as its skirt, at the height of its tip, is air
    p.look(-120);
    const tree = `tree ${fir + 1}`;
    expect(name(p.pick(f.x, 2.45 * f.s, f.z))).toBe(tree);
    const { r } = p.e.orbit.view.cam;
    const beside = (h: number, by: number): string => name(p.pick(f.x + r[0] * by, h * f.s, f.z + r[2] * by));
    expect(beside(0.65, 0.75 * f.s)).toBe(tree);
    expect(beside(2.4, 0.6 * f.s)).not.toBe(tree);
  });

  it('whoever has their whole face behind the trunk is not found there, and has a click that is for the tree', async () => {
    const p = await quiet('x');
    const x = p.a('x');
    p.look(0);
    const { f } = p.e.orbit.view.cam;
    const l = Math.hypot(f[0], f[2]);
    const stand = (by: number, aside: number): void => {
      const { r } = p.e.orbit.view.cam;
      [x.x, x.y, x.z] = [TREE.x + (f[0] / l) * by + r[0] * aside, 0, TREE.z + (f[2] / l) * by + r[2] * aside];
      p.e.step(0);
    };
    const face = (): Picked | null => p.pick(x.x, 1, x.z);
    stand(1.4, 0);
    expect(p.e.hidden(x)).toBe(true);
    expect(name(face())).toBe('tree 0');
    // beside it, and in front of it, they are found
    stand(1.4, 0.7);
    expect(face()).toMatchObject({ kind: 'person', id: 'x' });
    stand(-1.4, 0);
    expect(face()).toMatchObject({ kind: 'person', id: 'x' });
  });

  it('on the small island people, and nothing else that could be touched', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([at('x'), at('y')]);
    await p.run(3);
    expect(p.e.pick(...p.on1('x'))).toMatchObject({ kind: 'person', id: 'x' });
    for (let y = 0; y < 200; y += 10) for (let x = 0; x < 260; x += 10) expect(p.e.pick(x, y)?.kind).not.toBe('touch');
  });
});

describe('the shape of a tree', () => {
  /** looking down by `pitch`, from the front */
  const cam = (pitch: number): Camera => ({ ...FRONT, f: [0, -Math.sin(pitch * DEG), -Math.cos(pitch * DEG)] }) as unknown as Camera;
  it('is met at the height where the line of sight goes in, from above first; a thin trunk is not missed between two slices', () => {
    crownMeshes(PARK_MAP).forEach((c, i) => {
      const s = new Shape(joined(c.mesh, c.hang));
      const t = i ? PARK_MAP.trees[i - 1]! : TREE;
      for (const pitch of [14, 34, 68]) {
        const c0 = cam(pitch);
        const away = 1 / Math.tan(pitch * DEG);
        // the line that goes through the middle of the trunk at this height, given by where it comes down behind it
        for (let y = 0.1; y < 0.6; y += 0.05) expect(s.meets(c0, t.x, t.z - y * away), `tree ${i}, ${y} m up, ${pitch}`).not.toBeNull();
        const top = s.meets(c0, t.x, t.z - 0.9 * 2 * c.y * away * 0.5)!;
        expect(top).toBeGreaterThan(0.3 * c.y);
        // well to the side of everything
        expect(s.meets(c0, t.x + 2 * c.r, t.z)).toBeNull();
        expect(s.meets(c0, t.x, t.z + 2 * c.r)).toBeNull();
      }
    });
  });
});

describe('the pointer', () => {
  it('is a hand over what can be touched and over people, and none over the lawn; for that nothing is painted', async () => {
    const p = await quiet('x');
    p.look(0);
    await p.run(1);
    const n = card.pictures;
    const over1 = (kind: TouchKind): [number, number] => {
      const t = p.touches.find((q) => q.kind === kind)!;
      return p.to(t.x, t.y, t.z);
    };
    const lawn = p.to(1.2, 0, 3.4);
    expect(p.e.pick(...lawn)?.kind).toBe('ground');
    for (const kind of ['tree', 'pond', 'basket', 'duck'] as const) {
      p.move(over1(kind));
      expect(p.cursor, kind).toBe('pointer');
      await p.run(0.2);
      p.move(lawn);
      expect(p.cursor, `the lawn after ${kind}`).toBe('');
      await p.run(0.2);
    }
    // beside the island
    p.move([3, 3]);
    expect(p.cursor).toBe('');
    p.move(over1('pond'));
    p.out();
    expect(p.cursor).toBe('');
    await p.run(1);
    expect(card.pictures).toBe(n);
    expect(p.told).toEqual([]);
    p.move(p.on1('x'));
    expect(p.cursor).toBe('pointer');
    expect(p.told).toEqual(['x']);
  });

  it('closes when it pulls the island, also when it began on something that can be touched', async () => {
    const p = await quiet();
    const pond = p.touches.find((q) => q.kind === 'pond')!;
    const [x, y] = p.to(pond.x + 0.9, 0, pond.z + 0.9);
    p.move([x, y]);
    expect(p.cursor).toBe('pointer');
    p.press();
    p.move([x + 40, y], 1);
    expect(p.cursor).toBe('grabbing');
    p.letGo();
    expect(p.cursor).toBe('');
  });

  /** the pointer rests on x while the arrow keys, or whoever it is, turn the island: what the page hears, picture by picture */
  async function turned(p: Park, by: number): Promise<{ moving: number; hand: string[] }> {
    const hand: string[] = [];
    let moving = 0;
    p.told.length = 0;
    p.e.turnBy(by * DEG);
    await p.run(4, () => {
      if (p.e.orbit.busy) {
        moving++;
        // as long as it moves nobody is looked for: names and hand would flicker
        expect(p.told).toEqual([]);
      }
      hand.push(p.cursor);
    });
    return { moving, hand };
  }

  it('rests, and the island turns under it: once it stands whoever is there now is told, once', async () => {
    const p = new Park();
    p.e.setAgents([at('x')]);
    await p.run(12);
    p.move(p.on1('x'));
    expect(p.told).toEqual(['x']);
    const { moving, hand } = await turned(p, 60);
    expect(moving).toBeGreaterThan(20);
    expect(p.e.pick(...p.on1('x'))).toMatchObject({ kind: 'person', id: 'x' });
    expect(p.told).toEqual([null]);
    expect(p.e.hovered).toBeNull();
    // the hand over the way one was changed at most once
    expect(hand.filter((c, i) => i > 0 && c !== hand[i - 1]).length).toBeLessThan(2);
    // … and back again: there they are
    await turned(p, -60);
    expect(p.told).toEqual(['x']);
  });

  it('rests, and it is still the same person: they are told all the same, and no picture more is made for it', async () => {
    const p = await quiet('x');
    // near enough for the place under the pointer to stay there when the wheel turns
    p.e.setPose({ scale: 4, x: p.a('x').x, y: 0.7, z: p.a('x').z });
    await p.run(1);
    p.move(p.on1('x'));
    await p.run(1);
    p.told.length = 0;
    const n = card.pictures;
    let then = 0;
    p.e.on('hover', () => (then = card.pictures));
    p.wheel(-120);
    await p.run(4);
    expect(p.told).toEqual(['x']);
    expect(p.e.hovered).toBe('x');
    expect(then).toBeGreaterThan(n + 3);
    // the last one there is was made before that
    expect(card.pictures).toBe(then);
  });

  it('holds the island still for a while: nobody is told until it lets go, then once', async () => {
    const p = await quiet('x');
    const to = p.on1('x');
    p.move(to);
    p.press();
    p.told.length = 0;
    p.move([to[0] + 8, to[1]], 1);
    p.move(to, 1);
    await p.run(1.5);
    expect(p.told).toEqual([null]);
    expect(p.cursor).toBe('grabbing');
    p.letGo();
    await p.run(1.5);
    expect(p.e.pick(...to)).toMatchObject({ kind: 'person', id: 'x' });
    expect(p.told).toEqual([null, 'x']);
    expect(p.cursor).toBe('pointer');
  });

  it('pulled the island until somebody came under it: they are told when it stands, not while it rolls', async () => {
    /** 120 px to the right in a third of a second, and until it stands; where x is then */
    const pull = async (from: (p: Park) => readonly [number, number]): Promise<{ p: Park; to: [number, number]; x: [number, number] }> => {
      const p = new Park();
      p.e.setAgents([at('x')]);
      await p.run(12);
      const [x, y] = from(p);
      p.move([x, y]);
      expect(p.e.pick(x, y)?.kind).not.toBe('person');
      p.press();
      for (let i = 1; i <= 20; i++) {
        p.move([x + i * 6, y], 1);
        await p.run(1 / 60);
      }
      p.told.length = 0;
      p.letGo();
      let rolled = 0;
      for (; p.e.orbit.busy; rolled++) {
        expect(p.told).toEqual([]);
        await p.run(1 / 60);
      }
      expect(rolled).toBeGreaterThan(10);
      await p.run(0.5);
      return { p, to: [x + 120, y], x: p.on1('x') };
    };
    const first = await pull((p) => p.to(1.2, 0, 3.4));
    expect(first.p.told).toEqual([]);
    expect(first.p.cursor).toBe(first.p.e.pick(...first.to)?.kind === 'touch' ? 'pointer' : '');
    // the same pull once more, from where the hand is over them in the end
    const { p, to } = await pull(() => [first.x[0] - 120, first.x[1]]);
    expect(p.e.pick(...to)).toMatchObject({ kind: 'person', id: 'x' });
    expect(p.told).toEqual(['x']);
    expect(p.cursor).toBe('pointer');
  });

  it('not on the canvas any more, or under a card of the page: nobody is told', async () => {
    const p = await quiet('x');
    // near enough for them to stay under the pointer when the wheel turns
    p.e.setPose({ scale: 4, x: p.a('x').x, y: 0.7, z: p.a('x').z });
    await p.run(1);
    p.move(p.on1('x'));
    p.out();
    p.told.length = 0;
    p.wheel(-120);
    await p.run(1);
    expect(p.told).toEqual([]);
    p.move(p.on1('x'));
    expect(p.told).toEqual(['x']);
    over = {};
    p.wheel(-120);
    await p.run(1);
    expect(p.e.pick(...p.on1('x'))).toMatchObject({ kind: 'person', id: 'x' });
    expect(p.told).toEqual(['x', null]);
    expect(p.cursor).toBe('');
  });

  it('on the small island too: whether it is on it at all is told again as well', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([at('x'), at('y'), at('z')]);
    await p.run(4);
    const over2: boolean[] = [];
    p.e.on('pointerOverContent', (o) => over2.push(o));
    p.move(p.on1('x'));
    expect(p.told).toEqual(['x']);
    expect(over2).toEqual([true]);
    p.told.length = 0;
    // a whole round: the same person again
    for (let i = 0; i < 4; i++) p.e.turnBy(90 * DEG);
    let moving = 0;
    await p.run(8, () => {
      if (!p.e.orbit.busy) return;
      moving++;
      expect(p.told).toEqual([]);
    });
    expect(moving).toBeGreaterThan(20);
    expect(p.told).toEqual(['x']);
  });
});
