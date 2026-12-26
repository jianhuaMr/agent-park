/**
 * The desktop widget's little queue: cut-out people on a thin strip of ground, nothing behind them.
 *
 * The same models and paint as the park (render/gpu.ts), seen from low down at the side. One GPU
 * context draws the people; the ground is drawn once and kept. Everything is put together on the
 * page's own transparent canvas: ground, shadows under the feet, a light paper rim around the
 * people (so their ink reads on a dark wallpaper), the people, then bubbles and signs.
 */
import { heardAs, unsure, type RosterEntry } from '../../../../../shared/attention';
import type { StaffDirectory, StaffInfo } from '../../../../../shared/staff';
import type { AgentId, AgentSnapshot, Locale } from '../../../../../shared/types';
import type { EngineEvents, EngineOptions, OfficeEngine } from '../../api';
import { appearanceFor, type Appearance } from '../../core/appearance';
import { SoundFx } from '../../sound';
import { clipUnits, levelLine } from '../../text';
import { HEAD_TOP, P } from '../art/person';
import { modelOf } from '../art/shots';
import { lookKey, personNow } from '../people';
import { MAX_BONES } from '../render/bones';
import { Gpu, type Drawable, type GpuMesh, type ViewState } from '../render/gpu';
import { drawBubble, drawSignMark, measureBubble, type LabelBox } from '../render/labels';
import { clamp, mul, trs, type M4 } from '../render/math';
import type { MeshData } from '../render/mesher';
import type { Packed } from '../render/pack';
import { Less } from '../view/less';
import { DEPTH, groundMesh, shutLaptopMesh, sleepingDuckMesh, THICK } from './ground';
import { setQueueBones, shutLaptop } from './poses';
import { QueueSim, type Person } from './sim';

type Handler = (...args: never[]) => void;

/** the camera looks along the ground, from just above it (rad) */
const ELEV = 0.2;
const CAMERA = modelOf({ yaw: 0, elev: ELEV, x: 0, y: 0, span: 1 });
/** CSS px per metre for the three sizes of the widget: a person is about 80, 104 and 136 px tall */
const PPM = [50, 65, 85] as const;
/** the picture's lower edge: the front of the ground, seen by the camera, and its outline */
const FLOOR = -(THICK * Math.cos(ELEV) + DEPTH * Math.sin(ELEV)) - 0.03;
/** the tallest head (a hat, a bun) */
const TOP = 1.74;
const FPS = 15;
/** hidden for longer than this: everyone is where they belong when the window shows again */
const AWAY_MS = 3000;
const RIM = '#fffaf0';
/** at the far end people come out of nothing, over this many metres */
const MIST = 0.42;

const sizeOf = (scale: number): number => clamp(Math.round(scale), 1, 3) - 1;
const wordSize = (scale: number): number => [0.92, 1, 1.2][sizeOf(scale)]!;
/** the picture for `length` metres of ground at a widget size, CSS px */
export function queueSize(length: number, scale: number): { width: number; height: number } {
  const m = PPM[sizeOf(scale)]!;
  return { width: Math.ceil(length * m), height: Math.ceil((TOP - FLOOR) * m + 36 * wordSize(scale)) };
}

export interface QueueOptions extends EngineOptions {
  /** the screen edge the front of the line stands at */
  side: 'left' | 'right';
  /** the ground has another length, or other people are left without a place */
  onCast(length: number, folded: RosterEntry[]): void;
}

interface Hit extends LabelBox {
  id: AgentId;
  bubble: boolean;
  delivered: boolean;
  depth: number;
}

