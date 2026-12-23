/**
 * A person in the air (pure): in the hand, or on the way down.
 *
 * In the hand the place is the hand's, exactly; only the height and the legs, which trail behind,
 * are on springs. Let go, they keep the speed of that moment and come down on critically damped
 * springs, without a fixed time. Over water, a table or beyond the edge they glide aside, and sink on
 * the way as well: nobody hangs in the air, or floats up over the lawn, before they come down.
 */
import { P, type Pose } from '../art/person';
import type { Pt } from '../world/map';
import { pull, rest, spring, stands, type Spring } from './spring';

/** how high a lifted person hangs */
export const LIFT_Y = 0.55;
/** springs, per second: up, down, aside, the legs */
const UP = 13;
const DOWN = 20;
const ASIDE = 10;
const LEGS = 9;
/** nobody shoots sideways: far from open ground they glide about this fast at most (m/s) … */
const GLIDE = 2.8;
/** … but are never slower on their way than this (per second): who hung out in front of the island, seen from low down, has metres to go that are only a few px */
const SLOWEST = 2.5;
/** closer than this to the place to land on they come straight down … */
const NEAR = 0.1;
/** … on the way there they sink with the way, a little behind it (share of its rate): nearly a straight line, and the feet come to the grass only when it is all but over */
const SINKS = 0.7;
/** the speed of the hand is what it did in about this time (s); faster than this nobody is thrown (m/s) */
const HAND_S = 0.04;
const THROWN = 8;
/** how far the legs trail: metres for a speed of 1 m/s, and at most */
const TRAIL = 0.07;
const TRAIL_MOST = 0.2;
/** closer than this is there (m) */
const THERE = 0.003;
/** longest step of the sums (s) */
const STEP = 1 / 240;

export class Flight {
  readonly x: Spring;
  readonly y: Spring;
  readonly z: Spring;
  /** where the feet are from under the body, on the ground plane */
  private readonly legX = spring();
  private readonly legZ = spring();
  /** where they come down; null: in the hand */
  to: Pt | null = null;
  private wasX: number;
  private wasZ: number;

  constructor(x: number, y: number, z: number) {
    this.x = spring(x);
    this.y = spring(y);
    this.z = spring(z);
    this.wasX = x;
    this.wasZ = z;
  }
  /** in the hand, again: height and its speed stay what they are */
  hold(): void {
    this.to = null;
    this.wasX = this.x.at;
    this.wasZ = this.z.at;
    this.x.v = this.z.v = 0;
  }
  carry(x: number, z: number): void {
    this.x.at = x;
    this.z.at = z;
  }
  /** out of the hand. Returns where they would come to a stop by themselves */
  letGo(): Pt {
    const v = Math.hypot(this.x.v, this.z.v);
    if (v > THROWN) {
      this.x.v *= THROWN / v;
      this.z.v *= THROWN / v;
    }
    return [this.x.at + this.x.v / ASIDE, this.z.at + this.z.v / ASIDE];
  }

  /** true: both feet are on the ground */
  step(dt: number): boolean {
    if (!(dt > 0)) return false;
    if (!this.to) {
      const k = 1 - Math.exp(-dt / HAND_S);
      this.x.v += ((this.x.at - this.wasX) / dt - this.x.v) * k;
      this.z.v += ((this.z.at - this.wasZ) / dt - this.z.v) * k;
      this.wasX = this.x.at;
      this.wasZ = this.z.at;
      pull(this.y, LIFT_Y, UP, dt);
      this.legs(dt);
      return false;
    }
    const [tx, tz] = this.to;
    const n = Math.ceil(dt / STEP);
    for (let i = 0; i < n; i++) {
      const far = Math.hypot(this.x.at - tx, this.z.at - tz);
      const rate = Math.min(ASIDE, Math.max(SLOWEST, Math.max(2 * GLIDE, Math.hypot(this.x.v, this.z.v)) / Math.max(far, 0.01)));
      pull(this.x, tx, rate, dt / n);
      pull(this.z, tz, rate, dt / n);
      pull(this.y, 0, far > NEAR ? SINKS * rate : DOWN, dt / n);
      if (this.y.at < 0 || (far <= NEAR && stands(this.y, 0, THERE))) rest(this.y, 0);
    }
    this.legs(dt);
    if (this.y.at > 0 || !stands(this.x, tx, THERE) || !stands(this.z, tz, THERE)) return false;
    this.land();
    return true;
  }
  /** up or down at once, without the way there */
  land(): void {
    if (this.to) {
      rest(this.x, this.to[0]);
      rest(this.z, this.to[1]);
    }
    rest(this.y, this.to ? 0 : LIFT_Y);
    rest(this.legX, 0);
    rest(this.legZ, 0);
  }
  private legs(dt: number): void {
    const v = Math.hypot(this.x.v, this.z.v);
    const k = -Math.min(TRAIL, TRAIL_MOST / Math.max(v, 1e-6));
    pull(this.legX, this.x.v * k, LEGS, dt);
    pull(this.legZ, this.z.v * k, LEGS, dt);
  }
  /** the legs behind, the shoulders a little ahead */
  bend(p: Pose, yaw: number): void {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const lx = this.legX.at * c - this.legZ.at * s;
    const lz = this.legX.at * s + this.legZ.at * c;
    p[P.flx]! += lx;
    p[P.frx]! += lx;
    p[P.flz]! += lz;
    p[P.frz]! += lz;
    p[P.torsoX]! -= lz * 0.5;
    p[P.torsoZ]! += lx * 0.5;
  }
}
