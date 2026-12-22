/**
 * The park: the same people, states and words as the pixel office (../api.ts), as a small painted
 * island. Owns the picture (render/gpu.ts), the simulation (sim/sim.ts), camera, input and frames.
 *
 * The WebGL picture is copied into the page canvas' 2D context and names / bubbles are drawn over
 * it, so the office can take over the same canvas when WebGL is not there.
 */
import { needsMe } from '../../../../shared/attention';
import type { StaffDirectory, StaffInfo } from '../../../../shared/staff';
import { statusLabel } from '../../../../shared/tools';
import type { AgentId, AgentSnapshot, AgentStatus, Locale, OfficeStats } from '../../../../shared/types';
import type { EngineEvents, EngineOptions, MeView, OfficeBeat, OfficeEngine } from '../api';
import { appearanceFor, appearanceKey, type Appearance } from '../core/appearance';
import { localHour } from '../core/daynight';
import { ME_ID, ME_SEED, meLook, meSnapshot, residentId, residentPresence, residentSnapshot, staffIdOfResident } from '../sim/presence';
import { SoundFx } from '../sound';
import { clipUnits, engineStrings, levelLine } from '../text';
import { personMesh, HEAD_TOP, P, setBones } from './art/person';
import { duckMesh, sceneryMesh } from './art/scenery';
import { MAX_BONES } from './render/bones';
import { Gpu, type Drawable, type GpuMesh, type ViewState } from './render/gpu';
import { drawBubble, drawMark, drawName, measureBubble, type LabelBox } from './render/labels';
import { clamp, fromPicture, toPicture, trs } from './render/math';
import type { MeshData } from './render/mesher';
import { ParkSim, type Actor, type Resident } from './sim/sim';
import { edge, PARK_MAP, POND, WIDGET_MAP } from './world/map';

type Handler = (...args: never[]) => void;
/** getScale() unit: CSS px per this many metres⁻¹ (a "world pixel" of the office is about 1/20 m) */
const UNIT = 20;
const PAPER = '#fbf8f1';
const DRAG = 4;
const AMBIENT_FPS = 12;
/** the painted picture never has more pixels than this; larger windows scale it up (names stay sharp) */
const MAX_PIXELS = 4.2e6;
/** hidden for longer than this: everyone is where they belong when the window shows again */
const AWAY_MS = 3000;

interface Hit extends LabelBox {
  id: AgentId;
  bubble: boolean;
  delivered: boolean;
  depth: number;
}

