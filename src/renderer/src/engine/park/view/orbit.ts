/**
 * Where the viewer stands (pure): the island is held like a small model, turned around itself, and
 * looked at more closely. Turning never moves what is in the middle; the whole island fits from
 * every side; at the front it lies in the window exactly as it always did.
 */
import { cameraOf, clamp, ELEV, FRONT, lerp, onGround, turn, type Camera } from '../render/math';
import type { ViewState } from '../render/gpu';
import { VERT } from '../render/mesher';

/** scale unit: CSS px per this many metres⁻¹ (a "world pixel" of the office is about 1/20 m) */
export const UNIT = 20;
export const PITCH_MIN = (14 * Math.PI) / 180;
export const PITCH_MAX = (68 * Math.PI) / 180;
/** closest view, CSS px per metre */
const CLOSEST = 260;
/** this far from the front (radians) the view has stepped back enough for every side */
const STEP_BACK = 0.5;
/** what is left of a push after one second is e^-DRAG */
const SLOWS = 3.4;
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

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
const smooth = (t: number): number => t * t * (3 - 2 * t);

interface Flight {
  from: { yaw: number; pitch: number; scale: number; x: number; y: number; z: number; auto: boolean };
  to: ViewPose;
  t: number;
  s: number;
}

export class Orbit {
  /** what the renderer takes; always up to date */
  readonly view: ViewState & { cam: Camera } = { x: 0, y: 0, scale: 40, dpr: 1, cam: FRONT };
  w = 1;
  h = 1;
  private yaw = 0;
  private pitch = ELEV;
  private zoom: number | 'auto' = 'auto';
  private x = 0;
  private y: number | null = null;
  private z = 0;
  private flight: Flight | null = null;
  private spinYaw = 0;
  private spinPitch = 0;
  /** somebody to keep in the middle */
  private aim: { x: number; y: number; z: number } | null = null;
  private readonly wide: number;

  /**
   * `bounds`: the picture at the front (left, bottom, right, top); `outline`: the world seen from
   * anywhere; `fixed`: always the whole island (the widget)
   */
  constructor(
    private readonly bounds: readonly [number, number, number, number],
    private readonly outline: Outline,
    private readonly fixed = false
  ) {
    this.wide = Math.max(...outline.map((o) => o[0])) + 0.1;
  }

  size(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.view.dpr = dpr;
    this.update();
  }

