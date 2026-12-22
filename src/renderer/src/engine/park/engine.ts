/**
 * The park: the same people, states and words as the pixel office (../api.ts), as a small painted
 * island. Owns the picture (render/gpu.ts), the simulation (sim/sim.ts), the camera (view/orbit.ts),
 * input and frames.
 *
 * The pointer: drag = turn the island, right drag or Shift + drag = move it aside, wheel = closer,
 * double click = close to a person / back to the front.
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
import { PROP_TINTS, propMesh } from './art/props';
import { crownMeshes, sceneryMesh } from './art/scenery';
import { parkAvatar, onPeople } from './portrait';
import { MAX_BONES } from './render/bones';
import { Gpu, type Drawable, type GpuMesh, type Shown } from './render/gpu';
import { drawBubble, drawMark, drawName, measureBubble, type LabelBox } from './render/labels';
import { clamp, trs } from './render/math';
import type { MeshData } from './render/mesher';
import { ParkSim, type Actor, type Resident } from './sim/sim';
import type { Prop, PropKind, Touch } from './sim/stage';
import { drawHead, headBox } from './view/heads';
import { Orbit, outlineOf, UNIT, type ViewPose } from './view/orbit';
import { covers, Veils } from './view/veil';
import { edge, LIDS, PARK_MAP, POND, TREE, WIDGET_MAP } from './world/map';

type Handler = (...args: never[]) => void;
const PAPER = '#fbf8f1';
const DRAG = 4;
const AMBIENT_FPS = 12;
/** the painted picture never has more pixels than this; larger windows scale it up (names stay sharp) */
const MAX_PIXELS = 4.2e6;
/** … and while the camera moves, never more than this; less on a machine that cannot keep up */
const MOVING_PIXELS = 2.4e6;
/** ms after its last movement until the camera counts as resting (and the kept picture is made) */
const REST_MS = 120;
/** turning: radians per CSS px of the drag */
const TURN = 0.0058;
const TILT = 0.0042;
/** one press of an arrow key */
const KEY_TURN = Math.PI / 6;
/** a flight of the camera, ms */
const FLY_MS = 700;
/** the middle of a face above the hip, and the height the camera looks at when it comes close */
const FACE = 0.675;
const LOOK_AT = 0.8;
/** the top of the drawn head above the point HEAD_TOP foreshortens to: a head is round from every angle */
const ROUND_TOP = (HEAD_TOP - FACE) * 0.829;
/** what throws a shadow on the ground */
const CASTS: ReadonlySet<PropKind> = new Set<PropKind>(['plane', 'bird', 'flag', 'stick', 'duckWalk', 'leaf']);
/** the trunk of the big tree: the one still thing that hides a whole head */
const TRUNK = { r: 0.34, top: 2.7 };
/** hidden for longer than this: everyone is where they belong when the window shows again */
const AWAY_MS = 3000;

interface Hit extends LabelBox {
  id: AgentId;
  bubble: boolean;
  delivered: boolean;
  depth: number;
  /** a head at the edge of the picture: the person is elsewhere */
  away?: boolean;
}
/** what is under the pointer */
export type Picked =
  | { kind: 'person'; id: AgentId; bubble: boolean; delivered: boolean }
  | { kind: 'touch'; touch: Touch }
  | { kind: 'ground'; x: number; z: number };
interface Grab {
  id: number;
  x: number;
  y: number;
  /** turn the island, or move it aside */
  pan: boolean;
  button: number;
  drag: boolean;
  /** speed of the hand, radians per second, and when it last moved */
  vx: number;
  vy: number;
  at: number;
}

