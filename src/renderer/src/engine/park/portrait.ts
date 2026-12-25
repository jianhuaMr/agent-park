/**
 * Small pictures of the park's people outside the scene: list avatars, the widget's cards and pill,
 * the wardrobe. The same models and the same paint as the park.
 *
 * All of them share ONE small GPU context: made when the first picture is asked for, let go when
 * nothing new was drawn for a while. What is asked for in one go is drawn on one sheet and read
 * back once; the results are kept as ordinary images (bounded), so showing a person again costs
 * nothing. It is all work that can wait (later.ts): in small steps, and none while the island moves.
 * Without WebGL 2 `peopleReady()` is false and the callers draw the pixel people instead.
 */
import type { AppearanceOverride } from '../../../../shared/staff';
import type { AgentKind } from '../../../../shared/types';
import { appearanceFor, overrideKey, type Appearance } from '../core/appearance';
import { setBones } from './art/person';
import { FIGURE_RATIO, figureShots, frameAt, modelOf, portraitShot, tableMesh, type FigureLook, type Framing, type Shot } from './art/shots';
import { later, type Chore } from './later';
import { lookKey, personModel } from './people';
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
/** drawn px of one sheet, about: the first faces are not to wait for the last */
const BATCH_PX = 160_000;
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
  /** the sheet as the graphics card has it, and as the page can read it */
  private held: CanvasRenderingContext2D | null = null;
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
    this.plan();
  }

  private plan(): void {
    if (this.planned || !this.jobs.size || !this.ok) return;
    this.planned = true;
    later.add(this.work());
  }

  private open(): StudioGpu {
    if (this.gpu) return this.gpu;
    const g = this.make();
    g.onRestored = () => {
      this.meshes.clear();
      this.table = null;
      this.plan();
    };
    g.onFailed = () => this.fail(new Error('the context is gone'));
    this.gpu = g;
    return g;
  }

  /** the first failure gets a fresh context, the second one ends it */
  private fail(err: unknown): void {
    this.failures++;
    this.close();
    if (this.ok) this.plan();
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

  /** all that is asked for, sheet by sheet */
  private *work(): Chore {
    clearTimeout(this.idle);
    try {
      while (this.jobs.size) if (!(yield* this.sheet())) return;
    } catch (err) {
      this.planned = false;
      this.fail(err);
    } finally {
      this.planned = false;
      clearTimeout(this.idle);
      this.idle = setTimeout(() => {
        this.close();
        this.held = this.read = null;
      }, IDLE_MS);
    }
  }

  /** one sheet; false: the context is away, and `onRestored` or `onFailed` goes on from here */
  private *sheet(): Generator<'card' | void, boolean> {
    const g = this.open();
    const gone = (): boolean => this.gpu !== g || g.lost;
    yield;
    const placed: { job: Job; at: { x: number; y: number }[]; k: number }[] = [];
    let [x, y, row, px] = [0, 0, 0, 0];
    for (const job of [...this.jobs.values()]) {
      // small ones are drawn at twice their size: fine brush strokes and thin ink stay calm
      const k = job.h <= 160 ? 2 : 1;
      const [w, h] = [job.w * k, job.h * k];
      if (placed.length && px + w * h * job.shots.length > BATCH_PX) break;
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
      px += w * h * job.shots.length;
      // the models first, one by one
      const key = lookKey(job.look);
      let mesh = this.meshes.get(key);
      if (mesh) this.meshes.delete(key);
      else {
        const model = yield* personModel(job.look);
        yield;
        if (gone()) return !g.lost;
        mesh = g.mesh(model);
        yield;
      }
      this.meshes.set(key, mesh);
      placed.push({ job, at, k });
    }
    if (gone()) return !g.lost;
    const tiles: Tile[] = [];
    for (const { job, at, k } of placed) {
      const mesh = this.meshes.get(lookKey(job.look))!;
      const [w, h] = [job.w * k, job.h * k];
      job.shots.forEach((s, i) => {
        const bones = new Float32Array(16 * MAX_BONES);
        setBones(bones, s.pose);
        const list: Drawable[] = [{ mesh, model: modelOf(s.cam), bones, ghost: s.ghost }];
        if (s.table) list.push({ mesh: (this.table ??= g.mesh(tableMesh())), model: mul(modelOf({ ...s.cam, yaw: 0 }), trs(s.cam.x, 0, 0)) });
        tiles.push({ ...at[i]!, w, h, list, view: { x: s.cam.x, y: s.cam.y * Math.cos(s.cam.elev), scale: h / s.cam.span, dpr: job.dpr * k } });
      });
    }
    yield;
    if (gone()) return !g.lost;
    const H = Math.min(SHEET, Math.ceil((y + row) / 128) * 128);
    g.sheet(SHEET, H, tiles);
    const held = (this.held ??= paper(false));
    onto(held, g.canvas, H);
    if (gone()) return !g.lost; // lost while drawing or copying: the sheet is empty, the jobs stay queued
    // read at once, it would keep the page waiting until the card has painted it
    yield 'card';
    const read = (this.read ??= paper(true));
    onto(read, held.canvas, H);
    for (const p of placed) {
      yield;
      this.keep(read, p);
    }
    for (const [k, m] of this.meshes) {
      if (this.meshes.size <= KEEP_MESHES) break;
      if (this.gpu === g) g.free(m);
      this.meshes.delete(k);
    }
    yield;
    this.tell();
    return true;
  }

  /** cut a picture out of the sheet */
  private keep(sheet: CanvasRenderingContext2D, { job, at, k }: { job: Job; at: { x: number; y: number }[]; k: number }): void {
    const c = document.createElement('canvas');
    c.width = job.w * at.length;
    c.height = job.h;
    const ctx = context(c, true);
    ctx.imageSmoothingQuality = 'high';
    at.forEach((p, i) => ctx.drawImage(sheet.canvas, p.x, p.y, job.w * k, job.h * k, i * job.w, 0, job.w, job.h));
    const px = c.width * c.height;
    this.done.set(job.key, { strip: job.url ? null : c, url: job.url ? c.toDataURL('image/png') : '', w: job.w, h: job.h, px });
    this.px += px;
    this.jobs.delete(job.key);
    for (const [key, p] of this.done) {
      if (this.px <= KEEP_PX) break;
      this.done.delete(key);
      this.px -= p.px;
    }
  }
}

