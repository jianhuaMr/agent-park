/**
 * The park: the same people, states and words as the pixel office (../api.ts), as a small painted
 * island. Owns the picture (render/gpu.ts), the simulation (sim/sim.ts), the camera (view/orbit.ts),
 * input and frames.
 *
 * The pointer: drag = pull the island around / on a person: lift them, right drag or Shift + drag =
 * move it aside, wheel = closer, click = choose a person / set off what is there (a tree, the pond, a
 * duck, a basket) / open the newest folder on my table / on the lawn: I walk there (view/click.ts),
 * double click = close to a person / on the lawn or beside the island back to the front. How that
 * feels: view/feel.ts. While all of them stand for the photo (`gather`) the camera goes on as ever, and
 * a click only finds who waits for the user.
 *
 * Frames: while something moves that the eye follows (the camera, a glide), every picture of the
 * display, with one paint in each; people who walk, about 60 a second; people who only work, 12;
 * and when nothing moves, none.
 *
 * The WebGL picture is copied into the page canvas' 2D context and names / bubbles are drawn over
 * it, so the office can take over the same canvas when WebGL is not there.
 */
import { heardAs, needsMe } from '../../../../shared/attention';
import type { MemoryNote, ParkMemory } from '../../../../shared/parkMemory';
import type { StaffDirectory, StaffInfo } from '../../../../shared/staff';
import type { AgentId, AgentSnapshot, Locale, OfficeStats } from '../../../../shared/types';
import type { EngineEvents, EngineOptions, MeView, OfficeBeat, OfficeEngine, PhotoStripe } from '../api';
import { appearanceFor, type Appearance } from '../core/appearance';
import { localHour } from '../core/daynight';
import { ME_ID, ME_SEED, meLook, meSnapshot, residentId, residentPresence, residentSnapshot, staffIdOfResident } from '../sim/presence';
import { SoundFx } from '../sound';
import { P, setBones } from './art/person';
import { photoCardMesh } from './art/photoCard';
import { PROP_TINTS, propMesh } from './art/props';
import { bodies } from './art/figure';
import { afloatMeshes, crownMeshes, joined, PHOTO_LINE, sceneryMesh, shutMesh } from './art/scenery';
import { atOnce, later, nextPicture, whenIdle, type Chore } from './later';
import { lookKey, personModel, personNow } from './people';
import { parkAvatar, onPeople } from './portrait';
import { MAX_BONES } from './render/bones';
import { Gpu, type Drawable, type GpuMesh, type Shown, type ViewState } from './render/gpu';
import { clamp, trs, turn, type M4 } from './render/math';
import { VERT, type MeshData } from './render/mesher';
import { BLOWS } from './sim/wind';
import type { Packed } from './render/pack';
import { leavesAt } from './sim/leave';
import { PHOTO_PITCH_MIN } from './sim/photo';
import { bytesOf } from './sim/recall';
import { ParkSim, type Actor, type Resident } from './sim/sim';
import type { Prop, PropKind, Sign, Touch } from './sim/stage';
import { GroundClick } from './view/click';
import { KEY_AHEAD, KEY_TURN, Spring, WHEEL } from './view/feel';
import { Breath, Pace } from './view/pace';
import { reach } from './view/reach';
import { Less } from './view/less';
import { Orbit, outlineOf, PITCH_MIN, UNIT, type ViewPose } from './view/orbit';
import { allIn, photoFrame, photoPose } from './view/photo';
import { Shape } from './view/shape';
import { SMALL_ACROSS, STOPPED_MS, WheelReader } from './view/touchpad';
import { FACE, Tags, type Hit } from './view/tags';
import { Veils } from './view/veil';
import { edge, PARK_MAP, POND, TO_VIEWER, TREE, WIDGET_MAP, type Spot } from './world/map';

type Handler = (...args: never[]) => void;
const PAPER = '#fbf8f1';
const DEG = Math.PI / 180;
/** px the pointer goes before a press is a drag and no click */
const DRAG = 4;
const AMBIENT_FPS = 12;
const WALK_FPS = 60;
/** the small island on the desktop, whatever moves there by itself */
const WIDGET_FPS = 15;
/** the longest step of what moves by itself (s) */
const LONGEST = 0.1;
/** the painted picture never has more pixels than this: a window over all of a 4K screen gets every one of its own; larger ones scale it up (names stay sharp) */
const MAX_PIXELS = 8.3e6;
/** ms after its last movement until the camera counts as resting (and the kept picture is made);
 *  longer while a hand still holds it */
const REST_MS = 120;
const HELD_MS = 600;
/**
 * A photo beside an island that moves: a part of it goes to the card only when that had finished the last
 * picture of the window after this share of the time between two. A card that comes from rest is slow at
 * first, and in a large window has nothing to spare then
 */
const ROOM = 0.8;
/** who looks for it later than this (ms) learns nothing */
const LOOK_LATE = 2;
/** once it had no time to spare, it must have had some for so long (ms): a single quick picture on its way out of its rest is only luck */
const CALM_MS = 100;
/** a card that is far behind with the people alone (`Breath`) is looked at so often, ms; and so much of the time that takes they go on at once, s */
const LOOK_MS = 16;
const LOST_MOST = 2;
/**
 * A card that never has time to spare gets a part all the same after so many ms, longer than one needs to
 * come out of its rest, and another one after so many more: the photo comes in any case
 */
const PATIENCE_MS = 1200;
const SPARSE_MS = 60;
/** s the sharp picture takes to come through where the ones in motion had fewer pixels */
const SHARPEN = 0.25;
/** after a pause the first step is no longer than one picture; and a hitch is not made up for (s) */
const HITCH = 0.05;
/** … but where every picture takes tenths of a second, that much: a way of two seconds would take forty of them, and ten seconds */
const CRAWL = 0.25;
/** the size chosen by a button of the page, per second */
const STEP_RATE = 15;
/** … of the way after the group of the photo while the island comes to rest: it is over soon after that, and the shutter opens */
const AFTER_RATE = 12;
/** a thing that could not be shown at first comes through, per second */
const COME = 11;
/** ms: whoever taps again that soon where they tapped a duck means the duck */
const TAPS_MS = 900;
/** so often the answer to who is under a resting pointer may change because of the answer before */
const ANSWERS = 3;
/** turned by less than this (radians) the camera of the photo still looks from the same side: a click pulls a few px */
const SAME_SIDE = 1 * DEG;
const apart = (a: { yaw: number; pitch: number }, b: { yaw: number; pitch: number }): boolean => Math.max(Math.abs(a.yaw - b.yaw), Math.abs(a.pitch - b.pitch)) > SAME_SIDE;
/**
 * A hand that comes while the camera is still on its way to all of them has moved the island aside with a
 * purpose when it is this far from where it went down, CSS px: at once, or when it was there for longer
 * than a grab in passing, ms. Anything less only held the camera up
 */
const ASIDE_FAR = 120;
const ASIDE = 40;
const BRIEF_MS = 800;
/** the height the camera looks at when it comes close */
const LOOK_AT = 0.8;
/** what throws a shadow on the ground */
const CASTS: ReadonlySet<PropKind> = new Set<PropKind>(['plane', 'bird', 'flag', 'stick', 'duckWalk', 'leaf', 'hamper', 'rugRoll']);
/** the trunk of the big tree: the one still thing that hides a whole head */
const TRUNK = { r: 0.34, top: 2.7 };
/** the lowest and the highest point somebody is held at, above their feet (m) */
const HOLDS = [0.2, 1.6] as const;
/** what is new to remember is told this long after it happened (ms) */
const NOTE_MS = 4000;
/** hidden for longer than this: everyone is where they belong when the window shows again */
const AWAY_MS = 3000;
/** … and for this long: the graphics card gets the room of the picture back, some 30 bytes a pixel */
const UNSEEN_MS = 30_000;

/** what is under the pointer */
export type Picked =
  | { kind: 'person'; id: AgentId; bubble: boolean; delivered: boolean }
  /** … and the point of it that was touched, on the ground: of the pond the one under the pointer, else its own middle */
  | { kind: 'touch'; touch: Touch; x: number; z: number }
  | { kind: 'ground'; x: number; z: number };
/**
 * Somebody as they were when they were pressed: the point under the hand was `up` m above their feet, and
 * on the ground plane they stood `x`, `z` from it. That point stays under the hand; whoever has walked on
 * since then comes back to it.
 */
interface Grip {
  a: Actor;
  up: number;
  x: number;
  z: number;
}
/** what a click met; null: the press was none */
type Met = Picked['kind'] | 'beside' | null;
interface Grab {
  id: number;
  /** where it was last, and where it went down */
  x: number;
  y: number;
  x0: number;
  y0: number;
  /** ms, as `Event.timeStamp` */
  at: number;
  button: number;
  /** moves the island aside instead of around */
  pan: boolean;
  /** it went down on somebody who can be lifted: what it is shows only when it moves */
  on: Grip | null;
  drag: boolean;
  /** they are in the hand; the island stands still */
  lifts: boolean;
}
/** somebody as the renderer takes them, kept from picture to picture */
interface Figure extends Drawable {
  mesh: GpuMesh;
  model: M4;
  bones: Float32Array;
  /** the clothes it was made for (`dressed`) */
  look: number;
}

/** nobody watched for this long: somebody waves when that is over */
const AWAY_LONG_MS = 10 * 60_000;
/** the pointer rests on somebody for this long: they look up */
const NOTICE_MS = 1500;

/** neither somebody nor something: the lawn, or beside the island */
const bare = (on: Met): boolean => on === 'ground' || on === 'beside';

/** the top of a crown gives way to the wind by so much of its height; what lies on the water by so many metres */
const SWAYS = 0.022;
const DRIFTS = 0.055;
const heights = (d: MeshData): [number, number] => {
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 1; i < d.verts.length; i += VERT) {
    lo = Math.min(lo, d.verts[i]!);
    hi = Math.max(hi, d.verts[i]!);
  }
  return [lo, hi];
};
const middle = (d: MeshData): [number, number] => (d.verts.length ? [d.verts[0]!, d.verts[2]!] : [d.lines[0]!, d.lines[2]!]);

/** the first look: between the pond and the tables, that many times as large as with the whole island in sight */
const OPENING = { x: 0.5, z: 0.1, nearer: 1.45 } as const;

