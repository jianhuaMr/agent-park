/** Small pictures of the park's people: framing, animation frames, and the shared studio. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FigurePose } from '../../../../../src/renderer/src/engine/api';
import { ACCESSORIES, HAIR_STYLES, appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { B, personMesh, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import { FIGURE_RATIO, figureShots, frameAt, modelOf, portraitShot, type Shot } from '../../../../../src/renderer/src/engine/park/art/shots';
import { parkAvatar, parkFigure, peopleReady, Studio, type StudioGpu } from '../../../../../src/renderer/src/engine/park/portrait';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import { apply, mul, toPicture } from '../../../../../src/renderer/src/engine/park/render/math';
import { VERT } from '../../../../../src/renderer/src/engine/park/render/mesher';
import { drawDeliverable, drawSign, signOf } from '../../../../../src/renderer/src/engine/park/signs';

const POSES: FigurePose[] = ['work', 'think', 'raiseHand', 'holdFile', 'error', 'idle', 'sleep'];

/** how far the given bones reach in the picture: -1..1 = inside */
function reach(shot: Shot, look: ReturnType<typeof appearanceFor>, ratio: number, only?: number[]): { x: number; top: number; round: number } {
  const { verts } = personMesh(look);
  const bones = new Float32Array(16 * MAX_BONES);
  setBones(bones, shot.pose);
  const model = modelOf(shot.cam);
  const ms = Array.from({ length: MAX_BONES }, (_, i) => mul(model, bones.subarray(i * 16, i * 16 + 16)));
  const half = shot.cam.span / 2;
  let x = 0;
  let top = -9;
  let round = 0;
  for (let i = 0; i < verts.length; i += VERT) {
    const bone = verts[i + 14]!;
    if ((only && !only.includes(bone)) || (!only && bone >= B.laptop)) continue;
    const [px, py] = toPicture(...apply(ms[bone]!, verts[i]!, verts[i + 1]!, verts[i + 2]!));
    const u = (px - shot.cam.x) / (half * ratio);
    const v = (py - shot.cam.y * Math.cos(shot.cam.elev)) / half;
    x = Math.max(x, Math.abs(u));
    top = Math.max(top, v);
    if (v > 0) round = Math.max(round, Math.hypot(u, v));
  }
  return { x, top, round };
}

describe('framing', () => {
  for (const hairStyle of HAIR_STYLES)
    it(`${hairStyle}: head, hair and hat are inside every picture`, () => {
      for (const accessory of ACCESSORIES) {
        const look = appearanceFor(7, 'main', { hairStyle, accessory });
        const p = reach(portraitShot(look), look, 1, [B.head]);
        // the tile is round: only the tips of hair may touch its edge
        expect(p.round, `portrait ${accessory}`).toBeLessThan(1.02);
        for (const framing of ['bust', 'stand', 'sit'] as const) {
          const f = reach(figureShots({ pose: 'idle' }, framing)[0]!, look, FIGURE_RATIO, [B.head]);
          expect(Math.max(f.x, f.top), `${framing} ${accessory}`).toBeLessThan(1);
        }
      }
    });
  it('the raised hand is inside the picture, a guess raises it less', () => {
    const look = appearanceFor(7);
    const sure = figureShots({ pose: 'raiseHand' }, 'bust').map((s) => reach(s, look, FIGURE_RATIO, [B.foreR]));
    const guess = figureShots({ pose: 'raiseHand', uncertain: true }, 'bust').map((s) => reach(s, look, FIGURE_RATIO, [B.foreR]));
    for (const r of [...sure, ...guess]) expect(Math.max(r.x, r.top)).toBeLessThan(1);
    expect(Math.max(...guess.map((r) => r.top))).toBeLessThan(Math.min(...sure.map((r) => r.top)));
  });
});

describe('frames', () => {
  it('every pose plays only frames it has', () => {
    for (const pose of POSES)
      for (const uncertain of [false, true]) {
        const n = figureShots({ pose, uncertain }, 'bust').length;
        for (let t = 0; t < 12_000; t += 100) expect(frameAt({ pose, uncertain }, t, 3)).toBeLessThan(n);
        expect(frameAt({ pose, uncertain }, Number.NaN)).toBe(0);
      }
  });
  it('still holds everyone but the raised hand; unconfirmed never moves and is washed out', () => {
    const seen = (o: Parameters<typeof frameAt>[0]): number => new Set(Array.from({ length: 80 }, (_, i) => frameAt(o, i * 200))).size;
    for (const pose of POSES) expect(seen({ pose, still: true }) > 1).toBe(pose === 'raiseHand');
    expect(seen({ pose: 'work' })).toBeGreaterThan(1);
    expect(seen({ pose: 'idle', uncertain: true })).toBe(1);
    expect(figureShots({ pose: 'idle', uncertain: true }, 'bust')[0]!.ghost).toBe(1);
  });
});