export class ParkEngine implements OfficeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gpu: Gpu;
  private readonly widget: boolean;
  readonly sim: ParkSim;
  private readonly world: MeshData;
  private readonly crowns: MeshData[];
  private readonly orbit: Orbit;
  private readonly veils: Veils;
  /** models of the small things, by kind and colour */
  private readonly propGpu = new Map<string, GpuMesh>();
  private readonly props: Prop[] = [];
  private readonly touchList: Touch[] = [];
  /** painted heads for the edge of the picture, by address */
  private readonly faces = new Map<string, HTMLImageElement>();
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
  /** the last picture: where the camera stood, when it last moved, whether it was made in passing */
  private seen = { x: NaN, y: 0, scale: 0, yaw: 0, pitch: 0 };
  private movedAt = -1e9;
  private passing = false;
  /** share of the pixels drawn while moving, and the time between such pictures (ms, smoothed) */
  private share = 1;
  private beatMs = 16;
  private readonly tagsAlways: boolean;

  private agents: AgentSnapshot[] = [];
  private readonly staff = new Map<string, StaffInfo>();
  private dir: StaffDirectory | null = null;
  private me: MeView | null = null;

  private w = 1;
  private h = 1;
  /** the camera as the renderer takes it (owned by `orbit`) */
  private readonly view: Orbit['view'];
  private followId: AgentId | null = null;
  private selected: AgentId | null = null;
  private hovered: AgentId | null = null;
  private over = false;
  private readonly hits: Hit[] = [];
  private down: Grab | null = null;
  /** a right click opens the menu, the end of a right drag does not */
  private menu: { x: number; y: number } | null = null;
  private noMenu = false;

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
    const crowns = crownMeshes(map);
    this.crowns = crowns.map((c) => c.mesh);
    this.veils = new Veils(this.crowns);
    this.orbit = new Orbit(map.bounds, outlineOf([this.world.verts, ...this.crowns.map((c) => c.verts)]), this.widget);
    this.view = this.orbit.view;
    this.upload();
    this.gpu.onRestored = () => {
      this.upload();
      for (const m of this.meshes.values()) m.gpu = this.gpu.mesh(m.data);
      this.wake();
    };
    this.gpu.onFailed = () => opts.onFailed?.();
    if (opts.pointerInput !== false) this.bindInput();
    if (!this.widget) this.offs.push(onPeople(() => this.hits.some((h) => h.away) && this.wake()));
    this.listen(document, 'visibilitychange', () => this.wake());
    this.resize();
    if (typeof this.scaleOpt === 'number') this.orbit.pose = { ...this.orbit.pose, scale: this.scaleOpt };
  }

  private upload(): void {
    const { A, B, e } = this.sim.map;
    this.gpu.setStill(this.world, this.widget ? 5 : 14.5, [A, B, 2 / e], this.crowns);
    this.propGpu.clear();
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
    if (this.followId && !this.sim.actors.has(this.followId)) this.letGo();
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
    this.orbit.size(w, h, dpr);
    this.paint(true);
    this.wake();
  }

  getScale(): number {
    return this.orbit.scale;
  }
  /** ms of a camera movement of its own: none when the user wants less motion */
  private ms(ms = FLY_MS): number {
    return this.reduced || this.widget ? 0 : ms;
  }
  resetView(): void {
    this.followId = null;
    this.orbit.home(this.ms());
    this.wake();
  }
  setOptions(o: Partial<Pick<EngineOptions, 'reducedMotion' | 'sound' | 'maxFps' | 'scale' | 'focusMode'>>): void {
    if (o.reducedMotion !== undefined) this.reduced = o.reducedMotion;
    if (o.sound !== undefined) this.sound.enabled = o.sound;
    if (o.focusMode !== undefined) this.focusMode = o.focusMode;
    if (o.maxFps !== undefined) this.maxFps = o.maxFps;
    if (o.scale !== undefined) {
      this.scaleOpt = o.scale;
      this.orbit.fly({ scale: o.scale }, this.ms(220));
    }
    if (this.reduced) this.sim.settle();
    this.wake();
  }

  // the camera for others (the widget's handle, the photo)

  /** turn the island by hand: radians; `ms` > 0: smoothly */
  turnBy(yaw: number, pitch = 0, ms = 0): void {
    if (ms > 0 && !this.reduced) {
      const p = this.goal();
      this.orbit.fly({ yaw: p.yaw + yaw, pitch: p.pitch + pitch }, ms);
    } else this.orbit.turnBy(yaw, pitch);
    this.wake();
  }
  /** radians from the front, unlimited */
  getYaw(): number {
    return this.orbit.pose.yaw;
  }
  getPose(): ViewPose {
    return this.orbit.pose;
  }
  /** go to a pose (what is left out stays); ms = 0: at once */
  setPose(p: Partial<ViewPose>, ms = 0): void {
    this.orbit.fly(p, this.reduced ? 0 : ms);
    this.wake();
  }
  private goal(): { yaw: number; pitch: number } {
    return this.orbit.goal;
  }
  /** the park as it stands there now, without names and bubbles: a new canvas of w × h px */
  photo(w: number, h: number): HTMLCanvasElement | null {
    if (this.gpu.lost) return null;
    const k = Math.min(w / this.w, h / this.h);
    // the kept picture belongs to the window: this one is made in passing
    this.gpu.render(w, h, { ...this.view, scale: this.view.scale * k, dpr: this.view.dpr * k }, this.things(), { moving: true, veils: this.veils.thin });
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx || this.gpu.lost) return null;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(this.gpu.canvas, 0, 0);
    this.wake();
    return c;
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
    this.orbit.fly({ x: a.x, y: LOOK_AT, z: a.z }, this.ms(450));
    this.wake();
  }
  follow(id: AgentId | null): void {
    if (!id || this.widget) {
      this.letGo();
      return;
    }
    // coming close (a double click) is on its way there already
    const same = id === this.followId;
    this.followId = id;
    if (!same) this.focus(id);
    this.wake();
  }
  private letGo(): void {
    this.followId = null;
    this.orbit.follow(null);
  }
  /** close to somebody, and with them wherever they go */
  private approach(id: AgentId): void {
    const a = this.sim.actors.get(id);
    if (!a || this.widget) return;
    this.followId = id;
    const close = Math.max(this.orbit.fit() * 1.7, Math.min(this.h / 6.4, 190 * this.view.dpr)) / this.view.dpr / UNIT;
    this.orbit.fly({ x: a.x, y: LOOK_AT, z: a.z, scale: Math.max(close, this.orbit.scale) }, this.ms(800));
    this.wake();
  }
  /** turn and move so that somebody who is out of sight is in the picture */
  private goTo(id: AgentId): void {
    const a = this.sim.actors.get(id);
    if (!a) return;
    this.letGo();
    const { yaw } = this.orbit.pose;
    let best = yaw;
    for (let i = 0; i < 12; i++) {
      // from the nearest side without the trunk in between
      best = yaw + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 9;
      if (!this.behindTrunk(a, best)) break;
    }
    this.orbit.fly({ yaw: best, x: a.x, y: LOOK_AT, z: a.z }, this.ms());
    this.wake();
  }
  /** the whole face is behind the trunk of the big tree, seen from `yaw` */
  private behindTrunk(a: Actor, yaw = this.orbit.pose.yaw): boolean {
    if (this.widget) return false;
    const f = yaw + Math.PI / 4;
    const [s, c] = [Math.sin(f), Math.cos(f)];
    const [dx, dz] = [TREE.x - a.x, TREE.z - a.z];
    const far = dx * s + dz * c;
    const aside = Math.abs(dx * c - dz * s);
    return far > 0.3 && aside < TRUNK.r - 0.18 && (a.pose[P.hipY]! + FACE) * a.scale + far * Math.tan(this.orbit.pose.pitch) < TRUNK.top;
  }
  /** device-px box of a person */
  private boxOf(a: Actor): LabelBox {
    const [x, y1] = this.orbit.toScreen(a.x, 0, a.z);
    const y0 = this.orbit.toScreen(a.x, (a.pose[P.hipY]! + FACE) * a.scale, a.z)[1] - ROUND_TOP * a.scale * this.view.scale;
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
    if (this.passing && this.last && this.busy()) this.watch(ts - this.last);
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
  /** the user is moving the camera, or it flies */
  private busy(): boolean {
    return this.orbit.busy || (this.down?.drag ?? false);
  }
  /** too slow while turning: fewer pixels, until it rests */
  private watch(ms: number): void {
    this.beatMs += (Math.min(ms, 80) - this.beatMs) * 0.15;
    if (this.beatMs < 25 || this.share < 0.5) return;
    this.share *= 0.8;
    this.beatMs = 16;
  }
  /** frames per second this moment is worth; 0: nothing moves */
  private pace(now: number): number {
    if (this.gpu.lost) return 0;
    const cap = this.maxFps ?? (this.widget ? 15 : 30);
    if (this.orbit.busy) return this.maxFps ?? 60;
    // one more picture when the camera has come to rest
    if (this.sim.moving || this.passing || this.fading) return this.down?.drag ? (this.maxFps ?? 60) : cap;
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
  private fading = false;
  private readonly heads: number[] = [];
  private advance(dt: number): void {
    const now = this.now();
    if (Math.floor(localHour(now)) !== this.presenceHour) this.sync();
    this.sim.step(dt, now, this.quiet());
    if (this.reduced) this.sim.settle();
    const f = this.followId ? this.sim.actors.get(this.followId) : undefined;
    if (f) this.orbit.follow({ x: f.x, y: LOOK_AT, z: f.z });
    this.orbit.step(dt);
    this.heads.length = 0;
    for (const a of this.sim.actors.values()) this.heads.push(a.x, (a.pose[P.hipY]! + FACE) * a.scale, a.z);
    this.fading = this.veils.step(dt, this.view.cam, this.heads, this.reduced);
  }
  step(ms: number): void {
    for (let left = ms / 1000; left > 1e-6; left -= 1 / 30) this.advance(Math.min(left, 1 / 30));
    this.paint(true);
  }

  /** whether the camera moved since the last picture, or a moment ago; `rest`: take it as resting */
  private underWay(rest: boolean): boolean {
    const v = this.view;
    const s = this.seen;
    const now = performance.now();
    if (rest) this.movedAt = -1e9;
    else if (v.x !== s.x || v.y !== s.y || v.scale !== s.scale || v.cam.yaw !== s.yaw || v.cam.pitch !== s.pitch) this.movedAt = now;
    s.x = v.x;
    s.y = v.y;
    s.scale = v.scale;
    s.yaw = v.cam.yaw;
    s.pitch = v.cam.pitch;
    return now - this.movedAt < REST_MS;
  }
  /** everything that moves by itself, small things included */
  private small(): Prop[] {
    const out = this.props;
    out.length = 0;
    // BEHAVIOUR: `this.sim.props(out)` instead of the two ducks and the closed lids below
    if (this.widget) return out;
    const t = this.quiet() ? 0 : this.sim.t;
    const base = { pitch: 0, roll: 0, fade: 0, tint: 0 };
    for (const [k, r, s] of [[0, 0.72, 1], [2.1, 0.95, 0.85]] as const) {
      const u = t * 0.11 + k;
      out.push({ ...base, kind: 'duck', x: POND.x + Math.sin(u) * r, y: -0.03 + Math.sin(t * 1.6 + k) * 0.008, z: POND.z + Math.cos(u) * r, yaw: u + Math.PI / 2, scale: s });
    }
    for (const l of LIDS) out.push({ ...base, ...l, kind: 'lid', scale: 1 });
    return out;
  }
  private propOf(p: Prop): GpuMesh {
    const key = `${p.kind}|${Math.abs(Math.trunc(p.tint) || 0) % PROP_TINTS[p.kind].length}`;
    let m = this.propGpu.get(key);
    if (!m) this.propGpu.set(key, (m = this.gpu.mesh(propMesh(p.kind, p.tint))));
    return m;
  }
  private things(): Drawable[] {
    const list: Drawable[] = [];
    for (const a of this.sim.actors.values()) {
      let b = this.bones.get(a.id);
      if (!b) this.bones.set(a.id, (b = new Float32Array(16 * MAX_BONES)));
      setBones(b, a.pose);
      list.push({ mesh: this.meshOf(a), model: trs(a.x, 0, a.z, a.yaw, 0, 0, a.scale), bones: b, shadow: true, ghost: a.level === 'unconfirmed' ? 1 : 0 });
    }
    for (const p of this.small()) if (p.fade < 1) list.push({ mesh: this.propOf(p), model: trs(p.x, p.y, p.z, p.yaw, p.pitch, p.roll, p.scale), shadow: CASTS.has(p.kind), fade: p.fade });
    return list;
  }

  /** `rest`: a finished picture, wherever the camera is on its way to */
  private paint(rest = false): void {
    if (this.destroyed) return;
    this.paintedAt = performance.now();
    this.asked = false;
    const list = this.things();
    const moving = this.underWay(rest);
    if (moving && !this.passing) {
      // a new movement gets another chance to be sharp
      this.share = Math.min(1, this.share * 1.1);
      this.beatMs = 16;
    }
    this.passing = moving;
    const px = this.w * this.h;
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / px), moving ? Math.sqrt(Math.min(1, MOVING_PIXELS / px) * this.share) : 1);
    const [gw, gh] = [Math.max(1, Math.round(this.w * k)), Math.max(1, Math.round(this.h * k))];
    const how: Shown = { moving, veils: this.veils.thin };
    this.gpu.render(gw, gh, { ...this.view, scale: this.view.scale * k, dpr: this.view.dpr * k }, list, how);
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
    const all = [...this.sim.actors.values()].sort((p, q) => this.orbit.near(p.x, p.z) - this.orbit.near(q.x, q.z));
    const person = new Map(all.map((a) => [a, this.boxOf(a)]));
    for (const a of all) if (a.kind !== 'me' && !a.leaving) this.hits.push({ id: a.id, ...person.get(a)!, bubble: false, delivered: false, depth: this.orbit.near(a.x, a.z) });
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
    const away: Actor[] = [];
    for (const a of speak) {
      const p = person.get(a)!;
      if (!this.widget) {
        const out = p.x + p.w * 0.6 < 0 || p.x + p.w * 0.4 > this.w || p.y + p.h * 0.6 < 0 || p.y + p.h * 0.35 > this.h;
        if (a.level === 'waiting' && (out || this.behindTrunk(a))) away.push(a);
        // nothing is said by somebody who is not in the picture
        if (out) continue;
      }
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
    const heads: LabelBox[] = [];
    for (const a of away.slice(0, 6)) {
      const p = person.get(a)!;
      const [x, y] = [p.x + p.w / 2, p.y + 0.27 * this.view.scale];
      const b = headBox(x, y, this.w, this.h, d, heads);
      heads.push(b);
      drawHead(c, b, this.faceOf(a), x, y, d, a.id === this.hovered);
      this.hits.push({ id: a.id, ...b, bubble: false, delivered: false, depth: 1e4, away: true });
    }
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

  /** the painted head of somebody; null until it is there */
  private faceOf(a: Actor): HTMLImageElement | null {
    const url = parkAvatar(a.snap.avatarSeed, 32, { kind: a.snap.kind, appearance: this.staff.get(a.snap.staffId ?? '')?.appearance });
    if (!url) return null;
    let img = this.faces.get(url);
    if (!img) {
      if (this.faces.size > 24) this.faces.clear();
      img = new Image();
      img.onload = () => this.wake();
      img.src = url;
      this.faces.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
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
  /** device px of the picture under the pointer */
  private at(clientX: number, clientY: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [(clientX - r.left) * this.view.dpr, (clientY - r.top) * this.view.dpr];
  }
  private hit(e: { clientX: number; clientY: number }): Hit | null {
    const [x, y] = this.at(e.clientX, e.clientY);
    let best: Hit | null = null;
    for (const h of this.hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h && (!best || h.depth >= best.depth)) best = h;
    return best;
  }
  private onIsland(e: MouseEvent): boolean {
    const [x, z] = this.orbit.ground(...this.at(e.clientX, e.clientY));
    return edge(this.sim.map, x, z) <= 1.02;
  }
  /** what is under the pointer: a person or their bubble, a thing that can be touched, the ground; null beside the island */
  pick(clientX: number, clientY: number): Picked | null {
    const h = this.hit({ clientX, clientY });
    if (h) return { kind: 'person', id: h.id, bubble: h.bubble, delivered: h.delivered };
    const [sx, sy] = this.at(clientX, clientY);
    this.touchList.length = 0;
    // BEHAVIOUR: `this.sim.touches(this.touchList)`
    let best: Touch | null = null;
    for (const t of this.touchList) {
      const [x, y] = this.orbit.toScreen(t.x, t.y, t.z);
      if (Math.hypot(x - sx, y - sy) > t.r * this.view.scale) continue;
      if (!best || this.orbit.near(t.x, t.z, t.y) > this.orbit.near(best.x, best.z, best.y)) best = t;
    }
    if (best) return { kind: 'touch', touch: best };
    const [x, z] = this.orbit.ground(sx, sy);
    return edge(this.sim.map, x, z) <= 1 ? { kind: 'ground', x, z } : null;
  }
  private setOver(over: boolean): void {
    if (over === this.over) return;
    this.over = over;
    this.emit('pointerOverContent', over);
  }
  private setHover(id: AgentId | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.cursor();
    this.emit('hover', id && this.agentId(id));
    this.wake();
  }
  private cursor(): void {
    this.canvas.style.cursor = this.down?.drag && !this.widget ? 'grabbing' : this.hovered ? 'pointer' : '';
  }
  private agentId(id: AgentId): AgentId | null {
    return id === ME_ID || staffIdOfResident(id) !== null ? null : id;
  }
  private bindInput(): void {
    const el = this.canvas;
    if (!this.widget && el.tabIndex < 0) el.tabIndex = 0;
    this.listen<PointerEvent>(el, 'pointermove', (e) => {
      const g = this.down;
      if (g && g.id === e.pointerId) {
        const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
        if (!g.drag && Math.hypot(dx, dy) > DRAG) {
          // BEHAVIOUR: a left drag that began on a person lifts them (pick at g.x, g.y) instead of turning
          g.drag = true;
          g.at = e.timeStamp;
          if (!this.widget) {
            if (g.pan) this.letGo();
            this.orbit.stop();
            this.setHover(null);
            el.setPointerCapture?.(e.pointerId);
          }
          this.cursor();
          // the few px that made it a drag are not caught up on
          [g.x, g.y] = [e.clientX, e.clientY];
          return;
        }
        if (g.drag && !this.widget) {
          [g.x, g.y] = [e.clientX, e.clientY];
          if (g.pan) this.orbit.pan(dx * this.view.dpr, dy * this.view.dpr);
          else {
            const [ty, tp] = [-dx * TURN, dy * TILT];
            this.orbit.turnBy(ty, tp);
            const s = Math.max(1, e.timeStamp - g.at) / 1000;
            const k = Math.min(1, s * 18);
            g.vx += (ty / s - g.vx) * k;
            g.vy += (tp / s - g.vy) * k;
          }
          g.at = e.timeStamp;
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
      this.noMenu = false;
      if (this.down || (e.button !== 0 && (e.button !== 2 || this.widget))) return;
      // a touch stops an island that still turns
      if (!this.widget && !this.followId) this.orbit.stop();
      this.down = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, button: e.button, drag: false, vx: 0, vy: 0, at: e.timeStamp };
    });
    this.listen<PointerEvent>(window, 'pointercancel', () => {
      this.down = null;
      this.menu = null;
      this.cursor();
    });
    this.listen<PointerEvent>(window, 'pointerup', (e) => {
      const g = this.down;
      if (!g || e.button !== g.button) return;
      this.down = null;
      this.cursor();
      this.wake();
      if (g.button === 2) {
        this.noMenu = g.drag;
        if (this.menu && !g.drag) this.openMenu(this.menu.x, this.menu.y);
        this.menu = null;
        return;
      }
      if (g.drag) {
        // a hand that came to rest before it let go gives no push
        if (!this.widget && !g.pan && !this.reduced && e.timeStamp - g.at < 60) this.orbit.spin(g.vx, g.vy);
        return;
      }
      const h = this.hit(e);
      if (h?.away) {
        this.goTo(h.id);
        return;
      }
      // BEHAVIOUR: without a person here, `pick()` tells what was touched, or where on the ground
      const staff = h ? staffIdOfResident(h.id) : null;
      if (staff !== null) this.emit('openStaff', staff);
      else if (h?.bubble && h.delivered) this.emit('openDelivery', h.id);
      else {
        this.selected = h ? this.agentId(h.id) : null;
        this.emit('select', this.selected);
      }
    });
    this.listen<MouseEvent>(el, 'dblclick', (e) => {
      const h = this.hit(e);
      if (h?.away) return;
      const id = h && this.agentId(h.id);
      if (id) {
        this.approach(id);
        this.emit('activate', id);
      } else if (!h && !this.widget) this.resetView();
    });
    this.listen<MouseEvent>(el, 'contextmenu', (e) => {
      e.preventDefault();
      // where the menu comes with the press, it waits for the release: it may become a drag
      if (this.down?.button === 2) this.menu = { x: e.clientX, y: e.clientY };
      else if (!this.noMenu) this.openMenu(e.clientX, e.clientY);
      this.noMenu = false;
    });
    this.listen<WheelEvent>(
      el,
      'wheel',
      (e) => {
        if (this.widget) return;
        e.preventDefault();
        const [x, y] = this.at(e.clientX, e.clientY);
        const k = Math.exp(-clamp(e.deltaY, -240, 240) * 0.001);
        // somebody who is followed stays in the middle
        if (this.followId) this.orbit.zoomBy(k, 0, 0);
        else this.orbit.zoomBy(k, x - this.w / 2, this.h / 2 - y);
        this.scaleOpt = this.orbit.scale;
        this.wake();
      },
      { passive: false }
    );
    if (this.widget) return;
    this.listen<KeyboardEvent>(el, 'keydown', (e) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      this.turnBy(e.key === 'ArrowRight' ? -KEY_TURN : KEY_TURN, 0, 380);
    });
  }
  private openMenu(x: number, y: number): void {
    const h = this.hit({ clientX: x, clientY: y });
    this.emit('contextMenu', h && this.agentId(h.id), x, y);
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