export class ParkEngine implements OfficeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gpu: Gpu;
  private readonly widget: boolean;
  readonly sim: ParkSim;
  private readonly world: MeshData;
  private readonly duck: MeshData;
  private duckGpu!: GpuMesh;
  /** models by look; the ones nobody wears any more are dropped (helpers come and go all day) */
  private readonly meshes = new Map<string, { data: MeshData; gpu: GpuMesh }>();
  private readonly bones = new Map<AgentId, Float32Array>();
  /** where each bubble went last time (column, row of the search): it moves only for a clear gain */
  private readonly bubbleAt = new Map<AgentId, string>();
  private readonly handlers = new Map<keyof EngineEvents, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  private readonly now: () => number;
  private locale: Locale;
  private reduced: boolean;
  private focusMode: boolean;
  private maxFps: number | undefined;
  private scaleOpt: number | 'auto';
  private readonly tagsAlways: boolean;

  private agents: AgentSnapshot[] = [];
  private readonly staff = new Map<string, StaffInfo>();
  private dir: StaffDirectory | null = null;
  private me: MeView | null = null;

  private w = 1;
  private h = 1;
  private readonly view: ViewState = { x: 0, y: 0, scale: 40, dpr: 1 };
  private target: { x: number; y: number } | null = null;
  private followId: AgentId | null = null;
  private selected: AgentId | null = null;
  private hovered: AgentId | null = null;
  private over = false;
  private readonly hits: Hit[] = [];
  private down: { x: number; y: number; cx: number; cy: number; drag: boolean } | null = null;

  private paused = false;
  private destroyed = false;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private presenceHour = -1;
  private readonly sound: SoundFx;
  private heard: Map<AgentId, AgentStatus> | null = null;
  private ready = false;
  private paintedAt = 0;
  private paintedMinute = 0;
  private hiddenAt = 0;
  private asked = true;

  constructor(opts: EngineOptions) {
    this.canvas = opts.canvas;
    this.gpu = new Gpu(); // throws without WebGL 2, before the page canvas is touched
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      this.gpu.destroy();
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = ctx;
    this.widget = opts.scene === 'widget';
    this.locale = opts.locale;
    this.sound = new SoundFx(opts.sound ?? false);
    this.reduced = opts.reducedMotion ?? false;
    this.focusMode = opts.focusMode ?? false;
    this.maxFps = opts.maxFps;
    this.scaleOpt = opts.scale ?? 'auto';
    this.tagsAlways = opts.tagsAlways === true;
    this.now = opts.now ?? (() => Date.now());
    const map = this.widget ? WIDGET_MAP : PARK_MAP;
    this.sim = new ParkSim(map, opts.seed ?? 1);
    this.world = sceneryMesh(map);
    this.duck = duckMesh();
    this.upload();
    this.gpu.onRestored = () => {
      this.upload();
      for (const m of this.meshes.values()) m.gpu = this.gpu.mesh(m.data);
      this.wake();
    };
    this.gpu.onFailed = () => opts.onFailed?.();
    if (opts.pointerInput !== false) this.bindInput();
    this.listen(document, 'visibilitychange', () => this.wake());
    this.resize();
  }

  private upload(): void {
    const { A, B, e } = this.sim.map;
    this.gpu.setStill(this.world, this.widget ? 5 : 14.5, [A, B, 2 / e]);
    this.duckGpu = this.gpu.mesh(this.duck);
  }

  // ------------------------------------------------------------------ data

  setAgents(agents: AgentSnapshot[]): void {
    this.agents = agents;
    this.ready = true;
    this.hear();
    this.sync();
  }
  /** the office's sounds, for the same moments; what was already so when the park opened is silent */
  private hear(): void {
    const was = this.heard;
    this.heard = new Map(this.agents.map((a) => [a.id, a.status]));
    if (!was) return;
    for (const a of this.agents) {
      const s = was.get(a.id);
      if (s === undefined || s === a.status) continue;
      if (a.status === 'waiting') this.sound.ping(performance.now());
      else if (a.status === 'done') this.sound.chime(performance.now());
    }
  }
  setStats(_: OfficeStats): void {}
  setStaff(dir: StaffDirectory): void {
    this.dir = dir;
    this.staff.clear();
    for (const s of dir.staff) this.staff.set(s.id, s);
    this.sync();
  }
  setMe(me: MeView | null): void {
    this.me = me;
    this.sync();
  }
  /** the park shows states; who waits walks over to me because of the state, not of the moment */
  beat(_: OfficeBeat): boolean {
    return false;
  }

  private sync(): void {
    if (this.destroyed) return;
    const now = this.now();
    const hour = localHour(now);
    this.presenceHour = Math.floor(hour);
    const residents: Resident[] = [];
    if (this.dir && !this.widget) {
      const bound = new Set(this.agents.filter((a) => a.status !== 'offline' && a.staffId).map((a) => a.staffId));
      for (const s of this.dir.staff) {
        if (bound.has(s.id) || residentPresence(s, true, hour) !== 'unbound') continue;
        const snap = residentSnapshot({ staffId: s.id, name: s.name, seed: s.seed, departmentId: s.departmentId, project: { key: '', cwd: '', name: '' }, presence: 'unbound' });
        residents.push({ id: residentId(s.id), snap });
      }
    }
    const me = this.me?.present && !this.widget ? { id: ME_ID, snap: meSnapshot({ name: this.me.name, seed: this.me.seed ?? ME_SEED, present: true }) } : null;
    this.sim.set(this.agents, residents, me, now, this.ready);
    if (this.reduced) this.sim.settle();
    for (const id of [...this.bones.keys()]) if (!this.sim.actors.has(id)) {
      this.bones.delete(id);
      this.bubbleAt.delete(id);
    }
    if (this.followId && !this.sim.actors.has(this.followId)) this.followId = null;
    if (this.meshes.size > this.sim.actors.size + 24) this.dropMeshes();
    this.wake();
  }

  private dropMeshes(): void {
    const used = new Set([...this.sim.actors.values()].map((a) => this.meshOf(a)));
    for (const [k, m] of this.meshes) {
      if (used.has(m.gpu)) continue;
      this.gpu.free(m.gpu);
      this.meshes.delete(k);
    }
  }
  private lookOf(a: Actor): Appearance {
    if (a.kind === 'me') return appearanceFor(this.me?.seed ?? ME_SEED, 'main', meLook(this.me?.appearance, this.me?.dnd === true));
    const st = this.staff.get(a.snap.staffId ?? staffIdOfResident(a.id) ?? '');
    return appearanceFor(a.snap.avatarSeed, a.snap.kind, st?.appearance);
  }
  private meshOf(a: Actor): GpuMesh {
    const look = this.lookOf(a);
    const key = `${appearanceKey(look)}|${look.seed}`;
    let m = this.meshes.get(key);
    if (!m) {
      const data = personMesh(look);
      m = { data, gpu: this.gpu.mesh(data) };
      this.meshes.set(key, m);
    }
    return m.gpu;
  }

  // ------------------------------------------------------------------ view

  resize(): void {
    if (this.destroyed) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.w = w;
    this.h = h;
    this.view.dpr = dpr;
    this.applyScale();
    this.paint();
    this.wake();
  }

  private fit(): number {
    const [l, b, r, t] = this.sim.map.bounds;
    return Math.min(this.w / (r - l), this.h / (t - b));
  }
  private applyScale(): void {
    const auto = this.scaleOpt === 'auto' || this.widget;
    if (auto) {
      this.view.scale = this.fit();
    } else this.view.scale = clamp((this.scaleOpt as number) * UNIT * this.view.dpr, this.fit() * 0.8, 260 * this.view.dpr);
    this.clampView();
  }
  /** the nearest place the camera may look at: the park never leaves the window, and is centred when all of it fits */
  private inside(x: number, y: number): { x: number; y: number } {
    const [l, b, r, t] = this.sim.map.bounds;
    const at = (v: number, lo: number, hi: number, px: number): number => {
      const half = px / this.view.scale / 2;
      return hi - lo <= half * 2 + 1e-6 ? (lo + hi) / 2 : clamp(v, lo + half, hi - half);
    };
    return { x: at(x, l, r, this.w), y: at(y, b, t, this.h) };
  }
  private clampView(): void {
    Object.assign(this.view, this.inside(this.view.x, this.view.y));
    if (this.target) this.target = this.inside(this.target.x, this.target.y);
  }
  getScale(): number {
    return this.view.scale / this.view.dpr / UNIT;
  }
  resetView(): void {
    this.followId = null;
    this.scaleOpt = 'auto';
    this.applyScale();
    this.wake();
  }
  setOptions(o: Partial<Pick<EngineOptions, 'reducedMotion' | 'sound' | 'maxFps' | 'scale' | 'focusMode'>>): void {
    if (o.reducedMotion !== undefined) this.reduced = o.reducedMotion;
    if (o.sound !== undefined) this.sound.enabled = o.sound;
    if (o.focusMode !== undefined) this.focusMode = o.focusMode;
    if (o.maxFps !== undefined) this.maxFps = o.maxFps;
    if (o.scale !== undefined) {
      this.scaleOpt = o.scale;
      this.applyScale();
    }
    if (this.reduced) this.sim.settle();
    this.wake();
  }
  setLocale(locale: Locale): void {
    this.locale = locale;
    this.wake();
  }
  select(id: AgentId | null): void {
    this.selected = id;
    this.wake();
  }
  focus(id: AgentId): void {
    const a = this.sim.actors.get(id);
    if (!a || this.widget) return;
    const [x, y] = toPicture(a.x, 0.8, a.z);
    this.target = this.inside(x, y);
    if (this.reduced) Object.assign(this.view, this.target);
    this.wake();
  }
  follow(id: AgentId | null): void {
    this.followId = id;
    if (id) this.focus(id);
  }
  private toScreen(x: number, y: number, z: number): [number, number] {
    const [px, py] = toPicture(x, y, z);
    return [this.w / 2 + (px - this.view.x) * this.view.scale, this.h / 2 - (py - this.view.y) * this.view.scale];
  }
  /** device-px box of a person */
  private boxOf(a: Actor): LabelBox {
    const [x, y1] = this.toScreen(a.x, 0, a.z);
    const y0 = this.toScreen(a.x, (a.pose[P.hipY]! + HEAD_TOP) * a.scale, a.z)[1];
    const w = 0.68 * this.view.scale;
    return { x: x - w / 2, y: y0, w, h: y1 - y0 + 0.12 * this.view.scale };
  }
  agentScreenRect(id: AgentId): { x: number; y: number; width: number; height: number } | null {
    const a = this.sim.actors.get(id);
    if (!a) return null;
    const b = this.boxOf(a);
    const d = this.view.dpr;
    return { x: b.x / d, y: b.y / d, width: b.w / d, height: b.h / d };
  }

  // ------------------------------------------------------------------ frames

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.wake();
  }
  /** something shown changed: paint soon, but never more often than about 60 times a second */
  private wake(): void {
    this.asked = true;
    this.schedule(Math.max(0, 15 - (performance.now() - this.paintedAt)));
  }
  private schedule(ms: number): void {
    if (this.destroyed || this.paused || document.hidden) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.last = 0;
      this.hiddenAt ||= performance.now();
      return;
    }
    if (this.raf) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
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
    const dt = this.last ? Math.min(0.1, (ts - this.last) / 1000) : 1 / 30;
    this.last = ts;
    if (this.hiddenAt && performance.now() - this.hiddenAt > AWAY_MS) this.sim.settle();
    this.hiddenAt = 0;
    try {
      this.advance(dt);
      // at rest nothing is drawn: this is only the look at the clock, once a second
      const now = this.now();
      const minute = Math.floor(now / 60_000);
      if (this.asked || this.pace(now) || minute !== this.paintedMinute) this.paint();
      this.paintedMinute = minute;
    } catch (err) {
      console.error('[park] frame failed', err);
      this.schedule(1000);
      return;
    }
    this.schedule(1000 / (this.pace(this.now()) || 1));
  }
  /** frames per second this moment is worth; 0: nothing moves */
  private pace(now: number): number {
    if (this.gpu.lost) return 0;
    const cap = this.maxFps ?? (this.widget ? 15 : 30);
    if (this.sim.moving || this.target) return cap;
    if (this.reduced) return 0;
    const life = this.sim.life(now);
    if (life === 'none') return 0;
    const slow = life === 'slow' || (this.focusMode && ![...this.sim.actors.values()].some((a) => needsMe(a.level)));
    if (slow) return life === 'slow' ? (this.widget ? 2 : 4) : 0;
    return Math.min(cap, this.widget ? 8 : AMBIENT_FPS);
  }
  private quiet(): boolean {
    return this.reduced || this.focusMode;
  }
  private advance(dt: number): void {
    const now = this.now();
    if (Math.floor(localHour(now)) !== this.presenceHour) this.sync();
    this.sim.step(dt, now, this.quiet());
    if (this.reduced) this.sim.settle();
    if (this.followId) {
      const a = this.sim.actors.get(this.followId);
      if (a) {
        const [x, y] = toPicture(a.x, 0.8, a.z);
        const to = this.inside(x, y);
        if (Math.hypot(to.x - this.view.x, to.y - this.view.y) > 0.01) this.target = to;
      }
    }
    if (this.target) {
      const f = Math.min(1, dt * 6);
      this.view.x += (this.target.x - this.view.x) * f;
      this.view.y += (this.target.y - this.view.y) * f;
      if (Math.hypot(this.target.x - this.view.x, this.target.y - this.view.y) < 0.01) this.target = null;
    }
  }
  step(ms: number): void {
    for (let left = ms / 1000; left > 1e-6; left -= 1 / 30) this.advance(Math.min(left, 1 / 30));
    this.paint();
  }

  private paint(): void {
    if (this.destroyed) return;
    this.paintedAt = performance.now();
    this.asked = false;
    const list: Drawable[] = [];
    for (const a of this.sim.actors.values()) {
      let b = this.bones.get(a.id);
      if (!b) this.bones.set(a.id, (b = new Float32Array(16 * MAX_BONES)));
      setBones(b, a.pose);
      list.push({ mesh: this.meshOf(a), model: trs(a.x, 0, a.z, a.yaw, 0, 0, a.scale), bones: b, shadow: true, ghost: a.level === 'unconfirmed' ? 1 : 0 });
    }
    if (!this.widget) {
      const t = this.quiet() ? 0 : this.sim.t;
      for (const [k, r, s] of [[0, 0.72, 1], [2.1, 0.95, 0.85]] as const) {
        const u = t * 0.11 + k;
        list.push({ mesh: this.duckGpu, model: trs(POND.x + Math.sin(u) * r, -0.03 + Math.sin(t * 1.6 + k) * 0.008, POND.z + Math.cos(u) * r, u + Math.PI / 2, 0, 0, s) });
      }
    }
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (this.w * this.h)));
    const [gw, gh] = [Math.max(1, Math.round(this.w * k)), Math.max(1, Math.round(this.h * k))];
    this.gpu.render(gw, gh, { ...this.view, scale: this.view.scale * k, dpr: this.view.dpr * k }, list);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, this.w, this.h);
    if (!this.widget) {
      c.fillStyle = PAPER;
      c.fillRect(0, 0, this.w, this.h);
    }
    if (!this.gpu.lost) c.drawImage(this.gpu.canvas, 0, 0, this.w, this.h);
    this.labels();
  }

  private labels(): void {
    const c = this.ctx;
    // the largest widget is read from further away
    const d = this.view.dpr * (this.widget && typeof this.scaleOpt === 'number' && this.scaleOpt >= 3 ? 1.2 : 1);
    const now = this.now();
    this.hits.length = 0;
    const boxes: LabelBox[] = [];
    const meets = (a: LabelBox, b: LabelBox, p: number): boolean => a.x < b.x + b.w + p && b.x < a.x + a.w + p && a.y < b.y + b.h + p && b.y < a.y + a.h + p;
    const all = [...this.sim.actors.values()].sort((p, q) => p.x + p.z - q.x - q.z);
    const person = new Map(all.map((a) => [a, this.boxOf(a)]));
    for (const a of all) if (a.kind !== 'me' && !a.leaving) this.hits.push({ id: a.id, ...person.get(a)!, bubble: false, delivered: false, depth: a.x + a.z });
    // a helper's own request is shown by the lead (one bubble per request)
    const speak = this.sim.roster
      .filter((e) => needsMe(e.level) || e.level === 'delivered' || e.level === 'unconfirmed' || e.agent.id === this.hovered || e.agent.id === this.selected)
      .map((e) => this.sim.actors.get(e.agent.id))
      .filter((a): a is Actor => a !== undefined)
      .sort((a, b) => Number(b.id === this.hovered) - Number(a.id === this.hovered));
    const speaking = new Set<Actor>();
    // drawn last in the widget: they step out of the way of every bubble
    const short: [Actor, LabelBox][] = [];
    const draw: { y: number; f: () => void }[] = [];
    let room = this.widget ? 2 : 14;
    // the short form: who needs the user is never only a gesture
    const sign = (a: Actor, p: LabelBox): void => {
      if (!needsMe(a.level)) return;
      let b: LabelBox;
      if (this.widget) {
        // a round mark on the head's corner, never on the face and under everybody's bubbles
        const w = clamp(0.24 * this.view.scale, 13 * d, 20 * d);
        b = { x: Math.min(p.x + p.w - w * 0.55, this.w - w - 2 * d), y: Math.max(2 * d, p.y - w * 0.3), w, h: w };
        for (const q of boxes) if (meets(b, q, 1 * d)) b.y = Math.max(b.y, q.y + q.h + 2 * d);
        drawMark(c, b, a.level, d);
      } else {
        const name = a.snap.displayName;
        const s = measureBubble(c, name, '', a.level, d, true);
        b = { x: p.x + p.w / 2 - s.w / 2, y: Math.max(2 * d, p.y - s.h * 1.1), ...s };
        drawBubble(c, b, 0, 0, name, '', a.level, d, true);
      }
      this.hits.push({ id: a.id, ...b, bubble: true, delivered: false, depth: 1e3 });
      speaking.add(a);
    };
    // my own name keeps its place: bubbles of the people around me go above it
    const mine = this.sim.actors.get(ME_ID);
    if (mine) {
      const p = person.get(mine)!;
      boxes.push(drawName(c, mine.snap.displayName, p.x + p.w / 2, p.y - 8 * d, d, { bold: true }));
    }
    for (const a of speak) {
      const p = person.get(a)!;
      if (room <= 0) {
        if (this.widget) short.push([a, p]);
        else sign(a, p);
        continue;
      }
      const hot = needsMe(a.level) || a.id === this.hovered || a.id === this.selected;
      const line = a.level === 'delivered' && !hot ? engineStrings(this.locale).toReview : a.level === 'unconfirmed' && !hot ? '' : a.level === 'calm' ? a.snap.status === 'resting' ? statusLabel('resting', this.locale) : engineStrings(this.locale).idle : levelLine(a.level, a.who, now, this.locale).replace(/ · /g, ' ');
      let name = this.widget ? clipUnits(a.snap.displayName, 14) : a.snap.displayName;
      // the widget says only what it is ("等你授权"); what exactly is on the hover card
      const say = this.widget && needsMe(a.level) ? line.split(/[：:]/)[0]! : line;
      let text = clipUnits(say, this.widget ? 24 : 34);
      let m = measureBubble(c, name, text, a.level, d, this.widget);
      // too wide for the smallest widget: the name gives way first, the state last
      for (let n = 12; this.widget && n >= 6 && m.w > this.w - 10 * d; n -= 2) m = measureBubble(c, (name = clipUnits(a.snap.displayName, n)), text, a.level, d, true);
      for (let n = 22; this.widget && n >= 6 && m.w > this.w - 10 * d; n -= 2) m = measureBubble(c, name, (text = clipUnits(say, n)), a.level, d, true);
      const b: LabelBox = { x: clamp(p.x + p.w / 2 - m.w / 2, 4 * d, Math.max(4 * d, this.w - m.w - 6 * d)), y: p.y - m.h - 9 * d, ...m };
      if (a.level === 'waiting' || a.level === 'maybeWaiting') b.y -= 0.1 * this.view.scale;
      const free = this.widget ? null : this.freePlace(a, b, person, boxes, d);
      if (free) Object.assign(b, free);
      else for (let i = 0; i < 12; i++) {
        const o = boxes.find((q) => meets(b, q, 3 * d));
        if (!o) break;
        b.y = o.y - b.h - 5 * d;
      }
      b.y = Math.max(4 * d, b.y);
      // no room left above (the widget): better one bubble less than one over another
      if (boxes.some((q) => meets(b, q, 0))) {
        if (this.widget) {
          short.push([a, p]);
          continue;
        }
        b.y = p.y + p.h + 4 * d;
      }
      boxes.push(b);
      room--;
      speaking.add(a);
      const [say1, say2] = [name, text];
      draw.push({ y: b.y, f: () => drawBubble(c, b, p.x + p.w / 2, p.y - 1 * d, say1, say2, a.level, d, this.widget) });
      this.hits.push({ id: a.id, ...b, bubble: true, delivered: a.level === 'delivered', depth: 1e3 });
    }
    // from the top down, so that no tail runs over somebody's words
    for (const q of draw.sort((q, r) => q.y - r.y)) q.f();
    for (const [a, p] of short) sign(a, p);
    // the widget has no names, and the folded people are a chip of its page (ui/widget/forms.tsx)
    if (this.widget) return;
    for (const a of all) {
      if (speaking.has(a) || a.kind === 'me') continue;
      const near = a.id === this.hovered || a.id === this.selected;
      if (a.kind === 'resident' && !near && !this.tagsAlways) continue;
      if (a.helper && !near) continue;
      const p = person.get(a)!;
      const x = p.x + p.w / 2;
      const y = p.y - 8 * d;
      const w = a.snap.displayName.length * 12 * d;
      const box = { x: x - w / 2, y: y - 6 * d, w, h: 12 * d };
      if (!near && boxes.some((q) => meets(box, q, 0))) continue;
      boxes.push(drawName(c, a.snap.displayName, x, y, d, { muted: a.kind === 'resident' }));
    }
  }

  /** the nearest free place for a bubble that hides nobody's face; null when all are taken */
  private freePlace(a: Actor, b: LabelBox, person: Map<Actor, LabelBox>, boxes: LabelBox[], d: number): { x: number; y: number } | null {
    const heads = [...person].filter(([q]) => q !== a && !q.leaving).map(([q, p]) => ({ x: p.x, y: p.y, w: p.w, h: p.h * 0.5, weight: q.kind === 'resident' ? 2.5 : 4 }));
    const last = this.bubbleAt.get(a.id);
    let best: { x: number; y: number; key: string; cost: number } | null = null;
    for (let row = 0; row <= 16; row++) {
      const y = b.y - row * 0.25 * (b.h + 5 * d);
      if (y < 4 * d) break;
      for (const col of [0, -0.15, 0.15, -0.3, 0.3, -0.45, 0.45]) {
        const x = clamp(b.x + col * b.w, 4 * d, Math.max(4 * d, this.w - b.w - 6 * d));
        if (boxes.some((q) => x < q.x + q.w + 3 * d && q.x < x + b.w + 3 * d && y < q.y + q.h + 3 * d && q.y < y + b.h + 3 * d)) continue;
        const key = `${col},${row}`;
        let cost = row * 0.22 + Math.abs(col) * 1.6 - (key === last ? 0.7 : 0);
        const tail = clamp(b.x + b.w / 2, x + 12 * d, x + b.w - 12 * d);
        for (const q of heads) {
          // right above somebody else's head it would read as their words
          const gap = q.y - (y + b.h);
          if (tail > q.x - 6 * d && tail < q.x + q.w + 6 * d && gap > -4 * d && gap < 34 * d && row > 0) cost += 5;
          const ox = Math.min(x + b.w, q.x + q.w) - Math.max(x, q.x);
          const oy = Math.min(y + b.h, q.y + q.h) - Math.max(y, q.y);
          if (ox > 0 && oy > 0) cost += (q.weight * ox * oy) / (q.w * Math.min(q.h, b.h));
        }
        if (!best || cost < best.cost) best = { x, y, key, cost };
      }
    }
    if (best) this.bubbleAt.set(a.id, best.key);
    return best && { x: best.x, y: best.y };
  }

  // ------------------------------------------------------------------ input

  private listen<T extends Event>(el: EventTarget, type: string, fn: (e: T) => void, o?: AddEventListenerOptions): void {
    el.addEventListener(type, fn as EventListener, o);
    this.offs.push(() => el.removeEventListener(type, fn as EventListener, o));
  }
  private hit(e: MouseEvent): Hit | null {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * this.view.dpr;
    const y = (e.clientY - r.top) * this.view.dpr;
    let best: Hit | null = null;
    for (const h of this.hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h && (!best || h.depth >= best.depth)) best = h;
    return best;
  }
  private onIsland(e: MouseEvent): boolean {
    const r = this.canvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) * this.view.dpr - this.w / 2) / this.view.scale + this.view.x;
    const py = (this.h / 2 - (e.clientY - r.top) * this.view.dpr) / this.view.scale + this.view.y;
    const [x, z] = fromPicture(px, py);
    return edge(this.sim.map, x, z) <= 1.02;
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
    this.emit('hover', id && this.agentId(id));
    this.wake();
  }
  private agentId(id: AgentId): AgentId | null {
    return id === ME_ID || staffIdOfResident(id) !== null ? null : id;
  }
  private bindInput(): void {
    const el = this.canvas;
    this.listen<PointerEvent>(el, 'pointermove', (e) => {
      const g = this.down;
      if (g) {
        const dx = e.clientX - g.x;
        const dy = e.clientY - g.y;
        if (!g.drag && Math.hypot(dx, dy) > DRAG) {
          g.drag = true;
          this.followId = null;
          this.target = null;
          if (!this.widget) el.setPointerCapture?.(e.pointerId);
        }
        if (g.drag && !this.widget) {
          const k = this.view.dpr / this.view.scale;
          this.view.x = g.cx - dx * k;
          this.view.y = g.cy + dy * k;
          this.clampView();
          this.wake();
        }
        if (g.drag) return;
      }
      const h = this.hit(e);
      this.setHover(h?.id ?? null);
      if (this.widget) this.setOver(h !== null || this.onIsland(e));
    });
    this.listen<PointerEvent>(el, 'pointerleave', () => {
      this.setHover(null);
      if (this.widget) this.setOver(false);
    });
    this.listen<PointerEvent>(el, 'pointerdown', (e) => {
      if (e.button === 0) this.down = { x: e.clientX, y: e.clientY, cx: this.view.x, cy: this.view.y, drag: false };
    });
    this.listen<PointerEvent>(window, 'pointercancel', () => (this.down = null));
    this.listen<PointerEvent>(window, 'pointerup', (e) => {
      const g = this.down;
      if (!g || e.button !== 0) return;
      this.down = null;
      if (g.drag) return;
      const h = this.hit(e);
      const staff = h ? staffIdOfResident(h.id) : null;
      if (staff !== null) this.emit('openStaff', staff);
      else if (h?.bubble && h.delivered) this.emit('openDelivery', h.id);
      else {
        this.selected = h ? this.agentId(h.id) : null;
        this.emit('select', this.selected);
      }
      this.wake();
    });
    this.listen<MouseEvent>(el, 'dblclick', (e) => {
      const h = this.hit(e);
      const id = h && this.agentId(h.id);
      if (id) this.emit('activate', id);
    });
    this.listen<MouseEvent>(el, 'contextmenu', (e) => {
      e.preventDefault();
      const h = this.hit(e);
      this.emit('contextMenu', h && this.agentId(h.id), e.clientX, e.clientY);
    });
    this.listen<WheelEvent>(
      el,
      'wheel',
      (e) => {
        if (this.widget) return;
        e.preventDefault();
        const r = el.getBoundingClientRect();
        const ox = (e.clientX - r.left) * this.view.dpr - this.w / 2;
        const oy = this.h / 2 - (e.clientY - r.top) * this.view.dpr;
        const before = this.view.scale;
        const { x, y } = this.view;
        this.scaleOpt = this.getScale() * Math.exp(-clamp(e.deltaY, -240, 240) * 0.001);
        this.applyScale();
        const k = 1 / before - 1 / this.view.scale;
        this.view.x = x + ox * k;
        this.view.y = y + oy * k;
        this.target = null;
        this.clampView();
        this.wake();
      },
      { passive: false }
    );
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
  }
}