describe('signs', () => {
  it('a certain wait has "!", a guess "?"', () => {
    expect(signOf('raiseHand', false)).toEqual({ level: 'waiting', glyph: '!' });
    expect(signOf('raiseHand', true)).toEqual({ level: 'maybeWaiting', glyph: '?' });
    expect(signOf('idle', true)).toEqual({ level: 'unconfirmed', glyph: '?' });
    expect(signOf('idle', false)).toBeNull();
    expect(signOf('work', false)).toBeNull();
  });
  it('draw without throwing, and leave the context as it was', () => {
    let depth = 0;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_, k) => (k === 'save' ? () => depth++ : k === 'restore' ? () => depth-- : () => undefined),
      set: () => true
    }) as unknown as CanvasRenderingContext2D;
    for (const pose of POSES) for (const u of [false, true]) {
      const s = signOf(pose, u);
      if (s) drawSign(ctx, s, 40, 48, 1);
    }
    for (const k of ['sheet', 'code', 'doc', 'slides', 'image', 'note'] as const) drawDeliverable(ctx, k, 40, 48);
    expect(depth).toBe(0);
  });
});

it('without WebGL 2 the callers are told to use the pixel people', () => {
  expect(peopleReady()).toBe(false);
});

describe('the studio', () => {
  const ctx = (): unknown => {
    const canvas = { width: 0, height: 0, toDataURL: () => 'data:image/png;base64,AA' };
    return { ...canvas, getContext: () => ({ canvas, drawImage: () => undefined }) };
  };
  type Fake = StudioGpu & { sheets: number; gone: boolean };
  let gpus: Fake[];
  let broken: boolean;
  const make = (): StudioGpu => {
    if (broken) throw new Error('no context');
    const g: Fake = {
      canvas: {} as HTMLCanvasElement, lost: false, onRestored: null, onFailed: null, sheets: 0, gone: false,
      mesh: () => ({ count: 0, lineCount: 0, body: {}, line: {}, buffers: [] }) as never,
      free: () => undefined,
      sheet: () => void g.sheets++,
      destroy: () => void (g.gone = true)
    };
    gpus.push(g);
    return g;
  };
  const job = (i: number, size = 64): Parameters<Studio['want']>[0] => {
    const look = appearanceFor(i);
    return { key: `k${i}`, look, shots: [portraitShot(look)], w: size, h: size, dpr: 2, url: true };
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { createElement: ctx });
    gpus = [];
    broken = false;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draws what is asked for on one context, tells once per sheet, and lets the context go when idle', async () => {
    const s = new Studio(make);
    let told = 0;
    s.subscribe(() => told++);
    for (let i = 0; i < 30; i++) s.want(job(i));
    s.want(job(3));
    await vi.advanceTimersByTimeAsync(500);
    for (let i = 0; i < 30; i++) expect(s.get(`k${i}`)?.url).toMatch(/^data:/);
    expect(gpus).toHaveLength(1);
    expect(told).toBe(gpus[0]!.sheets);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(gpus[0]!.gone).toBe(true);
    expect(s.get('k1')).not.toBeNull();
    s.want(job(99));
    await vi.advanceTimersByTimeAsync(100);
    expect(s.get('k99')).not.toBeNull();
    expect(gpus).toHaveLength(2);
  });
  it('waits for a lost context to come back', async () => {
    const s = new Studio(make);
    s.want(job(1));
    await vi.advanceTimersByTimeAsync(50);
    const g = gpus[0]! as { lost: boolean } & Fake;
    g.lost = true;
    s.want(job(2));
    await vi.advanceTimersByTimeAsync(50);
    expect(s.get('k2')).toBeNull();
    g.lost = false;
    g.onRestored?.();
    await vi.advanceTimersByTimeAsync(50);
    expect(s.get('k2')).not.toBeNull();
    expect(s.ok).toBe(true);
  });
  it('keeps no picture of a context that was lost while drawing', async () => {
    const s = new Studio(() => {
      const g = make() as { lost: boolean } & Fake;
      // the loss shows only once the sheet is copied, as with a real context
      let reads = 0;
      let away = true;
      Object.defineProperty(g, 'lost', { get: () => away && ++reads > 2, configurable: true });
      g.free = () => void (away = false);
      return g;
    });
    s.want(job(1));
    await vi.advanceTimersByTimeAsync(50);
    expect(s.get('k1')).toBeNull();
    gpus[0]!.free(null as never); // back again
    gpus[0]!.onRestored?.();
    await vi.advanceTimersByTimeAsync(50);
    expect(s.get('k1')).not.toBeNull();
  });
  it('a context that never comes back is replaced once; after that the pixel people take over', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const s = new Studio(make);
    let told = 0;
    s.want(job(1));
    await vi.advanceTimersByTimeAsync(50);
    gpus[0]!.onFailed?.();
    s.want(job(2));
    await vi.advanceTimersByTimeAsync(50);
    expect(s.get('k2')).not.toBeNull();
    s.subscribe(() => told++);
    broken = true;
    gpus[1]!.onFailed?.();
    expect(s.ok).toBe(false);
    expect(told).toBe(1);
    expect(() => s.want(job(3))).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
  it('keeps a bounded number of pictures', async () => {
    const s = new Studio(make);
    for (let i = 0; i < 80; i++) s.want(job(i, 320));
    await vi.advanceTimersByTimeAsync(3000);
    const kept = Array.from({ length: 80 }, (_, i) => s.get(`k${i}`)).filter(Boolean).length;
    expect(kept).toBeLessThan(80);
    expect(kept).toBeGreaterThan(40);
    expect(s.get('k79')).not.toBeNull();
  });
  it('asking never throws', () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    expect(parkAvatar(5, 32, {}, false)).toBeNull();
    expect(() => parkFigure(5, 88, 2, 0, { pose: 'work' })).not.toThrow();
  });
});
