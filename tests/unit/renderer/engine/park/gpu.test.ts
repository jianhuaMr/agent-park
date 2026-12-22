/**
 * What the renderer asks of the graphics card, with a card that only writes it down: equal things go
 * in one call, each at its own place, and nobody else is drawn with them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { newPose, P, personMesh, poseAt, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import { propMesh } from '../../../../../src/renderer/src/engine/park/art/props';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import { Gpu, type Drawable, type GpuMesh } from '../../../../../src/renderer/src/engine/park/render/gpu';
import { trs } from '../../../../../src/renderer/src/engine/park/render/math';

/** one call that draws: what, how often, and the places it had at hand */
interface Call {
  lines: boolean;
  vao: unknown;
  /** corners of the model, or lines × things */
  count: number;
  /** the first of them */
  from: number;
  many: number;
  /** of `count` lines each is repeated so often, and counted by the program in steps of so many */
  every: number;
  uMany: number;
  first: number;
  data: Float32Array;
  /** when the stencil lets a point through, and what happens to it then; '': it is not asked */
  stencil: string;
}
let calls: Call[] = [];
/** no range of places reached beyond its buffer, or began where the card does not allow it */
let bad: string[] = [];

function card(): WebGL2RenderingContext {
  let vao: unknown = null;
  let data = new Float32Array(0);
  let room = 0;
  let first = 0;
  let uMany = 1;
  let [asked, when, then] = [false, '', ''];
  const divisor = new Map<unknown, number>();
  const draw = (lines: boolean, count: number, many: number, bytes = 0): void => void calls.push({ lines, vao, count, from: bytes / 2, many, every: divisor.get(vao) ?? 0, uMany, first, data, stencil: asked ? `${when} ${then}` : '' });
  const does: Record<string, (...a: never[]) => unknown> = {
    getParameter: () => 4,
    getError: () => 'NO_ERROR',
    getProgramParameter: () => true,
    getUniformLocation: (_p: unknown, n: string) => n,
    isContextLost: () => false,
    enable: (k: string) => k === 'STENCIL_TEST' && (asked = true),
    disable: (k: string) => k === 'STENCIL_TEST' && !(asked = false),
    stencilFunc: (f: string, n: number) => (when = `${f} ${n}`),
    stencilOp: (_f: string, _d: string, op: string) => (then = op),
    bindVertexArray: (v: unknown) => (vao = v),
    vertexAttribDivisor: (_i: number, n: number) => divisor.set(vao, n),
    uniform1i: (at: unknown, n: number) => at === 'uMany' && (uMany = n),
    bufferData: (kind: string, size: number) => kind === 'UNIFORM_BUFFER' && (room = size),
    bufferSubData: (_k: string, at: number, d: Float32Array, from = 0, n = d.length) => n > 44 && (data = d.slice(from, from + n)) && at && bad.push('not from the start'),
    bindBufferRange: (_k: string, _i: number, _b: unknown, from: number, size: number) => {
      if (from % 256) bad.push(`begins at ${from}`);
      if (from + size > room) bad.push(`${from} + ${size} of ${room}`);
      first = from / 48;
    },
    drawElements: (_m: unknown, count: number, _t: unknown, at: number) => draw(false, count, 1, at),
    drawElementsInstanced: (_m: unknown, count: number, _t: unknown, at: number, many: number) => draw(false, count, many, at),
    drawArraysInstanced: (_m: unknown, _f: number, _c: number, many: number) => draw(true, many, 1)
  };
  return new Proxy({} as WebGL2RenderingContext, {
    get: (_, k) => (/^[A-Z]/.test(String(k)) ? k : (does[String(k)] ?? (() => (String(k).startsWith('create') ? {} : undefined))))
  });
}

beforeEach(() => {
  calls = [];
  bad = [];
  vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: card, addEventListener: () => undefined, removeEventListener: () => undefined }) });
});
afterEach(() => void vi.unstubAllGlobals());

