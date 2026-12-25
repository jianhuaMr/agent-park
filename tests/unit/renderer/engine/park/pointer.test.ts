/**
 * What the hand finds in the park, what the pointer looks like over it, and what a click does there:
 * people, things that can be touched, the ground; also when it is not the pointer that moved, but the
 * island under it. And what a drag does that begins on somebody.
 */
import { QueueEngine } from '../../../../../src/renderer/src/engine/park/queue/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../../../src/shared/types';
import { ParkEngine, type Picked } from '../../../../../src/renderer/src/engine/park/engine';
import { crownMeshes, joined } from '../../../../../src/renderer/src/engine/park/art/scenery';
import type { Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Prop, PropKind, Touch, TouchKind } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { Shape } from '../../../../../src/renderer/src/engine/park/view/shape';
import { P } from '../../../../../src/renderer/src/engine/park/art/person';
import { FRONT, turn, type Camera } from '../../../../../src/renderer/src/engine/park/render/math';
import { ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { edge, LIDS, PARK_MAP, PILE, POND, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';
import { agent, delivered, failed, waiting } from './people';

/** what the graphics card was asked for: how many pictures, and of the last one its size and its view */
const card = vi.hoisted(() => ({
  pictures: 0,
  lost: false,
  last: null as null | { w: number; h: number; v: { x: number; y: number; scale: number; dpr: number } },
  /** the parts of the photo: what the camera and everybody on it was when the part was painted; and what was thrown away */
  parts: [] as string[],
  freed: [] as unknown[],
  ended: 0,
  breaks: false,
  /** somebody looked whether it had finished a picture of the window so many times, and heard yes, no, or yes when it was too late to say anything */
  looks: 0,
  spare: 'yes' as 'yes' | 'no' | 'late',
  /** ms it needs for a picture, where the park asks until it has it */
  needs: 0,
  /** so often it was given back the room of the picture */
  rests: 0
}));
vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    get lost(): boolean {
      return card.lost;
    }
    mesh = (): unknown => ({});
    free(m: unknown): void {
      card.freed.push(m);
    }
    /** four parts; `soon`: one a step, else all of them at once */
    *stripes(w: number, h: number, v: NonNullable<typeof card.last>['v'], all: { model: ArrayLike<number>; bones?: ArrayLike<number> }[], how: { thin?: unknown }, got: (s: unknown) => void, soon: boolean): Generator<void, boolean> {
      card.last = { w, h, v: { ...v } };
      try {
        for (let y = 0; y < h; y += h / 4) {
          if (card.lost) return false;
          if (card.breaks) throw new Error('made up');
          card.parts.push(JSON.stringify([v, all.map((d) => [Array.from(d.model), Array.from(d.bones ?? [])]), how.thin]));
          got({ y, h: h / 4, pixels: new Uint8ClampedArray(0) });
          if (soon) yield;
        }
        return true;
      } finally {
        card.ended++;
      }
    }
    mark(again = false): () => boolean {
      const from = performance.now();
      if (again) return () => performance.now() - from >= card.needs;
      return () => {
        card.looks++;
        if (card.spare === 'late') vi.spyOn(performance, 'now').mockReturnValueOnce(performance.now() + 4);
        return card.spare !== 'no';
      };
    }
    setStill(): void {}
    rest(): void {
      card.rests++;
    }
    destroy(): void {}
    render(w: number, h: number, v: { x: number; y: number; scale: number; dpr: number }, _: unknown, how: { unseen?: boolean }): { w: number; h: number } {
      if (!how.unseen) {
        card.pictures++;
        card.last = { w, h, v: { ...v } };
      }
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
  card.pictures = card.ended = card.looks = 0;
  card.lost = card.breaks = false;
  card.spare = 'yes';
  card.needs = 0;
  card.parts = [];
  card.freed = [];
  vi.stubGlobal('ImageData', class {});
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
  /** … and of clicks */
  readonly said: [string, unknown][] = [];
  private readonly on: On = {};
  private readonly page: On = {};
  private readonly doc: On = {};
  readonly small: boolean;
  /** all moves of the pointer go to the canvas, wherever it is */
  taken = false;
  private x = 0;
  private y = 0;
  /** the press before: the system counts how many follow each other quickly at one place */
  private before = { x: NaN, y: NaN, at: 0, n: 0 };
  constructor(o: { widget?: boolean; reducedMotion?: boolean } = {}) {
    this.small = !!o.widget;
    this.canvas = Object.assign(fakeCanvas(new Map(), o.widget ? 260 : 1424, o.widget ? 200 : 861), hears(this.on), {
      focus: () => {},
      setPointerCapture: () => (this.taken = true),
      hasPointerCapture: () => this.taken,
      releasePointerCapture: () => this.untaken()
    });
    Object.assign(window, hears(this.page));
    Object.assign(document, { elementFromPoint: () => over ?? this.canvas, hidden: false, ...hears(this.doc) });
    this.e = new ParkEngine({ canvas: this.canvas, scene: o.widget ? 'widget' : 'office', locale: 'en', reducedMotion: o.reducedMotion } as never);
    this.e.on('hover', (id) => this.told.push(id));
    for (const name of ['select', 'activate', 'follow', 'openDelivery', 'openStaff'] as const) this.e.on(name, (id: string | null) => this.said.push([name, id]));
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
  /** `card`: not on the park, but on something of the page that lies over it */
  press(card = false, how: { button?: number; shiftKey?: boolean } = {}): void {
    // the window hears of it on its way down
    this.send(this.page, 'pointerdown', { buttons: 1 });
    if (card) return;
    const { x, y, before: b } = this;
    const n = dom.now - b.at <= 500 && Math.hypot(x - b.x, y - b.y) <= 4 ? b.n + 1 : 1;
    this.before = { x, y, at: dom.now, n };
    this.send(this.on, 'pointerdown', { buttons: 1, ...how });
    this.send(this.on, 'mousedown', { buttons: 1, detail: n, ...how });
  }
  letGo(how: object = {}): void {
    this.send(this.page, 'pointerup', how);
    this.untaken();
  }
  /** the moves go where the pointer is again, and the canvas is told */
  untaken(): void {
    if (!this.taken) return;
    this.taken = false;
    this.send(this.on, 'lostpointercapture');
  }
  /** the system asks for a menu: after the right button went up, whichever other one is still down */
  asksMenu(): void {
    this.send(this.on, 'contextmenu', { button: 2 });
  }
  /** the window is minimised, or shown again */
  hide(hidden: boolean): void {
    Object.assign(document, { hidden });
    this.send(this.doc, 'visibilitychange');
  }
  click(p: readonly [number, number]): void {
    this.move(p);
    this.press();
    this.letGo();
  }
  /** pulls by 60 px in a tenth of a second and lets go there */
  async pull([x, y]: readonly [number, number]): Promise<void> {
    this.move([x, y]);
    this.press();
    for (let i = 1; i <= 6; i++) {
      this.move([x + i * 10, y], 1);
      await this.run(1 / 60);
    }
    this.letGo();
  }
  /** what the browser says after the second press in time, whatever the two did */
  double(): void {
    this.send(this.on, 'dblclick');
  }
  wheel(deltaY: number): void {
    this.send(this.on, 'wheel', { deltaY });
  }
  out(): void {
    this.send(this.on, 'pointerleave');
  }
  /** the system takes the pointer away */
  lost(): void {
    this.send(this.page, 'pointercancel');
    this.untaken();
  }
  get hand(): readonly [number, number] {
    return [this.x, this.y];
  }
  /** the window is not the one that is worked with any more */
  blur(): void {
    this.send(this.page, 'blur');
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
  props(kind: PropKind): Prop[] {
    const out: Prop[] = [];
    this.e.sim.props(out);
    return out.filter((p) => p.kind === kind).map((p) => ({ ...p }));
  }
  /** a place where the hand finds the first thing of this kind that is not all behind others */
  thing(kind: TouchKind): [number, number] {
    for (const t of this.touches.filter((q) => q.kind === kind)) {
      const [x, y] = this.to(t.x, t.y, t.z);
      for (let i = 0; i < 40; i++) {
        const d = (i / 40) * t.r * this.e.orbit.view.scale;
        const at: [number, number] = [x + Math.cos(i * 2.4) * d, y + Math.sin(i * 2.4) * d];
        const h = this.e.pick(...at);
        if (h?.kind === 'touch' && h.touch.kind === kind && h.touch.index === t.index) return at;
      }
    }
    throw new Error(`no ${kind} to be found`);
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

  it('the basket that is there, and the pile on my table as long as something lies there', async () => {
    const p = await quiet();
    for (const yaw of [0, 90, 180, 270]) {
      p.look(yaw);
      expect(name(p.pick(LIDS[0]!.x, LIDS[0]!.y, LIDS[0]!.z)), `from ${yaw}`).toBe('basket 0');
      // a blanket that is rolled up has none
      LIDS.slice(1).forEach((l) => expect(name(p.pick(l.x, l.y, l.z)), `from ${yaw}`).not.toMatch(/^basket/));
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

  it('rests on somebody for a second and a half: they look up, once, and no picture is made while it waits', async () => {
    const p = await quiet('x');
    p.e.setAgents([at('x', { status: 'idle', activity: 'none', statusSince: 0 })]);
    await p.run(20);
    const notice = vi.spyOn(p.e.sim, 'notice').mockReturnValue(false);
    p.move(p.on1('x'));
    await p.run(1.3);
    // it moves on them: the time begins again
    p.move([p.hand[0] + 1, p.hand[1]]);
    await p.run(0.6);
    expect(notice).not.toHaveBeenCalled();
    const n = card.pictures;
    await p.run(1.2);
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice.mock.calls[0]![0]).toBe('x');
    expect(notice.mock.calls[0]![1]).toBeCloseTo(p.e.orbit.yaw + Math.PI / 4, 6);
    // (nobody looked up: nothing was drawn for it)
    if (p.e.sim.life(now()) === 'none') expect(card.pictures).toBe(n);
    await p.run(5);
    expect(notice).toHaveBeenCalledTimes(1);
    // off again before that: nothing
    p.out();
    p.move(p.on1('x'));
    await p.run(0.5);
    p.out();
    await p.run(3);
    expect(notice).toHaveBeenCalledTimes(1);
    // and the park closes meanwhile
    p.move(p.on1('x'));
    p.e.destroy();
    await p.run(3);
    expect(notice).toHaveBeenCalledTimes(1);
  });

  it('holds the island still for a while: nobody is told until it lets go, then once', async () => {
    const p = await quiet('x');
    const to = p.on1('x');
    const from = [to[0] - 6, to[1]] as const;
    p.move(from);
    expect(p.e.hovered).toBe('x');
    // moved aside: without Shift this one would be lifted
    p.press(false, { shiftKey: true });
    p.told.length = 0;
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

  /** twelve people of whom most have something to say, and some more */
  async function full(o: { widget?: boolean; reducedMotion?: boolean } = {}, n = 12, more: AgentSnapshot[] = []): Promise<Park> {
    const p = new Park(o);
    const states: Partial<AgentSnapshot>[] = [waiting, delivered(now() - 60_000), failed, {}];
    p.e.setAgents([...Array.from({ length: n }, (_, i) => at(`a${i}`, { displayName: `Somebody ${i}`, ...states[i % 4] })), ...more]);
    await p.run(40);
    return p;
  }
  type Box = { x: number; y: number; w: number; h: number };
  /** the words of everybody, where they are now */
  const said = (p: Park): [string, Box][] => {
    const { list } = (p.e as unknown as { tags: { list: { a: Actor; say: boolean; away: boolean; brief: boolean; b: Box; m: Box }[] } }).tags;
    return list.filter((t) => t.say && !t.away).map((t) => [t.a.id, t.brief ? t.m : t.b]);
  };
  /** the middle of all words that are found where they hang */
  const words = (p: Park): [number, number][] => {
    return said(p)
      .map(([id, b]): [string, [number, number]] => [id, [Math.round(b.x + b.w / 2), Math.round(b.y + b.h / 2)]])
      .filter(([id, q]) => under(p, q) === id)
      .map(([, q]) => q);
  };
  const under = (p: Park, q: readonly [number, number]): string | null => {
    const on = p.e.pick(...q);
    return on?.kind === 'person' ? on.id : null;
  };
  /** the hand and the name are what is there */
  const right = (p: Park, q: readonly [number, number]): boolean => {
    const on = p.e.pick(...q);
    return p.e.hovered === under(p, q) && p.cursor === (on && on.kind !== 'ground' && (on.kind !== 'touch' || !p.small) ? 'pointer' : '');
  };
  /** the pointer rests at places where words come to hang when the island has turned by 40 degrees; `each` picture from when it stands, `t` s later */
  async function rests(p: Park, before: () => void, each: (q: [number, number], t: number) => void, after: (q: [number, number], name: string) => void): Promise<number> {
    let n = 0;
    for (const from of [0, 90, 180, 270]) {
      p.out();
      p.e.setPose({ yaw: from * DEG });
      await p.run(1);
      await turned(p, 40);
      for (const at of words(p).slice(0, 5)) {
        const q: [number, number] = [...at];
        p.out();
        await turned(p, -40);
        p.move(q);
        await p.run(0.5);
        before();
        p.told.length = 0;
        p.e.turnBy(40 * DEG);
        let stood = -1;
        await p.run(6, () => {
          if (stood < 0 && !p.e.orbit.busy) stood = dom.now;
          if (stood >= 0) each(q, (dom.now - stood) / 1000);
        });
        after(q, `${under(p, q)} from ${from} at ${q}`);
        n++;
      }
    }
    return n;
  }

  it('rests where the mark of somebody hangs once the island stands: they are told then, and stay under it', async () => {
    const p = await full();
    let late = 0;
    let first: string | null | undefined;
    let last = 0;
    const n = await rests(
      p,
      () => ((first = undefined), (last = 0)),
      (q, t) => {
        if (first === undefined) first = under(p, q);
        if (!right(p, q)) last = t;
      },
      (q, name) => {
        expect(right(p, q), name).toBe(true);
        late = Math.max(late, last);
        // nobody comes, goes and comes again
        expect(p.told.filter((id) => id !== null).length, name).toBeLessThan(3);
      }
    );
    expect(n).toBeGreaterThan(12);
    // a mark is over its head as soon as the island stands: no words come to hang there later (v0.1.2, B1)
    expect(late).toBeLessThan(0.7);
  });

  describe('goes to the words of one of many people and rests there: they stay under it, and nobody comes and goes', () => {
    const states: Partial<AgentSnapshot>[] = [waiting, delivered(now() - 60_000), { ...failed, lastError: 'made up, a longer text of what went wrong here' }, {}];
    let [n, signs] = [0, 0];
    // how many, how long their names are, and from where: in each of these somebody came and went for ever
    it.each([[30, 2, [0, 45, 90, 135]], [30, 2, [180, 225, 270, 315]], [30, 14, [180]], [20, 8, [70, 180, 250]], [24, 20, [250]]] as const)('%i people, names of %i letters, from %j', async (many, long, yaws) => {
      const bad: string[] = [];
      const p = new Park();
      p.e.setAgents(Array.from({ length: many }, (_, i) => at(`a${i}`, { displayName: `Na${i}`.padEnd(long, 'x'), ...states[i % 4] })));
      await p.run(60);
      /** whoever waits and has only a sign */
      const short = (): string[] => (p.e as unknown as { tags: { list: { a: Actor; say: boolean; brief: boolean }[] } }).tags.list.filter((t) => t.say && t.brief && t.a.level === 'waiting').map((t) => t.a.id);
      for (const yaw of yaws) {
        p.out();
        p.e.setPose({ yaw: yaw * DEG });
        await p.run(1.5);
        for (const [id] of said(p)) {
          p.out();
          await p.run(1.5);
          const box = said(p).find(([q]) => q === id)?.[1];
          const q = box && ([Math.round(box.x + box.w / 2), Math.round(box.y + box.h / 2)] as const);
          if (!q || under(p, q) !== id) continue;
          const before = short();
          p.told.length = 0;
          p.move(q);
          await p.run(2.5);
          n++;
          signs += short().filter((w) => !before.includes(w)).length;
          if (p.told.join() !== id || under(p, q) !== id || !right(p, q)) bad.push(`${many} people from ${yaw}, ${id}: told ${p.told.map(String)}, there ${under(p, q)}`);
        }
      }
      expect(bad).toEqual([]);
    });
    it('the words of those who wait are pushed away by that as good as never', () => {
      expect(n).toBeGreaterThan(150);
      expect(signs / n).toBeLessThan(0.02);
    });
  });

  it('moves on by a px right after the island stood, when nothing has found its place yet: that is not the last word', async () => {
    for (const ms of [30, 90, 200]) {
      const p = await full();
      let moved = false;
      const n = await rests(
        p,
        () => (moved = false),
        (q, t) => {
          if (moved || t * 1000 < ms) return;
          moved = true;
          p.move([(q[0] += 1), q[1]]);
        },
        (q, name) => expect(right(p, q), `${name}, ${ms} ms`).toBe(true)
      );
      expect(n).toBeGreaterThan(12);
    }
  });

  it('rests, with less motion and on the small island: the same', async () => {
    for (const o of [{ reducedMotion: true }, { widget: true }]) {
      const p = await full(o, o.widget ? 5 : 12);
      const n = await rests(p, () => {}, () => {}, (q, name) => expect(right(p, q), `${JSON.stringify(o)} ${name}`).toBe(true));
      expect(n).toBeGreaterThan(o.widget ? 5 : 12);
    }
  });

  it('rests on words that hang while others walk about: nobody waits for those', async () => {
    const walkers = (l: Partial<AgentSnapshot>): AgentSnapshot[] => ['z0', 'z1', 'z2'].map((id) => at(id, l));
    const states: Partial<AgentSnapshot>[] = [failed, delivered(now() - 60_000)];
    const others = Array.from({ length: 8 }, (_, i) => at(`a${i}`, { displayName: `Somebody ${i}`, ...states[i % 2] }));
    const p = await full({}, 0, [...others, ...walkers({})]);
    // whoever waits walks over to me, and back to work afterwards
    p.e.setMe({ name: 'me', present: true });
    await p.run(5);
    let k = 0;
    let was = '';
    // later on it is the people who move, not the island: whoever comes under the pointer then has to wait for a move of the hand
    let told = false;
    let [walked, hung, most] = [0, 0, 0];
    await rests(
      p,
      () => {
        hung = 0;
        told = false;
        p.e.setAgents([...others, ...walkers(k++ % 2 ? {} : waiting)]);
      },
      (q, t) => {
        if (p.e.sim.moving) walked++;
        const on = p.e.pick(...q);
        const box = on?.kind === 'person' && on.bubble ? said(p).find(([id]) => id === on.id)![1] : null;
        const is = box ? `${under(p, q)} ${box.x.toFixed(1)} ${box.y.toFixed(1)}` : '';
        // words that do not move, under the pointer for a while
        if (t > 0.15 && is && p.e.hovered === under(p, q)) told = true;
        hung = !told && t > 0.15 && is && is === was ? hung + 1 / 60 : 0;
        was = is;
        most = Math.max(most, hung);
      },
      () => {}
    );
    expect(walked).toBeGreaterThan(500);
    expect(most).toBeLessThan(0.3);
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

  it('on the words of the one who was there before: they are told again as soon as it stands, not gone and back', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([at('x', waiting), at('y'), at('z')]);
    await p.run(8);
    const r = p.e.agentScreenRect('x')!;
    const q = Array.from({ length: 30 }, (_, i): [number, number] => [r.x + r.width / 2, r.y - 4 - i * 2]).find((c) => {
      const on = p.e.pick(...c);
      return on?.kind === 'person' && on.bubble;
    })!;
    p.move(q);
    expect(p.told).toEqual(['x']);
    p.told.length = 0;
    for (let i = 0; i < 4; i++) p.e.turnBy(90 * DEG);
    await p.run(8);
    expect(p.e.pick(...q)).toMatchObject({ id: 'x', bubble: true });
    expect(p.told).toEqual(['x']);
  });
});

describe('a click', () => {
  /** nobody here but whoever is given, everything as it plays */
  async function garden(...ids: string[]): Promise<Park> {
    const p = new Park();
    p.e.setAgents(ids.map((id) => at(id)));
    await p.run(12);
    p.look(0);
    return p;
  }
  const lids = (p: Park): number[] => p.props('lid').map((l) => l.pitch);

  it('on a tree, the water, a basket or a duck sets it off, in the very next picture; the page hears nothing', async () => {
    const p = await garden();
    const answers: [TouchKind, () => boolean][] = [
      ['tree', () => p.props('leaf').length > 0],
      ['pond', () => p.props('ripple').length > 0],
      ['duck', () => p.props('ripple').length > 0],
      ['basket', () => lids(p).some((l) => Math.abs(l) > 1e-4)]
    ];
    for (const [kind, answered] of answers) {
      const shut = lids(p);
      expect(answered() && kind !== 'basket', kind).toBe(false);
      p.click(p.thing(kind));
      await p.run(1 / 60);
      if (kind === 'basket') expect(lids(p).some((l, i) => Math.abs(l - shut[i]!) > 1e-4)).toBe(true);
      else expect(answered(), kind).toBe(true);
      expect(p.e.orbit.busy).toBe(false);
      await p.run(12);
    }
    expect(p.said).toEqual([]);
  });

  it('on the water makes its wave right there', async () => {
    const p = await garden();
    let waves = 0;
    for (let i = 0; i < 12; i++) {
      const [dx, dz] = [Math.cos(i * 2.4) * 0.8 * POND.rx * 0.9, Math.sin(i * 2.4) * 0.8 * POND.rz * 0.9];
      const to = p.to(POND.x + dx, 0, POND.z + dz);
      // a duck or a tree may be before it
      if (name(p.e.pick(...to)) !== 'pond 0') continue;
      p.click(to);
      await p.run(1 / 60);
      const [r] = p.props('ripple');
      expect(Math.hypot(r!.x - POND.x - dx, r!.z - POND.z - dz)).toBeLessThan(1e-3);
      waves++;
      await p.run(10);
    }
    expect(waves).toBeGreaterThan(5);
  });

  it('on a thing leaves whoever is chosen chosen, and the camera with them', async () => {
    const p = await garden('x');
    p.click(p.on1('x'));
    expect(p.said).toEqual([['select', 'x']]);
    p.e.follow('x');
    await p.run(3);
    p.click(p.thing('tree'));
    await p.run(1 / 60);
    expect(p.props('leaf').length).toBeGreaterThan(0);
    expect(p.e.selected).toBe('x');
    expect(p.said).toEqual([['select', 'x']]);
  });

  it('is no drag: what a drag begins on is not set off, and the island turns', async () => {
    const p = await garden();
    for (const kind of ['tree', 'pond', 'basket', 'duck'] as const) {
      p.look(0);
      const touch = vi.spyOn(p.e.sim, 'touch');
      const [x, y] = p.thing(kind);
      p.move([x, y]);
      p.press();
      for (let i = 1; i <= 12; i++) {
        p.move([x + i * 8, y], 1);
        await p.run(1 / 60);
      }
      p.letGo();
      expect(Math.abs(p.e.getYaw()), kind).toBeGreaterThan(3 * DEG);
      expect(touch).not.toHaveBeenCalled();
      touch.mockRestore();
      await p.run(3);
    }
  });

  it('three times where a duck swims by means the duck, though it is somewhere else by then', async () => {
    const p = await garden();
    // called from the other side of the pond it is quick
    const far = p.touches.filter((t) => t.kind === 'duck').map((d) => ({ d, x: 2 * POND.x - d.x, z: 2 * POND.z - d.z }))[0]!;
    p.click(p.to(far.x, 0, far.z));
    await p.run(0.6);
    const duck = (): Touch => p.touches.find((t) => t.kind === 'duck' && t.index === far.d.index)!;
    const from = duck();
    const to = p.to(from.x, from.y, from.z);
    const touch = vi.spyOn(p.e.sim, 'touch');
    for (let i = 0; i < 3; i++) {
      p.click(to);
      await p.run(0.3);
    }
    // the third one did not meet it any more
    const [x, y] = p.to(duck().x, duck().y, duck().z);
    expect(Math.hypot(x - to[0], y - to[1])).toBeGreaterThan(duck().r * p.e.orbit.view.scale);
    expect(touch.mock.calls.map(([kind, i]) => `${kind} ${i}`)).toEqual(Array(3).fill(`duck ${far.d.index}`));
    await p.run(4);
    expect(p.props('duckWalk').length).toBe(1);
  });

  describe('three times on one of the two that a wave has called side by side means that one', () => {
    let [n, crossed] = [0, 0];
    it.each([0, 60, 120, 180, 240, 300])('from %i', async (yaw) => {
      for (const wait of [0.4, 0.8, 1.4, 2.6, 3.4])
        for (const index of [0, 1]) {
          const p = await garden();
          p.look(yaw);
          p.e.sim.touch('pond', 0, POND.x + 0.4, POND.z - 0.3);
          await p.run(wait);
          const duck = p.touches.find((t) => t.kind === 'duck' && t.index === index)!;
          const to = p.to(duck.x, duck.y, duck.z);
          const h = p.e.pick(...to);
          if (h?.kind !== 'touch' || h.touch.kind !== 'duck') continue;
          const touch = vi.spyOn(p.e.sim, 'touch');
          for (let i = 0; i < 3; i++) {
            if (i && name(p.e.pick(...to)) !== name(h)) crossed++;
            p.click(to);
            await p.run(0.3);
          }
          expect(touch.mock.calls.map(([kind, i]) => `${kind} ${i}`), `from ${yaw}, ${wait} s after the wave`).toEqual(Array(3).fill(name(h)));
          n++;
        }
    });
    it('and the other one, or the water, was there at some of the later clicks', () => {
      expect(n).toBeGreaterThan(20);
      // or these tests say nothing
      expect(crossed).toBeGreaterThan(5);
    });
  });

  it('beside a duck is the water, and so is one where a duck was long ago', async () => {
    const p = await garden();
    const duck = p.touches.find((t) => t.kind === 'duck')!;
    const to = p.to(duck.x, duck.y, duck.z);
    const touch = vi.spyOn(p.e.sim, 'touch');
    const kinds = (): string[] => touch.mock.calls.map(([kind]) => kind);
    p.click(to);
    const r = duck.r * p.e.orbit.view.scale;
    // the side on which there is more water
    const side = duck.x < POND.x ? 1 : -1;
    p.click([to[0] + side * (r + 3), to[1]]);
    expect(kinds()).toEqual(['duck', 'pond']);
    // the wave has called it over
    await p.run(1);
    p.e.sim.touch('pond', 0, 2 * POND.x - duck.x, 2 * POND.z - duck.z);
    await p.run(1.2);
    touch.mockClear();
    p.click(to);
    expect(kinds()).toEqual(['pond']);
  });

  it('on the small island is for people only: it tells the page, and nothing there is set off', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([at('x')]);
    await p.run(4);
    const touch = vi.spyOn(p.e.sim, 'touch');
    for (let y = 20; y < 200; y += 30) for (let x = 20; x < 260; x += 30) p.click([x, y]);
    expect(touch).not.toHaveBeenCalled();
    expect(p.said.length).toBeGreaterThan(30);
  });
});

describe('a click on the ground', () => {
  /** I sit at my table, and nobody goes for a stroll */
  async function atHome(people: AgentSnapshot[] = [], o: { reducedMotion?: boolean } = {}): Promise<Park> {
    const p = new Park(o);
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents(people);
    await p.run(8);
    p.look(0);
    await p.run(0.5);
    p.said.length = 0;
    return p;
  }
  const me = (p: Park): Actor => p.a(ME_ID);
  const where = (p: Park): { x: number; z: number } => ({ x: me(p).x, z: me(p).z });
  const off = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
  /** open lawn, away from my table */
  const [NEAR, FAR] = [{ x: 0.3, z: 4.1 }, { x: 4, z: 4.5 }];
  const lawn = (p: Park, q = NEAR): [number, number] => {
    const to = p.to(q.x, 0, q.z);
    expect(p.e.pick(...to)?.kind).toBe('ground');
    return to;
  };
  /** which way my face looks */
  const face = (p: Park): number => me(p).yaw + me(p).pose[P.headY]! + me(p).pose[P.torsoY]!;
  /** it does send me: a test that I stay says something only when this holds as well */
  async function sends(p: Park, q = FAR): Promise<void> {
    p.e.select(null);
    await p.run(3);
    p.click(lawn(p, q));
    await p.run(0.5);
    expect(me(p).goal, 'and at rest a click sends me').toMatchObject({ id: 'mine' });
  }

  it('I look there in the next picture, and set out 240 ms after it was let go of, not before; the page and the camera have nothing to do with it', async () => {
    const p = await atHome();
    const [from, was] = [where(p), face(p)];
    const things = p.props('ripple').length + p.props('leaf').length;
    p.move(lawn(p));
    p.press();
    await p.run(1 / 60);
    const there = Math.atan2(NEAR.x - from.x, NEAR.z - from.z);
    expect(Math.abs(turn(was, there)) - Math.abs(turn(face(p), there))).toBeGreaterThan(1 * DEG);
    // held for as long as one likes
    await p.run(0.6);
    expect(off(where(p), from)).toBe(0);
    p.letGo();
    const at = dom.now;
    let set = 0;
    await p.run(0.4, () => (set ||= off(where(p), from) > 1e-4 ? dom.now - at : 0));
    expect(set).toBeGreaterThanOrEqual(240);
    expect(set).toBeLessThan(280);
    expect(p.props('ripple').length + p.props('leaf').length).toBe(things);
    await p.run(8);
    expect(off(where(p), NEAR)).toBeLessThan(0.02);
    expect(p.said).toEqual([]);
    expect(p.e.orbit.home).toBe(true);
  });

  it('twice in time: I never set out, only the camera goes home', async () => {
    const p = await atHome();
    p.look(40);
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    const from = where(p);
    const to = lawn(p);
    p.click(to);
    await p.run(0.2);
    p.click(to);
    p.double();
    await p.run(5);
    expect(walk).not.toHaveBeenCalled();
    expect(off(where(p), from)).toBe(0);
    expect(p.e.getYaw()).toBeCloseTo(0, 6);
    // three of them: the last one stops the way home, and is no walk either
    p.look(40);
    for (let i = 0; i < 3; i++) {
      p.click(to);
      if (i === 1) p.double();
      await p.run(0.15);
    }
    await p.run(3);
    expect(walk).not.toHaveBeenCalled();
    walk.mockRestore();
    p.look(0);
    await sends(p);
  });

  it('twice, the second one late: I am back where I was, or go on to where I was going', async () => {
    const p = await atHome();
    for (const late of [0.27, 0.48]) {
      for (const how of ['sat', 'walked', 'stood'] as const) {
        p.look(0);
        await p.run(0.2);
        if (how === 'walked') {
          p.click(lawn(p, FAR));
          await p.run(1);
        }
        const goal = me(p).goal;
        const from = where(p);
        const before = how === 'walked' ? null : from;
        const to = lawn(p, { x: -3.9, z: 6.2 });
        p.click(to);
        await p.run(late);
        expect(me(p).goal, `${how}, ${late}: on my way`).not.toBe(goal);
        p.click(to);
        p.double();
        expect(me(p).goal, `${how}, ${late}`).toBe(goal);
        await p.run(9);
        expect(off(where(p), before ?? FAR), `${how}, ${late}`).toBeLessThan(0.02);
        expect(p.e.orbit.home).toBe(true);
      }
      // and at my table again for the next round
      await p.run(70);
      expect(me(p).goal).toBe(PARK_MAP.me);
    }
  });

  it('a double click on something else takes back no walk from before it', async () => {
    const p = await atHome();
    p.click(lawn(p, FAR));
    await p.run(0.7);
    const goal = me(p).goal;
    const tree = p.thing('tree');
    for (let i = 0; i < 2; i++) {
      p.click(tree);
      await p.run(0.12);
    }
    expect(me(p).goal).toBe(goal);
    await p.run(8);
    expect(off(where(p), FAR)).toBeLessThan(0.02);
  });

  it('elsewhere, before I have set out for the first one: I go to the second', async () => {
    const p = await atHome();
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    // with a hand that trembles: the island gives way by a hair, and is on its way back when the second one comes
    const [x, y] = lawn(p);
    p.move([x, y]);
    p.press();
    p.move([x + 3, y], 1);
    await p.run(0.08);
    p.letGo();
    await p.run(0.1);
    expect(p.e.orbit.busy).toBe(true);
    p.click(lawn(p, FAR));
    await p.run(8);
    expect(walk).toHaveBeenCalledTimes(1);
    expect(off(where(p), FAR)).toBeLessThan(0.05);
  });

  it('with somebody chosen only lets go of them, whoever chose them', async () => {
    const p = await atHome([at('x')]);
    const from = where(p);
    const look = vi.spyOn(p.e.sim, 'lookMe');
    for (const how of ['click', 'page']) {
      if (how === 'click') p.click(p.on1('x'));
      else p.e.select('x');
      await p.run(1);
      expect(p.e.selected, how).toBe('x');
      p.click(lawn(p));
      await p.run(1);
      expect(p.e.selected).toBeNull();
      expect(off(where(p), from), how).toBe(0);
    }
    expect(look).not.toHaveBeenCalled();
    await sends(p);
  });

  it('on the gliding island only stops it, whatever made it glide', async () => {
    const p = await atHome();
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    const look = vi.spyOn(p.e.sim, 'lookMe');
    const glides: [string, () => void | Promise<void>, number][] = [
      ['thrown', () => p.pull(lawn(p, FAR)), 0.1],
      ['a key', () => p.e.turnBy(30 * DEG), 0.2],
      ['tilted', () => p.e.turnBy(0, 15 * DEG), 0.2],
      ['on its way home', () => p.e.resetView(), 0.25],
      ['on its way home in its very first moment', () => p.e.resetView(), 1 / 60]
    ];
    for (const [how, go, after] of glides) {
      p.e.setPose(how.includes('home') ? { yaw: 0, scale: 2.5, x: 3, z: 3 } : { yaw: 0, scale: 'auto', x: 0, y: null, z: 0 });
      await p.run(1);
      look.mockClear();
      await go();
      look.mockClear();
      await p.run(after);
      expect(p.e.orbit.rolling, how).toBe(true);
      p.click(lawn(p));
      await p.run(1);
      const { yaw, pitch, x, z } = p.e.getPose();
      await p.run(1);
      expect(p.e.getPose(), `${how}: it stands`).toMatchObject({ yaw, pitch, x, z });
      expect(look, how).not.toHaveBeenCalled();
      expect(walk, how).not.toHaveBeenCalled();
    }
    walk.mockRestore();
    p.look(0);
    await sends(p);
  });

  it('is no brake when nothing can be seen to move: right after the wheel, or in the last hair of a flight', async () => {
    const p = await atHome();
    p.move(lawn(p));
    p.wheel(-100);
    await p.run(0.05);
    expect(p.e.orbit.busy).toBe(true);
    await sends(p);
    p.e.setPose({ yaw: 0, scale: 2.5, x: 3, z: 3 });
    await p.run(1);
    p.e.resetView();
    let [stands, rests] = [0, 0];
    await p.run(4, () => {
      if (!p.e.orbit.rolling) stands ||= dom.now;
      if (!p.e.orbit.busy) rests ||= dom.now;
    });
    // not the way home itself, but what comes after it
    expect(stands).toBeGreaterThan(0);
    expect(rests - stands).toBeGreaterThan(200);
  });

  it('somebody is followed on their way: the camera goes along, and I go where I am sent', async () => {
    const p = await atHome([at('x')]);
    // near enough for the island to go beyond the edge: only then the middle of the picture is theirs
    p.e.setPose({ scale: 90 });
    p.e.follow('x');
    await p.run(3);
    p.e.setAgents([at('x', waiting as Partial<AgentSnapshot>)]);
    for (let i = 0; i < 300 && !(p.e.orbit.busy && p.a('x').way.length); i++) await p.run(1 / 60);
    expect([p.e.orbit.busy, p.e.orbit.rolling]).toEqual([true, false]);
    const free = Array.from({ length: 60 }, (_, i): [number, number] => [712 + 260 * Math.cos(i), 430 + 260 * Math.sin(i)]).find((q) => p.e.pick(...q)?.kind === 'ground')!;
    p.click(free);
    await p.run(0.4);
    expect(me(p).goal).toMatchObject({ id: 'mine' });
  });

  it('a pull is none, nor a hand that moves the island aside, nor one on people and things or beside the island', async () => {
    const p = await atHome([at('x')]);
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    const look = vi.spyOn(p.e.sim, 'lookMe');
    const from = where(p);
    const at0 = lawn(p);
    // a pull: I looked, and look away again as soon as it is one
    p.move(at0);
    p.press();
    expect(look).toHaveBeenCalledTimes(1);
    await p.run(0.05);
    const looks = Math.abs(me(p).look[1]!);
    expect(looks).toBeGreaterThan(0.05);
    for (let i = 1; i <= 30; i++) {
      p.move([at0[0] + i * 5, at0[1]], 1);
      await p.run(1 / 60);
    }
    expect(Math.abs(me(p).look[1]!)).toBeLessThan(looks * 0.2);
    p.letGo();
    await p.run(3);
    look.mockClear();
    for (const how of [{ button: 2 }, { shiftKey: true }]) {
      p.look(0);
      p.move(lawn(p));
      p.press(false, how);
      p.letGo(how);
      await p.run(1);
    }
    for (const to of [p.thing('tree'), p.thing('pond'), p.on1('x'), [5, 5] as const]) {
      p.click(to);
      await p.run(0.5);
      p.e.select(null);
    }
    // pressed on the lawn, let go of on a card that came over it
    p.move(lawn(p));
    p.press();
    p.letGo({ target: {} });
    await p.run(1);
    expect(look).toHaveBeenCalledTimes(1);
    expect(walk).not.toHaveBeenCalled();
    expect(off(where(p), from)).toBe(0);
    walk.mockRestore();
    await sends(p);
  });

  it('does not count any more once the park is paused or hidden, the view goes home, the picture is lost for good or the park is closed', async () => {
    const p = await atHome();
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    const failed = (): void => (p.e as unknown as { gpu: { onFailed(): void } }).gpu.onFailed();
    for (const [name, stop] of Object.entries({ paused: () => p.e.setPaused(true), hidden: () => p.hide(true), home: () => p.e.resetView(), failed, closed: () => p.e.destroy() })) {
      p.click(lawn(p));
      stop();
      await p.run(0.5);
      p.e.setPaused(false);
      p.hide(false);
      await p.run(0.5);
      expect(walk, name).not.toHaveBeenCalled();
    }
  });

  it('with less motion a press that sends me nowhere leaves no head turned', async () => {
    const p = await atHome([at('x')], { reducedMotion: true });
    await p.run(1);
    const head = (): number[] => [...me(p).look, ...[P.headX, P.headY, P.torsoY].map((i) => me(p).pose[i]!)];
    const was = head();
    for (const end of [() => p.lost(), () => p.hide(true), () => p.e.setPaused(true)]) {
      p.look(0);
      p.move(lawn(p));
      p.press();
      await p.run(0.6);
      end();
      await p.run(4);
      p.letGo();
      p.hide(false);
      p.e.setPaused(false);
      await p.run(1);
      head().forEach((v, i) => expect(v, `${end} ${i}`).toBeCloseTo(was[i]!, 2));
    }
  });

  it('with less motion I am there at once, and nobody is seen to look or walk', async () => {
    const p = await atHome([], { reducedMotion: true });
    const from = where(p);
    const pose = [...me(p).pose];
    p.click(lawn(p));
    const seen: number[] = [];
    await p.run(0.4, () => {
      expect(me(p).way.length).toBe(0);
      seen.push(off(where(p), from));
      if (off(where(p), from) === 0) for (const i of [P.headX, P.headY, P.torsoY]) expect(me(p).pose[i]).toBeCloseTo(pose[i]!, 1);
    });
    expect(new Set(seen.map((d) => d.toFixed(3))).size).toBe(2);
    expect(off(where(p), NEAR)).toBeLessThan(0.02);
    // and back at once
    p.click(lawn(p, FAR));
    await p.run(0.3);
    expect(off(where(p), FAR)).toBeLessThan(0.02);
    p.click(lawn(p, FAR));
    await p.run(1 / 60);
    expect(off(where(p), NEAR)).toBeLessThan(0.02);
  });

  it('nobody is sent on the small island, nor while I am away', async () => {
    const w = new Park({ widget: true });
    w.e.setAgents([at('x')]);
    await w.run(2);
    const gone = new Park();
    gone.e.setAgents([]);
    await gone.run(2);
    for (const p of [w, gone]) {
      const [look, walk] = [vi.spyOn(p.e.sim, 'lookMe'), vi.spyOn(p.e.sim, 'walkMe')];
      p.click(p.to(0.4, 0, p === w ? 1.6 : 4.1));
      await p.run(0.5);
      expect(walk).not.toHaveBeenCalled();
      expect(look).toHaveBeenCalledTimes(p === w ? 0 : 1);
      expect(p.e.sim.moving).toBe(false);
    }
  });
});

describe('a double click', () => {
  /** turned away, near enough for the hand to find everything */
  async function away(...ids: string[]): Promise<Park> {
    const p = new Park();
    p.e.setAgents(ids.map((id) => at(id)));
    await p.run(12);
    p.look(40);
    p.said.length = 0;
    return p;
  }
  const LAWN = (p: Park): [number, number] => p.to(1.2, 0, 3.4);
  const BESIDE: [number, number] = [6, 6];
  /** what the camera does now: it goes home, or it stays */
  async function goesHome(p: Park): Promise<boolean> {
    const was = p.e.getYaw();
    await p.run(4);
    const yaw = p.e.getYaw();
    if (Math.abs(yaw) < 1e-6) return true;
    expect(yaw).toBeCloseTo(was, 6);
    return false;
  }

  it('on the lawn or beside the island, or on one of each, goes back to the front', async () => {
    const p = await away();
    for (const [a, b] of [[LAWN, LAWN], [() => BESIDE, () => BESIDE], [LAWN, () => BESIDE], [() => BESIDE, LAWN]] as const) {
      p.look(40);
      expect(p.e.pick(...LAWN(p))?.kind).toBe('ground');
      expect(p.e.pick(...BESIDE)).toBeNull();
      p.click(a(p));
      await p.run(0.15);
      p.click(b(p));
      p.double();
      expect(await goesHome(p)).toBe(true);
    }
  });

  it('with one of the two on something that can be touched, or both, or three of them, leaves the camera alone', async () => {
    const p = await away();
    for (const kind of ['tree', 'pond', 'basket', 'duck'] as const) {
      for (const first of ['thing', 'lawn', 'both', 'three'] as const) {
        p.look(40);
        const [t, l] = [p.thing(kind), LAWN(p)];
        const touch = vi.spyOn(p.e.sim, 'touch');
        const clicks = first === 'three' ? [t, t, t] : first === 'both' ? [t, t] : first === 'thing' ? [t, l] : [l, t];
        for (const [i, c] of clicks.entries()) {
          p.click(c);
          if (i === 1) p.double();
          await p.run(0.15);
        }
        expect(await goesHome(p), `${kind}, ${first}`).toBe(false);
        // each click was answered as well
        expect(touch).toHaveBeenCalledTimes(clicks.filter((c) => c === t).length);
        touch.mockRestore();
        await p.run(8);
      }
    }
    expect(p.said).toEqual([]);
  });

  it('on somebody goes close to them; somebody and then the lawn, where they stood, is neither', async () => {
    const p = await away('x');
    const [x, l] = [p.on1('x'), LAWN(p)];
    p.click(x);
    p.click(l);
    p.double();
    expect(await goesHome(p)).toBe(false);
    expect(p.said.filter(([k]) => k === 'activate')).toEqual([]);
    p.click(p.on1('x'));
    p.click(p.on1('x'));
    p.double();
    expect(p.said.filter(([k]) => k === 'activate')).toEqual([['activate', 'x']]);
    const { scale } = p.e.orbit;
    await p.run(3);
    expect(p.e.orbit.scale).toBeGreaterThan(scale * 1.3);
  });

  it('is two clicks: one that pulls the island is none, nor one that lifts somebody', async () => {
    const p = await away('x');
    const turned = async (): Promise<void> => {
      p.double();
      await p.run(4);
      expect(Math.abs(p.e.getYaw() - 40 * DEG)).toBeGreaterThan(3 * DEG);
      expect(Math.abs(p.e.getYaw())).toBeGreaterThan(3 * DEG);
      p.look(40);
    };
    p.click(LAWN(p));
    await p.pull(LAWN(p));
    await turned();
    await p.pull(LAWN(p));
    await p.run(0.1);
    p.click(LAWN(p));
    // the click has only stopped it
    await turned();
    const x = p.on1('x');
    p.click(x);
    await p.pull(x);
    expect(p.a('x').air).not.toBeNull();
    p.double();
    await p.run(12);
    expect(p.e.getYaw()).toBeCloseTo(40 * DEG, 6);
    // to and fro, and let go where they are: they were in the hand, not clicked
    p.click(p.on1('x'));
    p.press();
    const [ox, oy] = p.on1('x');
    for (const by of [30, 60, 30, 0]) p.move([ox + by, oy], 1);
    p.letGo();
    expect(p.e.pick(ox, oy)).toMatchObject({ kind: 'person', id: 'x' });
    p.double();
    expect(p.said.filter(([k]) => k !== 'select')).toEqual([]);
  });

  it('is two clicks on the park: one on a card over it does not count, nor one that was broken off', async () => {
    const p = await away();
    p.click(LAWN(p));
    await p.run(2);
    p.look(40);
    p.move(LAWN(p));
    // a card is closed by the press, and the next one is on the lawn below
    p.press(true);
    p.letGo();
    p.click(LAWN(p));
    p.double();
    expect(await goesHome(p)).toBe(false);
    p.click(LAWN(p));
    p.move(LAWN(p));
    p.press();
    p.lost();
    p.double();
    expect(await goesHome(p)).toBe(false);
  });

  it('on the small island is judged as ever: by where it is', async () => {
    const p = new Park({ widget: true });
    p.e.setAgents([]);
    await p.run(1);
    p.look(40);
    p.click([2, 2]);
    p.click([2, 2]);
    p.double();
    expect(await goesHome(p)).toBe(false);
    const on = p.to(0.4, 0, 1.6);
    p.click(on);
    p.click(on);
    p.double();
    expect(await goesHome(p)).toBe(true);
  });
});

describe('nobody chosen', () => {
  it('and nobody clicked: the page of the large window hears nothing of it, the small one does', async () => {
    const p = await quiet('x');
    p.e.setMe({ name: 'me', present: true });
    await p.run(1);
    p.look(0);
    const lawn = p.to(1.2, 0, 3.4);
    for (const to of [lawn, [3, 3] as const, p.on1(ME_ID)]) p.click(to);
    expect(p.said).toEqual([]);
    // chosen by a click, and by the page: a click on the lawn ends it, once
    for (const how of ['click', 'page']) {
      if (how === 'click') p.click(p.on1('x'));
      else p.e.select('x');
      p.said.length = 0;
      p.click(lawn);
      p.click(lawn);
      expect(p.said, how).toEqual([['select', null]]);
      expect(p.e.selected).toBeNull();
    }
    const w = new Park({ widget: true });
    w.e.setAgents([]);
    await w.run(1);
    for (let i = 0; i < 3; i++) w.click(w.to(0.4, 0, 1.6));
    expect(w.said).toEqual(Array(3).fill(['select', null]));
  });

  it('a colleague without a session opens their card, and the one who was chosen stays so', async () => {
    const p = new Park({ reducedMotion: true });
    p.e.setAgents([at('x')]);
    p.e.setStaff({ staff: [{ id: 'q', name: 'q', seed: 3, kind: 'staff', departmentId: 'd', presence: 'unbound' }], departments: [] } as never);
    await p.run(4);
    p.look(0);
    const q = p.on1(residentId('q'));
    expect(p.e.pick(...q)).toMatchObject({ kind: 'person', id: residentId('q') });
    p.click(q);
    expect(p.said).toEqual([['openStaff', 'q']]);
    p.click(p.to(1.2, 0, 3.4));
    expect(p.said).toEqual([['openStaff', 'q']]);
    p.e.select('x');
    p.click(p.on1(residentId('q')));
    expect(p.e.selected).toBe('x');
  });
});

describe('the pile on my table', () => {
  /** `n` deliveries nobody has looked at, the last one the newest; those in `seen` have been */
  const news = (n: number, seen: number[] = []): AgentSnapshot[] => Array.from({ length: n }, (_, i) => at(`d${i}`, seen.includes(i) ? { status: 'done', activity: 'none' } : (delivered(now() - 60_000 + i * 1000) as Partial<AgentSnapshot>)));

  it('opens the newest delivery; the folder lies there until it has been looked at, and then the next one is on top', async () => {
    const p = await quiet();
    p.e.setAgents(news(3));
    await p.run(2);
    p.look(0);
    const touch = vi.spyOn(p.e.sim, 'touch');
    p.click(p.thing('folders'));
    expect(p.said).toEqual([['openDelivery', 'd2']]);
    // the engine takes nothing away by itself, and asked again it is the same one
    await p.run(1);
    expect(p.props('folder').length).toBe(3);
    p.click(p.thing('folders'));
    expect(p.said.length).toBe(2);
    for (const [seen, next] of [[[2], 'd1'], [[2, 1], 'd0']] as const) {
      p.e.setAgents(news(3, [...seen]));
      await p.run(1);
      p.said.length = 0;
      expect(p.props('folder').length).toBe(3 - seen.length);
      p.click(p.thing('folders'));
      expect(p.said).toEqual([['openDelivery', next]]);
    }
    p.e.setAgents(news(3, [2, 1, 0]));
    await p.run(1);
    p.said.length = 0;
    expect(() => p.thing('folders')).toThrow();
    // nothing lies there: the bare table is nothing
    p.click(p.to(PILE.x, PILE.y, PILE.z));
    expect(p.said).toEqual([]);
    expect(touch).not.toHaveBeenCalled();
  });

  it('goes away under a pointer that rests on it, and comes back under it: the hand with it, and nobody is told', async () => {
    const p = await quiet();
    p.e.setAgents(news(2));
    await p.run(2);
    p.look(0);
    const to = p.thing('folders');
    p.move(to);
    expect(p.cursor).toBe('pointer');
    p.told.length = 0;
    // one is left: that is still the pile
    p.e.setAgents(news(2, [1]));
    await p.run(2);
    expect(p.cursor).toBe('pointer');
    p.e.setAgents(news(2, [1, 0]));
    await p.run(2);
    expect(p.e.pick(...to)?.kind).toBe('ground');
    expect(p.cursor).toBe('');
    // … and at rest nothing is painted for it
    const n = card.pictures;
    await p.run(1);
    expect(card.pictures).toBe(n);
    p.e.setAgents([...news(2, [1, 0]), at('d2', delivered(now()) as Partial<AgentSnapshot>)]);
    await p.run(6);
    expect(p.e.pick(...to)).toMatchObject({ kind: 'touch', touch: { kind: 'folders' } });
    expect(p.cursor).toBe('pointer');
    expect(p.told).toEqual([]);
    // a card of the page lies over it by then: the pointer is on that
    over = {};
    p.e.setAgents(news(2, [1, 0]));
    await p.run(2);
    over = null;
    p.e.setAgents([...news(2, [1, 0]), at('d2', delivered(now()) as Partial<AgentSnapshot>)]);
    await p.run(6);
    expect(p.cursor).toBe('');
  });

  it('is a thing like the others: whoever is chosen stays so, a double click leaves the camera, a drag turns the island', async () => {
    const p = new Park();
    p.e.setAgents([at('x'), ...news(2)]);
    await p.run(12);
    p.look(10);
    p.e.select('x');
    const pile = p.thing('folders');
    p.click(pile);
    p.click(pile);
    p.double();
    await p.run(3);
    expect(p.said).toEqual(Array(2).fill(['openDelivery', 'd1']));
    expect(p.e.selected).toBe('x');
    expect(p.e.getYaw()).toBeCloseTo(10 * DEG, 6);
    p.said.length = 0;
    await p.pull(pile);
    await p.run(3);
    expect(Math.abs(p.e.getYaw() - 10 * DEG)).toBeGreaterThan(3 * DEG);
    expect(p.said).toEqual([]);
  });
});

describe('a drag that begins on somebody', () => {
  type Xy = readonly [number, number];
  const CLOSE = 6.7;
  /** everybody at their place, and me at mine; the front, all of the island */
  async function seated(people: AgentSnapshot[], o: { me?: boolean; reducedMotion?: boolean } = {}): Promise<Park> {
    const p = new Park(o);
    if (o.me) p.e.setMe({ name: 'me', present: true });
    p.e.setAgents(people);
    await p.run(12);
    p.look(0);
    await p.run(0.5);
    p.said.length = 0;
    return p;
  }
  /** where their feet are on the page */
  const feet = (p: Park, id: string): Xy => {
    const a = p.a(id);
    const d = p.e.orbit.view.dpr;
    const [x, y] = p.to(a.x, a.y, a.z);
    return [x / d, y / d];
  };
  /** a point of the island, and its size: whether the camera stands is seen by that */
  const ground = (p: Park): Xy => {
    const d = p.e.orbit.view.dpr;
    const [x, y] = p.to(0, 0, 0);
    return [x / d, y / d];
  };
  const far = (a: Xy, b: Xy): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /**
   * Presses on somebody and goes along `path` (px from there after so many s), a picture for every step.
   * How far the point that was pressed is from the hand, px: the worst from the picture in which the hand
   * has gone 4 px until the end. The hand stays down.
   */
  async function carry(p: Park, id: string, path: (s: number) => Xy, sec: number, each?: () => void): Promise<number> {
    const at = p.on1(id);
    const was = feet(p, id);
    p.move(at);
    p.press();
    let [off, gone] = [0, false];
    for (let i = 1; i <= Math.round(sec * 60); i++) {
      const [dx, dy] = path(i / 60);
      p.move([at[0] + dx, at[1] + dy], 1);
      await p.run(1 / 60);
      gone ||= Math.hypot(dx, dy) > 4;
      const now = feet(p, id);
      if (gone) off = Math.max(off, far(now, [was[0] + dx, was[1] + dy]));
      each?.();
    }
    return off;
  }
  /** to and fro by `px`, first to the right (or up) */
  const swing = (px: number, along: 'x' | 'y', rate = 6) => (s: number): Xy => {
    const d = px * Math.sin(s * rate);
    return along === 'x' ? [d, 0] : [0, -d];
  };
  /** what the camera says, all of it */
  const camera = (p: Park): object => ({ ...p.e.getPose(), x: ground(p)[0], y: ground(p)[1], size: p.e.orbit.view.scale });

  it('has them under the hand in the very next picture, up in the air; let go they come down, and the island has not moved', async () => {
    const p = await seated([at('x'), at('y')]);
    const place = p.a('x').spot;
    const view = camera(p);
    expect(await carry(p, 'x', () => [5, 0], 1 / 60)).toBeLessThan(0.1);
    expect(p.a('x').air).not.toBeNull();
    expect(p.cursor).toBe('grabbing');
    p.letGo();
    await p.run(12);
    expect(p.a('x').spot).toBe(place);
    let top = 0;
    const off = await carry(p, 'x', (s) => [Math.min(80, s * 200), Math.min(20, s * 50)], 1.2, () => (top = Math.max(top, p.a('x').y)));
    expect(off).toBeLessThan(0.1);
    expect(top).toBeGreaterThan(0.5);
    expect(camera(p)).toEqual(view);
    p.letGo();
    expect(p.cursor).not.toBe('grabbing');
    let [air, low] = [0, 1];
    await p.run(1, () => {
      if (p.a('x').air) air++;
      low = Math.min(low, p.a('x').y);
      expect(camera(p)).toEqual(view);
    });
    expect(air).toBeGreaterThan(5);
    expect(air).toBeLessThan(45);
    expect([low, p.a('x').y]).toEqual([0, 0]);
    // … and go back to where they belong; the page has not heard of a click
    await p.run(12);
    expect(p.a('x').spot).toBe(place);
    expect(p.said).toEqual([]);
    expect(p.e.selected).toBeNull();
  });

  it.each(
    [1, 1.5].flatMap((dpr) => ([[0, 34], [135, 34], [250, 34], [0, 15], [135, 68]] as const).map(([yaw, pitch]) => [dpr, yaw, pitch] as const))
  )('keeps the point that was pressed under the hand, quick and slow: a display of %f, from %i, %i', async (dpr, yaw, pitch) => {
    Object.assign(window, { devicePixelRatio: dpr });
    for (const along of ['x', 'y'] as const)
      for (const rate of [3, 14]) {
        const p = await seated([at('x')]);
        // the middle of the lawn: there is room to every side
        p.look(yaw, pitch);
        await p.run(0.5);
        expect(p.e.orbit.view.dpr).toBe(dpr);
        const seat = { ...p.a('x') };
        const off = await carry(p, 'x', swing(pitch < 20 ? 12 : 40, along, rate), 1.3);
        expect(Math.hypot(p.a('x').x - seat.x, p.a('x').z - seat.z)).toBeGreaterThan(0.05);
        expect(off, `${along} ${rate}`).toBeLessThan(0.1);
        p.letGo();
      }
  });

  it('takes hold of the point that was pressed, also of somebody who walks on before the hand moves', async () => {
    const p = await seated([at('x')], { me: true });
    p.e.setAgents([at('x', waiting)]);
    for (let i = 0; i < 600 && p.a('x').v < 1.2; i++) await p.run(1 / 60);
    expect(p.a('x').v).toBeGreaterThan(1.2);
    const from = feet(p, 'x');
    let walked = 0;
    // pressed for a fifth of a second first
    const off = await carry(p, 'x', (s) => (s < 0.2 ? [0, 0] : [-Math.min(60, (s - 0.2) * 400), 0]), 1, () => {
      if (!p.a('x').air) walked = far(feet(p, 'x'), from);
    });
    expect(walked).toBeGreaterThan(8);
    expect(off).toBeLessThan(0.1);
  });

  it('grows under the hand when the wheel turns meanwhile: the point that is held stays there in every picture', async () => {
    const p = await seated([at('x')]);
    await carry(p, 'x', (s) => [Math.min(30, s * 200), 0], 0.8);
    const [hx, hy] = p.hand;
    const [size, was] = [p.e.orbit.view.scale, feet(p, 'x')];
    p.wheel(-240);
    await p.run(1, () => {
      const k = p.e.orbit.view.scale / size;
      expect(far(feet(p, 'x'), [hx + (was[0] - hx) * k, hy + (was[1] - hy) * k])).toBeLessThan(0.1);
      expect(p.a('x').y).toBeGreaterThan(0.5);
    });
    expect(p.e.orbit.view.scale / size).toBeGreaterThan(1.2);
  });

  it('is as direct with less motion: up at once, under the hand, and down at once', async () => {
    const p = await seated([at('x')], { reducedMotion: true });
    expect(await carry(p, 'x', () => [5, 0], 1 / 60)).toBeLessThan(0.1);
    expect(p.a('x').y).toBeGreaterThan(0.5);
    p.letGo();
    await p.run(0.5);
    expect(p.a('x').y).toBe(0);
    expect(await carry(p, 'x', swing(40, 'x'), 0.6)).toBeLessThan(0.1);
    p.letGo();
    await p.run(1 / 60);
    expect([p.a('x').y, p.a('x').air]).toEqual([0, null]);
  });

  it('is one only on a body and with the left button alone: words, my own figure, a head at the edge, Shift and the right button move the island', async () => {
    const p = await seated([at('x', waiting), at('y')], { me: true });
    await p.run(12);
    const lift = vi.spyOn(p.e.sim, 'lift');
    const pull = async (from: Xy, how: { button?: number; shiftKey?: boolean } = {}): Promise<{ turned: number; aside: number; first: number }> => {
      const [yaw, x] = [p.e.getYaw(), p.e.getPose().x];
      p.move(from);
      p.press(false, how);
      p.move([from[0] + 2, from[1]], how.button === 2 ? 2 : 1);
      await p.run(1 / 60);
      const first = Math.abs(p.e.getYaw() - yaw);
      for (let i = 1; i <= 20; i++) {
        p.move([from[0] + i * 5, from[1]], how.button === 2 ? 2 : 1);
        await p.run(1 / 60);
      }
      p.letGo(how);
      await p.run(2);
      for (const a of p.e.sim.actors.values()) expect(a.y).toBe(0);
      return { turned: Math.abs(p.e.getYaw() - yaw) / DEG, aside: Math.abs(p.e.getPose().x - x), first };
    };
    const words = ((): Xy => {
      const r = p.e.agentScreenRect('x')!;
      for (let i = 0; i < 60; i++) {
        const q: Xy = [r.x + r.width / 2, r.y - i];
        const on = p.e.pick(...q);
        if (on?.kind === 'person' && on.bubble) return q;
      }
      throw new Error('nothing said');
    })();
    const bubble = await pull(words);
    expect(bubble.turned).toBeGreaterThan(5);
    // … from the very first px, as on the lawn
    expect(bubble.first).toBeGreaterThan(0);
    p.look(0);
    await p.run(1);
    const m = p.a(ME_ID);
    const mine = p.to(m.x, 0.7, m.z);
    expect(p.e.pick(...mine)?.kind).not.toBe('person');
    const me = await pull(mine);
    expect(me.turned).toBeGreaterThan(5);
    expect(me.first).toBeGreaterThan(0);
    // close to the other side of the park: x waits beyond the edge
    p.look(0);
    p.e.setPose({ scale: CLOSE, x: -6, y: 0.8, z: 4 });
    await p.run(2);
    const heads = (p.e as unknown as { tags: { list: { a: Actor; away: boolean; ex: { at: number }; ey: { at: number } }[]; heads: { w: number }[] } }).tags;
    const head = heads.list.find((t) => t.away)!;
    const r = heads.heads[0]!.w / 2;
    expect((await pull([head.ex.at + r, head.ey.at + r])).turned).toBeGreaterThan(5);
    p.e.resetView();
    await p.run(3);
    for (const how of [{ button: 2 }, { shiftKey: true }]) {
      p.e.setPose({ scale: CLOSE, x: p.a('y').x, y: 0.8, z: p.a('y').z });
      await p.run(1);
      const { turned, aside } = await pull(p.on1('y'), how);
      expect(turned).toBe(0);
      expect(aside).toBeGreaterThan(0.3);
    }
    expect(lift).not.toHaveBeenCalled();
    // it does lift: this test says something only then
    await carry(p, 'y', () => [30, 0], 0.2);
    expect(lift).toHaveBeenCalledTimes(1);
  });

  it('is a click as long as the hand only trembles: chosen, close by after two, and nobody leaves the ground', async () => {
    const p = await seated([at('x')]);
    let top = 0;
    const shaky = async (): Promise<void> => {
      const q = p.on1('x');
      p.move(q);
      p.press();
      for (const d of [2.5, -2.9, 2.9, 0]) {
        p.move([q[0] + d, q[1] + 1], 1);
        await p.run(1 / 60, () => (top = Math.max(top, p.a('x').y)));
      }
      p.letGo();
    };
    await shaky();
    expect(p.said).toEqual([['select', 'x']]);
    await shaky();
    p.double();
    expect(p.said).toContainEqual(['activate', 'x']);
    await p.run(2);
    expect(p.e.getScale()).toBeGreaterThan(3);
    expect(top).toBe(0);
    expect(p.a('x').air).toBeNull();
  });

  it('is for the island when this one cannot be lifted', async () => {
    const p = await seated([at('x')]);
    const lift = vi.spyOn(p.e.sim, 'lift').mockReturnValue(false);
    await p.pull(p.on1('x'));
    await p.run(2);
    expect(lift).toHaveBeenCalledTimes(1);
    expect(Math.abs(p.e.getYaw())).toBeGreaterThan(3 * DEG);
    expect(p.a('x').y).toBe(0);
  });

  it('stays under the hand near the edge as well, also from low down, where they hang out in front of it; let go they come down on the grass', async () => {
    const p = await seated([at('x')]);
    const a = p.a('x');
    let n = 0;
    for (const [pitch, out] of [[14, 1.12], [18, 1.08], [24, 1.05], [34, 1.02], [68, 0.9]] as const) {
      let most = 0;
      for (let deg = 0; deg < 360; deg += 30) {
        p.look(0, pitch);
        const k = 0.95 / edge(PARK_MAP, Math.cos(deg * DEG), Math.sin(deg * DEG));
        [a.x, a.z] = [Math.cos(deg * DEG) * k, Math.sin(deg * DEG) * k];
        p.e.step(0);
        const off = await carry(p, 'x', swing(12, deg % 60 ? 'x' : 'y'), 0.5, () => (most = Math.max(most, edge(PARK_MAP, a.x, a.z))));
        expect(off, `${deg} at a tilt of ${pitch}`).toBeLessThan(0.1);
        expect(a.y).toBeGreaterThan(0.4);
        p.letGo();
        let air = 0;
        await p.run(2, () => (air += a.air ? 1 : 0));
        expect(air / 60, `${deg} at a tilt of ${pitch}`).toBeLessThan(1.6);
        expect(edge(PARK_MAP, a.x, a.z)).toBeLessThan(0.96);
        expect(p.e.sim.paths.isOpen(a.x, a.z)).toBe(true);
        n++;
      }
      // the lower the view, the further out: this says something only then
      expect(most, `at a tilt of ${pitch}`).toBeGreaterThan(out);
    }
    expect(n).toBe(60);
  });

  it('goes with the pointer to the very edge, and with one that leaves the island ever less: never a jump, and the way back is short', async () => {
    const p = await seated([at('x')]);
    const a = p.a('x');
    for (const pitch of [14, 34, 68])
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
        p.look(0, pitch);
        [a.x, a.z] = [0, 4];
        p.e.step(0);
        const [from, at0] = [feet(p, 'x'), p.on1('x')];
        let [over, last, before, seen] = [0, feet(p, 'x'), 0, 0];
        await carry(p, 'x', (s) => [dx * s * 600, dy * s * 600], 1.6, () => {
          const now = feet(p, 'x');
          const off = far(now, [from[0] + p.hand[0] - at0[0], from[1] + p.hand[1] - at0[1]]);
          if (edge(PARK_MAP, ...p.e.orbit.ground(...p.hand)) <= 1) {
            over = Math.max(over, off);
            seen++;
          } else expect(off).toBeGreaterThan(before - 0.01);
          before = off;
          // the hand goes 10 px in every picture, and they go no faster
          expect(far(now, last)).toBeLessThan(10.1);
          last = now;
        });
        const where = `${dx}, ${dy} at a tilt of ${pitch}`;
        expect(over, where).toBeLessThan(0.1);
        expect(seen, where).toBeGreaterThan(5);
        if (dy) expect(before, where).toBeGreaterThan(100);
        p.letGo();
        let [air, top] = [0, Infinity];
        await p.run(3, () => {
          if (!a.air) return;
          air++;
          top = Math.min(top, feet(p, 'x')[1]);
          last = feet(p, 'x');
        });
        expect(air / 60, where).toBeLessThan(2.3);
        // from in front of the island they do not float up over the lawn first, to come down there
        if (dy > 0) expect(last[1] - top, where).toBeLessThan(3);
        expect(edge(PARK_MAP, a.x, a.z), where).toBeLessThan(0.96);
      }
  });

  it('ends with the hand, however that goes: nobody stays up there, and the park comes to rest', async () => {
    const ends: [string, (p: Park) => void, ((p: Park) => void)?][] = [
      ['let go', (p) => p.letGo()],
      ['taken away by the system', (p) => p.lost()],
      ['somebody else has the pointer now', (p) => p.untaken()],
      ['the button went up unseen', (p) => p.move([700, 400], 0)],
      ['the button went up, another one is still down', (p) => p.move(p.hand, 2)],
      ['the window has lost the focus', (p) => p.blur()],
      ['the park is stopped', (p) => p.e.setPaused(true), (p) => p.e.setPaused(false)],
      ['the window is hidden', (p) => p.hide(true), (p) => p.hide(false)],
      ['the picture is lost for good', (p) => (p.e as unknown as { gpu: { onFailed(): void } }).gpu.onFailed()],
      ['their session is over', (p) => p.e.setAgents([at('y')])]
    ];
    for (const reducedMotion of [false, true])
      for (const [name, end, back] of ends) {
        const p = await seated([at('x'), at('y')], { reducedMotion });
        const x = p.a('x');
        await carry(p, 'x', (s) => [Math.min(50, s * 200), 0], 0.8);
        expect(x.y, name).toBeGreaterThan(0.4);
        expect(p.taken, name).toBe(true);
        end(p);
        // a moment later, long before the window is seen to have been away
        await p.run(0.5);
        back?.(p);
        // the button may still be down: the rest of that press moves nobody, and turns nothing
        const [px, py] = p.hand;
        for (let i = 1; i <= 6; i++) {
          p.move([px + i * 12, py], 1);
          await p.run(1 / 60);
          if (reducedMotion) expect([x.y, x.air], name).toEqual([0, null]);
        }
        expect(p.cursor, name).not.toBe('grabbing');
        expect(p.taken, name).toBe(false);
        await p.run(1);
        expect([x.y, x.air], name).toEqual([0, null]);
        p.letGo();
        let still = 0;
        await p.run(25, () => (still = p.e.sim.moving ? 0 : still + 1));
        expect(still, name).toBeGreaterThan(30);
        expect(p.e.getYaw(), name).toBe(0);
        expect(p.said, name).toEqual([]);
        // … and the next press is as good as ever
        await carry(p, 'y', () => [30, 0], 0.2);
        expect(p.a('y').air, name).not.toBeNull();
        p.letGo();
      }
  });

  it('goes on when another button comes and goes meanwhile', async () => {
    const p = await seated([at('x')]);
    await carry(p, 'x', () => [30, 0], 0.5);
    for (const buttons of [3, 1]) {
      p.move(p.hand, buttons);
      await p.run(0.3);
      expect(p.a('x').y).toBeGreaterThan(0.4);
      expect(p.cursor).toBe('grabbing');
    }
    p.letGo();
    await p.run(1);
    expect(p.a('x').air).toBeNull();
  });

  it('and a pull with the right button that ends while the left one is down: the island stays, and no menu opens', async () => {
    const p = await seated([at('x')]);
    const menus = vi.fn();
    p.e.on('contextMenu', menus);
    const q = p.on1('x');
    const pull = async (px: number): Promise<void> => {
      p.move(q);
      p.press(false, { button: 2 });
      for (let i = 1; i <= 5; i++) {
        p.move([q[0] + (i * px) / 5, q[1]], 2);
        await p.run(1 / 60);
      }
      p.move(p.hand, 3);
      p.move(p.hand, 1);
      p.asksMenu();
      await p.run(3);
    };
    await pull(50);
    expect(menus).not.toHaveBeenCalled();
    const stands = ground(p);
    p.move([q[0] + 200, q[1]], 1);
    await p.run(0.5);
    expect(ground(p)).toEqual(stands);
    p.letGo();
    // … and one that pulled nothing has its menu
    await pull(0);
    expect(menus).toHaveBeenCalledTimes(1);
  });

  it('ends when the park is closed: the pointer is free again', async () => {
    const p = await seated([at('x')]);
    await carry(p, 'x', () => [30, 0], 0.5);
    const drop = vi.spyOn(p.e.sim, 'drop');
    p.e.destroy();
    expect(drop).toHaveBeenCalledTimes(1);
    expect([p.taken, p.cursor]).toEqual([false, '']);
  });

  it('does not begin any more when the window has lost the focus between the press and the pull', async () => {
    const p = await seated([at('x')]);
    const q = p.on1('x');
    p.move(q);
    p.press();
    p.blur();
    for (let i = 1; i <= 10; i++) {
      p.move([q[0] + i * 5, q[1]], 1);
      await p.run(1 / 60);
    }
    expect([p.a('x').air, p.e.getYaw(), p.cursor]).toEqual([null, 0, '']);
    p.letGo();
    expect(p.said).toEqual([]);
  });

  it('goes on when a session begins for the one in the hand', async () => {
    const p = new Park();
    p.e.setStaff({ staff: [{ id: 'r', kind: 'staff', presence: 'unbound', name: 'r', seed: 3, departmentId: 'd' }], departments: [] } as never);
    p.e.setAgents([]);
    await p.run(12);
    p.look(0);
    await p.run(0.5);
    const a = p.a(residentId('r'));
    const off = await carry(p, residentId('r'), (s) => [Math.min(40, s * 200), 0], 0.4);
    expect(off).toBeLessThan(0.1);
    p.e.setAgents([at('new', { staffId: 'r' })]);
    const [px, py] = p.hand;
    const was = feet(p, 'new');
    for (let i = 1; i <= 10; i++) {
      p.move([px - i * 4, py], 1);
      await p.run(1 / 60);
    }
    expect(p.a('new')).toBe(a);
    expect(far(feet(p, 'new'), [was[0] - 40, was[1]])).toBeLessThan(0.1);
    expect(p.cursor).toBe('grabbing');
    p.letGo();
    await p.run(1);
    expect([a.y, a.air]).toEqual([0, null]);
  });

  it('is no news to the page while it lasts: they stay the one pointed at until they have gone from under the hand', async () => {
    for (const reducedMotion of [false, true]) {
      const p = await seated([at('x')], { reducedMotion });
      const homes: boolean[] = [];
      p.e.on('view', (h) => homes.push(h));
      p.move(p.on1('x'));
      expect(p.told).toEqual(['x']);
      p.told.length = 0;
      await carry(p, 'x', (s) => [Math.min(120, s * 400), 0], 0.8, () => expect(p.e.hovered).toBe('x'));
      expect([p.told, p.said, homes]).toEqual([[], [], []]);
      p.letGo();
      expect(p.told).toEqual([]);
      // the pointer rests where it let go: it is told when nobody is there any more, and only once
      await p.run(8);
      expect(p.told.filter((id) => id !== 'x')).toEqual([null]);
      expect(p.told.at(-1)).toBeNull();
      expect([p.e.hovered, p.cursor]).toEqual([null, '']);
    }
  });

  describe('while the camera goes along with them', () => {
    /** close to x, who walks over to me and goes at full speed */
    async function walking(scale = CLOSE): Promise<Park> {
      const p = await seated([at('x'), at('y')], { me: true });
      p.e.select('x');
      p.e.follow('x');
      p.e.setPose({ scale });
      await p.run(3);
      p.e.setAgents([at('x', waiting), at('y')]);
      for (let i = 0; i < 600 && p.a('x').v < 1.5; i++) await p.run(1 / 60);
      await p.run(0.5);
      expect(p.a('x').v).toBeGreaterThan(1.5);
      p.said.length = 0;
      return p;
    }
    const homes = (p: Park): boolean[] => {
      const l: boolean[] = [];
      p.e.on('view', (h) => l.push(h));
      return l;
    };

    it('and they walk: they are under the hand at once, and it runs out softly on the spot, at most 12 px in a fifth of a second', async () => {
      // from as far as a double click goes, and from the closest there is
      for (const scale of [CLOSE, 13]) {
        const p = await walking(scale);
        // where the camera holds them, also while they walk
        const middle = feet(p, 'x');
        const told = homes(p);
        const at0 = ground(p);
        await p.run(1 / 60);
        const speed = far(ground(p), at0);
        expect(speed).toBeGreaterThan(scale / 4);
        let from: Xy = ground(p);
        const way: Xy[] = [];
        const off = await carry(p, 'x', (s) => [Math.min(60, s * 120), 0], 1.4, () => {
          if (p.a('x').air) way.push(ground(p));
          else from = ground(p);
        });
        expect(off).toBeLessThan(0.1);
        const stands = way.at(-1)!;
        for (const q of way) expect(far(q, from)).toBeLessThan(12);
        // not in one picture: the first step is most of what it was, and each one is smaller than the one before
        const steps = [from, ...way].slice(1).map((q, i) => far(q, [from, ...way][i]!));
        expect(steps[0]).toBeGreaterThan(speed * 0.5);
        for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeLessThan(steps[i - 1]! + 0.01);
        for (const q of way.slice(12)) expect(far(q, stands)).toBeLessThan(0.34);
        expect(way.length).toBeGreaterThan(60);
        // it is still theirs: nobody is told of anything, and once they are down it comes to them, softly
        p.letGo();
        let [last, quick, before] = [ground(p), 0, 0];
        await p.run(0.2);
        await p.run(4, () => {
          const v = far(ground(p), last);
          quick = Math.max(quick, Math.abs(v - before));
          [last, before] = [ground(p), v];
        });
        expect(quick).toBeLessThan(scale);
        expect(p.said).toEqual([]);
        expect(told).toEqual([]);
        await p.run(12);
        const x = p.a('x');
        expect(p.e.getPose()).toMatchObject({ x: x.x, z: x.z });
        expect(far(feet(p, 'x'), middle)).toBeLessThan(3);
      }
    });

    it('and they walk, and are down again where they were: they come back to the middle, not beside it', async () => {
      const p = await walking();
      const middle = feet(p, 'x');
      const at0 = { ...p.a('x') };
      // the hand goes up as far as they do: straight above where they were
      await carry(p, 'x', (s) => [0, -Math.min(61, s * 200)], 0.8);
      p.letGo();
      while (p.a('x').air) await p.run(1 / 60);
      expect(Math.hypot(p.a('x').x - at0.x, p.a('x').z - at0.z)).toBeLessThan(0.5);
      await p.run(12);
      expect(Math.hypot(p.a('x').x - at0.x, p.a('x').z - at0.z)).toBeGreaterThan(0.5);
      expect(far(feet(p, 'x'), middle)).toBeLessThan(3);
    });

    it('and it is still on its way to them: that stops as softly, and goes on when they are down', async () => {
      const p = await seated([at('x')]);
      const q = p.on1('x');
      const whole = p.e.orbit.view.scale;
      p.click(q);
      p.click(q);
      p.double();
      let [last, speed] = [ground(p), 0];
      await p.run(0.2, () => {
        speed = far(ground(p), last);
        last = ground(p);
      });
      expect(speed).toBeGreaterThan(5);
      const steps: number[] = [];
      const size: number[] = [];
      await carry(p, 'x', () => [30, 0], 0.8, () => {
        steps.push(far(ground(p), last));
        size.push(p.e.orbit.view.scale);
        last = ground(p);
      });
      expect(steps[0]).toBeLessThan(speed * 1.1);
      expect(steps[0]).toBeGreaterThan(speed * 0.3);
      for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeLessThan(steps[i - 1]! + 0.01);
      expect(Math.max(...steps.slice(12))).toBeLessThan(0.34);
      expect(size.at(-1)! / whole).toBeLessThan(2);
      p.letGo();
      await p.run(12);
      expect(p.e.orbit.view.scale / whole).toBeGreaterThan(2);
      expect(p.e.getPose()).toMatchObject({ x: p.a('x').x, z: p.a('x').z });
    });

    it('and the picture still grows on the way to them: also at its edges it stands within a fifth of a second, and not in one picture', async () => {
      for (const wait of [0.05, 0.1, 0.2, 0.35, 0.6]) {
        const p = await seated(Array.from({ length: 8 }, (_, i) => at(`a${i}`)));
        // whoever sits nearest to the middle: there the picture grows, and hardly goes anywhere
        const id = [...p.e.sim.actors.values()].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]!.id;
        /** points of the island; how far the one that went furthest is from where it was, of those in the window */
        const rim = (): Xy[] => ([[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]] as const).map(([x, z]) => p.to(x, 0, z));
        const inside = ([x, y]: Xy): boolean => x > 0 && y > 0 && x < p.e.orbit.w && y < p.e.orbit.h;
        const most = (now: Xy[], was: Xy[]): number => Math.max(...now.map((q, i) => (inside(q) ? far(q, was[i]!) : 0)));
        const q = p.on1(id);
        p.click(q);
        p.click(q);
        p.double();
        await p.run(wait);
        const before = rim();
        await p.run(1 / 60);
        const from = rim();
        const speed = most(from, before);
        const size = p.e.orbit.view.scale;
        const way: Xy[][] = [];
        await carry(p, id, () => [30, 0], 0.8, () => way.push(rim()));
        const where = `after ${wait} s`;
        // it was on its way, and growing: this says something only then
        expect(speed, where).toBeGreaterThan(2);
        expect(p.e.orbit.view.scale / size, where).toBeGreaterThan(1.005);
        const steps = way.map((w, i) => most(w, way[i - 1] ?? from));
        // as far as a walk may carry it on, or else as quick to stand as is not yet a blow: half of the way in the first picture
        expect(Math.max(...way.map((w) => most(w, from))), where).toBeLessThan(Math.max(12, steps[0]! * 2.1));
        for (const w of way.slice(11)) expect(most(w, way.at(-1)!), where).toBeLessThan(0.5);
        expect(steps[0]!, where).toBeGreaterThan(speed * 0.5);
        for (let i = 1; i < steps.length; i++) expect(steps[i]!, where).toBeLessThan(steps[i - 1]! + 0.01);
      }
    });

    it('and they sit: it does not move at all, not even near the rim, where the middle of the picture is held back', async () => {
      const p = await seated(Array.from({ length: 14 }, (_, i) => at(`a${i}`)));
      const rim = [...p.e.sim.actors.values()].sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0]!;
      for (const id of [rim.id, 'a0']) {
        p.e.select(id);
        p.e.follow(id);
        p.e.setPose({ scale: CLOSE });
        await p.run(4);
        const was = ground(p);
        const size = p.e.orbit.view.scale;
        await carry(p, id, (s) => [Math.min(60, s * 200), 0], 1, () => {
          expect(far(ground(p), was)).toBeLessThan(1e-6);
          expect(p.e.orbit.view.scale).toBe(size);
        });
        expect(p.a(id).y).toBeGreaterThan(0.4);
        p.letGo();
        await p.run(20);
        // there again, and so is the camera
        expect(far(ground(p), was)).toBeLessThan(1);
      }
    });

    it('and it is somebody else who is lifted: it waits as well, and goes on after the one it is with', async () => {
      const p = await walking(2.4);
      let from: Xy = ground(p);
      const way: Xy[] = [];
      const x0 = { ...p.a('x') };
      const off = await carry(p, 'y', (s) => [Math.min(40, s * 200), 0], 0.8, () => {
        if (p.a('y').air) way.push(ground(p));
        else from = ground(p);
      });
      expect(off).toBeLessThan(0.1);
      expect(Math.hypot(p.a('x').x - x0.x, p.a('x').z - x0.z)).toBeGreaterThan(0.8);
      for (const q of way) expect(far(q, from)).toBeLessThan(12);
      for (const q of way.slice(12)) expect(far(q, way.at(-1)!)).toBeLessThan(0.34);
      p.letGo();
      await p.run(10);
      expect(p.e.getPose()).toMatchObject({ x: p.a('x').x, z: p.a('x').z });
      expect(p.said).toEqual([]);
    });

    it('and nobody is to follow them any more: it stays where it is, without a jump', async () => {
      const p = await walking();
      await carry(p, 'x', (s) => [Math.min(60, s * 120), 0], 0.6);
      const was = ground(p);
      p.e.follow(null);
      let [last, most] = [was, 0];
      await p.run(1, () => {
        most = Math.max(most, far(ground(p), last));
        last = ground(p);
      });
      expect(most).toBeLessThan(3);
      p.letGo();
      await p.run(1);
      const then = ground(p);
      await p.run(3);
      expect(far(ground(p), then)).toBeLessThan(1e-6);
    });
  });
});

describe('the group photo', () => {
  /** at the front, all of the island; everybody and I in our places */
  async function park(people: AgentSnapshot[] | number = 6, o: { reducedMotion?: boolean } = {}): Promise<Park & { views: boolean[] }> {
    const p = Object.assign(new Park(o), { views: [] as boolean[] });
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents(typeof people === 'number' ? Array.from({ length: people }, (_, i) => at(`a${i}`)) : people);
    await p.run(14);
    p.said.length = 0;
    p.e.on('view', (home) => p.views.push(home));
    return p;
  }
  const group = (p: Park): Actor[] => [...p.e.sim.actors.values()].filter((a) => a.play?.kind === 'photo');
  const pitch = (p: Park): number => p.e.getPose().pitch / DEG;
  /** all of them stand, and the camera as well */
  async function posed(p: Park): Promise<void> {
    p.e.gather(true);
    await p.run(9);
    expect(p.e.sim.gathered).toBe(true);
    expect(p.e.orbit.busy).toBe(false);
  }
  /** the box around all who stand for it, from the shoes to the hats, px of the page */
  function box(p: Park): { l: number; r: number; t: number; b: number } {
    const all = group(p).flatMap((a) => {
      const { r } = p.e.orbit.view.cam;
      return [p.to(a.x - r[0] * 0.3, 0, a.z - r[2] * 0.3), p.to(a.x + r[0] * 0.3, 0, a.z + r[2] * 0.3), p.to(a.x, 1.75, a.z)];
    });
    return { l: Math.min(...all.map((q) => q[0])), r: Math.max(...all.map((q) => q[0])), t: Math.min(...all.map((q) => q[1])), b: Math.max(...all.map((q) => q[1])) };
  }

  it('everybody comes at once; the camera sets out in a picture of its own, and comes back to where it was', async () => {
    const p = await park();
    const was = { ...p.e.getPose() };
    const seen: boolean[] = [];
    p.e.gather(true);
    expect(group(p).map((a) => a.id).sort()).toEqual([ME_ID, ...Array.from({ length: 6 }, (_, i) => `a${i}`)].sort());
    expect(p.e.orbit.busy).toBe(false);
    await p.run(3 / 60, () => seen.push(p.e.orbit.busy));
    expect(seen).toEqual([false, true, true]);
    expect(p.views).toEqual([false]);
    // the same again changes nothing
    const call = vi.spyOn(p.e.sim, 'gather');
    p.e.gather(true);
    expect(call).not.toHaveBeenCalled();
    await p.run(9);
    expect(p.e.sim.gathered).toBe(true);
    expect(pitch(p)).toBeCloseTo(22, 3);
    expect(p.e.getYaw()).toBe(was.yaw);
    p.e.gather(false);
    p.e.gather(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(p.e.orbit.busy).toBe(false);
    await p.run(8);
    expect(p.e.getPose()).toEqual(was);
    expect(p.e.orbit.home).toBe(true);
    // the page's button for the main view came once and went once
    expect(p.views).toEqual([false, true]);
    expect(group(p)).toEqual([]);
    expect(p.said).toEqual([]);
  });

  it('the boards of the projects go while all stand for it, softly, and come back after it', async () => {
    const p = await park();
    const boards = p.props('sign').map((b) => [b.x, b.y, b.z]);
    expect(boards.length).toBeGreaterThan(0);
    // (things that stand upright where a board is, as they are painted)
    const seen = (): number[] =>
      (p.e as unknown as { things(): { model: Float32Array; fade?: number }[] })
        .things()
        .filter((d) => boards.some((b) => b.every((v, i) => Math.abs(v - d.model[12 + i]!) < 1e-4)))
        .map((d) => d.fade ?? 0);
    expect(seen()).toEqual(boards.map(() => 0));
    p.e.gather(true);
    await p.run(0.15);
    expect(seen()).toHaveLength(boards.length);
    for (const f of seen()) {
      expect(f).toBeGreaterThan(0);
      expect(f).toBeLessThan(1);
    }
    await p.run(2);
    expect(seen()).toEqual([]);
    p.e.gather(false);
    await p.run(3);
    expect(seen()).toEqual(boards.map(() => 0));
  });

  it('all of them are in the picture, over the bar with the shutter, as large as that allows', async () => {
    for (const [w, h] of [[1424, 861], [700, 520], [1100, 1300], [2300, 1300]] as const)
      for (const n of [1, 5, 15]) {
        const p = await park(n);
        Object.assign(p.canvas, { clientWidth: w, clientHeight: h });
        p.e.resize();
        await posed(p);
        const q = box(p);
        const which = `${n} in ${w} x ${h}`;
        expect(q.l, which).toBeGreaterThan(0);
        expect(q.r, which).toBeLessThan(w);
        expect(q.t, which).toBeGreaterThan(20);
        expect(q.b, which).toBeLessThan(h - 80);
        // in the middle, and a little below it
        expect(Math.abs((q.l + q.r) / 2 - w / 2), which).toBeLessThan(w * 0.1);
        expect((q.t + q.b) / 2 / h, which).toBeGreaterThan(0.4);
        expect((q.t + q.b) / 2 / h, which).toBeLessThan(0.62);
        // near enough to know them
        expect(Math.max((q.r - q.l) / w, (q.b - q.t) / h, p.e.getScale() / 13), which).toBeGreaterThan(0.6);
        // but not nearer than the park can be seen: the page's buttons go on from there
        expect(p.e.getPose().scale, which).toBeLessThanOrEqual(13);
        p.e.destroy();
      }
  });

  it('comes back the shorter way around, to the size and the place it had', async () => {
    const p = await park();
    p.e.setPose({ yaw: 30 * DEG, pitch: 50 * DEG, scale: 4, x: 1, y: 0.5, z: 2 });
    await p.run(0.5);
    const was = { ...p.e.getPose() };
    await posed(p);
    p.e.turnBy(800 * DEG);
    await p.run(12);
    p.e.gather(false);
    await p.run(8);
    expect(p.e.getYaw() / DEG).toBeCloseTo(750, 3);
    expect({ ...p.e.getPose(), yaw: was.yaw }).toEqual(was);
  });

  it('they look to where the camera comes to rest, also when it still turns', async () => {
    const p = await park();
    await p.pull([400, 500]);
    expect(p.e.orbit.rolling).toBe(true);
    const rest = p.e.orbit.goal.yaw;
    expect(Math.abs(rest - p.e.getYaw())).toBeGreaterThan(1 * DEG);
    p.e.gather(true);
    await p.run(9);
    expect(Math.abs(p.e.getYaw())).toBeGreaterThan(5 * DEG);
    for (const a of group(p)) expect(Math.abs(turn(a.yaw, p.e.getYaw() + Math.PI / 4))).toBeLessThan(1 * DEG);
    p.e.gather(false);
    await p.run(8);
    // back to where it would have come to rest, not to where it was when the button was pressed
    expect(p.e.getYaw()).toBeCloseTo(rest, 9);
    expect(p.e.getPose()).toMatchObject({ scale: 'auto', x: 0, y: null, z: 0 });
  });

  it('looks down at least 20 degrees as long as it is on, whoever pulls; after it as low as ever', async () => {
    const p = await park();
    const down = async (): Promise<void> => {
      for (let k = 0; k < 2; k++) {
        p.move([200, 700]);
        p.press();
        for (let i = 1; i <= 30; i++) {
          p.move([200, 700 - i * 20], 1);
          await p.run(1 / 60);
        }
        p.letGo();
        await p.run(2);
      }
    };
    p.look(0, 15);
    await posed(p);
    await down();
    expect(pitch(p)).toBeCloseTo(20, 6);
    p.e.gather(false);
    await p.run(6);
    // it had been lower before
    expect(pitch(p)).toBeCloseTo(15, 6);
    await down();
    expect(pitch(p)).toBeCloseTo(14, 6);
  });

  it('whoever stands there stays there: no click, no double click and no drag does anything but turn the island', async () => {
    const p = await park();
    await posed(p);
    const stand = (): [string, number, number][] => group(p).map((a) => [a.id, a.x, a.z]);
    const was = stand();
    const calls = (['lift', 'walkMe', 'lookMe', 'touch'] as const).map((f) => vi.spyOn(p.e.sim, f));
    p.e.setPose({ scale: 'auto', x: 0, y: null, z: 0 });
    await p.run(0.5);
    // they may stand elsewhere after every turn
    const places: [string, () => readonly [number, number]][] = [['somebody', () => p.on1('a3')], ['me', () => p.on1(ME_ID)], ['the lawn', () => p.to(0.3, 0, 4.1)], ['the water', () => p.thing('pond')], ['a basket', () => p.thing('basket')]];
    for (const [what, where] of places) {
      const to = where();
      p.move(to);
      await p.run(0.2);
      expect(p.cursor, what).toBe('');
      const { yaw, scale } = p.e.getPose();
      p.click(to);
      await p.run(1);
      expect([p.e.getPose().yaw, p.e.getPose().scale], what).toEqual([yaw, scale]);
      // a click on me is for what is behind me; two of them on the lawn bring back the front
      if (what !== 'the lawn' && what !== 'me') {
        p.click(to);
        await p.run(0.1);
        p.click(to);
        p.double();
        await p.run(1);
        expect([p.e.getPose().yaw, p.e.getPose().scale], what).toEqual([yaw, scale]);
      }
      await p.pull(to);
      await p.run(3);
      expect(Math.abs(p.e.getYaw() - yaw), what).toBeGreaterThan(3 * DEG);
      p.e.setPose({ yaw });
      await p.run(6);
    }
    expect(calls.map((c) => c.mock.calls.length)).toEqual([0, 0, 0, 0]);
    expect(p.said).toEqual([]);
    expect(stand().map(([id]) => id)).toEqual(was.map(([id]) => id));
    // … and it is over: all of it works again
    p.e.gather(false);
    await p.run(20);
    p.e.setPose({ yaw: 0, scale: 'auto', x: 0, y: null, z: 0 });
    await p.run(0.5);
    p.click(p.thing('basket'));
    expect(calls[3]!.mock.calls.length).toBe(1);
    p.click(p.on1('a3'));
    expect(p.said).toEqual([['select', 'a3']]);
  });

  it('the page may let go of somebody or follow them right after it: the camera flies to all of them', async () => {
    const p = await park();
    p.e.select('a1');
    p.e.follow('a1');
    await p.run(3);
    p.said.length = 0;
    p.e.gather(true);
    // what was chosen and followed is not any more; the page is told of the one it cannot know
    expect(p.e.selected).toBeNull();
    expect(p.said).toEqual([['follow', null]]);
    p.e.select(null);
    p.e.follow(null);
    await p.run(0.1);
    p.e.follow('a2');
    p.e.focus('a2');
    await p.run(8);
    expect(pitch(p)).toBeCloseTo(22, 3);
    expect([p.e.getPose().x, p.e.getPose().z]).toEqual([TREE.x, TREE.z]);
  });

  it('who waits for me is still one click away: their words, or their head at the edge', async () => {
    const p = await park([at('a0'), at('a1', waiting), at('a2'), at('a3', failed)]);
    await posed(p);
    const tags = (p.e as unknown as { tags: { list: { a: Actor; say: boolean; away: boolean; brief: boolean; b: { x: number; y: number; w: number; h: number }; m: { x: number; y: number; w: number; h: number }; ex: { at: number }; ey: { at: number } }[]; heads: { w: number }[] } }).tags;
    const tag = (id: string): (typeof tags.list)[number] => tags.list.find((t) => t.a.id === id)!;
    const words = (id: string): [number, number] => {
      const t = tag(id);
      const q = t.brief ? t.m : t.b;
      return [q.x + q.w / 2, q.y + q.h / 2];
    };
    // somebody else's trouble does not end it, nor does the body of who waits
    expect(tag('a3').say).toBe(true);
    p.move(words('a3'));
    await p.run(0.5);
    expect(p.cursor).toBe('');
    p.click(words('a3'));
    p.click(p.on1('a1'));
    expect(p.said).toEqual([]);
    p.move(words('a1'));
    await p.run(0.5);
    expect(p.cursor).toBe('pointer');
    p.click(words('a1'));
    expect(p.said).toEqual([['select', 'a1']]);
    p.said.length = 0;
    // the picture is somewhere else
    p.e.setPose({ scale: 8, x: 7, y: 0.5, z: 7 });
    await p.run(1.5);
    expect(tag('a1').away).toBe(true);
    const r = tags.heads[0]!.w / 2;
    const yaw = p.e.getYaw();
    p.click([tag('a1').ex.at + r, tag('a1').ey.at + r]);
    expect(p.said).toEqual([['select', 'a1']]);
    await p.run(1);
    expect(p.e.getYaw()).toBe(yaw);
    // as the page does it: the photo ends, and the camera goes to them and back to its size at once
    p.e.gather(false);
    p.e.select('a1');
    p.e.follow('a1');
    await p.run(8);
    expect(p.e.getPose().scale).toBe('auto');
    expect(pitch(p)).toBeCloseTo(34, 3);
  });

  it('the main view is the front of all of them, by the button and by a double click on the lawn', async () => {
    const p = await park();
    await posed(p);
    const front = { ...p.e.getPose() };
    for (const how of ['button', 'double']) {
      p.e.setPose({ yaw: 200 * DEG, pitch: 60 * DEG, scale: 'auto', x: 0, y: null, z: 0 });
      await p.run(2);
      if (how === 'button') {
        p.e.setOptions({ scale: 'auto' });
        p.e.resetView();
      } else {
        const beside = [30, 30] as const;
        expect(p.e.pick(...beside)).toBeNull();
        p.click(beside);
        await p.run(0.1);
        p.click(beside);
        p.double();
      }
      await p.run(9);
      expect(p.e.getYaw() / DEG, how).toBeCloseTo(360, 3);
      expect(pitch(p), how).toBeCloseTo(22, 3);
      expect(p.e.getPose(), how).toMatchObject({ x: front.x, z: front.z });
      expect(p.e.getScale(), how).toBeGreaterThan((front.scale as number) * 0.7);
      expect(p.e.sim.gathered, how).toBe(true);
    }
    expect(p.views).toEqual([false]);
  });

  it('whoever is in the hand comes down first, and a click that was about to send me does not', async () => {
    const p = await park();
    const to = p.to(0.3, 0, 4.1);
    p.click(to);
    const walk = vi.spyOn(p.e.sim, 'walkMe');
    p.e.gather(true);
    await p.run(1);
    expect(walk).not.toHaveBeenCalled();
    p.e.gather(false);
    await p.run(25);
    const [x, y] = p.on1('a2');
    p.move([x, y]);
    p.press();
    for (let i = 1; i <= 20; i++) {
      p.move([x + i * 3, y], 1);
      await p.run(1 / 60);
    }
    expect(p.a('a2').y).toBeGreaterThan(0.2);
    p.e.gather(true);
    expect(p.taken).toBe(false);
    await p.run(9);
    expect(p.a('a2').y).toBe(0);
    expect(p.a('a2').play?.kind).toBe('photo');
    expect(p.e.sim.gathered).toBe(true);
    // the button of the mouse is still down, and it holds nobody and nothing
    const yaw = p.e.getYaw();
    p.move([x + 200, y], 1);
    await p.run(0.3);
    expect(p.e.getYaw()).toBe(yaw);
    p.letGo();
  });

  it('with less motion all of it is there in the next picture, and back in the next', async () => {
    const p = await park(6, { reducedMotion: true });
    const was = { ...p.e.getPose() };
    p.e.gather(true);
    await p.run(2 / 60);
    expect(p.e.sim.gathered).toBe(true);
    expect(pitch(p)).toBeCloseTo(22, 6);
    p.e.gather(false);
    await p.run(2 / 60);
    expect(p.e.getPose()).toEqual(was);
    expect([...p.e.sim.actors.values()].every((a) => a.spot === a.goal && !a.way.length)).toBe(true);
  });

  it('the small island knows nothing of it, and a park that is gone neither', async () => {
    const w = new Park({ widget: true });
    w.e.setAgents([at('x')]);
    await w.run(2);
    const was = { ...w.e.getPose() };
    w.e.gather(true);
    await w.run(1);
    expect(w.e.getPose()).toEqual(was);
    expect(group(w)).toEqual([]);
    const p = await park();
    p.e.gather(true);
    // the graphics card is gone for good: the page takes the office instead, which has no tree
    (p.e as unknown as { gpu: { onFailed(): void } }).gpu.onFailed();
    expect(group(p)).toEqual([]);
    p.e.destroy();
    p.e.gather(true);
    expect(group(p)).toEqual([]);
  });

  describe('the picture itself', () => {
    const [W, H] = [2160, 1440];
    /** the photo as the engine asked for it: where a point of the park is on it, px, and its size against the window */
    function shot(p: Park): { on: (x: number, y: number, z: number) => [number, number]; size: number; line: number; c: HTMLCanvasElement } {
      const c = p.e.photo(W, H)!;
      expect([c.width, c.height]).toEqual([W, H]);
      const { w, h, v } = card.last!;
      expect([w, h]).toEqual([W, H]);
      const { r, u } = p.e.orbit.view.cam;
      const on = (x: number, y: number, z: number): [number, number] => [W / 2 + (x * r[0] + z * r[2] - v.x) * v.scale, H / 2 - (x * u[0] + y * u[1] + z * u[2] - v.y) * v.scale];
      return { on, c, size: v.scale / p.e.orbit.view.scale, line: v.dpr / v.scale / (p.e.orbit.view.dpr / p.e.orbit.view.scale) };
    }
    async function sized(n: number, w: number, h: number): Promise<Park> {
      const p = await park(n);
      Object.assign(p.canvas, { clientWidth: w, clientHeight: h });
      p.e.resize();
      await posed(p);
      return p;
    }
    /** nobody of the group is cut off, from the shoes to the hats and with the arms out */
    function whole(p: Park, on: (x: number, y: number, z: number) => [number, number], which: string): void {
      const { r } = p.e.orbit.view.cam;
      expect(group(p).length).toBeGreaterThan(1);
      for (const a of group(p))
        for (const [side, up] of [[-0.55, 1.2], [0.55, 1.2], [0, 0], [0, 1.75]] as const) {
          const [x, y] = on(a.x + r[0] * side, a.y + up, a.z + r[2] * side);
          expect(Math.min(x, W - x, y, H - y), `${which}, ${a.id}`).toBeGreaterThan(10);
        }
    }

    it('is the window cut to the shape of the card: in a wide one nobody becomes small, in a high one neither', async () => {
      for (const [w, h] of [[1044, 773], [1424, 773], [2300, 780], [900, 900], [700, 520]] as const)
        for (const n of [1, 15]) {
          const p = await sized(n, w, h);
          const { on, size, line } = shot(p);
          const which = `${n} in ${w} x ${h}`;
          whole(p, on, which);
          const cut = Math.max(W / w, H / h);
          expect(size, which).toBeLessThanOrEqual(cut * (1 + 1e-9));
          // no smaller than that, unless the outermost of them would lose an arm (m)
          const xs = group(p).map((a) => on(a.x, 1, a.z)[0]);
          const beside = Math.max(Math.min(...xs), W - Math.max(...xs)) / size / p.e.orbit.view.scale;
          if (size < cut * 0.999) expect(beside, which).toBeLessThan(0.65);
          // the lines are as thick against the people as in the window
          expect(line, which).toBeCloseTo(1, 9);
          p.e.destroy();
        }
    });

    it('has all of them on it, also when the window shows only some: from further away, and no closer than there', async () => {
      const p = await sized(15, 1424, 773);
      for (const pose of [{ scale: 11, x: -6, y: 0.7, z: -1 }, { scale: 13, x: TREE.x, y: 0.7, z: TREE.z }, { scale: 6, x: 5, y: 0.7, z: 5 }, { scale: 9, pitch: 60 * DEG, x: TREE.x, y: 0.7, z: TREE.z }]) {
        p.e.setPose(pose);
        await p.run(0.5);
        const { on, size } = shot(p);
        whole(p, on, JSON.stringify(pose));
        expect(size).toBeLessThanOrEqual(H / 773 + 1e-9);
      }
    });

    it('shows the whole island when the window does, from every side', async () => {
      for (const [w, h] of [[2300, 780], [1424, 773], [900, 900]] as const) {
        const p = await sized(6, w, h);
        for (const [yaw, pitch] of [[0, 34], [0, 22], [100, 30], [230, 50]] as const) {
          p.e.setPose({ yaw: yaw * DEG, pitch: pitch * DEG, scale: 'auto', x: 0, y: null, z: 0 });
          await p.run(8);
          const { on } = shot(p);
          // the rim all around, and the top of the big tree
          const at = [on(TREE.x, 5, TREE.z), ...Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12).map((a) => {
            const k = 0.99 / edge(PARK_MAP, Math.cos(a), Math.sin(a));
            return on(Math.cos(a) * k, 0, Math.sin(a) * k);
          })];
          const [xs, ys] = [at.map((q) => q[0]), at.map((q) => q[1])];
          const which = `${w} x ${h}, ${yaw} ${pitch}`;
          expect(Math.min(...xs, ...ys, W - Math.max(...xs), H - Math.max(...ys)), which).toBeGreaterThan(-1);
          // … and fills it
          expect(Math.max((Math.max(...xs) - Math.min(...xs)) / W, (Math.max(...ys) - Math.min(...ys)) / H), which).toBeGreaterThan(0.7);
        }
        p.e.destroy();
      }
    });

    it('the picture of the window is not touched by it: none is painted again', async () => {
      const p = await sized(6, 1424, 773);
      await p.run(1);
      const n = card.pictures;
      shot(p);
      await expect(developed(p)).resolves.toBe(true);
      await p.run(3);
      expect(card.pictures).toBe(n);
      // … and nothing on the island moves: the card has all the time there is
      expect(card.looks).toBe(0);
    });

    /** the photo as the page takes it, while `each` happens with every picture of the display */
    async function developed(p: Park, each: () => void = () => undefined, got: (s: { y: number; h: number }) => void = () => undefined, most = 40): Promise<boolean> {
      let end: boolean | null = null;
      void p.e.develop(W, H, got).then((r) => (end = r));
      for (let i = 0; i < most && end === null; i++) {
        each();
        await p.run(1 / 60);
      }
      return end!;
    }

    it('comes in parts, one with a picture of the display, and all of them are of the moment it was asked for', async () => {
      const p = await sized(15, 1424, 773);
      shot(p);
      // … as the one in one piece, from the same moment
      const [moment] = card.parts;
      card.parts = [];
      const { x, y } = p.e.orbit.view;
      const each: number[] = [];
      const from: number[] = [];
      p.move([700, 30]);
      p.press();
      let i = 0;
      const n = card.pictures;
      const hand = (): void => {
        each.push(card.parts.length);
        p.move([700 + ++i * 20, 30], 1);
      };
      await expect(developed(p, hand, (s) => from.push(s.y, s.h))).resolves.toBe(true);
      expect(from).toEqual([0, 360, 360, 360, 720, 360, 1080, 360]);
      // the first one waits until a picture of the turning island has shown that there is room beside it
      expect(each.slice(0, 6)).toEqual([0, 0, 1, 2, 3, 4]);
      expect(card.parts).toEqual([moment, moment, moment, moment]);
      // the island has gone on in the hand, a picture of it with each picture of the display, and so have they
      expect([p.e.orbit.view.x, p.e.orbit.view.y]).not.toEqual([x, y]);
      expect(card.pictures - n).toBeGreaterThanOrEqual(4);
      p.letGo();
      await p.run(1);
      card.parts = [];
      shot(p);
      expect(card.parts[0]).not.toBe(moment);
    });

    it.each(['no', 'late'] as const)('waits while the card has no time beside the island that is turned (%s), and is of the moment it was asked for all the same', async (spare) => {
      const p = await sized(15, 1424, 773);
      shot(p);
      const [moment] = card.parts;
      card.parts = [];
      p.move([700, 30]);
      p.press();
      card.spare = spare;
      const each: number[] = [];
      let n = card.pictures;
      let i = 0;
      const end = await developed(p, () => {
        // the window has a picture of its own with every one of the display, whether or not a part of the photo is painted
        if (i > 1) expect(card.pictures).toBe(n + 1);
        n = card.pictures;
        each.push(card.parts.length);
        // one quick picture in between is only luck
        card.spare = i === 8 || i >= 20 ? 'yes' : spare;
        p.move([700 + ++i * 20, 30], 1);
      });
      expect(end).toBe(true);
      // a tenth of a second with time to spare, then one with each picture
      const first = each.indexOf(1);
      expect(first - 20).toBeGreaterThanOrEqual(6);
      expect(first - 20).toBeLessThanOrEqual(7);
      expect(each.slice(first, first + 4)).toEqual([1, 2, 3, 4]);
      expect(card.parts).toEqual([moment, moment, moment, moment]);
      // nobody looks any longer
      card.looks = 0;
      await p.run(0.2, () => p.move([700 + ++i * 20, 30], 1));
      expect(card.looks).toBeLessThanOrEqual(1);
    });

    it('comes also when the card never has time to spare: after a good second, a part with one picture in four; and at once when the island comes to rest', async () => {
      for (const rests of [false, true]) {
        const p = await sized(15, 1424, 773);
        card.parts = [];
        card.spare = 'no';
        p.move([700, 30]);
        p.press();
        if (rests) {
          // it is on its way there when the shutter is pressed
          for (let i = 1; i < 6; i++) {
            p.move([700 + i * 15, 30], 1);
            await p.run(1 / 60);
          }
          p.letGo();
          await p.run(0.6);
        }
        const at: number[] = [];
        let last = 0;
        let i = 0;
        const end = await developed(p, () => {
          while (at.length < card.parts.length) at.push(i);
          if (!at.length) last = card.looks;
          i++;
          if (!rests) p.move([700 + 300 * Math.sin(i / 20), 30], 1);
        }, undefined, 120);
        expect(end).toBe(true);
        while (at.length < card.parts.length) at.push(i);
        const steps = at.slice(1).map((n, k) => n - at[k]!);
        // somebody has looked after every picture until then
        expect(last).toBeGreaterThan(5);
        if (rests) {
          expect(at[0]).toBeGreaterThan(5);
          expect(at[0]).toBeLessThan(60);
          expect(steps).toEqual([1, 1, 1]);
        } else {
          expect(at[0]).toBeGreaterThanOrEqual(72);
          expect(at[0]).toBeLessThanOrEqual(76);
          expect(steps).toEqual([4, 4, 4]);
        }
        p.e.destroy();
      }
    });

    it('needs the clothes of whoever is on it until it is painted, and no longer', async () => {
      const dress = (n: number, i: number): AgentSnapshot[] => Array.from({ length: n }, (_, k) => at(`a${k}`, { avatarSeed: 1000 * i + k }));
      const p = await sized(15, 1424, 773);
      p.e.setAgents(dress(15, 1));
      await p.run(1);
      const figures = (p.e as unknown as { figures: Map<unknown, { mesh: unknown }> }).figures;
      const worn = new Set([...figures.values()].map((f) => f.mesh));
      const tidy = (): void => {
        for (const _ of (p.e as unknown as { dropMeshes(): Iterable<unknown> }).dropMeshes());
      };
      let i = 1;
      const seen = await developed(p, () => {
        // new ones for all of them, and the old ones are looked through at once
        if (i === 1) p.e.setAgents(dress(15, ++i));
        p.e.step(1 / 60);
        tidy();
        if (card.ended === 0) expect(card.freed.filter((m) => worn.has(m))).toEqual([]);
      });
      expect(seen).toBe(true);
      await p.run(1);
      tidy();
      expect(card.freed.filter((m) => worn.has(m)).length).toBeGreaterThan(10);
    });

    it('two at once do not end each other: the clothes on either stay until it is painted, and the card is looked after for both', async () => {
      const dress = (n: number, i: number): AgentSnapshot[] => Array.from({ length: n }, (_, k) => at(`a${k}`, { avatarSeed: 1000 * i + k }));
      const p = await sized(6, 1424, 773);
      const own = p.e as unknown as { figures: Map<unknown, { mesh: unknown }>; dropMeshes(): Iterable<unknown>; portrayed: unknown[] };
      const tidy = (): void => {
        for (const _ of own.dropMeshes());
      };
      const shots: { worn: Set<unknown>; end: boolean | null }[] = [];
      const take = (): void => {
        const one = { worn: new Set([...own.figures.values()].map((f) => f.mesh)), end: null as boolean | null };
        shots.push(one);
        void p.e.develop(W, H, () => undefined).then((r) => (one.end = r));
      };
      /** a picture of the display while the island is turned; nobody wears what is on a photo any more, and all that is looked through */
      let x = 700;
      const next = async (): Promise<void> => {
        p.move([(x += 5), 30], 1);
        await p.run(1 / 60);
        tidy();
        for (const s of shots) if (s.end === null) expect(card.freed.filter((m) => s.worn.has(m))).toEqual([]);
      };
      p.e.setAgents(dress(6, 1));
      await p.run(1);
      take();
      p.e.setAgents(dress(6, 2));
      p.move([700, 30]);
      p.press();
      for (let i = 0; i < 3; i++) await next();
      take();
      p.e.setAgents(dress(6, 3));
      while (shots[0]!.end === null) await next();
      expect(shots[0]!.end).toBe(true);
      // the other one goes on, beside an island that still moves
      expect(shots[1]!.end).toBeNull();
      expect(own.portrayed.length).toBe(1);
      card.looks = 0;
      await next();
      await next();
      expect(card.looks).toBeGreaterThan(0);
      for (let i = 0; i < 60 && shots[1]!.end === null; i++) await next();
      expect(shots[1]!.end).toBe(true);
      expect(own.portrayed).toEqual([]);
    });

    it('is none when the card goes away meanwhile, when painting fails or the park is closed; nothing is left behind', async () => {
      const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      for (const what of ['lost', 'breaks', 'closed'] as const) {
        const p = await sized(6, 1424, 773);
        card.ended = 0;
        let i = 0;
        const end = await developed(p, () => {
          if (++i !== 3) return;
          if (what === 'closed') p.e.destroy();
          else card[what] = true;
        });
        expect(end, what).toBe(false);
        expect(card.ended, what).toBe(1);
        expect((p.e as unknown as { portrayed: unknown[] }).portrayed, what).toEqual([]);
        card.lost = card.breaks = false;
        if (what !== 'closed') p.e.destroy();
      }
      expect(said).toHaveBeenCalledTimes(1);
      said.mockRestore();
    });

    it('is none without the graphics card, and one again when that is back', async () => {
      const p = await sized(6, 1424, 773);
      card.lost = true;
      const n = card.pictures;
      expect(p.e.photo(W, H)).toBeNull();
      await expect(p.e.develop(W, H, () => undefined)).resolves.toBe(false);
      expect([card.pictures, card.parts.length]).toEqual([n, 0]);
      card.lost = false;
      (p.e as unknown as { gpu: { onRestored(): void } }).gpu.onRestored();
      whole(p, shot(p).on, 'restored');
      expect(p.e.sim.gathered).toBe(true);
    });
  });

  describe('everybody stands', () => {
    /** … and what the page hears of it */
    async function watched(people: AgentSnapshot[] | number = 8, o: { reducedMotion?: boolean } = {}): Promise<{ p: Park; told: boolean[]; shut: () => void }> {
      const p = await park(people, o);
      const told: boolean[] = [];
      p.e.on('gathered', (yes) => {
        told.push(yes);
        // never on the way, neither theirs nor the camera's
        if (yes) expect([p.e.sim.gathered, p.e.orbit.rolling]).toEqual([true, false]);
      });
      return { p, told, shut: () => void (told.length = 0) };
    }
    const places = (p: Park): string => JSON.stringify(group(p).map((a) => [a.id, a.play!.spot!.x, a.play!.spot!.z]));
    const hidden = (p: Park): number => p.e.sim.hiddenFaces(p.e.getYaw() + Math.PI / 4, p.e.getPose().pitch);
    /** a pull of the hand by so many degrees, and until all of it has come to rest; `each` picture in which it moved, also the last */
    async function turned(p: Park, deg: number, each?: () => void): Promise<void> {
      const before = p.e.getYaw();
      p.move([700, 30]);
      p.press();
      const px = (-deg / 180) * 1424;
      for (let i = 1; i <= 90; i++) {
        p.move([700 + px * (0.5 - Math.cos((Math.PI * i) / 90) / 2), 30], 1);
        await p.run(1 / 60);
        each?.();
      }
      p.letGo();
      for (let i = 0; p.e.orbit.busy; i++) {
        expect(i).toBeLessThan(600);
        await p.run(1 / 60);
        each?.();
      }
      // the first picture that stands
      await p.run(3 / 60);
      // a quick hand slips
      expect((p.e.getYaw() - before) / DEG / deg).toBeGreaterThan(0.6);
    }

    it('the page hears it once, when the last of them stands and the camera as well', async () => {
      const { p, told } = await watched();
      p.e.gather(true);
      let [stood, came] = [0, 0];
      await p.run(9, () => {
        if (!stood && p.e.sim.gathered && !p.e.orbit.busy) stood = dom.now;
        if (!came && told.length) came = dom.now;
      });
      expect(told).toEqual([true]);
      expect(came - stood).toBeLessThan(50);
      p.e.gather(false);
      await p.run(9);
      expect(told).toEqual([true]);
      // … and the next time again
      p.e.gather(true);
      await p.run(9);
      expect(told).toEqual([true, true]);
    });

    it('closer, further, aside, a click: they still stand', async () => {
      const { p, told, shut } = await watched();
      await posed(p);
      shut();
      const was = places(p);
      p.wheel(-100);
      await p.run(1);
      p.e.setPose({ x: TREE.x + 0.5 }, 500);
      await p.run(2);
      p.move([700, 30]);
      p.press();
      p.move([703, 30], 1);
      await p.run(0.2);
      p.letGo();
      await p.run(1);
      expect(told).toEqual([]);
      expect(places(p)).toBe(was);
    });

    it('turned far they stay where they are until it has come to rest; then whoever is hidden is not any more', async () => {
      const { p, told, shut } = await watched(12);
      await posed(p);
      let moved = 0;
      for (const deg of [75, 90, -130, 100, 150, -60]) {
        shut();
        const was = places(p);
        await turned(p, deg, () => {
          expect(places(p)).toBe(was);
          expect(told.length ? told : [false]).toEqual([false]);
        });
        // new places exactly when somebody's face is hidden from there
        expect(places(p) !== was, `${deg}`).toBe(hidden(p) > 0);
        if (places(p) !== was) moved++;
        await p.run(9);
        expect(told, `${deg}`).toEqual([false, true]);
        expect(hidden(p), `${deg}`).toBe(0);
        for (const a of group(p)) expect(Math.abs(turn(a.yaw, p.e.getYaw() + Math.PI / 4))).toBeLessThan(2 * DEG);
      }
      expect(moved).toBeGreaterThan(1);
    });

    it('a hand that holds the island still in the middle of a turn has not let go of it: nobody sets out', async () => {
      const { p, told, shut } = await watched(12);
      await posed(p);
      shut();
      const was = places(p);
      p.move([700, 30]);
      p.press();
      for (let i = 1; i <= 45; i++) {
        p.move([700 - 15 * i, 30], 1);
        await p.run(1 / 60);
      }
      await p.run(2);
      expect(p.e.orbit.busy).toBe(false);
      expect(hidden(p)).toBeGreaterThan(0);
      expect(places(p)).toBe(was);
      expect(told).toEqual([false]);
      p.letGo();
      await p.run(9);
      expect(places(p)).not.toBe(was);
      expect(told).toEqual([false, true]);
    });

    it('turned a little, with every face to be seen, they only look here from where they stand', async () => {
      const { p, told, shut } = await watched(1);
      await posed(p);
      shut();
      const was = places(p);
      await turned(p, 32);
      await p.run(3);
      expect(told).toEqual([false, true]);
      expect(places(p)).toBe(was);
      expect(hidden(p)).toBe(0);
      for (const a of group(p)) expect(Math.abs(turn(a.yaw, p.e.getYaw() + Math.PI / 4))).toBeLessThan(2 * DEG);
    });

    /** all of them are in the window, over the bar with the shutter */
    function inside(p: Park, which: string): void {
      const [w, h] = [p.canvas.clientWidth, p.canvas.clientHeight];
      const q = box(p);
      expect(Math.min(q.l, w - q.r, q.t, h - 70 - q.b), which).toBeGreaterThan(0);
    }

    it('the main view is as close and as high as the first one, from whichever side it is asked for', async () => {
      for (const o of [{}, { reducedMotion: true }]) {
        const { p } = await watched(15, o);
        await posed(p);
        const first = box(p);
        for (const [deg, how] of [[-173, 'button'], [120, 'double'], [88, 'button'], [30, 'button']] as const) {
          p.e.turnBy(deg * DEG);
          await p.run(12);
          if (how === 'button') p.e.resetView();
          else {
            p.click([30, 30]);
            await p.run(0.1);
            p.click([30, 30]);
            p.double();
          }
          await p.run(12);
          const which = `${deg} by ${how}`;
          expect(Math.abs(turn(0, p.e.getYaw())), which).toBeLessThan(0.01 * DEG);
          inside(p, which);
          const q = box(p);
          expect(Math.abs(q.b - first.b), which).toBeLessThan(30);
          expect(Math.abs(q.t - first.t), which).toBeLessThan(30);
        }
        p.e.destroy();
      }
    });

    it('turned a little nobody of them stands beside the picture when the shutter opens, however few they are', async () => {
      let stayed = 0;
      for (const n of [1, 3, 6, 10, 15]) {
        const { p, told, shut } = await watched(n);
        for (const deg of [-19, 31, 44, -31, -44]) {
          await posed(p);
          shut();
          const was = places(p);
          await turned(p, deg);
          let open = 0;
          await p.run(9, () => {
            if (told.at(-1) && !open++) inside(p, `${n}, ${deg}`);
          });
          expect(told, `${n}, ${deg}`).toEqual([false, true]);
          if (places(p) === was) stayed++;
          p.e.gather(false);
          p.e.setPose({ yaw: 0, scale: 'auto', x: 0, y: null, z: 0 });
          await p.run(12);
        }
        p.e.destroy();
      }
      expect(stayed).toBeGreaterThan(5);
    }, 30_000);

    it('the camera goes after them while the island comes to rest: the shutter does not wait long, and a hand may stop it', async () => {
      for (const again of [false, true]) {
        const { p, told, shut } = await watched(3);
        await posed(p);
        const was = places(p);
        shut();
        const go = async (px: number): Promise<void> => {
          p.move([700, 30]);
          p.press();
          for (let i = 1; i <= 60; i++) {
            p.move([700 + (px * i) / 60, 30], 1);
            await p.run(1 / 60);
          }
          p.letGo();
        };
        await go(348);
        const moves = p.e.getPose().x;
        await p.run(0.2);
        // on its way already
        expect(p.e.orbit.turning).toBe(true);
        expect(p.e.getPose().x).not.toBe(moves);
        if (again) await go(30);
        const t = dom.now;
        let open = 0;
        await p.run(6, () => {
          if (told.at(-1) && !open) open = dom.now - t;
        });
        expect(places(p)).toBe(was);
        expect(told).toEqual([false, true]);
        expect(open).toBeLessThan(1500);
        inside(p, `${again}`);
        p.e.destroy();
      }
    });

    it('the size a hand has chosen stays: further away all of them come into it, closer it was meant so', async () => {
      const { p } = await watched(1);
      await posed(p);
      for (let i = 0; i < 4; i++) p.wheel(100);
      await p.run(2);
      const { scale } = p.e.getPose();
      await turned(p, 44);
      await p.run(3);
      inside(p, 'further away');
      expect(p.e.getPose().scale).toBeCloseTo(scale as number, 9);
      p.e.resetView();
      await p.run(9);
      p.e.setPose({ scale: 13, x: TREE.x + 3, y: 1, z: TREE.z });
      await p.run(1);
      await turned(p, 25);
      const was = { ...p.e.getPose() };
      await p.run(5);
      expect(p.e.getPose()).toEqual(was);
    });

    it('a hand that is quicker than the camera only holds it up: once it is off, the camera goes before them all the same', async () => {
      const { p, told } = await watched(15);
      await posed(p);
      const first = p.e.getScale();
      const pull = async (button: number, px: number): Promise<void> => {
        p.move([700, 30]);
        p.press(false, { button });
        for (let i = 1; i <= 30; i++) {
          p.move([700 + (px * i) / 30, 30], button === 2 ? 2 : 1);
          await p.run(1 / 60);
        }
        p.letGo({ button });
      };
      const hands: [string, () => Promise<void> | void][] = [
        ['turned', () => pull(0, 50)],
        ['turned the other way', () => pull(0, -50)],
        ['moved aside', () => pull(2, 60)],
        ['clicked', () => p.click([700, 30])]
      ];
      for (const [which, hand] of hands)
        for (const after of [0, 0.03, 0.15]) {
          for (const how of ['button', 'home'] as const) {
            if (how === 'home') {
              // away from them, and back by the button for the main view
              p.e.setPose({ scale: 3, x: 0, z: 0 });
              p.e.resetView();
            } else {
              p.e.gather(false);
              await p.run(12);
              told.length = 0;
              p.e.gather(true);
            }
            await p.run(after);
            await hand();
            await p.run(12);
            const name = `${which}, ${after} s after the ${how}`;
            expect(p.e.getScale() / first, name).toBeGreaterThan(0.9);
            inside(p, name);
            expect(told.at(-1), name).toBe(true);
          }
        }
    }, 30_000);

    it('a step of the wheel on the way to them is one from the size they are going to have', async () => {
      const { p } = await watched(15);
      await posed(p);
      const first = p.e.getScale();
      p.wheel(100);
      await p.run(2);
      const step = p.e.getScale() / first;
      expect(step).toBeLessThan(0.95);
      for (const after of [0, 0.03, 0.15]) {
        p.e.gather(false);
        await p.run(12);
        p.e.gather(true);
        await p.run(after);
        p.wheel(100);
        await p.run(9);
        expect(p.e.getScale() / first, `${after}`).toBeCloseTo(step, 2);
        inside(p, `${after}`);
        // and closer it was meant so
        p.e.resetView();
        await p.run(after);
        for (let i = 0; i < 2; i++) p.wheel(-100);
        await p.run(9);
        expect(p.e.getScale() / first, `closer ${after}`).toBeCloseTo(step ** -2, 2);
      }
    });

    /** the right button pulls it aside by `px` in `sec`, and holds it there for `hold` s */
    async function aside(p: Park, px: number, sec: number, hold = 0): Promise<void> {
      p.move([700, 30]);
      p.press(false, { button: 2 });
      const n = Math.round(sec * 60);
      for (let i = 1; i <= n; i++) {
        p.move([700 + (px * i) / n, 30], 2);
        await p.run(1 / 60);
      }
      await p.run(hold);
      p.letGo({ button: 2 });
    }

    it('moved aside with a purpose it stays there, however early: far, or held for a while', async () => {
      const { p, told } = await watched(15);
      await posed(p);
      for (const [px, sec, hold] of [[300, 1, 2], [200, 0.2, 0], [60, 0.5, 1]] as const)
        for (const after of [0.3, 0.6])
          for (const how of ['button', 'home'] as const) {
            if (how === 'home') {
              p.e.setPose({ scale: 3, x: 0, z: 0 });
              p.e.resetView();
            } else {
              p.e.gather(false);
              await p.run(12);
              told.length = 0;
              p.e.gather(true);
            }
            await p.run(after);
            expect(p.e.orbit.far).toBe(true);
            const tree = (): number => p.to(TREE.x, 0, TREE.z)[0];
            await aside(p, px, sec, hold);
            const [there, size] = [tree(), p.e.orbit.view.scale];
            await p.run(12);
            const which = `${px} px, ${after} s after the ${how}`;
            // (what still runs out of a quick hand and of the flight goes on for a moment)
            expect(Math.abs(tree() - there), which).toBeLessThan(hold ? 5 : 60);
            expect(p.e.orbit.view.scale / size, which).toBeCloseTo(1, 1);
            expect(tree(), which).toBeGreaterThan(712 + px / 2);
            expect(told.at(-1), which).toBe(true);
            // … until the main view is asked for
            p.e.resetView();
            await p.run(9);
            inside(p, which);
            expect(tree(), which).toBeLessThan(712 + 20);
          }
    }, 30_000);

    it('a size that was chosen on the way to them stays, whatever a hand does after it', async () => {
      const { p } = await watched(15);
      await posed(p);
      const first = p.e.getScale();
      p.wheel(100);
      await p.run(2);
      const step = p.e.getScale() / first;
      const hands: [string, () => Promise<void> | void][] = [
        ['a click', () => p.click([700, 30])],
        ['a turn', () => p.pull([700, 30])],
        ['a grab', () => aside(p, 60, 0.4)]
      ];
      const sizes: [string, (n: number) => void, number][] = [
        ['wheel', (n) => p.wheel(100 * n), step],
        ['button', (n) => p.e.setOptions({ scale: p.e.getScale() * 1.1 ** -n }), 1 / 1.1]
      ];
      for (const [what, hand] of hands)
        for (const [by, size, k] of sizes)
          for (const n of [1, -1])
            for (const after of [0, 0.2]) {
              p.e.gather(false);
              await p.run(12);
              p.e.gather(true);
              await p.run(after);
              for (let i = 0; i < 3; i++) {
                size(n);
                await p.run(0.05);
              }
              await hand();
              const which = `${by}, ${n > 0 ? 'further' : 'closer'}, ${after} s after the button, then ${what}`;
              await p.run(10);
              expect(p.e.getScale() / first / k ** (3 * n), which).toBeCloseTo(1, 1);
              // it is still the group that is looked at
              expect(Math.abs(p.to(TREE.x, 0, TREE.z)[0] - 1424 / 2), which).toBeLessThan(200);
            }
      // the main view forgets it
      p.e.gather(false);
      await p.run(12);
      p.e.gather(true);
      p.wheel(300);
      p.e.resetView();
      p.click([700, 30]);
      await p.run(10);
      expect(p.e.getScale() / first).toBeCloseTo(1, 1);
    }, 60_000);

    it('a size that was chosen on the way to them is there under the hand that then moves it aside, and both stay', async () => {
      const { p } = await watched(15);
      await posed(p);
      const first = p.e.getScale();
      const sizes: [string, (n: number) => void][] = [
        ['wheel', (n) => p.wheel(100 * n)],
        ['button', (n) => p.e.setOptions({ scale: p.e.getScale() * 1.1 ** -n })]
      ];
      const seen: number[] = [];
      const tree = (): number => p.to(TREE.x, 0, TREE.z)[0];
      for (const [by, size] of sizes)
        for (const n of [1, -1])
          for (const [px, sec, hold] of [[300, 2, 0.1], [200, 0.2, 0]] as const)
            for (const after of [0, 0.2]) {
              p.e.gather(false);
              await p.run(12);
              p.e.gather(true);
              await p.run(after);
              for (let i = 0; i < 3; i++) {
                size(n);
                await p.run(0.03);
              }
              const chosen = p.e.getScale();
              const which = `${by}, ${n > 0 ? 'further' : 'closer'}, ${after} s after the button, then ${px} px in ${sec} s`;
              expect((chosen - first) * n, which).toBeLessThan(0);
              p.move([700, 30]);
              p.press(false, { button: 2 });
              // no jump under the hand, of the size nor of how fast it changes; and once the flight has run out, what it holds stays where it holds it
              let last = p.e.orbit.view.scale;
              let speed = NaN;
              let on: readonly [number, number] = [0, 0];
              const frames = Math.round(sec * 60);
              for (let i = 1; i <= frames; i++) {
                const x = 700 + (px * i) / frames;
                p.move([x, 30], 2);
                await p.run(1 / 60);
                const now = p.e.orbit.view.scale;
                const by = Math.log(now / last);
                expect(Math.abs(by), `${which}, ${i}`).toBeLessThan(0.1);
                if (i > 1) expect(Math.abs(by - speed), `${which}, ${i}`).toBeLessThan(0.02);
                [last, speed] = [now, by];
                if (i === 60) on = p.e.orbit.ground(x, 30);
              }
              const off = Math.abs(p.to(on[0], 0, on[1])[0] - 700 - px);
              await p.run(hold);
              const [there, held] = [tree(), p.e.orbit.view.scale / p.e.orbit.view.dpr / 20];
              if (sec > 1) expect(held / chosen, which).toBeCloseTo(1, 2);
              if (sec > 1) expect(off, which).toBeLessThan(5);
              p.letGo({ button: 2 });
              await p.run(12);
              expect(p.e.orbit.view.scale / p.e.orbit.view.dpr / 20 / chosen, which).toBeCloseTo(1, 2);
              if (sec > 1) expect(Math.abs(tree() - there), which).toBeLessThan(5);
              seen.push(p.e.getScale());
            }
      expect(new Set(seen.map((k) => k.toFixed(1))).size).toBeLessThanOrEqual(4);
    }, 60_000);

    it('… and grows around that hand wherever it goes, also for the rest of the way once it is off', async () => {
      const { p } = await watched(15);
      await posed(p);
      for (const n of [1, -1])
        for (const px of [-400, 400]) {
          p.e.gather(false);
          await p.run(12);
          p.e.gather(true);
          await p.run(0.3);
          for (let i = 0; i < 3; i++) {
            p.wheel(100 * n);
            await p.run(0.03);
          }
          p.move([700, 300]);
          p.press(false, { button: 2 });
          let x = 700;
          let on: readonly [number, number] = [0, 0];
          let size = 0;
          const off = (): number => {
            const [a, b] = p.to(on[0], 0, on[1]);
            return Math.hypot(a - x, b - 300);
          };
          const which = `${n > 0 ? 'further' : 'closer'}, ${px} px`;
          for (let i = 1; i <= 30; i++) {
            x = 700 + (px * i) / 30;
            p.move([x, 300], 2);
            await p.run(1 / 60);
            // (what was left of the flight has run out by then, the size is still on its way)
            if (i === 24) [on, size] = [p.e.orbit.ground(x, 300), p.e.orbit.view.scale];
            if (i > 24) expect(off(), `${which}, ${i}`).toBeLessThan(3);
          }
          p.letGo({ button: 2 });
          await p.run(3, () => expect(off(), which).toBeLessThan(3));
          expect(Math.abs(Math.log(p.e.orbit.view.scale / size)), which).toBeGreaterThan(0.02);
          expect(p.e.orbit.view.scale / p.e.orbit.view.dpr / 20 / p.e.getScale(), which).toBeCloseTo(1, 3);
        }
    }, 30_000);

    it('a size chosen while the hand holds it stays as well', async () => {
      const { p } = await watched(15);
      p.e.gather(true);
      await p.run(0.15);
      p.move([700, 30]);
      p.press();
      for (let i = 0; i < 60; i++) {
        p.move([700 + i, 30], 1);
        if (i % 20 === 10) p.wheel(100);
        await p.run(1 / 60);
      }
      await p.run(1);
      const held = p.e.getScale();
      p.letGo();
      await p.run(12);
      expect(p.e.getScale() / held).toBeCloseTo(1, 1);
      expect(Math.abs(p.to(TREE.x, 0, TREE.z)[0] - 1424 / 2)).toBeLessThan(200);
    });

    it('moved aside once the camera is nearly there it stays where the hand has put it', async () => {
      const { p } = await watched(6);
      p.e.gather(true);
      await p.run(1.1);
      expect(p.e.orbit.busy).toBe(true);
      p.move([700, 30]);
      p.press(false, { button: 2 });
      for (let i = 1; i <= 20; i++) {
        p.move([700 + 5 * i, 30], 2);
        await p.run(1 / 60);
      }
      p.letGo({ button: 2 });
      await p.run(1);
      const { x, z, scale } = p.e.getPose();
      await p.run(12);
      const now = p.e.getPose();
      expect([now.x, now.z, now.scale]).toEqual([x, z, scale]);
    });

    it('in a window of another size all of them are in the picture at once, and on the way there as well', async () => {
      const { p, told, shut } = await watched(15);
      const size = (w: number, h: number): void => {
        Object.assign(p.canvas, { clientWidth: w, clientHeight: h });
        p.e.resize();
      };
      await posed(p);
      await turned(p, 31);
      await p.run(9);
      shut();
      for (const [w, h] of [[1000, 640], [760, 560], [1900, 1000], [1044, 773]] as const) {
        size(w, h);
        const which = `${w} x ${h}`;
        inside(p, which);
        const q = box(p);
        expect(Math.max((q.r - q.l) / w, (q.b - q.t) / h, p.e.getScale() / 13), which).toBeGreaterThan(0.55);
        const yaw = p.e.getYaw();
        await p.run(1);
        expect(p.e.getYaw(), which).toBe(yaw);
      }
      expect(told).toEqual([]);
      p.e.gather(false);
      await p.run(9);
      p.e.gather(true);
      size(900, 600);
      await p.run(0.3);
      expect(p.e.orbit.busy).toBe(true);
      size(760, 560);
      await p.run(9);
      inside(p, 'in the flight');
      p.e.turnBy(170 * DEG);
      await p.run(9);
      p.e.resetView();
      await p.run(0.3);
      size(1044, 773);
      await p.run(9);
      inside(p, 'on the way to the front');
      expect(Math.abs(turn(0, p.e.getYaw()))).toBeLessThan(0.01 * DEG);
    });

    it('somebody for whom there is no better place stays hidden: it is tried once for every side, and the shutter opens', async () => {
      const { p, told, shut } = await watched();
      vi.spyOn(p.e.sim, 'hiddenFaces').mockReturnValue(1);
      const asked = vi.spyOn(p.e.sim, 'gather');
      await posed(p);
      await p.run(20);
      expect(told).toEqual([true]);
      expect(asked).toHaveBeenCalledTimes(2);
      shut();
      asked.mockClear();
      await turned(p, 60);
      await p.run(20);
      expect(asked).toHaveBeenCalledTimes(1);
      expect(told).toEqual([false, true]);
    });

    it('nothing is painted while they stand, also when all of them are at work', async () => {
      const { p } = await watched();
      await posed(p);
      await p.run(2);
      const n = card.pictures;
      await p.run(10);
      expect(card.pictures).toBe(n);
    });

    it('with less motion the page hears it in the next picture, also after a turn', async () => {
      const { p, told, shut } = await watched(12, { reducedMotion: true });
      p.e.gather(true);
      await p.run(3 / 60);
      expect(told).toEqual([true]);
      shut();
      p.e.turnBy(130 * DEG);
      await p.run(4 / 60);
      expect(told).toEqual([false, true]);
      expect(hidden(p)).toBe(0);
    });
  });
});

describe('a card that needs tenths of a second for a picture', () => {
  /** I am on my way across the lawn, and the last picture came late */
  async function walking(): Promise<Park> {
    const p = new Park();
    p.e.setMe({ name: 'me', present: true });
    p.e.setAgents([]);
    await p.run(12);
    p.click(p.to(4, 0, 4.5));
    await p.run(1);
    expect(p.a(ME_ID).v).toBeGreaterThan(0);
    return p;
  }
  /** how far I get in `sec`, and with how many pictures */
  async function goes(p: Park, sec: number): Promise<{ far: number; pictures: number }> {
    const { x, z } = p.a(ME_ID);
    const n = card.pictures;
    await p.run(sec);
    return { far: Math.hypot(p.a(ME_ID).x - x, p.a(ME_ID).z - z), pictures: card.pictures - n };
  }

  it('has half of its time for the rest of the window while somebody walks, and they get as far all the same', async () => {
    const quick = await goes(await walking(), 1.5);
    expect(quick.pictures).toBeGreaterThan(80);
    const p = await walking();
    card.needs = 150;
    await dom.wakeAfter(300);
    const slow = await goes(p, 1.5);
    // 150 ms for the picture, and as many without one
    expect(slow.pictures).toBeGreaterThanOrEqual(4);
    expect(slow.pictures).toBeLessThanOrEqual(6);
    expect(slow.far).toBeGreaterThan(quick.far * 0.75);
    expect(slow.far).toBeLessThan(quick.far * 1.1);
    // … and when it is quick again nobody notices any of it
    card.needs = 5;
    await p.run(0.5);
    const n = card.pictures;
    await p.run(0.5);
    expect(card.pictures - n).toBeGreaterThanOrEqual(29);
  });

  it('does not rest under a hand, nor while the camera moves', async () => {
    const p = await walking();
    card.needs = 150;
    await dom.wakeAfter(300);
    await p.run(0.4);
    p.move([700, 30]);
    p.press();
    await p.run(0.05);
    let n = card.pictures;
    for (let i = 1; i <= 30; i++) {
      p.move([700 + 8 * i, 30], 1);
      await p.run(1 / 60);
    }
    expect(card.pictures - n).toBeGreaterThanOrEqual(29);
    p.letGo();
    n = card.pictures;
    await p.run(0.2);
    expect(card.pictures - n).toBeGreaterThanOrEqual(11);
  });

  it('one late picture changes nothing where the card is quick', async () => {
    const p = await walking();
    card.needs = 5;
    await dom.wakeAfter(300);
    await p.run(0.1);
    const n = card.pictures;
    await p.run(0.5);
    expect(card.pictures - n).toBeGreaterThanOrEqual(29);
  });
});

describe('a window nobody sees', () => {
  it('gives the graphics card its room back after half a minute, not for a short look at something else, and not once it is closed', async () => {
    const p = new Park();
    await p.run(1);
    card.rests = 0;
    p.hide(true);
    await p.run(20);
    p.hide(false);
    await p.run(60);
    expect(card.rests).toBe(0);
    p.hide(true);
    await p.run(29);
    expect(card.rests).toBe(0);
    await p.run(2);
    expect(card.rests).toBe(1);
    const n = card.pictures;
    p.hide(false);
    await p.run(1);
    expect(card.pictures).toBeGreaterThan(n);
    p.hide(true);
    p.e.destroy();
    await p.run(60);
    expect(card.rests).toBe(1);
  });
});

it('the queue: a button that came up unseen does not leave the widget deaf', () => {
  card.lost = true; // nothing is painted; reset in beforeEach
  const on: On = {};
  const canvas = Object.assign(fakeCanvas(new Map(), 306, 160), hears(on));
  Object.assign(window, hears({}));
  const e = new QueueEngine({ canvas, scene: 'widget', locale: 'en', scale: 2, side: 'right', onCast: () => undefined } as never);
  const over: boolean[] = [];
  e.on('pointerOverContent', (v) => over.push(v));
  const fire = (type: string, clientX: number, clientY: number, buttons: number): void => {
    for (const f of on[type] ?? []) f({ clientX, clientY, buttons, button: 0, pointerId: 1 });
  };
  fire('pointermove', 100, 158, 0); // on the ground
  fire('pointerdown', 100, 158, 1);
  fire('pointermove', 120, 158, 1);
  fire('pointerleave', 400, 158, 1);
  // released where nobody told the page, and back again
  fire('pointermove', 100, 158, 0);
  expect(over).toEqual([true, false, true]);
  e.destroy();
});
