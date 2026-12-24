/**
 * What the renderer asks of the graphics card, with a card that only writes it down: equal things go
 * in one call, each at its own place, and nobody else is drawn with them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { newPose, P, personMesh, poseAt, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import { propMesh } from '../../../../../src/renderer/src/engine/park/art/props';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import type { PhotoStripe } from '../../../../../src/renderer/src/engine/api';
import { atOnce } from '../../../../../src/renderer/src/engine/park/later';
import { Gpu, type Drawable, type GpuMesh } from '../../../../../src/renderer/src/engine/park/render/gpu';
import { cameraOf, trs } from '../../../../../src/renderer/src/engine/park/render/math';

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
/** everything it was told, by name, while somebody wants to know */
let told: [string, unknown[]][] | null = null;
/** the card is gone; and whether it has finished what it was given */
let [gone, finished] = [false, true];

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
    isContextLost: () => gone,
    getSyncParameter: () => (finished ? 'SIGNALED' : 'UNSIGNALED'),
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
    get: (_, k) => {
      const name = String(k);
      if (/^[A-Z]/.test(name)) return k;
      const f = does[name] ?? (() => (/^create|^fence/.test(name) ? {} : undefined));
      return !told ? f : (...a: never[]) => {
        const r = f(...a);
        // what is made is written down itself
        told?.push([name, /^create|^fence/.test(name) ? [r] : a]);
        return r;
      };
    }
  });
}

