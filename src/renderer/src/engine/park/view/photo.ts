/**
 * The camera of the group photo (pure): a little from above, in front of everybody, as close as all of
 * them fit. In its middle is the trunk they stand before: whichever way it is turned then, and wherever
 * they take their places again, the group is where it was in the picture. And what of that goes on the
 * card, whose shape is not that of the window.
 */
import type { ViewState } from '../render/gpu';
import { clamp, type Camera } from '../render/math';
import { TREE } from '../world/map';
import { CLOSEST, UNIT, type ViewPose } from './orbit';

/** looking down by this much: the back row is seen over the front row */
const PITCH = (22 * Math.PI) / 180;
/** the highest hat (m) */
const TALL = 1.8;
/** room beside the outermost of them, and the least width there is to either side, for one or two (m) */
const BESIDE = 0.6;
const LEAST = 2.2;
/** what stays free above and below them, CSS px: at the bottom is the bar with the shutter */
const ABOVE = 40;
const BELOW = 96;
/** so far before the trunk they would stand, if anybody were there (m) */
const NOBODY = 2.4;
/** the group stands a little below the middle, the crown is over it: share of the height */
const LOW = 0.05;
/** on the card: what stays free below their feet and over their hats (m of the picture) */
const MARGIN = 0.3;

/**
 * `at`: where they stand; `yaw`: toward the viewer, as Spot.yaw; `w`, `h`: the window, CSS px.
 * The direction itself is left as it is
 */
export function photoPose(at: readonly { x: number; z: number }[], yaw: number, w: number, h: number): Omit<ViewPose, 'yaw'> {
  const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(PITCH), Math.cos(PITCH)];
  let wide = LEAST;
  let [near, far] = at.length ? [-Infinity, Infinity] : [NOBODY, NOBODY];
  for (const p of at) {
    const [dx, dz] = [p.x - TREE.x, p.z - TREE.z];
    const ahead = dx * s + dz * c;
    near = Math.max(near, ahead);
    far = Math.min(far, ahead);
    wide = Math.max(wide, Math.abs(dx * c - dz * s) + BESIDE);
  }
  /** feet and hats, metres of the picture over the foot of the trunk */
  const bottom = -near * sp;
  const top = TALL * cp - far * sp;
  const scale = clamp(Math.min(w / 2 / wide, (h - ABOVE - BELOW) / (top - bottom)), 1, CLOSEST);
  /** where their middle is, px over the middle of the window */
  const up = Math.max(-LOW * h, BELOW - h / 2 + ((top - bottom) / 2) * scale);
  return { pitch: PITCH, scale: scale / UNIT, x: TREE.x, y: ((top + bottom) / 2 - up / scale) / cp, z: TREE.z };
}

/**
 * The picture for the card, `w` × `h` px: the window (`v`, `ww` × `wh` device px) cut to that shape, with
 * no more than `most` px per metre. Where somebody of the group would be cut off, what is missing is taken
 * from beside the window; closer than in the window nobody comes. The lines are as thick against the
 * people as there.
 */
export function photoFrame(at: readonly { x: number; y: number; z: number }[], v: ViewState & { cam: Camera }, ww: number, wh: number, w: number, h: number, most: number): ViewState {
  const { r, u } = v.cam;
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of at) {
    const x = p.x * r[0] + p.z * r[2];
    const feet = p.x * u[0] + p.y * u[1] + p.z * u[2];
    left = Math.min(left, x - BESIDE);
    right = Math.max(right, x + BESIDE);
    low = Math.min(low, feet - MARGIN);
    high = Math.max(high, feet + TALL * u[1] + MARGIN);
  }
  let { x, y } = v;
  let scale = Math.min(v.scale * Math.max(w / ww, h / wh), most);
  if (at.length) {
    scale = Math.min(scale, w / (right - left), h / (high - low));
    const [sx, sy] = [w / 2 / scale, h / 2 / scale];
    x = clamp(x, right - sx, left + sx);
    y = clamp(y, high - sy, low + sy);
  }
  return { x, y, scale, dpr: (v.dpr * scale) / v.scale, cam: v.cam };
}
