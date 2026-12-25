/**
 * Where the viewer stands (pure): the island is held like a small model, turned around itself, and
 * looked at more closely. Turning never moves what is in the middle; the whole island fits from
 * every side; at the front it lies in the window exactly as it always did.
 *
 * Around and up it has weight, moved aside and closer it goes with the hand, and by itself it goes
 * on springs (all of it in feel.ts). Whatever moves may be taken over at any moment by anything else:
 * nothing here has a fixed length or a place it must have reached before.
 */
import { cameraOf, clamp, ELEV, FRONT, lerp, onGround, turn, type Camera } from '../render/math';
import type { ViewState } from '../render/gpu';
import { VERT } from '../render/mesher';
import { GIVE, HALF_TURN, Heavy, RATE, rubber, SMALL, Spring, STAY, TILT, TILT_SHARE, TURN, WHEEL_ENDS } from './feel';

/** m/s: faster than anybody walks */
const RUN = 4;

/** scale unit: CSS px per this many metres⁻¹ (a "world pixel" of the office is about 1/20 m) */
export const UNIT = 20;
export const PITCH_MIN = (14 * Math.PI) / 180;
export const PITCH_MAX = (68 * Math.PI) / 180;
/** closest view, CSS px per metre */
export const CLOSEST = 260;
/** furthest view, share of the size at which all of it fits */
const FURTHEST = 0.8;
/** within this much of it (logarithm) the size is bound to the furthest */
const SOFT_END = 0.02;
/** a change of the size (logarithm) that an eye can tell: about a px at the rim */
const SEEN = 0.002;
/** this far from the front (radians) the view has stepped back enough for every side */
const STEP_BACK = 0.5;
const TAU = Math.PI * 2;

/** where the camera is; `scale` as in engine/api.ts, 'auto' = the whole island */
export interface ViewPose {
  /** radians from the front, unlimited */
  yaw: number;
  /** radians looking down */
  pitch: number;
  scale: number | 'auto';
  /** the point in the middle of the picture; `y` null: the island's own middle */
  x: number;
  y: number | null;
  z: number;
}