  /** the part of the picture plane the island takes, from a direction: left, bottom, right, top */
  frame(yaw: number, pitch: number): [number, number, number, number] {
    const [l, b, r, t] = this.bounds;
    const k = smooth(clamp(Math.hypot(turn(0, yaw), pitch - ELEV) / STEP_BACK, 0, 1));
    if (k === 0) return [l, b, r, t];
    const s = Math.sin(pitch);
    const c = Math.cos(pitch);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [q, y] of this.outline) {
      lo = Math.min(lo, y * c - q * s);
      hi = Math.max(hi, y * c + q * s);
    }
    return [lerp(l, -this.wide, k), lerp(b, lo - 0.1, k), lerp(r, this.wide, k), lerp(t, hi + 0.1, k)];
  }
  /** device px per metre at which the whole island is in the window */
  fit(yaw = this.yaw, pitch = this.pitch): number {
    const [l, b, r, t] = this.frame(yaw, pitch);
    return Math.min(this.w / (r - l), this.h / (t - b));
  }
  private scaleFor(zoom: number | 'auto', yaw: number, pitch: number): number {
    const fit = this.fit(yaw, pitch);
    return zoom === 'auto' || this.fixed ? fit : clamp(zoom * UNIT * this.view.dpr, fit * 0.8, CLOSEST * this.view.dpr);
  }

  /** the picture out of the pose; the island never leaves the window */
  private update(scale = this.scaleFor(this.zoom, this.yaw, this.pitch)): void {
    const v = this.view;
    if (v.cam.yaw !== this.yaw || v.cam.pitch !== this.pitch) v.cam = this.yaw === 0 && this.pitch === ELEV ? FRONT : cameraOf(this.yaw, this.pitch);
    v.scale = scale;
    const { r, u } = v.cam;
    const [l, b, R, t] = this.frame(this.yaw, this.pitch);
    const [cx, cy] = [(l + R) / 2, (b + t) / 2];
    // how far the middle may go: nowhere while all of it fits, soon to nearly every edge
    const [hx, hy] = [(R - l) / 2, (t - b) / 2];
    const mx = clamp((hx - this.w / scale / 2) * 2.2, 0, hx * 0.92);
    const my = clamp((hy - this.h / scale / 2) * 2.2, 0, hy * 0.92);
    if (mx < 1e-6 && my < 1e-6 && !this.flight) this.y = null;
    const px = this.x * r[0] + this.z * r[2];
    const py = this.x * u[0] + this.z * u[2] + (this.y === null ? cy : this.y * u[1]);
    v.x = cx + clamp(px - cx, -mx, mx);
    v.y = cy + clamp(py - cy, -my, my);
    if (v.x !== px || v.y !== py) this.shift(v.x - px, v.y - py);
  }
  /** move the middle along the ground so that the picture moves by (dx, dy) metres */
  private shift(dx: number, dy: number): void {
    const { r, f, u } = this.view.cam;
    const d = dy / -f[1] / u[1];
    this.x += r[0] * dx + f[0] * d;
    this.z += r[2] * dx + f[2] * d;
  }
  /** height of the middle */
  private middle(): number {
    if (this.y !== null) return this.y;
    const [, b, , t] = this.frame(this.yaw, this.pitch);
    return (b + t) / 2 / Math.cos(this.pitch);
  }

  get pose(): ViewPose {
    return { yaw: this.yaw, pitch: this.pitch, scale: this.zoom, x: this.x, y: this.y, z: this.z };
  }
  set pose(p: ViewPose) {
    this.stop();
    this.yaw = p.yaw;
    this.pitch = clamp(p.pitch, PITCH_MIN, PITCH_MAX);
    this.zoom = p.scale;
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.update();
  }
  /** where it will look from once it has arrived */
  get goal(): { yaw: number; pitch: number } {
    const g = this.flight?.to ?? this.pose;
    return { yaw: g.yaw, pitch: g.pitch };
  }
  /** as `getScale()` of the engine; on the way somewhere: the scale it will have there */
  get scale(): number {
    const g = this.flight?.to;
    return (g ? this.scaleFor(g.scale, g.yaw, g.pitch) : this.view.scale) / this.view.dpr / UNIT;
  }
  get whole(): boolean {
    return this.zoom === 'auto' && !this.flight;
  }
  /** on its way by itself */
  get busy(): boolean {
    return this.flight !== null || this.spinYaw !== 0 || this.spinPitch !== 0;
  }

  // ------------------------------------------------------------------ moving

  /** end every movement where it is */
  stop(): void {
    const g = this.flight;
    if (g) this.zoom = g.from.auto && g.to.scale === 'auto' ? 'auto' : this.view.scale / this.view.dpr / UNIT;
    this.flight = null;
    this.spinYaw = this.spinPitch = 0;
  }
  turnBy(yaw: number, pitch: number): void {
    this.stop();
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, PITCH_MIN, PITCH_MAX);
    this.update();
  }
  /** let go while turning: radians per second */
  spin(yaw: number, pitch: number): void {
    this.spinYaw = clamp(yaw, -7, 7);
    this.spinPitch = clamp(pitch, -3, 3);
  }
  /** px of the screen */
  pan(dx: number, dy: number): void {
    this.stop();
    this.y ??= this.middle();
    this.shift(-dx / this.view.scale, dy / this.view.scale);
    this.update();
  }
  /** closer or further; the place `ox`, `oy` px from the middle of the window (up = +) stays where it is */
  zoomBy(k: number, ox: number, oy: number): void {
    this.stop();
    const was = this.view.scale;
    this.zoom = (this.view.scale / this.view.dpr / UNIT) * k;
    const now = this.scaleFor(this.zoom, this.yaw, this.pitch);
    this.zoom = now / this.view.dpr / UNIT;
    this.y ??= this.middle();
    this.shift(ox * (1 / was - 1 / now), oy * (1 / was - 1 / now));
    this.update();
  }
  /** go there (what is left out stays, also what is still on its way); ms = 0: at once */
  fly(to: Partial<ViewPose>, ms: number): void {
    const goal: ViewPose = { ...(this.flight?.to ?? this.pose), ...to };
    goal.pitch = clamp(goal.pitch, PITCH_MIN, PITCH_MAX);
    if (ms <= 0) {
      this.pose = goal;
      return;
    }
    this.stop();
    const from = { yaw: this.yaw, pitch: this.pitch, scale: this.view.scale, x: this.x, y: this.middle(), z: this.z, auto: this.zoom === 'auto' };
    this.flight = { from, to: goal, t: 0, s: ms / 1000 };
  }
  /** the front view of the whole island, by the shorter way around */
  home(ms: number): void {
    this.aim = null;
    this.fly({ yaw: Math.round(this.yaw / TAU) * TAU, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 }, ms);
  }
  /** keep this point in the middle; null: let go */
  follow(p: { x: number; y: number; z: number } | null): void {
    this.aim = p;
    if (p && this.flight) Object.assign(this.flight.to, p);
  }

  /** advance; true when the picture moved */
  step(dt: number): boolean {
    const v = this.view;
    const { x, y, scale, cam } = v;
    if (this.flight) {
      const g = this.flight;
      g.t = Math.min(1, g.t + dt / g.s);
      const k = ease(g.t);
      const { from, to } = g;
      this.yaw = lerp(from.yaw, to.yaw, k);
      this.pitch = lerp(from.pitch, to.pitch, k);
      this.x = lerp(from.x, to.x, k);
      this.z = lerp(from.z, to.z, k);
      const [, b, , t] = this.frame(to.yaw, to.pitch);
      this.y = lerp(from.y, to.y ?? (b + t) / 2 / Math.cos(to.pitch), k);
      const end = this.scaleFor(to.scale, to.yaw, to.pitch);
      if (g.t < 1) this.update(from.auto && to.scale === 'auto' ? this.fit() : Math.exp(lerp(Math.log(from.scale), Math.log(end), k)));
      else {
        this.flight = null;
        Object.assign(this, { yaw: to.yaw, pitch: to.pitch, zoom: to.scale, x: to.x, y: to.y, z: to.z });
        this.update();
      }
    } else {
      if (this.spinYaw || this.spinPitch) {
        this.yaw += this.spinYaw * dt;
        this.pitch = clamp(this.pitch + this.spinPitch * dt, PITCH_MIN, PITCH_MAX);
        const k = Math.exp(-SLOWS * dt);
        this.spinYaw *= k;
        this.spinPitch *= k;
        if (Math.hypot(this.spinYaw, this.spinPitch) < 0.02) this.spinYaw = this.spinPitch = 0;
      }
      if (this.aim) {
        const a = this.aim;
        const h = this.middle();
        const near = Math.hypot(a.x - this.x, a.y - h, a.z - this.z) < 0.01;
        const k = near ? 1 : Math.min(1, dt * 6);
        this.x += (a.x - this.x) * k;
        this.y = h + (a.y - h) * k;
        this.z += (a.z - this.z) * k;
      }
      this.update();
    }
    return v.cam !== cam || Math.abs(v.x - x) + Math.abs(v.y - y) > 1e-4 || Math.abs(v.scale / scale - 1) > 1e-6;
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