export class QueueEngine implements OfficeEngine {
  readonly sim: QueueSim;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gpu: Gpu;
  private readonly shut: { data: MeshData; gpu: GpuMesh };
  private readonly duck: { data: MeshData; gpu: GpuMesh };
  private readonly meshes = new Map<string, { data: Packed; gpu: GpuMesh }>();
  private readonly bones = new Map<AgentId, Float32Array>();
  private readonly staff = new Map<string, StaffInfo>();
  private readonly handlers = new Map<keyof EngineEvents, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  private readonly now: () => number;
  private readonly sound: SoundFx;
  private readonly onCast: QueueOptions['onCast'];
  /** the kept ground, and the people with their rim */
  private readonly groundPic = document.createElement('canvas');
  private groundKey = '';
  private readonly rimPic = document.createElement('canvas');
  private readonly peoplePic = document.createElement('canvas');
  private side: 'left' | 'right';
  private locale: Locale;
  private scale: number;
  private readonly less: Less;
  private reduced: boolean;
  private focusMode: boolean;
  private maxFps: number;
  private agents: AgentSnapshot[] = [];
  private ready = false;
  private heard: Map<AgentId, ReturnType<typeof heardAs>> | null = null;
  private cast = '';
  private w = 1;
  private h = 1;
  private dpr = 1;
  private readonly hits: Hit[] = [];
  private hovered: AgentId | null = null;
  private over = false;
  private down: { x: number; y: number; drag: boolean } | null = null;
  private paused = false;
  private destroyed = false;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private paintedAt = 0;
  private hiddenAt = 0;
  private asked = true;

  constructor(opts: QueueOptions) {
    this.canvas = opts.canvas;
    this.gpu = new Gpu(); // throws without WebGL 2
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      this.gpu.destroy();
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = ctx;
    this.side = opts.side;
    this.onCast = opts.onCast;
    this.locale = opts.locale;
    this.scale = typeof opts.scale === 'number' ? opts.scale : 2;
    this.less = new Less(opts.reducedMotion ?? false, () => this.setOptions({}));
    this.offs.push(() => this.less.destroy());
    this.reduced = this.less.on;
    this.focusMode = opts.focusMode ?? false;
    this.maxFps = opts.maxFps ?? FPS;
    this.sound = new SoundFx(opts.sound ?? false);
    this.now = opts.now ?? (() => Date.now());
    this.sim = new QueueSim(opts.seed ?? 1);
    const own = (data: MeshData): { data: MeshData; gpu: GpuMesh } => ({ data, gpu: this.gpu.mesh(data) });
    this.shut = own(shutLaptopMesh());
    this.duck = own(sleepingDuckMesh());
    this.gpu.onRestored = () => {
      for (const m of [this.shut, this.duck, ...this.meshes.values()]) m.gpu = this.gpu.mesh(m.data);
      this.groundKey = '';
      this.wake();
    };
    this.gpu.onFailed = () => opts.onFailed?.();
    if (opts.pointerInput !== false) this.bindInput();
    this.listen(document, 'visibilitychange', () => this.wake());
    this.tellCast();
    this.resize();
  }

  // ------------------------------------------------------------------ data

  private get quiet(): boolean {
    return this.reduced || this.focusMode;
  }

  setAgents(agents: AgentSnapshot[]): void {
    this.agents = agents;
    this.ready = true;
    this.hear();
    this.sync();
  }
  /** the park's sounds, for the same moments; what was already so when the widget opened is silent */
  private hear(): void {
    const was = this.heard;
    this.heard = new Map(this.agents.map((a) => [a.id, heardAs(a)]));
    if (!was) return;
    for (const a of this.agents) {
      const s = was.get(a.id);
      if (s === undefined || s === heardAs(a)) continue;
      if (heardAs(a) === 'waiting') this.sound.ping(performance.now());
      else if (a.status === 'done') this.sound.chime(performance.now());
    }
  }
  setStaff(dir: StaffDirectory): void {
    this.staff.clear();
    for (const s of dir.staff) this.staff.set(s.id, s);
    this.wake();
  }
  setSide(side: 'left' | 'right'): void {
    if (side === this.side) return;
    this.side = side;
    this.wake();
  }
  private sync(): void {
    if (this.destroyed || !this.ready) return;
    this.sim.set(this.agents, true, this.quiet);
    for (const id of [...this.bones.keys()]) if (!this.sim.people.has(id)) this.bones.delete(id);
    if (this.meshes.size > this.sim.people.size + 16) this.dropMeshes();
    this.tellCast();
    this.wake();
  }
  private tellCast(): void {
    const key = `${this.sim.length}|${this.sim.folded.map((e) => `${e.agent.id} ${e.level}`).join('|')}`;
    if (key === this.cast) return;
    this.cast = key;
    this.onCast(this.sim.length, this.sim.folded);
  }
  private lookOf(a: AgentSnapshot): Appearance {
    return appearanceFor(a.avatarSeed, a.kind, this.staff.get(a.staffId ?? '')?.appearance);
  }
  private meshOf(p: Person): GpuMesh {
    const look = this.lookOf(p.entry.agent);
    const key = lookKey(look);
    let m = this.meshes.get(key);
    if (!m) {
      const data = personNow(look);
      this.meshes.set(key, (m = { data, gpu: this.gpu.mesh(data) }));
    }
    return m.gpu;
  }
  private dropMeshes(): void {
    const used = new Set([...this.sim.people.values()].map((p) => lookKey(this.lookOf(p.entry.agent))));
    for (const [k, m] of this.meshes) {
      if (used.has(k)) continue;
      this.gpu.free(m.gpu);
      this.meshes.delete(k);
    }
  }

