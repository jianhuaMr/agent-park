/**
 * Where the feet are (pure). A foot that is down stays where it was put, whatever the body above it
 * does: only one foot at a time is in the air, on its way to the place where it is needed next. So
 * nobody glides, neither on the way nor where they turn, sit down or take another pose. Only in the
 * air (sim/lift.ts) the feet belong to the body.
 */
import { P, type Pose } from '../art/person';
import { clamp, turn } from '../render/math';
import type { Pt } from '../world/map';
import { LEG, phaseWith, REACH, reachLeft, SPAN, stride, tread } from './gait';

/** half as far apart as the feet of somebody who walks */
const SIDE = 0.1;
const HIP_X = 0.088;
/** a body that turns needs its feet sooner: so much of a step for one radian (rad) */
const TWIST = 0.6;
/** … and one that has left a foot behind: from this far on (in steps), and how much sooner */
const BEHIND = 1.1;
const CATCH_UP = 150;
const CATCH_UP_MOST = 22;
/** how quickly steps become longer or shorter (1/s) */
const LONGER = 6;
/** a foot that has done less of its way than this has hardly left the ground */
const HARDLY = 0.1;
/** no step begins later than this (phase): the foot has to have time to get there */
const LATEST = 0.3;
/** a foot is lifted this high on the way; for a step on the spot at least so high, at most so high, and so much of it per metre */
const HIGH = 0.11;
const LOW = 0.02;
const LOW_MOST = 0.09;
const LOW_PART = 0.25;
/** one step on the spot (s), and how far off a foot may stay (m) */
const STEP_S = 0.19;
const OFF = 0.02;
/** the hips do not come down lower than this to reach a foot: the heel comes up instead */
const HIP_LOW = 0.5;
/** how quickly they do (1/s) */
const BEND = 30;
/** a foot in the air is no quicker than this (m/s), or than so much more than twice the body: where it has to go may change on its way */
const QUICK = 3.5;
const QUICKER = 1.5;

/** the body the feet belong to */
export interface Walker {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  way: readonly Pt[];
  pose: Pose;
}

export class Feet {
  /** they have a place in the park: left, right */
  private on = false;
  private readonly x = [0, 0];
  private readonly z = [0, 0];
  /** the height of the sole for this seat */
  private readonly floor = [0, 0];
  /** which one is in the air: 0 left, 1 right, -1 none; how far on its way (0 … 1), and how high that goes */
  private up = -1;
  private q = 0;
  private high = 0;
  /** how far the hips are lower than the pose has them, for the legs to reach the ground */
  private bent = 0;
  /** on the way: the walking phase in which the foot in the air comes down, and what of its swing was over when it was lifted */
  private lands = NaN;
  private from = 0;
  /** the length of their steps now (gait.stride) */
  long = 1;
  private top = 1;
  /** … and how much of that for who takes small ones */
  private small = 1;
  /** how far the phase went in the last step of the way, without the jump to the next foot */
  did = 0;
  // the point of the way that was asked for
  private px = 0;
  private pz = 0;
  private dir = 0;

  /** the body is elsewhere, or in the air: the feet go by the pose */
  free(): void {
    this.on = false;
    this.up = -1;
    this.lands = NaN;
    this.bent = 0;
  }
  /** one foot is on its way */
  get busy(): boolean {
    return this.up >= 0;
  }

