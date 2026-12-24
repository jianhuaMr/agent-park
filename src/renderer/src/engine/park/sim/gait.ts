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
export const REACH = poseAt(newPose(), 'walk', 'stand', 0, Math.PI / 2, 0)[P.flz]!;
export const LEG = 0.578;
/** near the ends of a step the phase would have to race; there it goes on this fast, and the step is a little longer for it */
const ENDS = 0.3;
const RACE = Math.acos(ENDS);
const FLAT = Math.sin(RACE);
/** half a step, in REACH: so far in front of the body a foot comes down, and so far behind it is lifted */
export const SPAN = FLAT + ENDS * (Math.PI / 2 - RACE);

/** how quickly somebody gets slower who stops as quickly as they can (m/s²), and their next speed then */
const brisk = (top: number): number => (2 * top) / STOP_S;
const halt = (v: number, top: number, dt: number): number => v - brisk(top) * dt;
/** so far somebody still goes who stops as quickly as they can (m) */
export const halted = (v: number, top: number): number => (v * v) / (2 * brisk(top));
/** the most somebody may walk at now who is to be no faster than `v` in `far` metres */
export const until = (v: number, top: number, far: number, dt: number): number => {
  const by = brisk(top);
  return Math.sqrt((by * dt) ** 2 + v * v + 2 * by * far) - by * dt;
};
/** the next speed of somebody who walks at `top` at most and has `far` metres to go, no faster than `most`; `stop`: right here, whatever is left */
export function pace(v: number, top: number, far: number, dt: number, most = top, stop = false): number {
  const brake = top / STOP_S;
  const want = stop ? 0 : Math.min(top, most, Math.max(top * SLOWEST, Math.sqrt(2 * brake * far)));
  return v < want ? Math.min(want, v + (top / START_S) * dt) : Math.max(want, halt(v, top, dt));
}

/** a way that bends by up to this (cosine) is walked at full speed; the more it bends the slower, and straight back begins from standing */
const BENDS = 0.5;
export const bend = (top: number, q: number): number => top * clamp((1 + Math.cos(q)) / (1 + BENDS), SLOWEST, 1);

/** who hurries takes longer steps, not only quicker ones */
export const stride = (top: number): number => clamp(top / 1.6, 1, 1.2);

/** how far the body is in a step (in REACH, -SPAN … SPAN) of which the phase is `phi`, -PI/2 … PI/2: evenly, but for the ends */
function wayAt(phi: number): number {
  const q = Math.abs(phi);
  return Math.sign(phi) * (q <= RACE ? Math.sin(q) : FLAT + ENDS * (q - RACE));
}
/** … and the other way round */
function phaseAt(way: number): number {
  const q = Math.min(SPAN, Math.abs(way));
  return Math.sign(way) * (q <= FLAT ? Math.asin(q) : RACE + (q - FLAT) / ENDS);
}
/** the phase of the walking pose after `way` metres (in the person's own size): the foot that is down is left behind as fast as the body moves on */
export function tread(ph: number, way: number, long: number): number {
  let n = Math.floor(ph / Math.PI + 0.5);
  let x = wayAt(ph - n * Math.PI) + way / (REACH * long);
  for (; x > SPAN; x -= 2 * SPAN) n++;
  return n * Math.PI + phaseAt(x);
}
/** how far the body still goes in a step (in REACH) of which the phase is `phi`, -PI/2 … PI/2 */
export const reachLeft = (phi: number): number => SPAN - wayAt(phi);
/** the phase of a step in which the foot that is down is `front` in front of the body: 1 = as far as ever, -1 = as far behind */
export const phaseWith = (front: number): number => -phaseAt(clamp(front, -1, 1) * SPAN);
/** so long are the steps of somebody on tiptoe, in REACH */
export const TIPTOE = poseAt(newPose(), 'tiptoe', 'stand', 0, Math.PI / 2, 0)[P.flz]! / REACH;
/** the walking pose with steps `long` times REACH: the hips come down as far as the legs need. `has`: how long the pose has them */
export function lengthen(p: Pose, long: number, has = 1): void {
  if (long === has) return;
  p[P.flz]! *= long / has;
  p[P.frz]! *= long / has;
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