  setOptions(o: Partial<Pick<EngineOptions, 'reducedMotion' | 'sound' | 'maxFps' | 'scale' | 'focusMode' | 'leaveMinutes' | 'memory'>>): void {
    if (o.reducedMotion !== undefined) this.less.chosen = o.reducedMotion;
    this.reduced = this.less.on;
    if (o.focusMode !== undefined) this.focusMode = o.focusMode;
    if (o.sound !== undefined) this.sound.enabled = o.sound;
    if (o.maxFps !== undefined) this.maxFps = o.maxFps;
    if (typeof o.scale === 'number') this.scale = o.scale;
    if (this.quiet) this.sim.settle(false);
    this.wake();
  }
  setLocale(locale: Locale): void {
    this.locale = locale;
    this.wake();
  }
  setStats(): void {}
  select(): void {}
  focus(): void {}
  follow(): void {}
  resetView(): void {}
  getScale(): number {
    return this.scale;
  }

  // ------------------------------------------------------------------ view

  resize(): void {
    if (this.destroyed) return;
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.w = Math.max(1, Math.round(this.canvas.clientWidth * this.dpr));
    this.h = Math.max(1, Math.round(this.canvas.clientHeight * this.dpr));
    for (const c of [this.canvas, this.rimPic, this.peoplePic]) {
      if (c.width !== this.w) c.width = this.w;
      if (c.height !== this.h) c.height = this.h;
    }
    this.paint();
    this.wake();
  }
  /** device px per metre */
  private get ppm(): number {
    return PPM[sizeOf(this.scale)]! * this.dpr;
  }
  /** metres from the middle of the picture to somebody `x` metres behind the front end */
  private across(x: number): number {
    const half = this.w / this.ppm / 2;
    return this.side === 'right' ? half - x : x - half;
  }
  private view(): ViewState {
    return { x: 0, y: FLOOR + this.h / this.ppm / 2, scale: this.ppm, dpr: this.dpr };
  }
  /** a point of the scene on the canvas, device px */
  private at(x: number, y: number, z: number): [number, number] {
    const up = y * Math.cos(ELEV) - z * Math.sin(ELEV);
    return [this.w / 2 + this.across(x) * this.ppm, this.h - (up - FLOOR) * this.ppm];
  }
  private boxOf(p: Person): LabelBox {
    const [x, y1] = this.at(p.x, 0, p.z);
    const y0 = this.at(p.x, p.pose[P.hipY]! + HEAD_TOP, p.z)[1];
    const w = 0.62 * this.ppm;
    return { x: x - w / 2, y: y0, w, h: y1 - y0 + 0.08 * this.ppm };
  }
  agentScreenRect(id: AgentId): { x: number; y: number; width: number; height: number } | null {
    const p = this.sim.people.get(id);
    if (!p) return null;
    const b = this.boxOf(p);
    return { x: b.x / this.dpr, y: b.y / this.dpr, width: b.w / this.dpr, height: b.h / this.dpr };
  }