  /** the feet are where the pose has them now */
  private stand(a: Walker): void {
    const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
    for (const i of [0, 1] as const) {
      const [x, z] = [a.pose[P.flx + i * 3]! * a.scale, a.pose[P.flz + i * 3]! * a.scale];
      this.x[i] = a.x + x * c + z * s;
      this.z[i] = a.z - x * s + z * c;
      this.floor[i] = a.pose[P.fly + i * 3]!;
    }
    this.on = true;
  }
  /** a foot that is lifted in the middle of a step begins softly; else the walking phase does that */
  private soft(q: number): number {
    const m = clamp(this.from / 0.3, 0, 1);
    return q + (q * q * (3 - 2 * q) - q) * m;
  }
  /** the foot in the air goes on to (x, z), of which it has done `q` then; no further than `most` */
  private carry(q: number, x: number, z: number, most: number): void {
    const i = this.up;
    const [dx, dz] = [x - this.x[i]!, z - this.z[i]!];
    const was = this.soft(this.q);
    const f = Math.min(q >= 1 ? 1 : (this.soft(q) - was) / (1 - was), most / Math.max(1e-6, Math.hypot(dx, dz)));
    this.x[i]! += dx * f;
    this.z[i]! += dz * f;
    this.q = q;
  }
  /** the point of the way `far` metres on, and where it goes there; `dir`: when it is over */
  private ahead(a: Walker, far: number, dir: number): void {
    [this.px, this.pz, this.dir] = [a.x, a.z, dir];
    for (const [x, z] of a.way) {
      const d = Math.hypot(x - this.px, z - this.pz);
      if (d > 1e-3) this.dir = Math.atan2(x - this.px, z - this.pz);
      if (d > far) {
        this.px += ((x - this.px) / d) * far;
        this.pz += ((z - this.pz) / d) * far;
        return;
      }
      [this.px, this.pz] = [x, z];
      far -= d;
    }
  }
  /** how far foot `i` is in front of the body, for somebody who goes there */
  private front(a: Walker, i: number, dir: number): number {
    return (this.x[i]! - a.x) * Math.sin(dir) + (this.z[i]! - a.z) * Math.cos(dir);
  }

  /** off: which foot goes first, and the phase to begin with */
  private start(a: Walker, dir: number, r: number): number {
    if (!this.on) this.stand(a);
    // a foot that has hardly left the ground goes down again when it is the wrong one
    if (this.up < 0 || this.q < HARDLY) {
      const d = this.front(a, 0, dir) - this.front(a, 1, dir);
      // the one behind; else the one on the side they turn to
      this.up = Math.abs(d) > 0.08 * a.scale ? (d > 0 ? 1 : 0) : turn(a.yaw, dir) < -0.5 ? 1 : 0;
      this.q = 0;
      this.high = HIGH;
    }
    this.lands = this.up * Math.PI + Math.PI / 2;
    const ph = Math.min(LATEST, phaseWith(this.front(a, 1 - this.up, dir) / r));
    const s = 1 - reachLeft(ph) / (2 * SPAN);
    this.from = (s - this.q) / (1 - this.q);
    return this.up * Math.PI + ph;
  }

  /**
   * On the way: they went `went` metres toward `dir` and turned by `turned`. The foot that is down
   * stays, the other one goes to where the way needs it. `ph` = the walking phase,
   * `v` = their speed, `top` at most, `small`: so much of a step is one. Returns the phase now
   */
  walk(a: Walker, ph: number, went: number, turned: number, dir: number, top: number, v: number, dt: number, small = 1): number {
    const off = !Number.isFinite(this.lands);
    // who begins to hurry on the way does it step by step
    this.top = off ? top : this.top + (top - this.top) * (1 - Math.exp(-dt * LONGER));
    this.small = off ? small : this.small + (small - this.small) * (1 - Math.exp(-dt * LONGER));
    const long = (this.long = stride(this.top) * this.small);
    const r = REACH * long * SPAN * a.scale;
    if (off) ph = this.start(a, dir, r);
    const was = ph;
    ph = tread(ph, went / a.scale, long) + TWIST * Math.abs(turned);
    const left = 1 - this.up;
    const far = Math.hypot(this.x[left]! - a.x, this.z[left]! - a.z) - BEHIND * Math.hypot(r, SIDE * a.scale);
    if (far > 0) ph += Math.min(CATCH_UP_MOST, far * CATCH_UP) * dt;
    this.did = ph - was;
    const most = Math.max(QUICK, 2 * v + QUICKER) * dt;
    for (let n = 0; n < 4; n++) {
      const phi = Math.min(ph - this.lands, 0) + Math.PI / 2;
      const rest = reachLeft(phi);
      this.ahead(a, rest * REACH * long * a.scale + r * Math.min(1, v / this.top), dir);
      const side = (this.up ? -SIDE : SIDE) * a.scale;
      const [x, z] = [this.px + Math.cos(this.dir) * side, this.pz - Math.sin(this.dir) * side];
      if (ph < this.lands) {
        this.carry(Math.max(this.q, (1 - rest / (2 * SPAN) - this.from) / (1 - this.from)), x, z, most);
        break;
      }
      this.carry(1, x, z, most);
      // it is down: now the other one, as far on as this one is not out in front
      const next = Math.min(LATEST, phaseWith(Math.max(this.front(a, this.up, dir), this.front(a, this.up, this.dir)) / r));
      ph = Math.max(ph, this.lands + Math.PI / 2 + next);
      this.lands += Math.PI;
      this.up = 1 - this.up;
      this.q = 0;
      this.high = HIGH;
      this.from = 1 - reachLeft(next) / (2 * SPAN);
    }
    return ph;
  }