/** how far the world reaches from its axis at each height: [radius, y] */
export type Outline = readonly (readonly [number, number])[];
export function outlineOf(models: readonly Float32Array[], step = 0.12): Outline {
  const far = new Map<number, [number, number, number]>();
  for (const v of models)
    for (let i = 0; i < v.length; i += VERT) {
      const y = v[i + 1]!;
      const r = Math.hypot(v[i]!, v[i + 2]!);
      const k = Math.floor(y / step);
      const o = far.get(k);
      if (!o) far.set(k, [r, y, y]);
      else {
        if (r > o[0]) o[0] = r;
        if (y < o[1]) o[1] = y;
        if (y > o[2]) o[2] = y;
      }
    }
  return [...far.values()].flatMap(([r, a, b]) => [[r, a] as const, [r, b] as const]);
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** how far a spring still goes that ends at 0 */
const left = (s: Spring): number => Math.abs(s.at) + Math.abs(s.speed) / s.rate;
const DEG = Math.PI / 180;

/**
 * What belongs to a tilt, as one soft curve over all of them (cubic B-spline, a value every 6 degrees).
 * The outermost point of the island is now the rim, now a crown, now the underside, and the window is
 * full now across, now up: taken as they are, the island would lurch wherever one takes over from the
 * other. The curve goes round such a corner over some ten degrees, on its safe side.
 */
const KNOT = 6 * DEG;
const LOWEST = -4 * DEG;
const KNOTS = 16;
class Curve {
  readonly at = new Float64Array(KNOTS);
  value(pitch: number): number {
    const u = clamp((pitch - LOWEST) / KNOT, 1, KNOTS - 2.001);
    const i = Math.floor(u);
    const t = u - i;
    const q = 1 - t;
    const a = this.at;
    return (q * q * q * a[i - 1]! + (3 * t * t * t - 6 * t * t + 4) * a[i]! + (3 * q * q * q - 6 * q * q + 4) * a[i + 1]! + t * t * t * a[i + 2]!) / 6;
  }
}
/** the lesser of two, but round the corner within `w` of it: a movement that meets a limit slows down into it */
const below = (v: number, limit: number, w: number): number => {
  const d = v - limit + w;
  return d <= 0 ? v : d >= 2 * w ? limit : v - (d * d) / (4 * w);
};
/** as far as it may go to either side; the last quarter of the way ever more slowly */
const within = (v: number, most: number): number => (most <= 0 ? 0 : Math.sign(v) * below(Math.abs(v), most, most / 4));
/** what is left of it beyond where `within` has come to its end */
const beyond = (v: number, most: number): number => Math.sign(v) * Math.max(0, Math.abs(v) - most * 1.25);
/** how far the middle may go (m), with the island reaching `half` from it and the window `seen`: nowhere while all of it fits, soon to nearly every edge */
const room = (half: number, seen: number): number => {
  const d = (half - seen) * 2.2;
  return d <= 0 ? 0 : below(d < 1 ? (d * d) / 2 : d - 0.5, half * 0.92, 1);
};

/** speeds, per second: size (logarithm), the middle in the world x y z, the middle on the picture plane right and up */
type Motion = readonly [number, number, number, number, number, number];
const INSTANT = 1e-4;
/** a difference of two speeds that is one, not the rounding of the sums */
const off = (a: number, b: number): number => (Math.abs(a - b) > 1e-6 ? a - b : 0);

/** room left around the island where it is not the front (m) */
const ROOM = 0.1;

export class Orbit {
  /** what the renderer takes; always up to date */
  readonly view: ViewState & { cam: Camera } = { x: 0, y: 0, scale: 40, dpr: 1, cam: FRONT };
  w = 1;
  h = 1;
  /** less motion: everything is where it should be at once */
  calm = false;
  private readonly around: Heavy;
  private readonly tilt: Heavy;

  /** the point in the middle, as it is wanted */
  private x = 0;
  private y: number | null = null;
  private z = 0;
  /** on its way there: how far off it still is (m) */
  private going = false;
  private readonly offX = new Spring(0, RATE.place);
  private readonly offY = new Spring(0, RATE.place);
  private readonly offZ = new Spring(0, RATE.place);
  private readonly offs = [this.offX, this.offY, this.offZ];
  /** the point is somebody who is followed … */
  private aim = false;
  /** … but not now: it stands where it was then (`pause`) */
  private waits = false;
  /** how fast they walk (m/s): until the next step, and in the last one at all */
  private walkX = 0;
  private walkZ = 0;
  private walks = false;
  /** pulled further aside than it may go: what the hand did beyond the end (m of the picture) … */
  private overX = 0;
  private overY = 0;
  /** … and what is left of that, and of a movement that was broken off */
  private readonly slipX = new Spring(0, RATE.back);
  private readonly slipY = new Spring(0, RATE.back);

  private zoom: number | 'auto' = 'auto';
  /** the size as it is, against the size that is wanted (natural logarithm) */
  private readonly size = new Spring(0, RATE.size);
  /** all that moves by itself */
  private readonly movers: { at: number; speed: number }[];
  /** the wheel is at it: the size it asks for (logarithm), also beyond the ends; NaN = it is not */
  private asked = NaN;
  private askedAgo = 0;
  /** the size that is on its way was chosen (`sizeTo`): a hand that holds everything else leaves it alone */
  private chosen = false;
  /** the place on the screen (px from the middle) under which nothing moves while the size changes, and the middle on its way because of it (m) */
  private readonly hold = { on: false, x: 0, y: 0, dx: 0, dy: 0 };

  private readonly wide: number;
  /** by the tilt: how far down and up the island reaches in the picture, and the size (logarithm) at which it fits */
  private readonly lo = new Curve();
  private readonly hi = new Curve();
  private readonly full = new Curve();
  /** the same size at the front */
  private front = 0;
  /** the frame of a direction */
  private readonly f = { l: 0, b: 0, r: 0, t: 0 };

  /**
   * `bounds`: the picture at the front (left, bottom, right, top); `outline`: the world seen from
   * anywhere; `fixed`: always the whole island (the widget)
   */
  constructor(
    private readonly bounds: readonly [number, number, number, number],
    outline: Outline,
    private readonly fixed = false
  ) {
    this.wide = Math.max(...outline.map((o) => o[0])) + ROOM;
    for (let i = 0; i < KNOTS; i++) {
      const s = Math.abs(Math.sin(LOWEST + i * KNOT));
      const c = Math.cos(LOWEST + i * KNOT);
      this.lo.at[i] = Math.min(...outline.map((o) => o[1] * c - o[0] * s)) - ROOM;
      this.hi.at[i] = Math.max(...outline.map((o) => o[1] * c + o[0] * s)) + ROOM;
    }
    this.around = new Heavy(fixed ? SMALL : TURN, 0);
    this.tilt = new Heavy(TILT, ELEV, PITCH_MIN, PITCH_MAX);
    this.movers = [this.around, this.tilt, this.size, ...this.offs, this.slipX, this.slipY];
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.view.dpr = dpr;
    const [l, b, r, t] = this.bounds;
    this.front = Math.log(Math.min(w / (r - l), h / (t - b)));
    for (let i = 0; i < KNOTS; i++) this.full.at[i] = Math.log(Math.min(w / this.wide / 2, h / (this.hi.at[i]! - this.lo.at[i]!)));
    this.look();
  }

  // ------------------------------------------------------------------ the picture

  /** 0 at the front, where the picture is the one it always was; 1 where the view has to do for every side */
  private aside(yaw: number, pitch: number): number {
    return smooth(clamp(Math.hypot(turn(0, yaw), pitch - ELEV) / STEP_BACK, 0, 1));
  }
  /** the part of the picture plane the island takes, from a direction */
  private frame(yaw: number, pitch: number): { l: number; b: number; r: number; t: number } {
    const f = this.f;
    const [l, b, r, t] = this.bounds;
    const k = this.aside(yaw, pitch);
    f.l = k === 0 ? l : lerp(l, -this.wide, k);
    f.b = k === 0 ? b : lerp(b, this.lo.value(pitch), k);
    f.r = k === 0 ? r : lerp(r, this.wide, k);
    f.t = k === 0 ? t : lerp(t, this.hi.value(pitch), k);
    return f;
  }
  /** device px per metre at which the whole island is in the window */
  fit(yaw = this.around.at, pitch = this.tilt.at): number {
    const k = this.aside(yaw, pitch);
    return Math.exp(k === 0 ? this.front : lerp(this.front, this.full.value(pitch), k));
  }
  /** … and in another picture of the same view, `w` × `h` px */
  fitOn(w: number, h: number): number {
    const f = this.frame(this.around.at, this.tilt.at);
    return Math.min(w / (f.r - f.l), h / (f.t - f.b));
  }
  /** px per metre, for a size as the user knows it */
  private scaleFor(zoom: number | 'auto', yaw: number, pitch: number): number {
    const fit = this.fit(yaw, pitch);
    if (zoom === 'auto' || this.fixed) return fit;
    // near its furthest it goes over softly into being a share of the whole, which changes with the tilt
    const end = Math.log(fit * FURTHEST);
    return Math.exp(-below(-Math.log(Math.min(zoom * UNIT, CLOSEST) * this.view.dpr), -end, SOFT_END));
  }
  /** px per metre that is wanted from where it looks now; beyond an end while the wheel pulls */
  private wanted(): number {
    const s = this.scaleFor(this.zoom, this.around.at, this.tilt.at);
    if (!this.wheel) return s;
    const over = this.asked - Math.log(s);
    return Math.abs(over) < 1e-9 ? s : s * Math.exp(rubber(over, GIVE.size));
  }
  private get wheel(): boolean {
    return !Number.isNaN(this.asked);
  }

  /**
   * How fast the picture moves at this moment, all causes together: the springs, the hand, and that
   * the fit and the middle of the island change while it turns. Read by letting a tenth of a
   * millisecond pass and taking it back.
   */
  private motion(): Motion {
    const { x, y, z, movers } = this;
    const at = movers.map((s) => s.at);
    this.look();
    const a = this.stand();
    movers.forEach((s, i) => (s.at = at[i]! + s.speed * INSTANT));
    this.look();
    const b = this.stand();
    movers.forEach((s, i) => (s.at = at[i]!));
    [this.x, this.y, this.z] = [x, y, z];
    this.look();
    return b.map((q, i) => (q - a[i]!) / INSTANT) as unknown as Motion;
  }
  /** size (logarithm); the middle in the world; the middle on the picture plane */
  private stand(): Motion {
    const { going, offX, offY, offZ, view, hold } = this;
    const { r, f, u } = view.cam;
    const d = hold.dy / -f[1] / u[1];
    const x = this.toX + (going ? offX.at : 0) + r[0] * hold.dx + f[0] * d;
    const z = this.toZ + (going ? offZ.at : 0) + r[2] * hold.dx + f[2] * d;
    return [Math.log(view.scale), x, (this.y ?? this.middle()) + (going ? offY.at : 0), z, view.x, view.y];
  }
  /**
   * It goes for something else: another place, another size. From where it is and as fast as it is,
   * whatever moves it at this moment: the springs make up for the difference. `rate`: of what runs
   * out where nothing leads to a place; `direct`: the size goes with the hand
   */
  private change(to: () => void, rate = RATE.hold, direct = false): void {
    const was = this.motion();
    const [size, x, y, z, vx, vy] = this.stand();
    to();
    const wanted = this.wanted();
    this.size.at = direct ? 0 : size - Math.log(wanted);
    if (Math.abs(this.size.at) < 1e-9) this.size.at = 0;
    this.keep(wanted);
    if (this.going) {
      this.offX.at = x - this.toX;
      this.offY.at = y - (this.y ?? this.middle());
      this.offZ.at = z - this.toZ;
    } else {
      this.beside(wanted);
      this.slip(this.slipX, off(vx, this.midX + this.hold.dx + this.give(this.overX, this.w)), 0, rate);
      this.slip(this.slipY, off(vy, this.midY + this.hold.dy + this.give(this.overY, this.h)), 0, rate);
    }
    this.size.speed += off(was[0], this.motion()[0]);
    // the size first: under a pointer that stays the place goes with it
    const now = this.motion();
    if (this.going) this.offs.forEach((s, i) => (s.speed += off(was[i + 1]!, now[i + 1]!)));
    else {
      this.slip(this.slipX, this.slipX.at, off(was[4], now[4]), rate);
      this.slip(this.slipY, this.slipY.at, off(was[5], now[5]), rate);
    }
  }
  private slip(s: Spring, at: number, more: number, rate: number): void {
    if (Math.abs(s.at - at) < 1e-9 && more === 0) return;
    s.at = at;
    s.speed += more;
    s.go(0, rate);
  }

  /** the picture out of all that */
  private look(): void {
    const v = this.view;
    const yaw = this.around.at;
    const pitch = this.tilt.at;
    if (v.cam.yaw !== yaw || v.cam.pitch !== pitch) v.cam = pitch === ELEV && Math.abs(turn(0, yaw)) < 1e-9 ? FRONT : cameraOf(yaw, pitch);
    const wanted = this.wanted();
    v.scale = this.size.at === 0 ? wanted : wanted * Math.exp(this.size.at);
    // where it goes is a place it can be in at the size it will have; the way there is free
    this.keep(wanted);
    v.x = this.midX;
    v.y = this.midY;
    if (this.going) {
      const { r, u } = v.cam;
      v.x += this.offX.at * r[0] + this.offZ.at * r[2];
      v.y += this.offX.at * u[0] + this.offY.at * u[1] + this.offZ.at * u[2];
    }
    this.beside(wanted);
    v.x += this.hold.dx + this.slipX.at + this.give(this.overX, this.w);
    v.y += this.hold.dy + this.slipY.at + this.give(this.overY, this.h);
  }
  private beside(wanted: number): void {
    const { hold } = this;
    const k = hold.on && this.view.scale !== wanted ? 1 / wanted - 1 / this.view.scale : 0;
    hold.dx = hold.x * k;
    hold.dy = hold.y * k;
  }
  /** the middle as it may be: on the picture plane, by how much it was beyond the end, and on the ground */
  private midX = 0;
  private midY = 0;
  private outX = 0;
  private outY = 0;
  private toX = 0;
  private toZ = 0;
  /**
   * The island never leaves the window: where the middle may be, for the one that is wanted. The wish
   * itself is kept: turned back again it is the picture it was.
   */
  private keep(scale: number): void {
    const { r, f: far, u } = this.view.cam;
    const f = this.frame(this.around.at, this.tilt.at);
    const [cx, cy] = [(f.l + f.r) / 2, (f.b + f.t) / 2];
    const mx = room((f.r - f.l) / 2, this.w / scale / 2);
    const my = room((f.t - f.b) / 2, this.h / scale / 2);
    const px = this.x * r[0] + this.z * r[2];
    const pz = this.x * u[0] + this.z * u[2];
    const py = pz + (this.y === null ? cy : this.y * u[1]);
    this.midX = cx + within(px - cx, mx);
    this.midY = cy + within(py - cy, my);
    this.outX = px - this.midX;
    this.outY = py - this.midY;
    const whole = mx < 1e-6 && my < 1e-6 && !this.going;
    // all of it is in the window: from now on its own middle, whatever the tilt
    if (whole) this.y = null;
    const d = (this.midY - pz - (this.y === null ? cy : this.y * u[1])) / -far[1] / u[1];
    this.toX = this.x - r[0] * this.outX + far[0] * d;
    this.toZ = this.z - r[2] * this.outX + far[2] * d;
    if (whole) [this.x, this.z] = [this.toX, this.toZ];
  }
  private give(over: number, window: number): number {
    return over === 0 ? 0 : (rubber((over * this.view.scale) / window, GIVE.place) * window) / this.view.scale;
  }
  /** move the middle along the ground so that the picture moves by (dx, dy) metres */
  private shift(dx: number, dy: number): void {
    const { r, f, u } = this.view.cam;
    const d = dy / -f[1] / u[1];
    this.x += r[0] * dx + f[0] * d;
    this.z += r[2] * dx + f[2] * d;
  }
  /** height of the middle of the whole island */
  private middle(): number {
    const f = this.frame(this.around.at, this.tilt.at);
    return (f.b + f.t) / 2 / Math.cos(this.tilt.at);
  }

  // ------------------------------------------------------------------ where it is

  get pose(): ViewPose {
    return { yaw: this.around.at, pitch: this.tilt.at, scale: this.zoom, x: this.x, y: this.y, z: this.z };
  }
  /** … and where it will be when all of that has come to rest */
  get goal(): ViewPose {
    return { ...this.pose, yaw: this.around.end, pitch: this.tilt.end };
  }
  /** … and the picture then, as if nothing kept the middle on the island */
  get ahead(): ViewState & { cam: Camera } {
    const [yaw, pitch] = [this.around.end, this.tilt.end];
    const cam = cameraOf(yaw, pitch);
    const { r, u } = cam;
    const y = this.y ?? this.middle();
    return { x: this.x * r[0] + this.z * r[2], y: this.x * u[0] + y * u[1] + this.z * u[2], scale: this.scaleFor(this.zoom, yaw, pitch), dpr: this.view.dpr, cam };
  }
  /** at once */
  set pose(p: ViewPose) {
    this.around.set(p.yaw);
    this.tilt.set(p.pitch);
    this.zoom = p.scale;
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.arrive();
  }
  /** around: radians from the front */
  get yaw(): number {
    return this.around.at;
  }
  /** as `getScale()` of the engine; on the way somewhere: the scale it will have there */
  get scale(): number {
    return this.scaleFor(this.zoom, this.around.end, this.tilt.end) / this.view.dpr / UNIT;
  }
  /** the main view: the front, all of it, nobody in particular */
  get home(): boolean {
    if (this.zoom !== 'auto' || this.aim || Math.abs(this.size.at) > 0.01) return false;
    if (Math.abs(turn(0, this.around.at)) > 0.5 * DEG || Math.abs(this.tilt.at - ELEV) > 0.5 * DEG) return false;
    return Math.hypot(this.offX.at, this.offY.at, this.offZ.at) < 0.1;
  }
  /** it turns, by itself or in a hand */
  get turning(): boolean {
    return this.around.busy || this.tilt.busy;
  }
  /** something moves, or is about to */
  get busy(): boolean {
    return this.around.busy || this.tilt.busy || this.wheel || this.size.busy || this.offX.busy || this.offY.busy || this.offZ.busy || this.slipX.busy || this.slipY.busy;
  }

  /**
   * It turns, or is on its way somewhere, as far as an eye can tell: whoever takes hold of it now stops
   * it (`grab`). Not the wheel, and not the way after somebody who is followed: those go on in a hand.
   */
  get rolling(): boolean {
    if (this.around.rolls || this.tilt.rolls) return true;
    if (!this.going || this.aim) return false;
    // the last bit of a spring takes long and cannot be seen: less than a px of the page
    const px = this.view.scale / this.view.dpr;
    return left(this.size) > SEEN || this.offs.some((s) => left(s) * px > 1);
  }

  /** still a good way from the place or the size it goes to by itself: the picture is not yet the one that was meant */
  get far(): boolean {
    return this.going && (Math.abs(this.size.at) > 0.05 || (Math.hypot(this.offX.at, this.offY.at, this.offZ.at) * this.view.scale) / this.view.dpr > 40);
  }

  /** from now on it looks down at least this much (radians). It does not move because of that: only the next way ends there */
  lowest(pitch: number): void {
    this.tilt.min = pitch;
  }
  /** the same direction as `yaw`, by the shorter way around from where it is going to be */
  nearest(yaw: number): number {
    return yaw + Math.round((this.around.end - yaw) / TAU) * TAU;
  }

  // ------------------------------------------------------------------ the hand on it

  /** a hand takes hold of the island: whatever it was doing comes to rest in it */
  grab(): void {
    this.around.grab();
    this.tilt.grab();
    this.halt();
  }
  /** px of the hand since the last time; `across`: px it takes for half a turn */
  drag(dx: number, dy: number, across: number): void {
    const k = (HALF_TURN * DEG) / Math.max(1, across);
    if (this.calm) {
      this.around.put(-dx * k);
      this.tilt.put(dy * k * TILT_SHARE);
      this.look();
      return;
    }
    this.around.drag(-dx * k);
    this.tilt.drag(dy * k * TILT_SHARE);
  }
  /** let go, `after` s since the last step */
  release(after = 0): void {
    for (const s of [this.around, this.tilt]) {
      if (this.calm) s.set(s.at);
      else s.release(after);
    }
  }
  /** it was only a click: the few px of it are taken back */
  forget(): void {
    this.around.forget();
    this.tilt.forget();
    this.settleIfCalm();
  }
  /** by so many radians further than it is going to be; when that is more than `most` ahead, not at all */
  turnBy(yaw: number, pitch = 0, most = Infinity): void {
    const ahead = this.around.end - this.around.at;
    if (yaw !== 0 && (ahead * yaw <= 0 || Math.abs(ahead) < most)) this.around.go(this.around.end + yaw);
    if (pitch !== 0) this.tilt.go(this.tilt.end + pitch);
    this.settleIfCalm();
  }

  /**
   * px of the screen: right under the hand; beyond the end it gives a little. `ox`, `oy`: where that hand
   * is now (px from the middle of the window, up = +). While the size is still on its way it changes
   * around the hand, wherever that goes
   */
  pan(dx: number, dy: number, ox: number, oy: number): void {
    if (this.fixed) return;
    this.leave();
    this.halt();
    const { hold } = this;
    const { scale } = this.view;
    const wanted = this.wanted();
    this.y ??= this.middle();
    if (hold.on) {
      // the picture as it is, held at another place of it: where the hand was before this
      const k = 1 / wanted - 1 / scale;
      this.shift((hold.x - ox + dx) * k, (hold.y - oy - dy) * k);
      hold.x = ox;
      hold.y = oy;
    }
    // around a place that is held the middle goes as far as it will at the size that is wanted
    const px = hold.on ? wanted : scale;
    this.shift(this.overX - dx / px, this.overY + dy / px);
    this.keep(wanted);
    // the hand is as far beyond the end as the wish is; the wish itself goes no further than where the end is reached
    const f = this.frame(this.around.at, this.tilt.at);
    const x = this.midX + this.outX - (f.l + f.r) / 2;
    const y = this.midY + this.outY - (f.b + f.t) / 2;
    this.overX = beyond(x, room((f.r - f.l) / 2, this.w / wanted / 2));
    this.overY = beyond(y, room((f.t - f.b) / 2, this.h / wanted / 2));
    this.shift(-this.overX, -this.overY);
    this.look();
  }
  /** the hand that moved it aside is gone */
  panned(): void {
    this.slipX.at += this.give(this.overX, this.w);
    this.slipY.at += this.give(this.overY, this.h);
    this.overX = this.overY = 0;
    this.slipX.go(0, RATE.back);
    this.slipY.go(0, RATE.back);
    this.settleIfCalm();
  }

  /** closer or further; the place `ox`, `oy` px from the middle of the window (up = +) stays where it is */
  zoomBy(k: number, ox: number, oy: number, direct = false): void {
    if (this.fixed) return;
    this.halt();
    const { dpr } = this.view;
    this.change(() => {
      const [min, max] = [Math.log(this.fit() * FURTHEST), Math.log(CLOSEST * dpr)];
      const by = Math.log(k);
      // from where it is going to be; turned round beyond an end it comes back at once
      let from = this.wheel ? this.asked : Math.log(this.wanted());
      from = by < 0 ? Math.min(from, max) : Math.max(from, min);
      const room = (2 * GIVE.size.most) / GIVE.size.soft;
      this.asked = clamp(from + by, min - room, max + room);
      this.askedAgo = 0;
      this.about(ox, oy, () => (this.zoom = Math.exp(this.asked <= min ? min - SOFT_END : Math.min(this.asked, max)) / dpr / UNIT));
      this.size.go(0, RATE.wheel);
    }, RATE.hold, direct);
    if (direct) this.look();
    this.settleIfCalm();
  }
  /** another size, around this place of the screen */
  private about(ox: number, oy: number, size: () => void): void {
    this.hold.on = false;
    if (this.aim) {
      size();
      return;
    }
    const { scale } = this.view;
    this.y ??= this.middle();
    // the middle without what is running out by itself
    const x = this.view.x - this.slipX.at - this.give(this.overX, this.w);
    const y = this.view.y - this.slipY.at - this.give(this.overY, this.h);
    size();
    const k = 1 / scale - 1 / this.wanted();
    this.shift(x + ox * k - this.midX, y + oy * k - this.midY);
    this.hold.on = true;
    this.hold.x = ox;
    this.hold.y = oy;
  }

  /**
   * A hand takes hold of the island on its way to a size that was chosen: everything else stops, but that
   * size is reached, around the place the hand holds (`ox`, `oy` px from the middle of the window, up = +)
   */
  sizeTo(scale: number, ox: number, oy: number): void {
    if (this.fixed) return;
    this.halt();
    this.change(() => {
      this.asked = NaN;
      this.about(ox, oy, () => (this.zoom = scale));
      this.size.go(0, RATE.size);
    });
    this.chosen = this.size.busy;
    this.settleIfCalm();
  }

  // ------------------------------------------------------------------ by itself

  /** change where it goes */
  private toward(rate: number, to: () => void, size = rate * (RATE.size / RATE.place)): void {
    this.change(() => {
      this.asked = NaN;
      this.hold.on = this.chosen = false;
      to();
      this.going = true;
      this.size.go(0, size);
      for (const s of this.offs) s.go(0, rate);
    });
    this.settleIfCalm();
  }
  /** go there; what is left out stays, also what is still on its way. `rate`: of the springs, else as the way needs */
  fly(to: Partial<ViewPose>, rate?: number): void {
    const { yaw, pitch, scale, x, y, z } = to;
    if (yaw !== undefined) this.around.go(yaw);
    if (pitch !== undefined) this.tilt.go(pitch);
    if (scale === undefined && x === undefined && y === undefined && z === undefined) {
      this.settleIfCalm();
      return;
    }
    // on a long way around everything takes its time, so that all of it arrives together
    const s = Math.abs(this.around.end - this.around.at) / DEG / TURN.top + 0.4;
    const go = rate ?? clamp(7 / s, RATE.slowest, RATE.place);
    this.toward(
      go,
      () => {
        this.zoom = scale ?? this.zoom;
        this.x = x ?? this.x;
        if (y !== undefined) this.y = y;
        this.z = z ?? this.z;
      },
      rate === undefined ? Math.min(go, RATE.size) : undefined
    );
  }
  /** the front view of the whole island, by the shorter way around */
  goHome(): void {
    this.leave();
    this.fly({ yaw: Math.round(this.around.at / TAU) * TAU, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 });
  }
  /**
   * Keep this point in the middle: somebody, who took `dt` s to come here from the last one. Whoever
   * walks on evenly stays there; whoever sets out, turns or stops is caught up with softly.
   */
  follow(x: number, y: number, z: number, dt: number): void {
    if (!this.aim || this.waits) {
      this.aim = true;
      this.waits = false;
      this.toward(RATE.place, () => this.seek(x, y, z));
      return;
    }
    if (this.x === x && this.y === y && this.z === z) return;
    if (Math.hypot(x - this.x, z - this.z) > 0.5) {
      // somebody else
      this.toward(RATE.place, () => this.seek(x, y, z));
      return;
    }
    // they walk on: the picture is where it was, and goes as fast as they do (`step`)
    this.keep(this.wanted());
    const { toX, toZ } = this;
    this.offY.at += this.y! - y;
    this.seek(x, y, z);
    this.keep(this.wanted());
    const [dx, dz] = [this.toX - toX, this.toZ - toZ];
    this.offX.at -= dx;
    this.offZ.at -= dz;
    // nobody walks faster than that: they were put there, and the picture only comes after
    if (Math.hypot(dx, dz) < RUN * dt) [this.walkX, this.walkZ] = [dx / dt, dz / dt];
    this.settleIfCalm();
  }
  /**
   * Whoever is followed is not, for now: the camera stays where it is, and what it still has of speed
   * runs out softly on the spot. It is still theirs (`home`); `follow` goes to them again.
   */
  pause(): void {
    if (!this.aim || this.waits) return;
    this.waits = true;
    const { offX, offY, offZ, size } = this;
    const { cam, scale, dpr } = this.view;
    const { r, u } = cam;
    // the wheel goes on, it is a hand as well
    const grows = this.wheel ? 0 : Math.abs(size.speed) / 2;
    // the fastest there is in the window: a corner, when the picture grows as well
    const vx = Math.abs(offX.speed * r[0] + offZ.speed * r[2]) * scale + grows * this.w;
    const vy = Math.abs(offX.speed * u[0] + offY.speed * u[1] + offZ.speed * u[2]) * scale + grows * this.h;
    const rate = clamp(Math.hypot(vx, vy) / dpr / STAY.far, STAY.soft, STAY.hard);
    // the place that is wanted stays wanted: only the way there ends here
    for (const s of this.wheel ? this.offs : [...this.offs, size]) s.go(s.at + s.speed / rate, rate);
  }
  /** nobody is followed any more: this place is as good as any */
  leave(): void {
    if (!this.aim) return;
    this.change(() => (this.aim = false));
    // where it stands or runs out, not back to where they were
    if (this.waits || this.walks) this.halt();
    this.waits = this.walks = false;
  }
  private seek(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  /** what moves by itself runs out softly where it is; who is followed stays in the middle */
  private halt(): void {
    const { offX, offY, offZ, size } = this;
    const wanted = this.wheel || this.chosen;
    if (this.aim || !(this.going || (size.busy && !wanted))) return;
    this.change(() => {
      const k = 1 / RATE.hold;
      if (this.going) {
        const { r, u } = this.view.cam;
        this.y = (this.y ?? this.middle()) + offY.at;
        this.x = this.toX + offX.at;
        this.z = this.toZ + offZ.at;
        this.going = false;
        // where it would come to rest with the speed it has on the picture
        this.shift((offX.speed * r[0] + offZ.speed * r[2]) * k, (offX.speed * u[0] + offY.speed * u[1] + offZ.speed * u[2]) * k);
        for (const s of this.offs) s.set(0);
      }
      // nearly the whole island is the whole island
      if (!size.busy || wanted || (this.zoom === 'auto' && Math.abs(size.at) < 0.03)) return;
      this.hold.on = false;
      this.zoom = Math.exp(Math.log(this.view.scale) + size.speed * k) / this.view.dpr / UNIT;
      size.go(0, RATE.hold);
    });
  }
  /** everything is where it goes */
  arrive(): void {
    this.asked = NaN;
    this.hold.on = this.chosen = false;
    this.overX = this.overY = 0;
    this.walkX = this.walkZ = 0;
    this.around.set(this.around.end);
    this.tilt.set(this.tilt.end);
    for (const s of [this.size, this.offX, this.offY, this.offZ, this.slipX, this.slipY]) s.set(0);
    this.going = this.aim;
    this.look();
  }
  private settleIfCalm(): void {
    if (this.calm) this.arrive();
  }

  /** `dt` s pass; true when the picture moved */
  step(dt: number): boolean {
    const v = this.view;
    const { x, y, scale, cam } = v;
    if (this.wheel && (this.askedAgo += dt) > WHEEL_ENDS) {
      // nobody turns the wheel any more: back from beyond the end
      const end = (): void => void (this.asked = NaN);
      const over = this.asked - Math.log(this.scaleFor(this.zoom, this.around.at, this.tilt.at));
      if (Math.abs(over) < 1e-9) end();
      else
        this.change(() => {
          this.about(this.hold.x, this.hold.y, end);
          this.size.go(0, RATE.back);
        });
    }
    this.around.step(dt);
    this.tilt.step(dt);
    const sized = this.size.step(dt, 2e-5) || this.wheel;
    // at the goal: no step that could be seen, whatever the display
    const near = 0.003 / v.scale;
    const { walkX, walkZ } = this;
    this.walks = walkX !== 0 || walkZ !== 0;
    this.walkX = this.walkZ = 0;
    if (this.going) {
      this.offX.step(dt, near, walkX);
      this.offY.step(dt, near);
      this.offZ.step(dt, near, walkZ);
      // until then the place may be one that only the size it is going to have allows
      if (!this.aim && !sized && !this.offX.busy && !this.offY.busy && !this.offZ.busy) this.going = false;
    }
    this.slipX.step(dt, near);
    this.slipY.step(dt, near);
    this.look();
    if (!sized) this.hold.on = this.chosen = false;
    return v.cam !== cam || Math.abs(v.x - x) + Math.abs(v.y - y) > 1e-5 || Math.abs(v.scale / scale - 1) > 1e-7;
  }

  // ------------------------------------------------------------------ screen

  /** device px of a world point */
  toScreen(x: number, y: number, z: number): [number, number] {
    const v = this.view;
    const { r, u } = v.cam;
    return [this.w / 2 + (x * r[0] + z * r[2] - v.x) * v.scale, this.h / 2 - (x * u[0] + y * u[1] + z * u[2] - v.y) * v.scale];
  }
  /** larger = nearer to the viewer */
  near(x: number, z: number, y = 0): number {
    const { f } = this.view.cam;
    return -(x * f[0] + y * f[1] + z * f[2]);
  }
  /** the ground under a device px */
  ground(sx: number, sy: number): [number, number] {
    const v = this.view;
    return onGround(v.cam, (sx - this.w / 2) / v.scale + v.x, (this.h / 2 - sy) / v.scale + v.y);
  }
}