beforeEach(() => {
  calls = [];
  bad = [];
  told = null;
  [gone, finished] = [false, true];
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

describe('when nobody looks for a while', () => {
  it('the room of the picture is given back, and the next picture has all of it again', () => {
    const gpu = new Gpu();
    gpu.setStill(propMesh('folder', 0), 5, [5, 5, 2]);
    gpu.render(1000, 700, VIEW, []);
    const sizes = (name: string): unknown[][] => told!.filter(([n]) => n === name).map(([, a]) => a.slice(3, 5));
    told = [];
    gpu.rest();
    expect([gpu.canvas.width, gpu.canvas.height]).toEqual([1, 1]);
    const small = [...sizes('renderbufferStorageMultisample'), ...sizes('texImage2D')];
    // smooth colour and depth, the kept picture and its depth, the sun map
    expect(small).toEqual(Array.from({ length: 5 }, () => [1, 1]));
    expect(told.filter(([n]) => n === 'deleteBuffer' || n === 'deleteVertexArray')).toEqual([]);
    // once is enough
    told = [];
    gpu.rest();
    expect(told.filter(([n]) => n !== 'isContextLost')).toEqual([]);

    gpu.render(1000, 700, VIEW, []);
    expect(sizes('renderbufferStorageMultisample')).toEqual([[1000, 700], [1000, 700]]);
    const back = sizes('texImage2D');
    expect(back.filter((a) => a[0] === 1000)).toHaveLength(2);
    expect(back.filter((a) => a[0] === a[1])).toHaveLength(1);
    told = null;
  });
});

describe('a large picture beside the one of the window', () => {
  const [W, H] = [600, 400];
  /** the rows are numbered from the bottom, as the card has them; `from`: the lowest row of the stripe that is read */
  const fill = (rows: Uint8Array, from: number, n: number): void => {
    for (let i = 0; i < n; i++) rows.fill((from + i) % 251, i * W * 4, (i + 1) * W * 4);
  };
  const rowsOf = (s: PhotoStripe): number[] => Array.from({ length: s.h }, (_, i) => s.pixels[i * W * 4]!);
  const upright = (y: number, h: number): number[] => Array.from({ length: h }, (_, i) => (H - 1 - y - i) % 251);
  interface Shot {
    gpu: Gpu;
    canvas: { width: number; height: number };
    got: PhotoStripe[];
    go: (soon: boolean) => Generator<void, boolean>;
    says: (name: string) => unknown[][];
  }
  function shot(): Shot {
    const gpu = new Gpu();
    gpu.setStill(propMesh('folder', 0), 5, [5, 5, 2]);
    const who = gpu.mesh(propMesh('duck', 0));
    const list = [person(who, 0)];
    gpu.render(1000, 700, VIEW, list, { moving: true });
    const gl = (gpu as unknown as { gl: Record<string, unknown> }).gl;
    // what is read is what the last picture was looked at from: its viewport begins that far below
    let low = 0;
    const held = new Map<unknown, number>();
    let bound: unknown = null;
    const own = gl;
    const spy: Record<string, (...a: never[]) => void> = {
      viewport: (_x: number, y: number) => (low = -y),
      bindBuffer: (kind: string, b: unknown) => kind === 'PIXEL_PACK_BUFFER' && (bound = b),
      readPixels: (_x: number, _y: number, _w: number, n: number, _f: string, _t: string, to: Uint8Array | number) => (typeof to === 'number' ? held.set(bound, low) : fill(to, low, n)),
      getBufferSubData: (_k: string, _at: number, to: Uint8Array, _f: number, n: number) => !gone && fill(to, held.get(bound)!, n / W / 4)
    };
    told = [];
    (gpu as unknown as { gl: unknown }).gl = new Proxy(own, {
      get: (t, k) => {
        const f = t[k as string];
        const more = spy[k as string];
        return typeof f === 'function' && more ? (...a: never[]) => (more(...a), (f as (...a: never[]) => unknown)(...a)) : f;
      }
    });
    const got: PhotoStripe[] = [];
    return {
      gpu,
      got,
      canvas: gpu.canvas,
      go: (soon) => gpu.stripes(W, H, VIEW, list, {}, (s) => got.push(s), soon),
      says: (name) => told!.filter(([n]) => n === name).map(([, a]) => a)
    };
  }
  /** all that was made for it is thrown away again */
  function clean(s: Shot): void {
    for (const what of ['Framebuffer', 'Renderbuffer', 'Buffer', 'Sync']) {
      const made = s.says(what === 'Sync' ? 'fenceSync' : `create${what}`).map((a) => a[0]);
      const freed = s.says(`delete${what}`).map((a) => a[0]);
      expect(made.length, what).toBeGreaterThan(0);
      expect(new Set(freed), what).toEqual(new Set(made));
    }
  }

  it('is painted a stripe a step, from the top, the next one only when the card has finished the last, and nobody ever waits for it', () => {
    const s = shot();
    finished = false;
    const work = s.go(true);
    const painted: number[] = [];
    for (let i = 0; i < 6; i++) {
      expect(work.next().done).toBe(false);
      painted.push(s.says('fenceSync').length);
    }
    // the card has not said that it is ready: it gets no more to do, nothing was read, and nothing asked that would hold everything up
    expect(painted).toEqual([1, 1, 1, 1, 1, 1]);
    expect(s.got).toEqual([]);
    expect(s.says('getBufferSubData')).toEqual([]);
    finished = true;
    for (let i = 0; i < 3; i++) {
      expect(work.next()).toEqual(i < 2 ? { done: false, value: undefined } : { done: true, value: true });
      expect(s.got).toHaveLength(i + 1);
      expect(s.says('fenceSync')).toHaveLength(Math.min(i + 2, 3));
    }
    expect(s.got.map((q) => [q.y, q.h])).toEqual([[0, 180], [180, 180], [360, 40]]);
    // upright: the first row of each is its highest one
    for (const q of s.got) expect(rowsOf(q)).toEqual(upright(q.y, q.h));
    expect(s.says('readPixels').every((a) => a[6] === 0)).toBe(true);
    for (const never of ['finish', 'clientWaitSync']) expect(s.says(never)).toEqual([]);
    clean(s);
  });

  it('the card says whether it has got as far as a mark, once, and nobody waits for it', () => {
    const s = shot();
    const [early, late] = [s.gpu.mark(), s.gpu.mark()];
    finished = false;
    expect(early()).toBe(false);
    finished = true;
    expect(late()).toBe(true);
    // on its way at once, and nothing of it stays
    expect(s.says('flush')).toHaveLength(2);
    expect(s.says('deleteSync').map((a) => a[0])).toEqual(s.says('fenceSync').map((a) => a[0]));
    for (const never of ['finish', 'clientWaitSync']) expect(s.says(never)).toEqual([]);
  });

  it('leaves the canvas and the buffers of the window as they are', () => {
    const s = shot();
    const { width, height } = s.canvas;
    const parts = s.gpu as unknown as Record<string, unknown>;
    const main = parts['msFb'];
    expect(main).toBeTruthy();
    expect(atOnce(s.go(true))).toBe(true);
    expect([s.canvas.width, s.canvas.height]).toEqual([width, height]);
    expect([width, height]).toEqual([1000, 700]);
    // what gets a size, or is painted into, are its own ones, of a stripe
    const made = new Set(s.says('createRenderbuffer').map((a) => a[0]));
    expect(made.size).toBe(3);
    for (const a of s.says('bindRenderbuffer')) expect(made.has(a[1])).toBe(true);
    for (const a of s.says('renderbufferStorageMultisample')) expect(a.slice(3)).toEqual([W, 180]);
    const own = new Set(s.says('createFramebuffer').map((a) => a[0]));
    for (const [name, a] of told!.filter(([n]) => n === 'bindFramebuffer')) if (a[1] === main || a[1] === null) throw new Error(`${name} of the window`);
    // … and the sun map of its own
    expect(own.size).toBe(3);
  });

  it('looks once for what lies in the shade, however far the island turns between two stripes, and the window does so no more often than without it', () => {
    const s = shot();
    const maps = (): number => s.says('viewport').filter((a) => a[2] === a[3]).length;
    const turn = (yaw: number): void => void s.gpu.render(1000, 700, { ...VIEW, cam: cameraOf(yaw, 0.6) }, [], { moving: true });
    const work = s.go(true);
    let [stripes, turns] = [0, 0];
    for (let more = true; more; ) {
      told = [];
      more = !work.next().done;
      stripes += maps();
      if (!more) break;
      told = [];
      turn(++turns / 10);
      expect(maps()).toBe(1);
    }
    expect(turns).toBeGreaterThan(2);
    expect(stripes).toBe(1);
  });

  it('is there after one step for whoever cannot wait, with the same rows', () => {
    const s = shot();
    expect(s.go(false).next()).toEqual({ done: true, value: true });
    expect(s.got.map((q) => [q.y, q.h])).toEqual([[0, 180], [180, 180], [360, 40]]);
    for (const q of s.got) expect(rowsOf(q)).toEqual(upright(q.y, q.h));
  });

  it('is none when the card goes away, also when it is back before the next step: nothing is given that was not painted', () => {
    const s = shot();
    const work = s.go(true);
    work.next();
    gone = true;
    expect(work.next()).toEqual({ done: true, value: false });
    expect(s.got).toEqual([]);
    clean(s);
    gone = false;
    const again = shot();
    const next = again.go(true);
    next.next();
    (again.gpu as unknown as { life: number }).life++;
    expect(next.next()).toEqual({ done: true, value: false });
    // it went while a stripe was read back: that one is empty, not the one before it once more
    const last = shot();
    const read = last.go(true);
    read.next();
    read.next();
    expect(last.got).toHaveLength(1);
    const looks = vi.spyOn(last.gpu, 'lost', 'get').mockReturnValue(false);
    gone = true;
    read.next();
    expect(new Set(last.got[1]!.pixels)).toEqual(new Set([0]));
    looks.mockRestore();
    expect(read.next()).toEqual({ done: true, value: false });
  });
});
