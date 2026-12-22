/**
 * How people walk (pure): off and to a stop gently, turning with a little weight, and with feet
 * that stay where they were put down. All of it by time, so that it looks the same at every rate.
 */
import { newPose, P, poseAt, type Pose } from '../art/person';
import { clamp, turn } from '../render/math';

/** from standing to the full speed, and back to standing (s) */
const START_S = 0.32;
const STOP_S = 0.36;
/** the last bit of the way is not crept */
const SLOWEST = 0.15;
/** how quickly a body turns (1/s) */
const TURN = 14;

/** how far in front of the hip a foot is put down in the walking pose, and the length of a leg with it */
const REACH = poseAt(newPose(), 'walk', 'stand', 0, Math.PI / 2, 0)[P.flz]!;
const LEG = 0.578;
/** near the ends of a step the phase would have to race; there the feet may slide by a few millimetres */
const ENDS = 0.3;

/** the next speed of somebody who walks at `top` at most and has `far` metres to go; `stop`: right here, whatever is left */
export function pace(v: number, top: number, far: number, dt: number, stop = false): number {
  const brake = top / STOP_S;
  const want = stop ? 0 : Math.min(top, Math.max(top * SLOWEST, Math.sqrt(2 * brake * far)));
  return v < want ? Math.min(want, v + (top / START_S) * dt) : Math.max(want, v - 2 * brake * dt);
}

/** who hurries takes longer steps, not only quicker ones */
export const stride = (top: number): number => clamp(top / 1.6, 1, 1.2);

/** the phase of the walking pose after `way` metres (in the person's own size): a foot that is down moves back as fast as the body moves on */
export function tread(ph: number, way: number, long: number): number {
  const n = Math.max(1, Math.ceil(way / 0.02));
  for (let i = 0; i < n; i++) ph += way / n / (REACH * long * Math.max(ENDS, Math.abs(Math.cos(ph))));
  return ph;
}
/** the walking pose with longer steps: the hips come down as far as the legs need */
export function lengthen(p: Pose, long: number): void {
  if (long === 1) return;
  p[P.flz]! *= long;
  p[P.frz]! *= long;
  p[P.hipY]! -= Math.max(0, 0.55 - Math.sqrt(LEG * LEG - (REACH * long) ** 2));
}

/** turns `a` toward `want`: a critically damped spring, so it begins and ends softly and never swings over from rest */
export function face(a: { yaw: number; w: number }, want: number, dt: number): void {
  const q = turn(a.yaw, want);
  const e = Math.exp(-TURN * dt);
  const c = a.w - TURN * q;
  a.yaw += q + (c * dt - q) * e;
  a.w = (a.w - TURN * c * dt) * e;
}
