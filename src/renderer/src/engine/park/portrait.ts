/**
 * Small pictures of the park's people outside the scene: list avatars, the widget's cards and pill,
 * the wardrobe. The same models and the same paint as the park.
 *
 * All of them share ONE small GPU context: made when the first picture is asked for, let go when
 * nothing new was drawn for a while. What is asked for in one go is drawn on one sheet and read
 * back once; the results are kept as ordinary images (bounded), so showing a person again costs
 * nothing. Without WebGL 2 `peopleReady()` is false and the callers draw the pixel people instead.
 */
import type { AppearanceOverride } from '../../../../shared/staff';
import type { AgentKind } from '../../../../shared/types';
import { appearanceFor, appearanceKey, overrideKey, type Appearance } from '../core/appearance';
import { personMesh, setBones } from './art/person';
import { FIGURE_RATIO, figureShots, frameAt, modelOf, portraitShot, tableMesh, type FigureLook, type Framing, type Shot } from './art/shots';
import { MAX_BONES } from './render/bones';
import { mul, trs } from './render/math';
import { Gpu, type Drawable, type GpuMesh, type Tile } from './render/gpu';

/** what the studio needs from the renderer (tests give it another one) */
export type StudioGpu = Pick<Gpu, 'canvas' | 'lost' | 'onRestored' | 'onFailed' | 'mesh' | 'free' | 'sheet' | 'destroy'>;

const SHEET = 1024;
const GAP = 2;
/** tallest picture, device px */
export const MAX_H = 320;
/** kept pictures, px altogether (4 bytes each) */
const KEEP_PX = 6e6;
const KEEP_MESHES = 40;
/** building models may take this long in one go, ms; the rest waits for the next */
const BUDGET = 10;
/** nothing new for this long: the context goes */
const IDLE_MS = 20_000;

interface Job {
  key: string;
  look: Appearance;
  shots: Shot[];
  /** px of one shot in the result */
  w: number;
  h: number;
  dpr: number;
  url: boolean;
}
export interface Picture {
  /** the frames side by side */
  strip: HTMLCanvasElement | null;
  url: string;
  w: number;
  h: number;
}

export class Studio {
  private gpu: StudioGpu | null = null;
  private failures = 0;
  private readonly done = new Map<string, Picture & { px: number }>();
  private px = 0;
  private readonly jobs = new Map<string, Job>();
  private readonly meshes = new Map<string, GpuMesh>();
  private table: GpuMesh | null = null;
  private readonly subs = new Set<() => void>();
  private planned = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private read: CanvasRenderingContext2D | null = null;

  constructor(private readonly make: () => StudioGpu) {}

  /** false: this machine cannot draw them */
  get ok(): boolean {
    return this.failures < 2;
  }

  subscribe = (cb: () => void): (() => void) => {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  };

  get(key: string): Picture | null {
    const p = this.done.get(key);
    if (!p) return null;
    this.done.delete(key);
    this.done.set(key, p);
    return p;
  }

  /** ask for a picture; subscribers hear when it is there */
  want(job: Job): void {
    if (!this.ok || this.done.has(job.key) || this.jobs.has(job.key)) return;
    this.jobs.set(job.key, job);
    this.plan(true);
  }

  private plan(soon: boolean): void {
    if (this.planned || !this.jobs.size) return;
    this.planned = true;
    const go = (): void => {
      this.planned = false;
      this.flush();
    };
    // the first batch before the browser paints, so that a list never shows empty tiles first
    if (soon && this.gpu) queueMicrotask(go);
    else setTimeout(go, 0);
  }

  private open(): StudioGpu {
    if (this.gpu) return this.gpu;
    const g = this.make();
    g.onRestored = () => {
      this.meshes.clear();
      this.table = null;
      this.plan(false);
    };
    g.onFailed = () => this.fail(new Error('the context is gone'));
    this.gpu = g;
    return g;
  }