const VIEW = { x: 0, y: 0, scale: 100, dpr: 1 };
const thing = (mesh: GpuMesh, x: number, o: Partial<Drawable> = {}): Drawable => ({ mesh, model: trs(x, 0.1 * x, 2, x, 0, 0, 0.8), shadow: true, ...o });
const person = (mesh: GpuMesh, x: number): Drawable => ({ mesh, model: trs(x, 0, 0), bones: Float32Array.from({ length: 16 * MAX_BONES }, (_, i) => (i % 16 % 5 ? 0 : 1)), shadow: true });
const drawn = (gpu: Gpu, list: Drawable[]): Call[] => {
  calls = [];
  gpu.sheet(400, 300, [{ x: 0, y: 0, w: 400, h: 300, view: VIEW, list }]);
  expect(bad).toEqual([]);
  return calls;
};
/** the places a call draws its model at, as the program looks them up (gpu.ts, `rows`) */
const places = (c: Call): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < (c.lines ? c.count : c.many); i++) {
    const at = (c.first + (c.lines ? i % c.uMany : i)) * 12;
    out.push([...c.data.subarray(at, at + 12)]);
  }
  return out;
};
const placeOf = (d: Drawable): number[] => [0, 1, 2].flatMap((r) => [0, 4, 8, 12].map((k) => d.model[k + r]!));

describe('equal things', () => {
  it('are drawn in one go, each at its own place: shadow, paint, outline and lines', () => {
    const gpu = new Gpu();
    const flag = gpu.mesh(propMesh('flag', 1));
    const list = Array.from({ length: 20 }, (_, i) => thing(flag, i));
    const all = drawn(gpu, list);
    const skins = all.filter((c) => c.vao === flag.near.body || c.vao === flag.near.bare);
    expect(skins.map((c) => [c.count, c.many])).toEqual([[flag.near.count, 20], [flag.near.count, 20], [flag.near.round, 20]]);
    for (const c of skins) expect(places(c)).toEqual(list.map(placeOf));

    const ink = all.filter((c) => c.lines);
    expect(ink.length).toBe(1);
    expect(ink[0]!.count).toBe(flag.inkCount * 20);
    // every line comes once at every place
    const at = places(ink[0]!);
    const pairs = new Set(at.map((p, i) => `${Math.floor(i / ink[0]!.every)} ${list.findIndex((d) => placeOf(d).join() === p.join())}`));
    expect(pairs.size).toBe(flag.inkCount * 20);
    expect([...pairs].some((p) => p.endsWith('-1'))).toBe(false);
  });

  it('leave nothing behind for whoever is drawn after them', () => {
    const gpu = new Gpu();
    const [flag, folder] = [gpu.mesh(propMesh('flag', 1)), gpu.mesh(propMesh('folder', 0))];
    drawn(gpu, [thing(flag, 0), thing(flag, 1), thing(flag, 2)]);
    const [ink] = drawn(gpu, [thing(flag, 0)]).filter((c) => c.lines);
    expect([ink!.count, ink!.every, ink!.uMany]).toEqual([flag.inkCount, 1, 1]);
    const after = drawn(gpu, [thing(flag, 0), thing(flag, 1), thing(folder, 2)]).filter((c) => c.vao === folder.ink);
    expect(after.map((c) => [c.count, c.every, c.uMany])).toEqual([[folder.inkCount, 1, 1]]);
  });

  it('are found again behind others, and only so many go together as the program has room for', () => {
    const gpu = new Gpu();
    const [flag, stick] = [gpu.mesh(propMesh('flag', 0)), gpu.mesh(propMesh('stick', 0))];
    const list = Array.from({ length: 150 }, (_, i) => thing(i % 2 ? stick : flag, i));
    const paint = drawn(gpu, list).filter((c) => !c.lines && c.vao === stick.near.body && c.count === stick.near.count);
    // (a stick is round all over: its paint and its outline are the same corners)
    expect(paint.map((c) => c.many)).toEqual([64, 11, 64, 11]);
    expect(paint.slice(0, 2).flatMap(places)).toEqual(list.filter((d) => d.mesh === stick).map(placeOf));
  });

  it('go alone where they differ: people, what fades, what throws no shadow, another colour', () => {
    const gpu = new Gpu();
    const [flag, other] = [gpu.mesh(propMesh('flag', 0)), gpu.mesh(propMesh('flag', 1))];
    const list = [person(flag, 0), person(flag, 1), thing(flag, 2), thing(flag, 3, { fade: 0.5 }), thing(flag, 4, { shadow: false }), thing(flag, 5), thing(other, 6), thing(flag, 7, { ghost: 1 })];
    const all = drawn(gpu, list);
    const shadows = all.filter((c) => c.vao === flag.near.bare || c.vao === other.near.bare);
    expect(shadows.map((c) => [c.many, places(c)[0]![3]])).toEqual([[1, 0], [1, 1], [2, 2], [1, 6], [1, 7]]);
    const paint = all.filter((c) => c.vao === flag.near.body && c.count === flag.near.count);
    // the last two: how far what fades is, and then its paint
    expect(paint.map((c) => [c.many, places(c)[0]![3]])).toEqual([[1, 0], [1, 1], [2, 2], [1, 4], [1, 7], [1, 3], [1, 3]]);
    // a person keeps sixteen bones
    expect(paint[1]!.first - paint[0]!.first).toBe(MAX_BONES);
  });

  it('are nobody at all in an empty picture', () => {
    const gpu = new Gpu();
    expect(drawn(gpu, [])).toEqual([]);
  });
});