  /** on the spot: whichever foot is not where the pose `want` needs it, once they face `yaw`, takes a step there */
  rest(a: Walker, want: Pose, yaw: number, dt: number): void {
    if (!this.on) this.stand(a);
    this.lands = NaN;
    const s = Math.sin(yaw) * a.scale;
    const c = Math.cos(yaw) * a.scale;
    const lx = a.x + want[P.flx]! * c + want[P.flz]! * s;
    const lz = a.z + want[P.flz]! * c - want[P.flx]! * s;
    const rx = a.x + want[P.frx]! * c + want[P.frz]! * s;
    const rz = a.z + want[P.frz]! * c - want[P.frx]! * s;
    let left = dt / STEP_S;
    for (let n = 0; n < 3; n++) {
      if (this.up < 0) {
        const l = (lx - this.x[0]!) ** 2 + (lz - this.z[0]!) ** 2;
        const r = (rx - this.x[1]!) ** 2 + (rz - this.z[1]!) ** 2;
        const d = Math.sqrt(Math.max(l, r));
        if (d < OFF) return;
        this.up = r > l ? 1 : 0;
        this.q = this.from = 0;
        this.high = Math.min(LOW_MOST, LOW + d * LOW_PART);
      }
      const t = Math.acos(1 - 2 * this.q) / Math.PI + left;
      const [x, z] = this.up ? [rx, rz] : [lx, lz];
      if (t < 1) {
        this.carry((1 - Math.cos(Math.PI * t)) / 2, x, z, QUICK * dt);
        return;
      }
      this.carry(1, x, z, QUICK * dt);
      this.up = -1;
      left = t - 1;
    }
  }

  /** the pose without what the legs do to the hips */
  unbend(a: Walker): void {
    a.pose[P.hipY]! += this.bent;
  }
  /** into the pose; `sole` = height of the feet in it, softened by `f` */
  put(a: Walker, sole: number, f: number, dt: number): void {
    const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
    const p = a.pose;
    const hips = p[P.hipY]!;
    let low = hips;
    for (let i = 0; i < 2; i++) {
      const [dx, dz] = [(this.x[i]! - a.x) / a.scale, (this.z[i]! - a.z) / a.scale];
      const k = i * 3;
      const x = (p[P.flx + k] = dx * c - dz * s);
      const z = (p[P.flz + k] = dx * s + dz * c);
      this.floor[i]! += (sole - this.floor[i]!) * f;
      const y = (p[P.fly + k] = this.floor[i]! + (this.up === i ? this.high * 4 * this.q * (1 - this.q) : 0));
      // the hips come down as far as this leg needs
      const flat = (x - (i ? -HIP_X : HIP_X)) ** 2 + (z - p[P.hipZ]!) ** 2;
      low = Math.min(low, Math.max(y + Math.sqrt(Math.max(0, LEG * LEG - flat)), HIP_LOW));
    }
    this.bent += (hips - low - this.bent) * (1 - Math.exp(-dt * BEND));
    p[P.hipY] = hips - this.bent;
  }
}