  /** the first failure gets a fresh context, the second one ends it */
  private fail(err: unknown): void {
    this.failures++;
    this.close();
    if (this.ok) this.plan(false);
    else {
      console.warn(`[park] portraits cannot be drawn, showing the pixel people: ${err instanceof Error ? err.message : String(err)}`);
      this.jobs.clear();
      this.tell();
    }
  }

  private close(): void {
    clearTimeout(this.idle);
    this.meshes.clear();
    this.table = null;
    const g = this.gpu;
    this.gpu = null;
    try {
      g?.destroy();
    } catch {
      /* it was gone already */
    }
  }

  private tell(): void {
    for (const cb of [...this.subs]) cb();
  }

  private meshOf(g: StudioGpu, a: Appearance): GpuMesh {
    const key = `${appearanceKey(a)}|${a.seed}`;
    let m = this.meshes.get(key);
    if (m) this.meshes.delete(key);
    else m = g.mesh(personMesh(a));
    this.meshes.set(key, m);
    return m;
  }

  private flush(): void {
    if (!this.jobs.size || !this.ok) return;
    try {
      const g = this.open();
      if (g.lost) return; // onRestored or onFailed goes on from here
      const t0 = performance.now();
      const tiles: Tile[] = [];
      const placed: { job: Job; at: { x: number; y: number }[]; k: number }[] = [];
      let x = 0;
      let y = 0;
      let row = 0;
      for (const job of this.jobs.values()) {
        if (placed.length && performance.now() - t0 > BUDGET) break;
        // small ones are drawn at twice their size: fine brush strokes and thin ink stay calm
        const k = job.h <= 160 ? 2 : 1;
        const [w, h] = [job.w * k, job.h * k];
        const at: { x: number; y: number }[] = [];
        let [nx, ny, nr] = [x, y, row];
        for (let i = 0; i < job.shots.length; i++) {
          if (nx + w > SHEET) {
            nx = 0;
            ny += nr + GAP;
            nr = 0;
          }
          at.push({ x: nx, y: ny });
          nr = Math.max(nr, h);
          nx += w + GAP;
        }
        if (ny + nr > SHEET && placed.length) break;
        [x, y, row] = [nx, ny, nr];
        const mesh = this.meshOf(g, job.look);
        job.shots.forEach((s, i) => {
          const bones = new Float32Array(16 * MAX_BONES);
          setBones(bones, s.pose);
          const model = modelOf(s.cam);
          const list: Drawable[] = [{ mesh, model, bones, ghost: s.ghost }];
          if (s.table) list.push({ mesh: (this.table ??= g.mesh(tableMesh())), model: mul(modelOf({ ...s.cam, yaw: 0 }), trs(s.cam.x, 0, 0)) });
          tiles.push({ ...at[i]!, w, h, list, view: { x: s.cam.x, y: s.cam.y * Math.cos(s.cam.elev), scale: h / s.cam.span, dpr: job.dpr * k } });
        });
        placed.push({ job, at, k });
      }
      const H = Math.min(SHEET, Math.ceil((y + row) / 128) * 128);
      g.sheet(SHEET, H, tiles);
      if (g.lost) return;
      if (!this.keep(g, H, placed)) return;
      for (const [k, m] of this.meshes) {
        if (this.meshes.size <= KEEP_MESHES) break;
        g.free(m);
        this.meshes.delete(k);
      }
    } catch (err) {
      this.fail(err);
      return;
    }
    clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.close();
      this.read = null;
      this.plan(false); // asked for while the context was away
    }, IDLE_MS);
    this.tell();
    this.plan(false);
  }

  /** cut the sheet into pictures */
  private keep(g: StudioGpu, H: number, placed: readonly { job: Job; at: { x: number; y: number }[]; k: number }[]): boolean {
    let r = this.read;
    if (!r) {
      const c = document.createElement('canvas');
      r = this.read = c.getContext('2d', { willReadFrequently: true });
      if (!r) throw new Error('2D canvas context unavailable');
    }
    r.canvas.width = SHEET;
    r.canvas.height = H; // also clears it
    r.drawImage(g.canvas, 0, 0);
    if (g.lost) return false; // lost while copying: the sheet is empty, the jobs stay queued
    for (const { job, at, k } of placed) {
      const c = document.createElement('canvas');
      c.width = job.w * at.length;
      c.height = job.h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('2D canvas context unavailable');
      ctx.imageSmoothingQuality = 'high';
      at.forEach((p, i) => ctx.drawImage(r.canvas, p.x, p.y, job.w * k, job.h * k, i * job.w, 0, job.w, job.h));
      const px = c.width * c.height;
      this.done.set(job.key, { strip: job.url ? null : c, url: job.url ? c.toDataURL('image/png') : '', w: job.w, h: job.h, px });
      this.px += px;
      this.jobs.delete(job.key);
    }
    for (const [key, p] of this.done) {
      if (this.px <= KEEP_PX) break;
      this.done.delete(key);
      this.px -= p.px;
    }
    return true;
  }
}