function context(c: HTMLCanvasElement, read: boolean): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: read });
  if (!ctx) throw new Error('2D canvas context unavailable');
  return ctx;
}
const paper = (read: boolean): CanvasRenderingContext2D => context(document.createElement('canvas'), read);
function onto(ctx: CanvasRenderingContext2D, from: HTMLCanvasElement, h: number): void {
  ctx.canvas.width = SHEET;
  ctx.canvas.height = h; // also clears it
  ctx.drawImage(from, 0, 0);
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
/** by person: the key of a portrait of them */
const faces = new Map<string, string>();
const density = (): number => Math.max(1, window.devicePixelRatio || 1);

/** the same person as last drawn, whatever the size: until the right one is there */
export function parkFace(seed: number, o: Who = {}): string | null {
  const key = faces.get(whoKey(seed, o));
  return key ? studio.get(key)?.url ?? null : null;
}

/**
 * Head and shoulders for a `size` × `size` CSS px tile: a PNG data URL, or null while it is being
 * drawn (`onPeople` tells). `ask` = false only looks.
 */
export function parkAvatar(seed: number, size: number, o: Who = {}, ask = true): string | null {
  const dpr = Math.max(2, density());
  const px = Math.min(MAX_H, Math.max(16, Math.round(size * dpr)));
  const key = `p|${whoKey(seed, o)}|${px}`;
  const hit = studio.get(key);
  if (hit) {
    faces.set(whoKey(seed, o), key);
    return hit.url;
  }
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