  // ------------------------------------------------------------------ frames

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.wake();
  }
  /** something shown changed: paint soon, never more often than about 60 times a second */
  private wake(): void {
    this.asked = true;
    this.schedule(Math.max(0, 15 - (performance.now() - this.paintedAt)));
  }
  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.destroyed || this.paused || document.hidden) {
      this.last = 0;
      this.hiddenAt ||= performance.now();
      return;
    }
    if (this.raf || ms === Infinity) return;
    const go = (): void => {
      this.timer = null;
      this.raf = requestAnimationFrame((ts) => this.tick(ts));
    };
    if (ms > 4) this.timer = setTimeout(go, Math.max(0, ms - 8));
    else go();
  }
  private tick(ts: number): void {
    this.raf = 0;
    if (this.destroyed || this.paused || document.hidden) return;
    const dt = this.last ? Math.max(0, (ts - this.last) / 1000) : 1 / 30;
    this.last = ts;
    if (this.hiddenAt && performance.now() - this.hiddenAt > AWAY_MS) this.sim.settle();
    this.hiddenAt = 0;
    try {
      const alive = this.pace() > 0;
      this.advance(dt);
      if (this.asked || alive || this.pace() > 0) this.paint();
    } catch (err) {
      console.error('[queue] frame failed', err);
      this.schedule(1000);
      return;
    }
    const fps = this.pace();
    // at rest there is no loop at all, only one timer for the next thing somebody wants to do
    this.schedule(Math.min(fps > 0 ? 1000 / fps : Infinity, this.sim.next(this.quiet) * 1000 + 10));
  }
  private pace(): number {
    return this.gpu.lost ? 0 : this.sim.pace(this.now(), this.quiet, this.maxFps);
  }
  private advance(dt: number): void {
    this.sim.step(dt, this.now(), this.quiet);
    this.tellCast();
  }
  step(ms: number): void {
    for (let left = ms / 1000; left > 1e-6; left -= 1 / 30) this.advance(Math.min(left, 1 / 30));
    this.paint();
  }

  private ground(): void {
    const key = `${this.w}|${this.h}|${this.ppm}|${this.sim.length}`;
    if (key === this.groundKey) return;
    this.groundKey = key;
    this.groundPic.width = this.w;
    this.groundPic.height = this.h;
    const mesh = this.gpu.mesh(groundMesh(Math.min(this.sim.length, this.w / this.ppm)));
    const x = this.across(Math.min(this.sim.length, this.w / this.ppm) / 2);
    this.gpu.sheet(this.w, this.h, [{ x: 0, y: 0, w: this.w, h: this.h, view: this.view(), list: [{ mesh, model: mul(CAMERA, trs(x, 0, 0)) }] }]);
    this.withRim(this.groundPic.getContext('2d')!, 1);
    this.gpu.free(mesh);
  }

  /** the GPU's picture with a thin light rim around everything in it, onto `to` */
  private withRim(to: CanvasRenderingContext2D, width: number): void {
    const r = this.rimPic.getContext('2d')!;
    r.globalCompositeOperation = 'source-over';
    r.clearRect(0, 0, this.w, this.h);
    const d = width * this.dpr;
    for (let i = 0; i < 8; i++) r.drawImage(this.gpu.canvas, Math.cos((i / 8) * 6.2832) * d, Math.sin((i / 8) * 6.2832) * d);
    r.globalCompositeOperation = 'source-in';
    r.fillStyle = RIM;
    r.fillRect(0, 0, this.w, this.h);
    to.drawImage(this.rimPic, 0, 0);
    to.drawImage(this.gpu.canvas, 0, 0);
  }

  private paint(): void {
    if (this.destroyed) return;
    this.paintedAt = performance.now();
    this.asked = false;
    this.hits.length = 0;
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (this.gpu.lost) return;
    this.ground();
    const people = [...this.sim.people.values()].sort((a, b) => a.z - b.z || b.x - a.x);
    const mirror = this.side === 'right' ? 1 : -1;
    const list: Drawable[] = [];
    for (const p of people) {
      let b = this.bones.get(p.id);
      if (!b) this.bones.set(p.id, (b = new Float32Array(16 * MAX_BONES)));
      setQueueBones(b, p.pose);
      const s = p.entry.agent.kind === 'subagent' ? 0.88 : 1;
      const model: M4 = mul(CAMERA, trs(this.across(p.x), 0, p.z, p.yaw * mirror, 0, 0, s));
      const ghost = p.level === 'unconfirmed' ? 1 : 0;
      list.push({ mesh: this.meshOf(p), model, bones: b, ghost });
      const shut = shutLaptop(model, p.pose);
      if (shut) list.push({ mesh: this.shut.gpu, model: shut, ghost });
    }
    const empty = this.ready && people.length === 0;
    if (empty) list.push({ mesh: this.duck.gpu, model: mul(CAMERA, trs(this.across(DUCK_X), 0, 0, 0.25 * mirror, 0, 0, 1.25)) });
    c.clearRect(0, 0, this.w, this.h);
    c.globalAlpha = 1;
    c.drawImage(this.groundPic, 0, 0);
    c.fillStyle = 'rgba(62,66,92,0.3)';
    const shade = (x: number, z: number, r: number): void => {
      const [sx, sy] = this.at(x, 0, z);
      for (const k of [1, 0.72]) {
        c.beginPath();
        c.ellipse(sx + 0.03 * this.ppm, sy, r * k * this.ppm, r * k * 0.3 * this.ppm, 0, 0, 7);
        c.fill();
      }
    };
    for (const p of people) if (p.x < this.sim.length - MIST) shade(p.x, p.z, p.doing === 'nap' ? 0.36 : 0.27);
    if (empty) shade(DUCK_X, 0, 0.32);
    if (list.length) {
      this.gpu.sheet(this.w, this.h, [{ x: 0, y: 0, w: this.w, h: this.h, view: this.view(), list }]);
      const g = this.peoplePic.getContext('2d')!;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, this.w, this.h);
      this.withRim(g, 1.4);
      if (people.some((p) => p.x > this.sim.length - MIST - 0.4)) {
        // whoever comes or goes at the far end fades there
        const a = this.at(this.sim.length, 0, 0)[0];
        const b = this.at(this.sim.length - MIST, 0, 0)[0];
        const f = g.createLinearGradient(a, 0, b, 0);
        f.addColorStop(0.1, '#000');
        f.addColorStop(1, 'transparent');
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = f;
        g.fillRect(Math.min(a, b), 0, Math.abs(b - a), this.h);
      }
      c.drawImage(this.peoplePic, 0, 0);
    }
    this.labels(people);
    if (empty) this.snore();
  }

  /** two small z's over the duck */
  private snore(): void {
    const c = this.ctx;
    const [x, y] = this.at(DUCK_X - 0.24, 0.52, 0);
    const s = 0.055 * this.ppm;
    c.lineJoin = c.lineCap = 'round';
    for (const [dx, dy, q] of [[0, 0, 1], [1.9, -2.2, 1.35]] as const) {
      for (const [col, lw] of [[RIM, 3.6], ['#6d5a9e', 1.5]] as const) {
        c.strokeStyle = col;
        c.lineWidth = lw * this.dpr;
        c.beginPath();
        const [zx, zy, r] = [x + dx * s, y + dy * s, s * q * 0.7];
        c.moveTo(zx - r, zy - r);
        c.lineTo(zx + r, zy - r);
        c.lineTo(zx - r, zy + r);
        c.lineTo(zx + r, zy + r);
        c.stroke();
      }
    }
  }

  private labels(people: readonly Person[]): void {
    const c = this.ctx;
    const d = this.dpr * wordSize(this.scale);
    for (const p of people) if (!p.leaving) this.hits.push({ id: p.id, ...this.boxOf(p), bubble: false, delivered: false, depth: p.z });
    const front = this.sim.front;
    for (const p of people) {
      if (p === front || p.leaving || (p.slot < 0 && !unsure(p.level))) continue;
      // a small sign over the head's corner, never on the face
      const b = this.boxOf(p);
      const w = clamp(0.27 * this.ppm, 15 * d, 22 * d);
      const s: LabelBox = { x: b.x + b.w / 2 + (this.side === 'right' ? 0.13 * this.ppm : -0.13 * this.ppm - w), y: b.y - w * 0.62, w, h: w };
      drawSignMark(c, s, p.level, d);
      this.hits.push({ id: p.id, ...s, bubble: true, delivered: p.level === 'delivered', depth: 9 });
    }
    if (!front) return;
    const p = this.boxOf(front);
    const who = front.entry.urgentChild ?? front.entry.agent;
    const what = levelLine(front.level, who, this.now(), this.locale).split(/[：:]/)[0]!;
    let name = clipUnits(front.entry.agent.displayName, 16);
    let m = measureBubble(c, name, what, front.level, d, false, true);
    for (let n = 14; n >= 6 && m.w > this.w - 12 * d; n -= 2) m = measureBubble(c, (name = clipUnits(front.entry.agent.displayName, n)), what, front.level, d, false, true);
    const cx = p.x + p.w / 2;
    // while they are still running up, the bubble comes along with them
    const box: LabelBox = { x: clamp(cx - m.w / 2, 3 * d, Math.max(3 * d, this.w - m.w - 5 * d)), y: Math.max(2 * d, p.y - m.h - 12 * d), ...m };
    drawBubble(c, box, cx, p.y - 2 * d, name, what, front.level, d);
    this.hits.push({ id: front.id, ...box, bubble: true, delivered: front.level === 'delivered', depth: 10 });
  }

  // ------------------------------------------------------------------ input

  private listen<T extends Event>(el: EventTarget, type: string, fn: (e: T) => void): void {
    el.addEventListener(type, fn as EventListener);
    this.offs.push(() => el.removeEventListener(type, fn as EventListener));
  }
  private point(e: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr];
  }
  private hit(e: MouseEvent): Hit | null {
    const [x, y] = this.point(e);
    let best: Hit | null = null;
    for (const h of this.hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h && (!best || h.depth >= best.depth)) best = h;
    return best;
  }
  /** the ground, or the duck that has it to itself */
  private onGround(e: MouseEvent): boolean {
    const [x, y] = this.point(e);
    const [, top] = this.at(0, 0, -DEPTH);
    if (y >= top - 2 * this.dpr) return true;
    if (this.sim.people.size > 0) return false;
    const [dx, dy] = this.at(DUCK_X, 0.2, 0);
    return Math.abs(x - dx) < 0.42 * this.ppm && Math.abs(y - dy) < 0.4 * this.ppm;
  }
  private setOver(over: boolean): void {
    if (over === this.over) return;
    this.over = over;
    this.emit('pointerOverContent', over);
  }
  private setHover(id: AgentId | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.canvas.style.cursor = id ? 'pointer' : '';
    this.emit('hover', id);
  }
  private bindInput(): void {
    const el = this.canvas;
    this.listen<PointerEvent>(el, 'pointermove', (e) => {
      // the button went up where nobody told us
      if (!(e.buttons & 1)) this.down = null;
      const g = this.down;
      if (g && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 4) g.drag = true;
      if (g?.drag) return;
      const h = this.hit(e);
      this.setHover(h?.id ?? null);
      this.setOver(h !== null || this.onGround(e));
    });
    this.listen<PointerEvent>(el, 'pointerleave', () => {
      this.setHover(null);
      this.setOver(false);
    });
    this.listen<PointerEvent>(el, 'pointerdown', (e) => {
      if (e.button === 0) this.down = { x: e.clientX, y: e.clientY, drag: false };
    });
    this.listen<PointerEvent>(window, 'pointercancel', () => (this.down = null));
    this.listen<PointerEvent>(window, 'pointerup', (e) => {
      const g = this.down;
      if (!g || e.button !== 0) return;
      this.down = null;
      if (g.drag) return;
      const h = this.hit(e);
      if (h?.bubble && h.delivered) this.emit('openDelivery', h.id);
      else this.emit('select', h?.id ?? null);
    });
    this.listen<MouseEvent>(el, 'dblclick', (e) => {
      const h = this.hit(e);
      if (h) this.emit('activate', h.id);
    });
    this.listen<MouseEvent>(el, 'contextmenu', (e) => {
      e.preventDefault();
      this.emit('contextMenu', this.hit(e)?.id ?? null, e.clientX, e.clientY);
    });
  }

  on<E extends keyof EngineEvents>(event: E, cb: EngineEvents[E]): () => void {
    let s = this.handlers.get(event);
    if (!s) this.handlers.set(event, (s = new Set()));
    s.add(cb as Handler);
    return () => s.delete(cb as Handler);
  }
  private emit<E extends keyof EngineEvents>(event: E, ...args: Parameters<EngineEvents[E]>): void {
    for (const cb of [...(this.handlers.get(event) ?? [])]) (cb as unknown as (...a: Parameters<EngineEvents[E]>) => void)(...args);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.timer) clearTimeout(this.timer);
    for (const off of this.offs) off();
    this.canvas.style.cursor = '';
    this.handlers.clear();
    this.sound.destroy();
    this.gpu.destroy();
    for (const c of [this.groundPic, this.rimPic, this.peoplePic]) c.width = c.height = 0;
  }
}

/** metres from the front end */
const DUCK_X = 1.5;