const studio = new Studio(() => new Gpu());

const can = typeof document !== 'undefined' && typeof WebGL2RenderingContext !== 'undefined';

/** whether people can be drawn as in the park; false: use the pixel people (engine/index.ts) */
export const peopleReady = (): boolean => can && studio.ok;
/** hear when a picture that was asked for is there, or that they cannot be drawn after all */
export const onPeople = studio.subscribe;

export interface Who {
  kind?: AgentKind;
  colorHint?: number;
  appearance?: AppearanceOverride;
}
const whoKey = (seed: number, o: Who): string => `${seed >>> 0}|${o.kind ?? 'main'}|${o.colorHint ?? ''}|${overrideKey(o.appearance)}`;
const lookOf = (seed: number, o: Who): Appearance => appearanceFor(seed >>> 0, o.kind ?? 'main', o.appearance, o.colorHint);
const density = (): number => Math.max(1, window.devicePixelRatio || 1);

/**
 * Head and shoulders for a `size` × `size` CSS px tile: a PNG data URL, or null while it is being
 * drawn (`onPeople` tells). `ask` = false only looks.
 */
export function parkAvatar(seed: number, size: number, o: Who = {}, ask = true): string | null {
  const dpr = Math.max(2, density());
  const px = Math.min(MAX_H, Math.max(16, Math.round(size * dpr)));
  const key = `p|${whoKey(seed, o)}|${px}`;
  const hit = studio.get(key);
  if (hit) return hit.url;
  if (ask) {
    const look = lookOf(seed, o);
    studio.want({ key, look, shots: [portraitShot(look)], w: px, h: px, dpr: px / size, url: true });
  }
  return null;
}

export interface FigureRequest extends Who, FigureLook {
  framing?: Exclude<Framing, 'portrait'>;
}
export interface FigurePicture extends Picture {
  strip: HTMLCanvasElement;
  frame: number;
}

/** one frame of a figure, `h` device px high (`dpr` = device px per CSS px); null while it is being drawn */
export function parkFigure(seed: number, h: number, dpr: number, t: number, o: FigureRequest): FigurePicture | null {
  const H = Math.min(MAX_H, Math.max(8, Math.round(h)));
  const framing = o.framing ?? 'bust';
  const key = `f|${whoKey(seed, o)}|${o.pose}|${o.uncertain ? 1 : 0}|${framing}|${H}|${dpr}`;
  const hit = studio.get(key);
  if (!hit?.strip) {
    studio.want({ key, look: lookOf(seed, o), shots: figureShots(o, framing), w: Math.round(H * FIGURE_RATIO), h: H, dpr: (dpr * H) / h, url: false });
    return null;
  }
  return { ...hit, strip: hit.strip, frame: frameAt(o, t, seed) };
}