describe('somebody with free hands', () => {
  it('is drawn without what is held now and then, and with it as soon as it is there', () => {
    const gpu = new Gpu();
    const mesh = gpu.mesh(personMesh(appearanceFor(7, 'main')));
    const of = (o: Partial<Record<keyof typeof P, number>>): Call[] => {
      const pose = poseAt(newPose(), 'stand', 'stand', 1, 0, 0.3);
      for (const [k, v] of Object.entries(o)) pose[P[k as keyof typeof P]] = v;
      const d = person(mesh, 0);
      setBones(d.bones!, pose);
      return drawn(gpu, [d]);
    };
    const { near, inkCount, markCount, heldLines } = mesh;
    const whole = [[0, near.count], [0, near.count], [0, near.round], [0, markCount], [0, inkCount]];
    const seen = (c: Call): number[] => [c.from, c.count];
    expect(of({ folder: 1 }).map(seen)).toEqual(whole);
    expect(of({ mug: 0.05 }).map(seen)).toEqual(whole);
    const [first, last] = near.held;
    const most = near.count - first - last;
    expect(of({}).map(seen)).toEqual([[first, most], [first, most], [first, near.round - first], [0, markCount - heldLines[1]], [0, inkCount - heldLines[0]]]);
  });
});

describe('while the island turns', () => {
  it('people are painted before the ground behind them, and no shadow runs over their feet', () => {
    const gpu = new Gpu();
    gpu.setStill(propMesh('folder', 0), 5, [5, 5, 2]);
    const island = (gpu as unknown as { still: { mesh: GpuMesh } }).still.mesh;
    const who = gpu.mesh(propMesh('duck', 0));
    calls = [];
    gpu.render(400, 300, VIEW, [person(who, 0)], { moving: true });
    expect(bad).toEqual([]);
    const names = new Map<unknown, string>([[island.near.bare, 'how far the island is'], [island.near.body, 'island'], [who.near.bare, 'shadow'], [who.near.body, 'person']]);
    const order = calls.map((c) => names.get(c.vao)).filter((n) => n !== undefined);
    // (the first of all is the map of the sun)
    expect(order.filter((n, i) => n !== order[i - 1])).toEqual(['how far the island is', 'person', 'island', 'shadow', 'person']);
    const [paint, outline] = calls.filter((c) => c.vao === who.near.body);
    expect(paint!.stencil).toBe('ALWAYS 2 REPLACE');
    expect(outline!.stencil).toBe('');
    // a shadow lies only where nobody stands
    expect(calls.find((c) => c.vao === who.near.bare)!.stencil).toBe('EQUAL 0 INCR');
  });
});