export class ParkEngine implements OfficeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gpu: Gpu;
  readonly widget: boolean;
  readonly sim: ParkSim;
  readonly orbit: Orbit;
  private readonly veils: Veils;
  /** the projects' boards in this picture */
  private readonly posts: Sign[] = [];
  private readonly tags: Tags;
  /** models of the small things, by kind and colour */
  private readonly propGpu = new Map<Prop['kind'], GpuMesh[]>();
  private readonly props: Prop[] = [];
  private readonly propDraw: (Drawable & { model: M4 })[] = [];
  private readonly touchList: Touch[] = [];
  /** the trees as the hand finds them, by their number in `Touch` */
  private readonly trees: Shape[];
  /** painted heads for the edge of the picture, by address */
  private readonly faces = new Map<string, HTMLImageElement>();
  /** models by look; the ones nobody wears any more are dropped (helpers come and go all day) */
  private readonly meshes = new Map<string, { data: Packed; gpu: GpuMesh }>();
  /** by the body, not by the id: who goes on under another id is the same figure */
  private readonly figures = new Map<Actor, Figure>();
  /** who came in while the island turns: made between the pictures (`meshOf`) */
  private readonly making = new Set<string>();
  /** goes up when somebody may look different */
  private dressed = 0;
  /** everything that moves by itself, for one picture */
  private readonly list: Drawable[] = [];
  private readonly handlers = new Map<keyof EngineEvents, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  readonly now: () => number;
  locale: Locale;
  private readonly less: Less;
  private reduced: boolean;
  private focusMode: boolean;
  /** minutes without anything to do after which somebody goes home; 0: they stay */
  private leaveMinutes: number;
  /** wakes the park when the next one is due to go */
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** the window that is looked at: its people rest while it is not in front (the widget and the second screen always play) */
  private readonly watched: boolean;
  private maxFps: number | undefined;
  private scaleOpt: number | 'auto';
  /** when the camera last moved, and whether the last picture was made in passing */
  private movedAt = -1e9;
  private passing = false;
  private readonly seen: ViewState = { x: 0, y: 0, scale: 0, dpr: 0 };
  private readonly how: Shown & { thin: Veils['thin'] };
  /** how fast this display is, and how many pixels a picture in motion gets */
  private readonly rate = new Pace();
  /** whether the last picture was one of a movement */
  private flowing = false;

  private agents: AgentSnapshot[] = [];
  private readonly staff = new Map<string, StaffInfo>();
  private dir: StaffDirectory | null = null;
  private me: MeView | null = null;

  private w = 1;
  private h = 1;
  /** the camera as the renderer takes it (owned by `orbit`) */
  private readonly view: Orbit['view'];
  private followId: AgentId | null = null;
  selected: AgentId | null = null;
  hovered: AgentId | null = null;
  /** something that answers a click is under the pointer, and it is not somebody */
  private overThing = false;
  /** where the pointer is, CSS px of the page; null: not on the canvas */
  private pointer: { clientX: number; clientY: number } | null = null;
  /** the picture has moved under it since somebody was last looked for there */
  private slid = false;
  /** … or it stands, but what is there may change yet: words are on their way, also because of the last answer, or the pile has come or gone */
  private unsure = false;
  /** … and so often it may be another one before that is the last word */
  private answers = 0;
  /** something lies on my table */
  private pile = false;
  private over = false;
  /** at the main view, as told to the page */
  private home: boolean | null = null;
  private down: Grab | null = null;
  /** a right click opens the menu, the end of a right drag does not */
  private menu: { x: number; y: number } | null = null;
  private noMenu = false;
  /**
   * What the last two presses met, once each was let go of as a click; null: it was none (it pulled, it
   * was broken off, it was not for the park). A double click is both of them, and is judged by what each
   * met then: the picture has moved on since.
   */
  private met: readonly [Met, Met] = [null, null];
  /** the duck that was tapped last; where the hand was, device px, how far from there it is still that duck, and when, ms */
  private tapped: { index: number; x: number; y: number; r: number; at: number } | null = null;
  /** I look at the ground that is pressed, and walk there when it was a click */
  private readonly sent = new GroundClick({
    look: (x, z) => this.shown(this.sim.lookMe(x, z)),
    walk: (x, z) => this.shown(this.sim.walkMe(x, z)),
    back: () => this.shown(this.sim.recallMe())
  });

  private paused = false;
  private destroyed = false;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private presenceHour = -1;
  private readonly sound: SoundFx;
  private heard: Map<AgentId, ReturnType<typeof heardAs>> | null = null;
  private ready = false;
  private paintedAt = 0;
  /** the picture of the display it was painted for, on the clock of the frames */
  private shownAt = 0;
  private paintedMinute = 0;
  private hiddenAt = 0;
  private unseen: ReturnType<typeof setTimeout> | null = null;
  /** a picture is wanted; and there may be something new to say on it */
  private asked = true;
  /** … because the island itself moves, or a hand with somebody in it */
  private island = false;
  private news = true;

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
    this.less = new Less(opts.reducedMotion ?? false, () => this.settle());
    this.offs.push(() => this.less.destroy());
    this.reduced = this.less.on;
    this.focusMode = opts.focusMode ?? false;
    this.leaveMinutes = opts.leaveMinutes ?? 0;
    this.watched = !this.widget && opts.pointerInput !== false && !opts.playsUnfocused;
    this.maxFps = opts.maxFps;
    this.scaleOpt = opts.scale ?? 'auto';
    this.now = opts.now ?? (() => Date.now());
    const map = this.widget ? WIDGET_MAP : PARK_MAP;
    this.sim = new ParkSim(map, opts.seed ?? 1);
    // the second screen stays as it was: a stroll now and then, no pastimes (docs/tasks/V012.md)
    this.sim.leisure(this.watched);
    this.sim.hats = (a) => ['cap', 'beanie'].includes(this.lookOf(a).accessory);
    const crowns = crownMeshes(map);
    // what hangs in a crown goes thin with it, but only its leaves hide somebody
    const whole = crowns.map((c) => joined(c.mesh, c.hang));
    this.remember(opts.memory);
    this.trees = this.widget ? [] : whole.map((c) => new Shape(c));
    this.veils = new Veils(crowns.map((c) => c.mesh));
    this.orbit = new Orbit(map.bounds, outlineOf([sceneryMesh(map).verts, ...whole.map((c) => c.verts)]), this.widget);
    this.orbit.calm = this.reduced;
    this.view = this.orbit.view;
    this.tags = new Tags(this, ctx);
    this.how = { moving: false, thin: this.veils.thin, paper: this.widget ? undefined : PAPER };
    this.upload(whole);
    this.gpu.onRestored = () => {
      this.upload();
      for (const m of this.meshes.values()) m.gpu = this.gpu.mesh(m.data);
      this.dressed++;
      this.warmed = false;
      // the sheets of the words lie on the card as well
      this.tags.repaint();
      this.wake();
    };
    this.gpu.onFailed = () => {
      this.sent.cancel();
      this.putDown();
      this.gather(false);
      opts.onFailed?.();
    };
    this.reader = opts.touchpad ? new WheelReader() : null;
    if (opts.pointerInput !== false) this.bindInput();
    if (!this.widget) this.offs.push(onPeople(() => this.tags.anyAway && this.wake()));
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) {
        // as when it is paused: I have not set out yet, so I stay
        this.sent.cancel();
        this.putDown();
        this.noted();
      }
      this.watch();
      this.wake();
      if (this.unseen) clearTimeout(this.unseen);
      this.unseen = document.hidden ? setTimeout(() => this.rest(), UNSEEN_MS) : null;
    });
    if (this.watched) {
      this.listen(window, 'focus', () => this.watch());
      this.listen(window, 'blur', () => this.watch(false));
      this.watch();
    }
    this.firstLook = !!opts.opening && !this.widget && typeof this.scaleOpt !== 'number';
    this.resize();
    if (typeof this.scaleOpt === 'number') this.orbit.pose = { ...this.orbit.pose, scale: this.scaleOpt };
  }

  /** nobody has looked for a while: only what the next picture cannot do without stays */
  private rest(): void {
    this.gpu.rest();
    this.soft = null;
    this.softLeft = 0;
  }

  /** whether somebody watches: the window can be seen and is in front. Else the people of the park come to rest (sim.live) */
  private watch(front = typeof document.hasFocus !== 'function' || document.hasFocus()): void {
    if (!this.watched) return;
    const on = front && !document.hidden;
    if (on === this.sim.watching) return;
    this.sim.live(on, this.breath.behind);
    const now = this.now();
    if (!on) {
      this.away = now;
      // the park stands still from here on: what is on its way is heard now
      const coming = this.sim.plays.pile.list.filter((f) => !f.placed && !this.told.has(f.id));
      for (const f of coming) this.told.add(f.id);
      if (coming.length) this.sound.setDown(performance.now());
    }
    // back after a long time: somebody waves
    else if (this.away !== null && now - this.away >= AWAY_LONG_MS) this.sim.welcome(this.viewer);
    this.listenTo();
    this.wake();
  }
  /** since when nobody watches (epoch ms); null: that never was */
  private away: number | null = null;
  /** the way from the park to whoever looks at it */
  private get viewer(): number {
    return this.orbit.yaw + TO_VIEWER;
  }

  /** the graphics card has the models of the island from here on, and nobody else: tens of MB. A card that lost them gets them made again */
  private upload(crowns = crownMeshes(this.sim.map).map((c) => joined(c.mesh, c.hang))): void {
    const { A, B, e } = this.sim.map;
    const afloat = afloatMeshes(this.sim.map);
    this.gpu.setStill(sceneryMesh(this.sim.map), this.widget ? 5 : 14.5, [A, B, 2 / e], [...crowns, ...afloat], shutMesh(this.sim.map));
    // while the models are at hand: to make them again for the first wind would take a quarter of a second
    this.loose = [
      ...crowns.map((d, i) => {
        const [foot, top] = heights(d);
        const c = crownMeshes(this.sim.map)[i]!;
        return [c.x, c.z, SWAYS * top, foot, 1 / (top - foot)] as const;
      }),
      ...afloat.map((d, i) => (i ? [...middle(d), DRIFTS, -1, 1] as const : [...middle(d), DRIFTS * 7, -20, 0] as const))
    ];
    this.propGpu.clear();
    this.photoGpu.clear();
  }

  // ------------------------------------------------------------------ data

  setAgents(agents: AgentSnapshot[]): void {
    this.agents = agents;
    this.ready = true;
    const done = this.hear();
    this.sync();
    // whoever brings something is heard when it lies on the table (`landing`)
    if (done.some((id) => !this.brings(id))) this.sound.setDown(performance.now());
    this.landing();
  }
  /** the office's sounds, for the same moments; what was already so when the park opened is silent */
  private hear(): AgentId[] {
    const done: AgentId[] = [];
    const was = this.heard;
    this.heard = new Map(this.agents.map((a) => [a.id, heardAs(a)]));
    if (!was) return done;
    for (const a of this.agents) {
      const s = was.get(a.id);
      if (s === undefined || s === heardAs(a)) continue;
      if (heardAs(a) === 'waiting') this.sound.ping(performance.now());
      else if (a.status === 'done') done.push(a.id);
    }
    return done;
  }
  /** somebody still has a folder to bring */
  private brings(id: AgentId): boolean {
    return this.sim.plays.pile.list.some((f) => f.id === id && !f.placed);
  }
  /** nobody was there any more when these came to lie on the table: they were heard before */
  private readonly told = new Set<AgentId>();
  /** a folder came to lie on the table */
  private landing(): void {
    const { landed } = this.sim.plays.pile;
    let news = false;
    for (const id of landed) if (!this.told.delete(id)) news = true;
    landed.length = 0;
    if (news) this.sound.setDown(performance.now());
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
  /**
   * A moment of the record, as long as it is live and goes with what is there now: a task flies over as a
   * paper plane. Everything else the states say by themselves: who asks me something walks over because of
   * the wait, and who has something for me brings it.
   */
  beat(b: OfficeBeat): boolean {
    return this.shown(b.live && this.sim.play(b.kind, b.agentId));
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
    this.sim.set(this.staying(now, residents), residents, me, now, this.ready);
    if (this.reduced) this.sim.settle();
    for (const a of this.figures.keys()) if (this.sim.actors.get(a.id) !== a) this.figures.delete(a);
    this.dressed++;
    if (this.followId && !this.sim.actors.has(this.followId)) this.letGo(true);
    this.tidy();
    // whatever is painted next, for another reason, has this in it
    this.news = true;
    if (this.differs()) this.wake();
  }
  /** what could be seen at the last news while nobody watched */
  private stood = '';
  /** a session writes line after line: while nobody watches, only what can be seen on the island is worth a picture */
  private differs(): boolean {
    if (!this.sim.asleep || this.hovered !== null) {
      this.stood = '';
      return true;
    }
    const props: Prop[] = [];
    const signs: Sign[] = [];
    this.sim.props(props);
    this.sim.signs(signs);
    const people = [...this.sim.actors.values()].map((a) => [a.id, a.level, a.snap.status, a.goal?.id, a.outside, a.x, a.z, a.yaw, a.scale, a.snap.displayName, lookKey(this.lookOf(a)), a.pose.join()]);
    const stood = JSON.stringify([people, props, signs]);
    if (stood === this.stood) return false;
    this.stood = stood;
    return true;
  }

  /**
   * Who is in the park: not those who have had nothing to do for as long as the setting says (sim/leave.ts).
   * `residents` loses its own of them. The next one to go wakes the park for it: they walk out, and no
   * picture is made for the wait
   */
  private staying(now: number, residents: Resident[]): AgentSnapshot[] {
    if (this.leaveTimer) clearTimeout(this.leaveTimer);
    this.leaveTimer = null;
    const minutes = this.widget ? 0 : this.leaveMinutes;
    if (!minutes) return this.agents;
    let next = Infinity;
    const stays = (at: number | null): boolean => {
      if (at !== null && now >= at) return false;
      if (at !== null) next = Math.min(next, at);
      return true;
    };
    // a lead is busy with whatever the helpers do
    const leads = new Set(this.agents.filter((a) => a.kind === 'subagent' && a.status !== 'offline').map((a) => a.parentId));
    const agents = this.agents.filter((a) => a.kind === 'subagent' || a.status === 'offline' || leads.has(a.id) || stays(leavesAt(a, undefined, minutes)));
    for (let i = residents.length - 1; i >= 0; i--) {
      const st = this.staff.get(staffIdOfResident(residents[i]!.id) ?? '');
      if (!stays(leavesAt(null, st?.lastWorkedAt, minutes))) residents.splice(i, 1);
    }
    if (next < Infinity) this.leaveTimer = setTimeout(() => this.sync(), Math.min(next - now + 50, 0x7fffffff));
    return agents;
  }

  /** models nobody wears any more go, once the island is at rest */
  private tidy(): void {
    if (this.untidy || this.meshes.size <= this.sim.actors.size + 24) return;
    this.untidy = true;
    later.add(this.dropMeshes());
  }
  private untidy = false;
  private *dropMeshes(): Chore {
    this.untidy = false;
    if (this.destroyed || this.gpu.lost) return;
    const looks = new Set([...this.sim.actors.values()].map((a) => lookKey(this.lookOf(a))));
    // somebody may still wear their old clothes until the new ones are made
    const worn = new Set([...this.figures.values(), ...this.portrayed.flat()].map((f) => f.mesh));
    for (const [k, m] of this.meshes) {
      if (looks.has(k) || worn.has(m.gpu)) continue;
      this.gpu.free(m.gpu);
      this.meshes.delete(k);
    }
  }
  private lookOf(a: Actor): Appearance {
    if (a.kind === 'me') return appearanceFor(this.me?.seed ?? ME_SEED, 'main', meLook(this.me?.appearance, this.me?.dnd === true));
    const st = this.staff.get(a.snap.staffId ?? staffIdOfResident(a.id) ?? '');
    return appearanceFor(a.snap.avatarSeed, a.snap.kind, st?.appearance);
  }
  /** `soon`: a new one is made in the free time between the pictures of a movement; null until then */
  private meshOf(a: Actor): GpuMesh;
  private meshOf(a: Actor, soon: boolean): GpuMesh | null;
  private meshOf(a: Actor, soon = false): GpuMesh | null {
    const look = this.lookOf(a);
    const key = lookKey(look);
    const m = this.meshes.get(key);
    if (m) return m.gpu;
    if (soon) {
      if (!this.making.has(key)) {
        this.making.add(key);
        later.add(this.dress(key, look), true);
      }
      return null;
    }
    const data = personNow(look);
    const gpu = this.gpu.mesh(data);
    this.meshes.set(key, { data, gpu });
    return gpu;
  }
  /** the shape piece by piece, and in another free moment its way to the graphics card */
  private *dress(key: string, look: Appearance): Chore {
    try {
      const data = yield* personModel(look);
      yield;
      if (this.meshes.has(key) || this.destroyed || this.gpu.lost) return;
      this.meshes.set(key, { data, gpu: this.gpu.mesh(data) });
    } finally {
      this.making.delete(key);
    }
    this.wake();
  }

  // ------------------------------------------------------------------ view

  /** the first look is still to come, or nobody has looked elsewhere since */
  private firstLook = false;
  private opened: ViewPose | null = null;
  resize(): void {
    if (this.destroyed) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.w = w;
    // nothing is on the canvas now that could fade
    this.how.share = 1;
    this.softLeft = 0;
    this.h = h;
    // (asked before the new size counts: an island that is whole in it is brought to its middle, and nobody did that)
    const was = this.opened;
    if (was && (Object.keys(was) as (keyof ViewPose)[]).some((k) => this.orbit.pose[k] !== was[k])) this.firstLook = false;
    this.orbit.resize(w, h, dpr);
    // a page that is not laid out yet has no size to be so many times as large as
    if (this.firstLook && w > 1 && h > 1) {
      const { orbit } = this;
      // it goes with the size of the window until somebody looks elsewhere
      orbit.pose = { ...orbit.pose, scale: 'auto' };
      orbit.pose = { ...orbit.pose, x: OPENING.x, z: OPENING.z, scale: orbit.scale * OPENING.nearer };
      this.opened = orbit.pose;
    }
    this.refit();
    this.paint(true);
    this.wake();
  }

  getScale(): number {
    // a flight that has not begun has a size as well
    const { wish } = this;
    return typeof wish?.scale === 'number' ? wish.scale : this.orbit.scale;
  }
  /** the main view: the front, all of the island, nobody followed; for the photo the front of all of them */
  resetView(): void {
    this.sent.cancel();
    this.letGo(true);
    if (this.former) {
      this.shot = 'front';
      this.bound = true;
      this.broken = this.placed = false;
      this.sized = null;
      this.orbit.fly(this.photoView(this.orbit.nearest(0)));
    } else this.orbit.goHome();
    this.flow();
  }
  setOptions(o: Partial<Pick<EngineOptions, 'reducedMotion' | 'sound' | 'maxFps' | 'scale' | 'focusMode' | 'leaveMinutes' | 'memory'>>): void {
    const other = this.remember(o.memory);
    // it comes back every time something was added to it: mostly there is nothing to be seen of that
    if (!other && Object.keys(o).every((k) => k === 'memory')) return;
    if (o.reducedMotion !== undefined) {
      this.less.chosen = o.reducedMotion;
      this.settle();
    }
    if (o.sound !== undefined) {
      this.sound.enabled = o.sound;
      this.listenTo();
    }
    if (o.focusMode !== undefined) this.focusMode = o.focusMode;
    if (o.leaveMinutes !== undefined && o.leaveMinutes !== this.leaveMinutes) {
      this.leaveMinutes = o.leaveMinutes;
      this.sync();
    }
    if (o.maxFps !== undefined) this.maxFps = o.maxFps;
    if (o.scale !== undefined) {
      this.scaleOpt = o.scale;
      this.aimed(o.scale);
      if (this.wish) this.wish = { ...this.wish, scale: o.scale };
      else this.orbit.fly({ scale: o.scale }, STEP_RATE);
      this.flow();
    }
    if (this.reduced) this.sim.settle();
    this.wake();
  }

  /** what the island remembers, for the main park alone. True: something looks different */
  private remember(memory: ParkMemory | null | undefined): boolean {
    if (memory === undefined || !this.watched || this.destroyed) return false;
    // it was emptied: what has not been told yet belongs to the old one
    if (this.sim.memory?.days.length && memory && !memory.days.length) this.fresh.length = 0;
    // (it may be there before anybody is: the sim does not know the time yet)
    const other = this.sim.remember(memory, this.now());
    const hung = new Set(this.sim.photos.map((p) => p.id));
    for (const [id, mesh] of this.photoGpu) {
      if (hung.has(id)) continue;
      this.gpu.free(mesh);
      this.photoGpu.delete(id);
    }
    return other;
  }
  /** what is new for the memory goes to the page a few times a minute at most, and no picture is made for it */
  private readonly fresh: MemoryNote[] = [];
  private noting: ReturnType<typeof setTimeout> | null = null;
  private note(): void {
    if (!this.watched) return;
    this.sim.notes(this.fresh);
    if (this.fresh.length && !this.noting) this.noting = setTimeout(() => this.noted(), NOTE_MS);
  }
  private noted(): void {
    if (this.noting) clearTimeout(this.noting);
    this.noting = null;
    if (this.fresh.length) this.emit('remembered', this.fresh.splice(0));
  }

  /** with less motion everything is where it belongs at once */
  private settle(): void {
    this.orbit.calm = this.reduced = this.less.on;
    if (this.reduced) this.sim.settle();
    this.wake();
  }

  // the camera for others (the widget's handle, the photo)

  /** turn it on by so much (radians), with its own weight; presses add up */
  turnBy(yaw: number, pitch = 0): void {
    this.orbit.turnBy(yaw, pitch);
    this.flow();
  }
  /** a hand takes hold of the island … */
  grab(): void {
    this.held = true;
    this.breakOff();
    this.wish = null;
    this.orbit.grab();
    this.flow();
  }
  /** … pulls (CSS px since the last time; `across`: px of half a turn, default: the window) … */
  pull(dx: number, dy = 0, across = this.across()): void {
    this.orbit.drag(dx, dy, across);
    this.flow();
  }
  /** … and lets go; `at`: when (ms, as `Event.timeStamp`) */
  release(at = performance.now()): void {
    this.held = false;
    this.orbit.release(this.last ? clamp((at - this.last) / 1000, 0, HITCH) : 0);
    this.flow();
  }
  private across(): number {
    return this.widget ? Math.max(120, this.canvas.clientWidth) : Math.max(640, window.innerWidth);
  }
  /** radians from the front, unlimited */
  getYaw(): number {
    return this.orbit.yaw;
  }
  getPose(): ViewPose {
    return this.orbit.pose;
  }
  /** go to a pose (what is left out stays); ms = 0: at once, else on springs */
  setPose(p: Partial<ViewPose>, ms = 0): void {
    if (p.scale !== undefined || p.x !== undefined || p.y !== undefined || p.z !== undefined) this.aimed();
    if (ms > 0) this.orbit.fly(p);
    else this.orbit.pose = { ...this.orbit.pose, ...p };
    this.flow();
  }
  /** where the camera goes back to when the group photo is over; null: there is none */
  private former: ViewPose | null = null;
  /** the side from which their faces were looked at last; null: not since the camera went elsewhere */
  private faced: { yaw: number; pitch: number } | null = null;
  /** the side for which they took their places last */
  private stands = 0;
  /**
   * Whose picture of them it is: the camera is where it belongs before them (`ours`), or on its way to the
   * front, to be put right once they stand there (`front`); a hand has just moved it closer or aside
   * (`moved`), and then all of them are in it (`all`), or that hand left somebody out, and so it stays (`some`).
   */
  private shot: 'ours' | 'front' | 'moved' | 'all' | 'some' = 'ours';
  /** where the turn was going to end when it was last looked at whether all of them are in the picture there */
  private foreseen: { yaw: number; pitch: number } | null = null;
  /** the camera goes after them: the shutter waits for it */
  private after = false;
  /** the camera was sent before all of them from elsewhere, and is not there yet … */
  private bound = false;
  /** … and a hand broke that off when it was still far: the picture is nobody's, and the camera goes on once the hand is off … */
  private broken = false;
  /** … unless the hand has moved the island aside with a purpose: then the picture is its own */
  private placed = false;
  /** a size that was chosen since the camera was sent, as `ViewPose.scale`: it goes on to them with that. null: with the one they need */
  private sized: number | null = null;
  /** all of them stand, and nobody is asked to stand elsewhere: as told to the page */
  private together = false;
  /** the group photo: all of them come to the big tree and the camera before them, or everything goes back to where it was */
  gather(on: boolean): void {
    if (this.destroyed || this.widget || on === (this.former !== null)) return;
    const { orbit, sim } = this;
    // where all of them go, and what the page shows with it, take a part of this picture: the flight begins in one of its own
    if (on) {
      this.sent.cancel();
      this.putDown();
      this.letGo(true);
      this.choose(null);
      const { yaw } = (this.former = orbit.goal);
      orbit.lowest(PHOTO_PITCH_MIN);
      // they look to where the camera is going to stand, should it still turn
      this.place(yaw);
      this.shot = 'ours';
      this.bound = true;
      this.sized = null;
      this.opens = 2;
      const { yaw: _, ...there } = this.photoView(yaw);
      this.fly(there);
    } else {
      const back = this.former!;
      this.former = this.faced = this.foreseen = null;
      this.together = this.after = this.bound = this.broken = this.placed = false;
      sim.gather(false);
      orbit.lowest(PITCH_MIN);
      this.opens = 2;
      this.fly({ ...back, yaw: orbit.nearest(back.yaw) });
    }
    this.cursor();
    this.wake();
  }
  /**
   * Once for every side the camera has come to rest on, and never on its way: whose face is hidden there
   * by more than half? Then all of them take new places, else they only look here. Where somebody stays
   * hidden all the same it is not tried again: there is no better place for them. The camera goes after
   * them when somebody would not be in the picture any more.
   * `turned`, `went`: the island turned further with this picture, the camera went on at all. In the last
   * one of that nobody sets out yet
   */
  private pose(turned: boolean, went: boolean): void {
    if (!this.former) return;
    const { orbit, sim } = this;
    if (this.broken && !this.held) {
      this.broken = false;
      if (this.placed) {
        this.placed = this.bound = false;
        this.shot = 'moved';
      } else {
        // (`moved` by a step of the wheel before that hand)
        if (this.shot === 'moved' || this.sized !== null) this.shot = this.sized === null ? 'ours' : 'moved';
        this.goAfter();
        this.bound = true;
      }
    }
    const { yaw, pitch } = orbit.pose;
    const rests = !went && !orbit.busy;
    if (this.faced && apart(this.faced, orbit.pose)) this.faced = null;
    if (this.held) this.foreseen = null;
    else if (sim.gathered && !this.wish && (rests || !this.faced)) {
      if (turned || orbit.turning) this.foresee();
      else {
        const anew = !this.faced && sim.hiddenFaces(yaw + TO_VIEWER, pitch) > 0;
        // only to look here they need not wait for a camera that is on its way to where they stand
        if (rests || (!anew && this.after)) this.face(yaw, pitch, anew);
      }
    }
    if (rests && !orbit.busy) this.after = false;
    // (a hand that rests has not brought it there)
    if (rests && !orbit.busy && !this.wish && !this.broken) this.bound = false;
    if (!this.bound) this.sized = null;
    const together = this.faced !== null && sim.gathered && !this.after;
    if (together === this.together) return;
    this.together = together;
    this.emit('gathered', together);
  }
  /** the island stands: it is seen to it that they do so for this side, `anew` = at other places, and that all of them are in the picture */
  private face(yaw: number, pitch: number, anew: boolean): void {
    if (this.shot === 'moved') this.shot = this.allIn(this.orbit.busy ? this.orbit.ahead : this.view) ? 'all' : 'some';
    if (!this.faced) {
      this.faced = { yaw, pitch };
      if (anew) this.place(yaw);
      else this.sim.lookTo(yaw + TO_VIEWER);
      if (this.shot === 'front' || (this.shot === 'ours' && anew) || (this.shot !== 'some' && !this.allIn(this.orbit.busy ? this.orbit.ahead : this.view))) this.goAfter();
    }
    if (this.shot === 'front') this.shot = 'ours';
  }
  /**
   * The island still turns by itself, and where it will stand is known: if they can stay where they are
   * then, but somebody not in the picture, the camera goes there meanwhile, not only afterwards.
   */
  private foresee(): void {
    const { goal } = this.orbit;
    if ((this.shot !== 'ours' && this.shot !== 'all') || (this.foreseen && !apart(this.foreseen, goal))) return;
    // a face just at the half may still come out: bodies sway a little for a moment after a turn
    if (this.sim.hiddenFaces(goal.yaw + TO_VIEWER, goal.pitch)) return;
    this.foreseen = { yaw: goal.yaw, pitch: goal.pitch };
    if (!this.allIn()) this.goAfter(AFTER_RATE);
  }
  /** all of them take places from which they are seen from this side */
  private place(yaw: number): void {
    this.stands = yaw;
    this.sim.gather(true, yaw + TO_VIEWER);
  }
  /** a hand moves the camera closer or aside: from now on the picture is its own. Not one that was only on its way to them: of that the size alone, `size` */
  private aimed(size?: number | 'auto'): void {
    if (!this.former) return;
    if (!this.broken) this.shot = 'moved';
    if (this.bound && size !== undefined) this.sized = size === 'auto' ? null : size;
  }
  /** the camera is on its way to all of them, and not yet nearly there */
  private get setOut(): boolean {
    return this.bound && (this.wish !== null || this.orbit.far);
  }
  /**
   * A hand stops the camera. A size that was chosen on the way is reached all the same, around whatever
   * that hand holds. It takes about as long as it would have without the hand: let go sooner, the rest of
   * it still comes, around the place where the hand was last
   */
  private breakOff(): void {
    if (!this.setOut) return;
    this.broken = true;
    if (this.sized === null || !this.down) return;
    const [x, y] = this.at(this.down.x, this.down.y);
    this.wish = null;
    this.orbit.sizeTo(this.sized, x - this.w / 2, this.h / 2 - y);
  }
  /** the camera goes to where all of them are in the picture, and turns no further for it; never closer than a hand has put it. `rate`: as for `Orbit.fly` */
  private goAfter(rate?: number): void {
    const { yaw, pitch } = this.orbit.goal;
    const { yaw: _, pitch: __, ...there } = this.photoView(yaw, pitch);
    if (this.sized !== null) there.scale = this.sized;
    else if (this.shot === 'all') there.scale = Math.min(there.scale as number, this.orbit.scale);
    // a flight that has not begun ends there as well
    if (this.wish) this.wish = { ...this.wish, ...there };
    else this.orbit.fly(there, rate);
    this.after = true;
    this.flow();
  }
  /** the window has another size: the group fits it as it did the old one. At rest it does so at once, as the whole island does */
  private refit(): void {
    if (!this.former || this.shot === 'moved' || this.shot === 'some' || (this.shot === 'all' && this.allIn(this.view))) return;
    const rests = !this.wish && !this.orbit.busy;
    this.goAfter();
    if (rests) this.orbit.arrive();
  }
  /** everybody who stands for the photo, or is on the way there */
  private get group(): Actor[] {
    return [...this.sim.actors.values()].filter((a) => a.play?.kind === 'photo');
  }
  /** … and where */
  private get spots(): Spot[] {
    return this.group.flatMap((a) => (a.play?.spot ? [a.play.spot] : []));
  }
  /** in this picture; without one: in the one there will be when the island has come to rest, and for sure */
  private allIn(v?: Orbit['view']): boolean {
    return allIn(this.spots, v ?? this.orbit.ahead, this.w, this.h, !v);
  }
  /** all of them from this side: where they stand, or, if somebody is hidden from there, where they are going to */
  private photoView(yaw: number, pitch?: number): ViewPose {
    const { dpr } = this.view;
    // for every side they stand before the trunk in the same way, as far as there is room
    const by = turn(this.stands, yaw);
    const stay = Math.abs(by) < SAME_SIDE || !this.sim.hiddenFaces(yaw + TO_VIEWER, pitch ?? PHOTO_PITCH_MIN);
    const [sin, cos] = stay ? [0, 1] : [Math.sin(by), Math.cos(by)];
    const at = this.spots.map(({ x, z }) => ({ x: TREE.x + (x - TREE.x) * cos + (z - TREE.z) * sin, z: TREE.z + (z - TREE.z) * cos - (x - TREE.x) * sin }));
    return { yaw, ...photoPose(at, yaw + TO_VIEWER, this.w / dpr, this.h / dpr, pitch) };
  }
  /** the park as it stands there now, without names and bubbles, all of the group on it: how a picture of w × h px of it is painted */
  private portrait(w: number, h: number): { view: ViewState; list: readonly Drawable[]; how: Shown } {
    // who waits outside the gate is nowhere yet
    const there = this.group.filter((a) => !a.outside);
    // while the whole island is in the window it is whole on the card as well; a little closer that is over
    const most = this.orbit.fitOn(w, h) * Math.max(1, this.view.scale / this.orbit.fit()) ** 3;
    return { view: photoFrame(there, this.view, this.w, this.h, w, h, most), list: this.things(), how: { thin: this.veils.thin, paper: PAPER, sway: this.sim.blows ? this.swaying().slice() : null } };
  }
  photo(w: number, h: number): HTMLCanvasElement | null {
    if (this.gpu.lost) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const { view, list, how } = this.portrait(w, h);
    const put = (s: PhotoStripe): void => ctx.putImageData(new ImageData(s.pixels, w, s.h), 0, s.y);
    return atOnce(this.gpu.stripes(w, h, view, list, how, put, false)) ? c : null;
  }
  develop(w: number, h: number, got: (s: PhotoStripe) => void): Promise<boolean> {
    if (this.gpu.lost) return Promise.resolve(false);
    const { view, list, how } = this.portrait(w, h);
    // people go on breathing between the parts of it, but not on it
    const still = list.map((d): Drawable => ({ ...d, model: d.model.slice(), bones: d.bones?.slice() }));
    const thin = how.thin!.map((t) => ({ n: t.n, holes: t.holes.slice() }));
    const work = this.gpu.stripes(w, h, view, still, { ...how, thin }, got, true);
    // (what another one has seen of the card is as good as new)
    if (!this.portrayed.length) this.tight = null;
    this.portrayed.push(still);
    let patient = performance.now() + PATIENCE_MS;
    return new Promise((done) => {
      const go = (): void => {
        const now = performance.now();
        if (this.crowded() && now < patient) return nextPicture(go);
        patient = Math.max(patient, now + SPARSE_MS);
        let r: IteratorResult<void, boolean>;
        try {
          r = this.destroyed ? work.return(false) : work.next();
        } catch (err) {
          console.error('[park] the photo failed', err);
          r = { done: true, value: false };
        }
        if (!r.done) return nextPicture(go);
        // only this one is over: another may still be painted
        this.portrayed = this.portrayed.filter((other) => other !== still);
        done(r.value);
      };
      nextPicture(go);
    });
  }
  /** whoever is on the photos that are being painted, one list for each: their models are still needed */
  private portrayed: (readonly Drawable[])[] = [];
  /** while there is one: when the card last had no time to spare after a picture, ms; null: nobody has looked yet */
  private tight: number | null = null;
  /** the window needs the card for itself. A picture nobody has looked at yet counts as one that fills all its time */
  private crowded(): boolean {
    if (this.tight !== null && performance.now() - this.tight >= CALM_MS) return false;
    return (this.passing || this.orbit.busy) && !(this.destroyed || this.paused || document.hidden || this.gpu.lost);
  }
  /** looks, before the next one, how the card gets on with the picture of the window that has just gone to it */
  private weigh(): void {
    const there = this.gpu.mark();
    const due = this.last + ROOM * this.rate.refresh * 1000;
    const look = (): void => {
      const done = there();
      const now = performance.now();
      if (!done || now > due + LOOK_LATE) this.tight = now;
      else this.tight ??= -Infinity;
    };
    setTimeout(look, Math.max(0, due - performance.now()));
  }
  setLocale(locale: Locale): void {
    this.locale = locale;
    this.wake();
  }
  select(id: AgentId | null): void {
    this.choose(id);
    this.wake();
  }
  private choose(id: AgentId | null): void {
    if (id !== this.selected) this.opens = 2;
    this.selected = id;
  }
  /** pictures until the page has opened what belongs to a new choice */
  private opens = 0;
  private wish: Partial<ViewPose> | null = null;
  /** there, on springs. Not before the page stands: to lay out its panel takes longer than a picture, and the second one of the flight would be late */
  private fly(p: Partial<ViewPose>): void {
    if (this.opens && !this.reduced) this.wish = { ...this.wish, ...p };
    else this.orbit.fly(p);
    this.flow();
  }
  /** who has this id, if they can be seen: who waits outside the gate is nowhere yet */
  private inside(id: AgentId): Actor | undefined {
    const a = this.sim.actors.get(id);
    return a?.outside ? undefined : a;
  }
  focus(id: AgentId): void {
    const a = this.inside(id);
    if (!a || this.widget || this.former) return;
    this.fly({ x: a.x, y: LOOK_AT, z: a.z });
  }
  follow(id: AgentId | null): void {
    // the camera stands before all of them, and goes along with nobody
    if (this.former) return;
    if (!id || this.widget) {
      this.letGo();
      return;
    }
    // coming close (a double click) is on its way there already
    const same = id === this.followId;
    // whoever waits outside is gone to when they come in (`advance`)
    this.followId = id;
    if (!same) this.focus(id);
    this.wake();
  }
  /** nobody is followed; `tell`: the page does not know yet */
  private letGo(tell = false): void {
    const was = this.followId;
    this.followId = this.wish = null;
    this.orbit.leave();
    if (tell && was) this.emit('follow', null);
  }
  /** close to somebody, and with them wherever they go */
  private approach(id: AgentId): void {
    const a = this.inside(id);
    if (!a || this.widget) return;
    this.followId = id;
    const close = Math.max(this.orbit.fit() * 1.7, Math.min(this.h / 6.4, 190 * this.view.dpr)) / this.view.dpr / UNIT;
    this.fly({ x: a.x, y: LOOK_AT, z: a.z, scale: Math.max(close, this.orbit.scale) });
  }
  /** turn and move so that somebody who is out of sight is in the picture */
  private goTo(id: AgentId): void {
    const a = this.inside(id);
    if (!a) return;
    this.letGo(true);
    const { yaw } = this.orbit;
    let best = yaw;
    for (let i = 0; i < 12; i++) {
      // from the nearest side without the trunk in between
      best = yaw + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 9;
      if (!this.behindTrunk(a, best)) break;
    }
    this.fly({ yaw: best, x: a.x, y: LOOK_AT, z: a.z });
  }
  /** the whole face is behind the trunk of the big tree, seen from `yaw` */
  private behindTrunk(a: Actor, yaw = this.orbit.yaw): boolean {
    if (this.widget) return false;
    const f = yaw + Math.PI / 4;
    const [s, c] = [Math.sin(f), Math.cos(f)];
    const [dx, dz] = [TREE.x - a.x, TREE.z - a.z];
    const far = dx * s + dz * c;
    const aside = Math.abs(dx * c - dz * s);
    return far > 0.3 && aside < TRUNK.r - 0.18 && (a.pose[P.hipY]! + FACE) * a.scale + far * Math.tan(this.view.cam.pitch) < TRUNK.top;
  }
  hidden(a: Actor): boolean {
    return this.behindTrunk(a);
  }
  /** a tree, its trunk or its leaves, is between this point and the viewer */
  behind(x: number, y: number, z: number): boolean {
    return this.trees.some((t) => t.before(this.view.cam, x, y, z));
  }
  agentScreenRect(id: AgentId): { x: number; y: number; width: number; height: number } | null {
    const a = this.inside(id);
    if (!a) return null;
    const b = this.tags.boxOf(a);
    const d = this.view.dpr;
    return { x: b.x / d, y: b.y / d, width: b.w / d, height: b.h / d };
  }

  // ------------------------------------------------------------------ frames

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.sent.cancel();
      this.putDown();
    }
    this.listenTo();
    this.wake();
  }
  /** pictures a second that whatever moves by itself never goes beyond on the widget and the second screen; the island itself may. The main window has no such number */
  private get cap(): number | undefined {
    return this.maxFps ?? (this.widget ? WIDGET_FPS : undefined);
  }
  /** something shown changed: paint soon, but never more often than about 60 times a second, or than `cap` allows */
  /** the words were lost with the card */
  repaint(): void {
    if (!this.destroyed) this.wake();
  }
  private wake(): void {
    this.asked = this.news = true;
    this.schedule(Math.max(0, (this.cap ? 1000 / this.cap : 15) - (performance.now() - this.paintedAt)));
  }
  /** something moves: the very next picture of the display */
  private flow(): void {
    this.asked = this.island = true;
    later.moves(this, true);
    if (!this.flowing) this.wishedAt ||= performance.now();
    this.schedule(0);
  }
  private schedule(ms: number): void {
    if (this.destroyed || this.paused || document.hidden) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.last = 0;
      this.hiddenAt ||= performance.now();
      later.moves(this, false);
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
    if (!this.held && this.early(ts)) {
      this.raf = requestAnimationFrame((t) => this.tick(t));
      return;
    }
    // the hand and the camera go on whatever it costs; the people wait until the card has had time for the page
    const alone = !this.held && !this.orbit.busy && !this.wish;
    if (alone && !this.breath.free(performance.now())) return this.schedule(LOOK_MS);
    const gap = this.last ? (ts - this.last) / 1000 : 0;
    this.last = ts;
    // where pictures are that rare the people go on by the whole time all the same, in steps
    const rare = alone && this.breath.behind && (this.flowing || this.slowly);
    const lost = rare ? Math.min(gap, LOST_MOST) - LONGEST : 0;
    if (alone && gap) this.breath.late(gap - this.planned);
    if (this.hiddenAt && performance.now() - this.hiddenAt > AWAY_MS) this.sim.settle();
    this.hiddenAt = 0;
    const { refresh } = this.rate;
    // a movement that begins now did not begin with the last picture, which may be long ago, but with the wish
    const begun = this.wishedAt ? Math.max((ts - this.wishedAt) / 1000, refresh / 2) : refresh;
    // what is on its way at a slower rate goes on by the time that passed, or it would come late
    // … or, where pictures are rare, take five more of them after all has come to rest
    const flow = Math.min(gap || refresh, rare ? LOST_MOST : this.flowing ? (this.rate.crawls ? CRAWL : HITCH) : this.slowly && !this.wishedAt ? LONGEST : Math.min(begun, HITCH));
    // whoever sets out now did not begin with the last picture either: their first step is one picture long
    const first = !this.flowing && !this.slowly && (this.rested || this.sim.moving);
    if (this.flowing) this.rate.next(gap, !this.drew ? 'nothing' : this.passing ? 'park' : 'people');
    this.wishedAt = 0;
    if (this.opens) this.opens--;
    if (this.wish && !this.opens) {
      this.orbit.fly(this.wish);
      this.wish = null;
    }
    try {
      const { turning, busy } = this.orbit;
      for (let left = lost; left > 1e-6; left -= LONGEST) this.advance(Math.min(left, LONGEST), 0);
      this.advance(first ? refresh : Math.min(gap || refresh, LONGEST), flow);
      this.pose(turning, busy);
      // at rest nothing is drawn: this is only the look at the clock, once a second
      const now = this.now();
      const minute = Math.floor(now / 60_000);
      const fps = this.pace(now);
      const due = fps > 0 && (!this.held || performance.now() - this.paintedAt > 1000 / fps - 4);
      // some words of the widget count the minutes
      // … and some have their time: the timer for it is late, or was lost while the window was away
      const older = (this.widget && minute !== this.paintedMinute && this.tags.speaking) || this.tags.next <= now;
      this.drew = this.lively() || ((this.asked || due || older) && !this.early(ts));
      if (this.drew) {
        this.paint();
        this.shownAt = ts;
        if (alone && this.breath.behind) this.lookAfter();
      }
      if (this.drew || !older) this.paintedMinute = minute;
      this.tell();
    } catch (err) {
      console.error('[park] frame failed', err);
      this.schedule(1000);
      return;
    }
    // under a hand the clock runs with the display, painted or not: the first pull knows its time
    this.flowing = this.held || this.wish !== null || this.lively();
    this.slowly = !this.flowing && this.stirs();
    later.moves(this, this.held || (!this.gpu.lost && (this.orbit.busy || this.softLeft > 0)));
    const fps = this.pace(this.now());
    this.rested = !this.flowing && fps === 0;
    this.planned = this.flowing ? 0 : 1 / (fps || 1);
    this.schedule(this.planned * 1000);
    this.lookAgain();
  }
  /** the card is far behind: when it is done with this picture, and how long the next one waits for the rest of the window */
  private lookAfter(): void {
    const there = this.gpu.mark(true);
    later.slow = true;
    this.breath.painted(performance.now(), () => this.gpu.lost || there());
    const look = (): void => {
      if (!this.destroyed && !this.breath.look(performance.now())) setTimeout(look, LOOK_MS);
    };
    setTimeout(look, LOOK_MS);
  }
  private readonly breath = new Breath();
  /** when the next picture was to come after the last one, s */
  private planned = 0;
  /**
   * Less than `cap` allows has passed since the last picture, and the island does not move. The timer
   * ends a little before its time, and a quick display has pictures in between: those are let go by,
   * so the pictures come evenly, a little fewer rather than more. The ms is for the unsteady clock.
   */
  private early(ts: number): boolean {
    const { cap } = this;
    return cap !== undefined && !this.island && !this.passing && !this.wish && !this.lively() && ts - this.shownAt < 1000 / cap - 1;
  }
  /** a hand is on the island, still or not */
  private held = false;
  /** when a movement was asked for that no picture shows yet, ms */
  private wishedAt = 0;
  /** after the last picture something was still on its way, at the rate of `cap` */
  private slowly = false;
  /** … or nothing at all moved: the clock is looked at once a second */
  private rested = false;
  /** the last tick painted something */
  private drew = false;
  /** something moves by itself: people, crowns, words */
  private stirs(): boolean {
    return this.fading || this.gliding || this.sim.moving;
  }
  /**
   * Something moves that the eye follows: every picture of the display counts. That is the island
   * everywhere; what moves by itself only where no `cap` slows it down (with a step in every second
   * picture somebody who walks would jerk).
   */
  private lively(): boolean {
    return !this.gpu.lost && (this.orbit.busy || this.softLeft > 0 || (this.cap === undefined && this.stirs()));
  }
  /** frames per second this moment is worth besides that; 0: nothing moves */
  private pace(now: number): number {
    if (this.gpu.lost) return 0;
    const { cap } = this;
    if (cap && this.stirs()) return cap;
    if (this.sim.moving) return WALK_FPS;
    // one more picture when the camera has come to rest, or for a thing that waits for it
    if (this.passing || this.coming.size || this.unhung) return 30;
    if (this.reduced) return 0;
    const life = this.sim.life(now);
    if (life === 'none') return 0;
    if (life === 'slow') return this.widget ? 2 : 4;
    if (this.focusMode && !this.someoneWaits()) return 0;
    return Math.min(cap ?? 30, this.widget ? 8 : AMBIENT_FPS);
  }
  private someoneWaits(): boolean {
    for (const a of this.sim.actors.values()) if (needsMe(a.level)) return true;
    return false;
  }
  /** the page shows whether this is the main view */
  private tell(): void {
    const { home } = this.orbit;
    if (home === this.home) return;
    this.home = home;
    this.emit('view', home);
  }
  /** what is heard of the park itself: only while it is the window in front, and the pond only from near it */
  private listenTo(): void {
    if (this.widget) return;
    const here = this.sound.enabled && !this.paused && !this.destroyed && this.sim.watching && !this.quiet();
    if (!here) return this.sound.around(0, 0);
    const { cam, scale, x, y } = this.view;
    const { r, u } = cam;
    // how far the middle of the picture is from the pond (m), and how near the picture is
    const dx = POND.x * r[0] + POND.z * r[2] - x;
    const dy = POND.x * u[0] + POND.z * u[2] - y;
    const near = clamp((scale / this.orbit.fit() - 1) / 1.6, 0, 1);
    const far = clamp(1 - (Math.hypot(dx, dy) - 1.5) / 6, 0, 1);
    this.sound.around(0.16 + 0.84 * clamp(this.sim.breeze(0, 0), 0, 1), 0.12 + 0.88 * near * far);
  }
  private quiet(): boolean {
    return this.reduced || this.focusMode;
  }
  /** a crown becomes thin or whole again, a thing comes through; words glide */
  /** no glides: with less motion, and while nobody watches, unless a hand is over the island or turns it */
  private get atOnce(): boolean {
    return this.reduced || (this.sim.asleep && this.hovered === null && !this.passing && !this.orbit.busy);
  }
  private fading = false;
  private gliding = false;
  /** `dt` s for the people, `flow` s for everything the eye follows */
  private advance(dt: number, flow = dt): void {
    const now = this.now();
    if (Math.floor(localHour(now)) !== this.presenceHour) this.sync();
    // the park lets go of somebody itself, as when their session ends: they are on their way down, and out of the hand
    if (this.down?.lifts && this.down.on!.a.air?.to !== null) this.putDown();
    const hand = this.down?.lifts ? this.at(this.down.x, this.down.y) : null;
    // the hand is where it is on the picture that comes now: that one first, if the wheel turns or the island still comes to rest
    if (hand) {
      this.orbit.step(flow);
      this.carry(...hand);
    }
    if (!this.widget) this.sim.face(this.orbit.yaw, this.reduced);
    this.sim.step(dt, now, this.quiet());
    this.listenTo();
    if (this.reduced) this.sim.settle();
    this.landing();
    this.note();
    // … and they are at another height now
    if (hand) this.carry(...hand);
    else {
      // whoever is still in the air is not followed: first they come down
      const f = this.followId ? this.inside(this.followId) : undefined;
      if (f && !f.air) this.orbit.follow(f.x, LOOK_AT, f.z, dt);
      this.orbit.step(flow);
    }
    this.fading = false;
    this.veils.start();
    for (const a of this.sim.actors.values())
      if (!a.outside && this.veils.add(a, flow, this.view.cam, a.x, a.y + (a.pose[P.hipY]! + FACE) * a.scale, a.z, this.atOnce)) this.fading = true;
    this.posts.length = 0;
    this.sim.signs(this.posts);
    for (const b of this.posts) if (this.veils.add(`${b.text}|${b.x}|${b.z}`, flow, this.view.cam, b.x, b.y, b.z, this.atOnce)) this.fading = true;
    this.veils.end();
    this.unsigned.go(this.posing ? 1 : 0);
    if (this.reduced) this.unsigned.set(this.unsigned.goal);
    if (this.unsigned.step(flow, 0.01)) this.fading = true;
    for (const [key, s] of this.coming) {
      if (s.step(flow, 0.01)) this.fading = true;
      else if (s.goal === 0) this.coming.delete(key);
    }
    this.flowBy += flow;
    this.softLeft = Math.max(0, this.softLeft - flow);
  }
  /** s since the words were last put in their places */
  private flowBy = 0;
  step(ms: number): void {
    for (let left = ms / 1000; left > 1e-6; left -= 1 / 30) this.advance(Math.min(left, 1 / 30));
    this.paint(true);
    this.tell();
  }

  /** whether the camera moved since the last picture, or a moment ago; `rest`: take it as resting */
  private underWay(rest: boolean): boolean {
    const v = this.view;
    const s = this.seen;
    const now = performance.now();
    const other = v.x !== s.x || v.y !== s.y || v.scale !== s.scale || v.cam !== s.cam;
    if (other) this.slid = true;
    if (rest) this.movedAt = -1e9;
    else if (other) this.movedAt = now;
    s.x = v.x;
    s.y = v.y;
    s.scale = v.scale;
    s.cam = v.cam;
    return now - this.movedAt < (this.down ? HELD_MS : REST_MS);
  }
  /** the model of a small thing; null: it is not there yet, and nothing is made while the island moves */
  private propOf(kind: PropKind, tint: number, make = true): GpuMesh | null {
    let all = this.propGpu.get(kind);
    if (!all) this.propGpu.set(kind, (all = []));
    const i = Math.abs(Math.trunc(tint) || 0) % PROP_TINTS[kind].length;
    if (!make) return all[i] ?? null;
    return (all[i] ??= this.gpu.mesh(propMesh(kind, i)));
  }
  /** the photos on the line, by id */
  private readonly photoGpu = new Map<string, GpuMesh>();
  private readonly photoDraw: Drawable[] = PHOTO_LINE.map((p) => ({ mesh: null as unknown as GpuMesh, model: trs(p.x, p.y, p.z, p.yaw) }));
  /** they hang there as they are; a model that is missing is made while the island stands, one in a picture */
  /** photos on the line that still wait for their model: a picture each */
  private unhung = false;
  private hang(list: Drawable[]): void {
    let made = false;
    this.sim.photos.forEach((p, i) => {
      const d = this.photoDraw[i];
      let mesh = this.photoGpu.get(p.id);
      if (!mesh && d && !made && !this.flowing) {
        made = true;
        this.photoGpu.set(p.id, (mesh = this.gpu.mesh(photoCardMesh(bytesOf(p.thumb)))));
      }
      if (mesh && d) {
        d.mesh = mesh;
        list.push(d);
      }
    });
    this.unhung = this.sim.photos.some((p, i) => this.photoDraw[i] !== undefined && !this.photoGpu.has(p.id));
  }
  /** things that had no model in a movement, by kind and colour: how much of them is still missing, 1 … 0 */
  private readonly coming = new Map<string, Spring>();
  /** the boards of the projects are gone (1) while all stand for the photo: a bare one would stand before their legs */
  private readonly unsigned = new Spring(0, COME);
  /** how much of this thing is missing in this picture, 0 … 1; `there`: it has a model */
  private missing(p: Prop, there: boolean): number {
    if (there && !this.coming.size) return p.fade;
    const key = `${p.kind} ${p.tint}`;
    let s = this.coming.get(key);
    if (!there) {
      if (!s) this.coming.set(key, new Spring(1, COME));
      return 1;
    }
    if (!s) return p.fade;
    if (this.reduced) s.set(0);
    else s.go(0);
    if (s.busy) this.fading = true;
    return Math.max(p.fade, s.at);
  }
  /** everything that moves by itself, small things included */
  private things(): Drawable[] {
    const { list } = this;
    list.length = 0;
    for (const a of this.sim.actors.values()) {
      if (a.outside) {
        // all of them would stand in one spot; what they look like is made while they wait
        this.meshOf(a, true);
        continue;
      }
      let f = this.figures.get(a);
      if (!f || f.look !== this.dressed) {
        const mesh = this.meshOf(a, this.flowing);
        if (mesh) {
          if (!f) this.figures.set(a, (f = { mesh, model: new Float32Array(16), bones: new Float32Array(16 * MAX_BONES), shadow: true, look: this.dressed }));
          f.mesh = mesh;
          f.look = this.dressed;
        } else if (!f) continue;
      }
      setBones(f.bones, a.pose);
      trs(a.x, a.y, a.z, a.yaw, 0, 0, a.scale, a.scale, f.model);
      f.ghost = a.level === 'unconfirmed' ? 1 : 0;
      // on the way in through the gate and out by the way out
      f.fade = a.wash;
      list.push(f);
    }
    this.props.length = 0;
    this.sim.props(this.props);
    let i = 0;
    for (const p of this.props) {
      if (p.fade >= 1) continue;
      const mesh = this.propOf(p.kind, p.tint, !this.flowing);
      const fade = Math.max(this.missing(p, mesh !== null), p.kind === 'sign' ? this.unsigned.at : 0);
      if (!mesh || fade >= 1) continue;
      let d = this.propDraw[i];
      if (!d) this.propDraw.push((d = { mesh, model: new Float32Array(16) }));
      i++;
      d.mesh = mesh;
      // a flag is thin cloth: from its own side it would be a line, so it turns on its stick with whoever looks
      const yaw = p.kind === 'flag' || p.kind === 'sign' ? p.yaw + this.orbit.yaw : p.yaw;
      trs(p.x, p.y, p.z, yaw, p.pitch, p.roll, p.scale, p.tall || p.scale, d.model);
      d.shadow = CASTS.has(p.kind);
      d.mat = p.kind === 'rug';
      d.fade = fade;
      list.push(d);
    }
    this.hang(list);
    // at rest everything has its model: whoever still waits is a thing that has gone
    if (!this.flowing) for (const [key, s] of this.coming) if (s.goal === 1) this.coming.delete(key);
    return list;
  }

  /** `rest`: a finished picture, wherever the camera is on its way to */
  private paint(rest = false): void {
    if (this.destroyed) return;
    this.paintedAt = performance.now();
    const list = this.things();
    const moving = this.underWay(rest);
    if (moving && !this.passing) this.rate.begin();
    // where everything stands now is where the words belong
    if (!moving && this.passing) this.news = true;
    if (moving || rest) this.softLeft = 0;
    else if (this.passing && this.how.share! < 0.995) this.keepSoft();
    this.passing = this.how.moving = moving;
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / (this.w * this.h)));
    this.how.share = moving ? this.rate.share : 1;
    const [gw, gh] = [Math.max(1, Math.round(this.w * k)), Math.max(1, Math.round(this.h * k))];
    const v = this.view;
    const o = this.scaled;
    o.x = v.x;
    o.y = v.y;
    o.cam = v.cam;
    o.scale = v.scale * k;
    o.dpr = v.dpr * k;
    this.how.sway = this.sim.blows ? this.swaying() : null;
    const part = this.gpu.render(gw, gh, o, list, this.how);
    // before the page canvas takes it over: the card does not change its work once more for the mark
    if (this.portrayed.length && moving) this.weigh();
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    if (part) {
      // the whole picture is replaced, also where it is empty
      c.globalCompositeOperation = 'copy';
      c.drawImage(this.gpu.canvas, 0, gh - part.h, part.w, part.h, 0, 0, this.w, this.h);
      c.globalCompositeOperation = 'source-over';
    } else {
      c.clearRect(0, 0, this.w, this.h);
      if (!this.widget) {
        c.fillStyle = PAPER;
        c.fillRect(0, 0, this.w, this.h);
      }
    }
    // the largest widget is read from further away
    const d = v.dpr * (this.widget && typeof this.scaleOpt === 'number' && this.scaleOpt >= 3 ? 1.2 : 1);
    this.gliding = this.tags.step(this.flowBy, d, this.news, rest || this.atOnce, rest);
    this.tags.draw();
    this.remind(this.tags.next);
    if (this.softLeft > 0) {
      const u = this.softLeft / SHARPEN;
      c.globalAlpha = u * u * (3 - 2 * u);
      c.drawImage(this.soft!, 0, 0);
      c.globalAlpha = 1;
    }
    this.flowBy = 0;
    this.asked = this.news = this.island = false;
    if (!this.refining && this.tags.coarse) {
      this.refining = true;
      later.add(this.refine(), true);
    }
    if (part && !this.warmed) {
      this.warmed = true;
      whenIdle(() => this.warm());
    }
  }
  /**
   * What is written changes at `at` (epoch ms) without anything else happening: a name under the pointer
   * comes or goes, a word about a change has had its time. One picture then, and none until then.
   */
  private remind(at: number): void {
    if (at === this.remindAt) return;
    this.remindAt = at;
    if (this.reminder) clearTimeout(this.reminder);
    this.reminder = null;
    if (at === Infinity) return;
    this.reminder = setTimeout(() => {
      this.reminder = null;
      // a clock that stands (a test's, a picture's) has not come there: the same time is not asked for again
      if (this.destroyed || this.now() < at) return;
      this.remindAt = Infinity;
      this.wake();
    }, Math.max(0, at - this.now()) + 1);
  }
  private reminder: ReturnType<typeof setTimeout> | null = null;
  private remindAt = Infinity;
  /** all stand for the photo: nothing is written on the boards, as on the photo itself */
  get posing(): boolean {
    return this.former !== null;
  }
  /** the words as they are on their way: painted before the first gesture, and new ones as they come */
  private *refine(): Chore {
    if (!this.destroyed) yield* this.tags.refining();
    this.refining = false;
  }
  private refining = false;
  /** the last picture in motion, over the sharp one until that has come through */
  private soft: HTMLCanvasElement | null = null;
  private softLeft = 0;
  private keepSoft(): void {
    const s = (this.soft ??= document.createElement('canvas'));
    if (s.width !== this.w || s.height !== this.h) [s.width, s.height] = [this.w, this.h];
    const c = s.getContext('2d');
    if (!c) return;
    c.globalCompositeOperation = 'copy';
    c.drawImage(this.canvas, 0, 0);
    this.softLeft = SHARPEN;
  }
  /** what a wind moves, in the order the card has it: where it is asked, how far it goes with all its might (m), from which height, and one over the way up from there */
  private loose!: readonly (readonly [x: number, z: number, far: number, foot: number, up: number])[];
  private readonly sway = new Float32Array(4 * 32);
  private swaying(): Float32Array {
    this.loose.forEach(([x, z, far, foot, up], i) => {
      const w = this.sim.breeze(x, z) * far;
      this.sway.set([w * BLOWS[0], w * BLOWS[1], foot, up], i * 4);
    });
    return this.sway;
  }
  /** what a movement needs has been made, or is about to be */
  private warmed = false;
  /** the first gesture finds everything made: a picture in motion, drawn once unseen, and all small things */
  private warm(): void {
    if (this.destroyed || this.gpu.lost) return;
    const list = this.things();
    if (list[0]) list.push({ ...list[0], fade: 0.5 });
    const thin = this.veils.thin.map((t) => ({ n: 1, holes: t.holes }));
    this.gpu.render(this.gpu.canvas.width, this.gpu.canvas.height, this.scaled, list, { moving: true, thin, paper: this.how.paper, unseen: true });
    // whoever comes in new clothes only needs their colours then
    later.add(bodies());
    const kinds = Object.keys(PROP_TINTS) as Prop['kind'][];
    const next = (): void => {
      if (this.destroyed || this.gpu.lost) return;
      const kind = kinds.pop();
      if (!kind) return;
      for (let tint = 0; tint < PROP_TINTS[kind].length; tint++) this.propOf(kind, tint);
      whenIdle(next);
    };
    next();
  }
  private readonly scaled: ViewState = { x: 0, y: 0, scale: 1, dpr: 1 };

  /** the painted head of somebody; null until it is there */
  faceOf(a: Actor): HTMLImageElement | null {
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
    return this.tags.at(x, y);
  }
  /** the ground plane where the point under a device px is `up` m above it */
  private under(sx: number, sy: number, up: number): [number, number] {
    return this.orbit.ground(sx, sy + up * this.view.cam.u[1] * this.view.scale);
  }
  /** somebody whose body is pressed, and where; null: this press lifts nobody */
  private grip(e: PointerEvent): Grip | null {
    if (this.widget || this.former || e.button !== 0 || e.shiftKey) return null;
    const [sx, sy] = this.at(e.clientX, e.clientY);
    const h = this.tags.at(sx, sy);
    const a = h && !h.bubble && !h.away ? this.inside(h.id) : undefined;
    if (!a) return null;
    const feet = this.orbit.toScreen(a.x, a.y, a.z)[1];
    const up = clamp((feet - sy) / this.view.cam.u[1] / this.view.scale, ...HOLDS);
    const [x, z] = this.under(sx, sy, a.y + up);
    return { a, up, x: a.x - x, z: a.z - z };
  }
  /** whoever is in the hand is under it, at the height they have now, also where they hang out over the edge */
  private carry(sx: number, sy: number): void {
    const on = this.down?.on;
    if (!on) return;
    const [x, z] = this.under(sx, sy, on.a.y + on.up);
    this.sim.carry(...reach(this.sim.map, this.view.cam, this.orbit.ground(sx, sy), [x + on.x, z + on.z]), true);
  }
  /** the drag began on somebody, and up they go; whoever cannot be lifted leaves it to the island */
  private lift(g: Grab): void {
    const a = g.on?.a;
    if (!a || this.sim.actors.get(a.id) !== a || !this.sim.lift(a.id)) return;
    g.lifts = true;
    // the island was only touched, and whoever the camera goes along with has to wait
    this.orbit.forget();
    this.orbit.pause();
  }
  /**
   * Whoever is in the hand comes down, whatever has ended it; false: nobody is. The island had no part
   * in it: it does not roll on. Nor does it turn if the button is still down: the rest of that press is
   * for nobody.
   */
  private putDown(): boolean {
    const g = this.down;
    if (!g?.lifts) return false;
    this.down = null;
    this.held = false;
    this.sim.drop(this.viewer);
    if (this.canvas.hasPointerCapture?.(g.id)) this.canvas.releasePointerCapture(g.id);
    this.cursor();
    this.wake();
    return true;
  }
  private onIsland(e: { clientX: number; clientY: number }): boolean {
    const [x, z] = this.orbit.ground(...this.at(e.clientX, e.clientY));
    return edge(this.sim.map, x, z) <= 1.02;
  }
  /** what is under the pointer: a person or their bubble, a thing that can be touched, the ground; null beside the island */
  pick(clientX: number, clientY: number): Picked | null {
    return this.find(clientX, clientY, false);
  }
  /** `rests`: … that does not move: words that only pass there do not count */
  private find(clientX: number, clientY: number, rests: boolean): Picked | null {
    const [sx, sy] = this.at(clientX, clientY);
    const h = this.tags.at(sx, sy, rests);
    if (h) return { kind: 'person', id: h.id, bubble: h.bubble, delivered: h.delivered };
    this.touchList.length = 0;
    this.sim.touches(this.touchList);
    const { cam } = this.view;
    const [x, z] = this.orbit.ground(sx, sy);
    let best: Touch | null = null;
    let nearest = -Infinity;
    let water: Touch | null = null;
    // something to sit on is what is clicked only where nothing else is: a basket stands on its blanket
    let perch: Touch | null = null;
    let nearer = -Infinity;
    for (const t of this.touchList) {
      if (t.kind === 'pond') {
        water = t;
        continue;
      }
      if (t.kind === 'perch') {
        const near = this.inBall(t, sx, sy) ? this.orbit.near(t.x, t.z, t.y) : -Infinity;
        if (near > nearer) [perch, nearer] = [t, near];
        continue;
      }
      let near: number;
      if (t.kind === 'tree') {
        const y = this.trees[t.index]!.meets(cam, x, z);
        if (y === null) continue;
        near = this.orbit.near(x + (cam.f[0] / cam.f[1]) * y, z + (cam.f[2] / cam.f[1]) * y, y);
      } else {
        if (!this.inBall(t, sx, sy)) continue;
        near = this.orbit.near(t.x, t.z, t.y);
      }
      if (near <= nearest) continue;
      nearest = near;
      best = t;
    }
    best ??= perch;
    if (best) return { kind: 'touch', touch: best, x: best.x, z: best.z };
    // the water lies under everything else, and ends where the bank begins
    if (water && Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) <= 1) return { kind: 'touch', touch: water, x, z };
    return edge(this.sim.map, x, z) <= 1 ? { kind: 'ground', x, z } : null;
  }
  /** a point of the picture is on the ball around a thing */
  private inBall(t: Touch, sx: number, sy: number): boolean {
    const [px, py] = this.orbit.toScreen(t.x, t.y, t.z);
    return Math.hypot(px - sx, py - sy) <= t.r * this.view.scale;
  }
  /**
   * What a click is for: what `pick()` finds. Only a duck swims on between two taps of a hand that stays
   * where it is: what is there now, the water, the bank or the other duck, is still the first one.
   */
  private meant(e: PointerEvent): Picked | null {
    const on = this.pick(e.clientX, e.clientY);
    const was = this.tapped;
    if (!was || on?.kind === 'person' || performance.now() - was.at > TAPS_MS) return on;
    const [x, y] = this.at(e.clientX, e.clientY);
    if (Math.hypot(x - was.x, y - was.y) > was.r) return on;
    const duck = this.touchList.find((t) => t.kind === 'duck' && t.index === was.index);
    return duck ? { kind: 'touch', touch: duck, x: duck.x, z: duck.z } : on;
  }
  /** a click on a thing: it answers, or nothing happens. The page hears only of the pile, and whoever is chosen stays chosen */
  private touch({ touch, x, z }: Extract<Picked, { kind: 'touch' }>, e: PointerEvent): void {
    if (touch.kind === 'folders') {
      // the page opens it, and it has been looked at: the next state takes the folder away
      const id = this.sim.topFolder;
      if (id) this.emit('openDelivery', id);
      return;
    }
    if (touch.kind === 'duck') {
      const [sx, sy] = this.at(e.clientX, e.clientY);
      this.tapped = { index: touch.index, x: sx, y: sy, r: touch.r * this.view.scale, at: performance.now() };
    }
    if (!this.shown(this.sim.touch(touch.kind, touch.index, x, z)) || touch.kind !== 'photo') return;
    const id = this.sim.takePhotoId();
    if (id) this.emit('openPhoto', id);
  }
  /** `yes`: something came of it, and the next picture shows it */
  private shown(yes: boolean): boolean {
    if (yes) this.wake();
    return yes;
  }
  /**
   * The ground this press may send me to. None while somebody is chosen (it only lets go of them) or the
   * island moves (it only stops it), none while I stand for the photo, and none for the hand that moves it
   * aside.
   */
  private wayTo(e: PointerEvent): { x: number; z: number } | null {
    if (this.widget || this.former || this.down || e.button !== 0 || e.shiftKey || this.selected || this.orbit.rolling) return null;
    const on = this.pick(e.clientX, e.clientY);
    return on?.kind === 'ground' ? on : null;
  }
  /** during the photo only this answers a click: the words, or the head at the edge, of somebody who waits for the user */
  private asks(h: Hit | null): h is Hit {
    return h !== null && (h.bubble || h.away) && this.sim.actors.get(h.id)?.level === 'waiting';
  }
  private setOver(over: boolean): void {
    if (over === this.over) return;
    this.over = over;
    this.emit('pointerOverContent', over);
  }
  /** `again`: they are told also when it is who it was */
  private setHover(id: AgentId | null, again = false): void {
    const same = id === this.hovered;
    if (same && !(again && id)) return;
    this.hovered = id;
    this.cursor();
    this.emit('hover', id && this.agentId(id));
    if (same) return;
    this.wake();
    if (this.resting) clearTimeout(this.resting);
    this.resting = null;
    if (id && !this.widget) this.rests(NOTICE_MS);
  }
  /** the pointer rests on somebody for a while: they look up. Once each time it comes to them, and no picture is made for the waiting */
  private rests(ms: number): void {
    this.resting = setTimeout(() => {
      this.resting = null;
      const left = NOTICE_MS - (performance.now() - this.movedOn);
      if (this.destroyed || !this.hovered || this.down) return;
      if (left > 5) this.rests(left);
      else if (this.sim.notice(this.hovered, this.viewer)) this.wake();
    }, ms);
  }
  private resting: ReturnType<typeof setTimeout> | null = null;
  /** when the pointer last moved over the picture (performance.now) */
  private movedOn = 0;
  /** where the pointer is on the picture, for the words */
  hand(): readonly [number, number] | null {
    const p = this.pointer;
    return p && this.at(p.clientX, p.clientY);
  }
  /**
   * The pointer has not moved, but what is under it may be somebody else: asked once the island stands,
   * and from then on until all words hang where they belong. Whoever is pointed at says more, and the
   * others make room: that is asked about as well, but only so often, or it could go on for ever.
   */
  private lookAgain(): void {
    const pile = this.sim.topFolder !== null;
    if (pile !== this.pile) this.doubt();
    this.pile = pile;
    if (this.passing || this.held || !(this.slid || this.unsure)) return;
    const at = this.hand();
    if (this.slid) {
      this.slid = false;
      this.doubt();
      this.look('stands');
    } else if (at && this.gliding && this.tags.soonAt(...at)) return;
    else if (this.look('settled') && --this.answers === 0) this.unsure = false;
    else if (!this.gliding && !this.asked && !this.goesOn()) this.unsure = false;
  }
  /** whoever is pointed at is there for a moment only: they walk, or will, as after they were put down */
  private goesOn(): boolean {
    const a = this.hovered && this.inside(this.hovered);
    return !!a && (a.v > 0 || !a.spot);
  }
  private doubt(): void {
    this.unsure = true;
    this.answers = ANSWERS;
  }
  /** who and what is under the pointer: it has moved; or the picture under it has come to rest, or the words have. True: somebody else */
  private look(why: 'moved' | 'stands' | 'settled' = 'moved'): boolean {
    const p = this.pointer;
    if (!p) return false;
    const was = this.hovered;
    const again = why === 'stands';
    const rests = why !== 'moved';
    // a hand that let go beside the canvas, or a card that opened over it: no word of that comes before the next move
    if (rests && document.elementFromPoint(p.clientX, p.clientY) !== this.canvas) this.leave();
    else if (this.widget) {
      const [x, y] = this.at(p.clientX, p.clientY);
      const h = this.tags.at(x, y, rests);
      this.setHover(h?.id ?? null, again);
      this.setOver(h !== null || this.onIsland(p));
    } else {
      const on = this.find(p.clientX, p.clientY, rests);
      this.overThing = this.former ? this.asks(this.tags.at(...this.at(p.clientX, p.clientY), rests)) : on?.kind === 'touch';
      this.setHover(on?.kind === 'person' ? on.id : null, again);
      this.cursor();
    }
    const other = this.hovered !== was;
    if (other && !rests) this.doubt();
    return other;
  }
  private leave(): void {
    this.pointer = null;
    this.overThing = false;
    this.setHover(null);
    this.cursor();
    if (this.widget) this.setOver(false);
  }
  private cursor(): void {
    const as = this.down?.drag && !this.widget ? 'grabbing' : (this.hovered && !this.former) || this.overThing ? 'pointer' : '';
    if (this.canvas.style.cursor !== as) this.canvas.style.cursor = as;
  }
  private agentId(id: AgentId): AgentId | null {
    return id === ME_ID || staffIdOfResident(id) !== null ? null : id;
  }
  private bindInput(): void {
    const el = this.canvas;
    if (!this.widget && el.tabIndex < 0) el.tabIndex = 0;
    this.listen<PointerEvent>(el, 'pointermove', (e) => {
      this.pointer = { clientX: e.clientX, clientY: e.clientY };
      // somebody watches closely (no picture is made for it)
      this.sim.attend(this.now(), this.viewer);
      this.movedOn = performance.now();
      const g = this.down;
      if (g && g.id === e.pointerId) {
        // the button went up where nobody told us, or while another one stays down: that is no `pointerup`
        if (!(e.buttons & (g.button === 2 ? 2 : 1))) {
          // the menu of a right button comes after it, and only if it did not pull
          if (g.button === 2) this.noMenu = g.drag;
          this.menu = null;
          this.letDown(e.timeStamp);
        } else if (this.dragged(g, e)) return;
      }
      this.look();
    });
    this.listen<PointerEvent>(el, 'pointerleave', () => this.leave());
    // wherever it goes down: a press on a card over the park is not the first half of a double click on the lawn
    this.listen<PointerEvent>(window, 'pointerdown', () => (this.met = [this.met[1], null]), { capture: true });
    this.listen<PointerEvent>(el, 'pointerdown', (e) => {
      this.noMenu = false;
      this.endSwipe(e.timeStamp);
      this.sent.press(this.wayTo(e));
      if (this.down || (e.button !== 0 && (e.button !== 2 || this.widget))) return;
      const [x, y] = [e.clientX, e.clientY];
      this.down = { id: e.pointerId, x, y, x0: x, y0: y, at: e.timeStamp, pan: e.button === 2 || e.shiftKey, on: this.grip(e), button: e.button, drag: false, lifts: false };
      // the hand is on it: whatever it was doing, it comes to rest in it
      if (!this.widget) this.grab();
    });
    // right after it, and only this one is told whether it is the second of two
    this.listen<MouseEvent>(el, 'mousedown', (e) => this.sent.counted(e.detail));
    this.listen<PointerEvent>(window, 'pointercancel', (e) => {
      this.menu = null;
      this.letDown(e.timeStamp);
    });
    this.listen<PointerEvent>(el, 'lostpointercapture', (e) => {
      if (e.pointerId === this.down?.id) this.putDown();
    });
    this.listen<Event>(window, 'blur', (e) => {
      // in the park also a press that has not moved yet: nobody is to be lifted by it later
      if (this.down && (this.down.drag || !this.widget)) this.letDown(e.timeStamp);
      this.held = false;
    });
    this.listen<PointerEvent>(window, 'pointerup', (e) => {
      const g = this.down;
      if (!g || e.button !== g.button) return;
      this.letDown(e.timeStamp);
      if (g.button === 2) {
        this.noMenu = g.drag;
        if (this.menu && !g.drag) this.openMenu(this.menu.x, this.menu.y);
        this.menu = null;
        return;
      }
      if (g.drag) return;
      const h = this.hit(e);
      const on = this.meant(e);
      this.met = [this.met[0], on?.kind ?? 'beside'];
      this.sent.letGo(on?.kind === 'ground' && e.target === el ? on : null);
      if (this.former) {
        // the page ends the photo with it
        if (this.asks(h)) this.emit('select', h.id);
        return;
      }
      if (h?.away) {
        this.goTo(h.id);
        return;
      }
      if (on?.kind === 'touch') {
        this.touch(on, e);
        return;
      }
      const staff = h ? staffIdOfResident(h.id) : null;
      if (staff !== null) this.emit('openStaff', staff);
      else if (h?.bubble && h.delivered) this.emit('openDelivery', h.id);
      else {
        const had = this.selected;
        this.choose(h ? this.agentId(h.id) : null);
        // nobody was chosen and nobody is: that is no news. The widget is told all the same, its cards close with it
        if (had || this.selected || this.widget) this.emit('select', this.selected);
      }
    });
    this.listen<MouseEvent>(el, 'dblclick', (e) => {
      const [first, second] = this.met;
      if (!this.widget && !(first && second)) return;
      const h = this.hit(e);
      if (h?.away) return;
      const id = h && this.agentId(h.id);
      if (id && !this.former) {
        this.approach(id);
        this.emit('activate', id);
      } else if (this.widget ? !h && this.onIsland(e) : bare(first) && bare(second)) this.resetView();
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
        e.preventDefault();
        if (this.fingers(e)) return;
        // lines and pages of an old wheel, as px
        let by = clamp(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 240 : 1), -240, 240);
        // macOS makes a slow notch 4 px long and a fast one as long as it likes: none does less than elsewhere
        if (this.reader && !e.ctrlKey) by = Math.sign(by) * Math.max(Math.abs(by), WHEEL.notch);
        if (this.widget) {
          // the small island has one size: its wheel turns it
          this.turnBy(by * WHEEL.turn * DEG);
          return;
        }
        const k = Math.exp(-by * (e.ctrlKey ? WHEEL.pinch : WHEEL.size));
        const [x, y] = this.at(e.clientX, e.clientY);
        // on the way to all of them it is a step from the size they are going to have, as with the button
        if (this.setOut && !this.broken) this.fly({ scale: this.getScale() * k });
        // a touchpad sends many small steps: they are the movement itself
        else this.orbit.zoomBy(k, x - this.w / 2, this.h / 2 - y, Math.abs(by) < WHEEL.fine);
        this.scaleOpt = this.getScale();
        this.aimed(this.scaleOpt);
        this.flow();
      },
      { passive: false }
    );
    if (this.widget) return;
    // also when nothing has the focus: then nobody else wants the arrows
    this.listen<KeyboardEvent>(window, 'keydown', (e) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      if (e.target !== el && e.target !== document.body) return;
      e.preventDefault();
      this.orbit.turnBy((e.key === 'ArrowRight' ? -KEY_TURN : KEY_TURN) * DEG, 0, e.repeat ? KEY_AHEAD * DEG : Infinity);
      this.flow();
    });
  }
  /** tells the events of a touchpad from those of a wheel; null: they are all a wheel's (every system but macOS) */
  private readonly reader: WheelReader | null;
  /** two fingers are on the island: the next look whether they still move it */
  private swipe: ReturnType<typeof setTimeout> | null = null;
  /** … they have stopped, and it comes to rest under them */
  private stopped = false;
  /** a wheel event that is a touchpad's own and no zoom: the island is taken along and let go of. False: it goes on as a wheel's */
  private fingers(e: WheelEvent): boolean {
    const kind = this.reader?.read(e as WheelEvent & { wheelDeltaX: number; wheelDeltaY: number; momentum?: boolean }) ?? 'wheel';
    // the system's roll is not the island's: it has its own, from the speed it was let go with
    if (kind !== 'swipe') this.endSwipe(e.timeStamp);
    if (kind === 'wheel') return false;
    if (kind === 'pinch') return this.widget;
    if (kind === 'tap') this.resetView();
    // a hand is on it already
    if (kind !== 'swipe' || this.down) return true;
    // (after a stop a button may have sent it somewhere else)
    if (!this.swipe || this.stopped) {
      // who is under the pointer afterwards is looked for once the island stands
      this.slid = true;
      if (!this.widget) this.setHover(null);
      this.grab();
    }
    this.stopped = false;
    this.watchSwipe();
    // the small island only turns: up and down does what its wheel does
    if (this.widget) this.pull(-(Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX), 0, SMALL_ACROSS);
    else this.pull(-e.deltaX, -e.deltaY);
    return true;
  }
  /** No event says that fingers rest, nor that they left without a push: the island stands before it is let go of, or it would roll on */
  private watchSwipe(): void {
    if (this.swipe) clearTimeout(this.swipe);
    this.swipe = setTimeout(() => {
      this.stopped = true;
      const seen = !this.paused && !document.hidden && !this.gpu.lost;
      if (seen && this.orbit.turning) this.watchSwipe();
      else this.endSwipe();
    }, STOPPED_MS);
  }
  private endSwipe(at?: number): void {
    if (!this.swipe) return;
    clearTimeout(this.swipe);
    this.swipe = null;
    this.stopped = false;
    this.release(at);
    this.wake();
  }
  /** the pointer moves with its button down; true: it is on its way with the island */
  private dragged(g: Grab, e: PointerEvent): boolean {
    if (!g.drag && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > DRAG) {
      g.drag = true;
      this.sent.pulled();
      if (!this.widget) {
        if (g.pan) {
          this.breakOff();
          this.letGo(true);
          // the few px that made it a drag are not caught up on
          [g.x, g.y] = [e.clientX, e.clientY];
        }
        // who and what is under it afterwards is looked for once the hand is off and the island stands
        this.slid = true;
        this.overThing = false;
        this.canvas.setPointerCapture?.(e.pointerId);
        this.lift(g);
        // nobody is under a hand that pulls; whoever is in it stays the one pointed at, and the page has nothing to hear
        if (!g.lifts) this.setHover(null);
      }
      this.cursor();
    }
    if (this.widget) return g.drag;
    if (g.lifts) {
      // where they are is worked out for the picture itself (`advance`)
      [g.x, g.y] = [e.clientX, e.clientY];
      this.flow();
      return true;
    }
    // the island feels the very first px; whether it was only a click shows later
    if (!g.drag && (g.pan || g.on)) return false;
    const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
    [g.x, g.y] = [e.clientX, e.clientY];
    if (g.pan) {
      this.breakOff();
      const [x, y] = this.at(e.clientX, e.clientY);
      this.orbit.pan(dx * this.view.dpr, dy * this.view.dpr, x - this.w / 2, this.h / 2 - y);
      this.aimed();
    } else this.orbit.drag(dx, dy, this.across());
    this.flow();
    return true;
  }
  /** the hand is gone, `at` ms */
  private letDown(at: number): void {
    if (this.putDown()) return;
    const g = this.down;
    this.down = null;
    this.held = false;
    this.cursor();
    if (!g || this.widget) return;
    if (!g.drag) this.orbit.forget();
    else {
      this.release(at);
      if (g.pan) {
        this.orbit.panned();
        const far = Math.hypot(g.x - g.x0, g.y - g.y0);
        this.placed = this.broken && (far > ASIDE_FAR || (far > ASIDE && at - g.at > BRIEF_MS));
      }
    }
    this.wake();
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
    if (this.swipe) clearTimeout(this.swipe);
    this.putDown();
    this.destroyed = true;
    this.sent.cancel();
    later.moves(this, false);
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.timer) clearTimeout(this.timer);
    if (this.reminder) clearTimeout(this.reminder);
    if (this.resting) clearTimeout(this.resting);
    if (this.leaveTimer) clearTimeout(this.leaveTimer);
    if (this.unseen) clearTimeout(this.unseen);
    for (const off of this.offs) off();
    this.noted();
    this.canvas.style.cursor = '';
    this.handlers.clear();
    this.sound.destroy();
    this.gpu.destroy();
  }
}

