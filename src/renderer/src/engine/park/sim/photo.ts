/** The group photo (pure): where everybody stands in front of the big tree, and whose face cannot be seen. */
import type { PathFinder } from '../world/path';
import { TREE, type Spot } from '../world/map';

export const PHOTO_MAX = 16;
/** the camera of the photo looks down at least this much: below it the front row hides the back row */
export const PHOTO_PITCH_MIN = (20 * Math.PI) / 180;
const GAP = 0.66;

/** `n` places, front row first, each row from its middle outward; the first one is the very middle.
 *  `free`: nobody who is not in the picture sits or stands there */
export function photoSpots(n: number, yaw: number, paths: PathFinder, free: (x: number, z: number) => boolean = () => true): Spot[] {
  const out: Spot[] = [];
  const f = [Math.sin(yaw), Math.cos(yaw)] as const;
  const front = Math.ceil(n / 2);
  for (let i = 0; i < n; i++) {
    const row = i < front ? 0 : 1;
    const j = row ? i - front : i;
    // 0, +1, -1, +2 … ; the back row looks through the gaps
    const s = (j % 2 ? 1 : -1) * Math.ceil(j / 2) + (row ? 0.5 : 0);
    const side = s * GAP;
    const ahead = (row ? 1.98 : 2.72) - Math.abs(s) * (row ? -0.02 : 0.05) + (((i * 7) % 5) - 2) * 0.025;
    const x = TREE.x + f[0] * ahead + f[1] * side;
    const z = TREE.z + f[1] * ahead - f[0] * side;
    const p = paths.nearestOpen(x, z, (px, pz) => free(px, pz) && out.every((o) => Math.hypot(o.x - px, o.z - pz) > 0.52)) ?? [x, z];
    out.push({ id: `photo${i}`, x: p[0], z: p[1], yaw, seat: 'stand' });
  }
  return out;
}

// ------------------------------------------------------------------ faces

/** somebody as the camera of the photo sees them */
export interface Shape {
  x: number;
  z: number;
  /** height of the hips over the ground, in their own size (P.hipY) */
  hip: number;
  scale: number;
}
/** middle of the head over the hips, its size, the shoulders over the hips, half a body's width */
const FACE = 0.675;
const HEAD_R = 0.28;
const SHOULDER = 0.36;
const BODY_R = 0.2;
/** the trunk of the big tree */
const TRUNK = { r: 0.34, top: 2.7 };
/** points looked at on every face, evenly spread over a disc */
const DOTS = Array.from({ length: 40 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 40);
  return [r * Math.cos(i * 2.39996), r * Math.sin(i * 2.39996)] as const;
});

/**
 * How many faces of `group` are hidden by more than half, by heads, bodies (also of the `others`,
 * who are not in the photo) or the trunk. `yaw` = toward the viewer, as Spot.yaw; `pitch` = radians
 * the camera looks down. Raised arms, hats and leaves are not counted.
 */
export function hiddenFaces(group: readonly Shape[], others: readonly Shape[], yaw: number, pitch: number): number {
  const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const right = (x: number, z: number): number => x * c - z * s;
  const up = (x: number, y: number, z: number): number => y * cp - (x * s + z * c) * sp;
  const near = (x: number, y: number, z: number): number => y * sp + (x * s + z * c) * cp;
  const all = [...group, ...others];
  const headY = (p: Shape): number => (p.hip + FACE) * p.scale;
  let hidden = 0;
  for (const p of group) {
    const y = headY(p);
    const [fx, fy, fn] = [right(p.x, p.z), up(p.x, y, p.z), near(p.x, y, p.z)];
    const r = HEAD_R * p.scale;
    // [side, low end up, low end near, high end up, high end near, radius] of whatever stands before the face
    const before: (readonly [number, number, number, number, number, number])[] = [];
    const post = (x: number, z: number, low: number, high: number, w: number): void => {
      const side = right(x, z) - fx;
      if (Math.abs(side) >= r + w) return;
      const [u0, u1] = [up(x, low, z) - fy, up(x, high, z) - fy];
      const [n0, n1] = [near(x, low, z) - fn, near(x, high, z) - fn];
      if (Math.max(n0, n1) > 0 && u1 + w > -r && u0 - w < r) before.push([side, u0, n0, u1, n1, w]);
    };
    for (const o of all) {
      if (o === p) continue;
      post(o.x, o.z, headY(o), headY(o), HEAD_R * o.scale);
      post(o.x, o.z, BODY_R * o.scale, (o.hip + SHOULDER) * o.scale, BODY_R * o.scale);
    }
    post(TREE.x, TREE.z, 0, TRUNK.top, TRUNK.r);
    if (!before.length) continue;
    let n = 0;
    for (const [dx, dy] of DOTS) {
      const [px, py] = [dx * r, dy * r];
      for (const [side, u0, n0, u1, n1, w] of before) {
        const t = u1 - u0 > 1e-6 ? Math.max(0, Math.min(1, (py - u0) / (u1 - u0))) : 0;
        if ((px - side) ** 2 + (py - u0 - (u1 - u0) * t) ** 2 >= w * w || n0 + (n1 - n0) * t <= 0) continue;
        n++;
        break;
      }
    }
    if (n > DOTS.length / 2) hidden++;
  }
  return hidden;
}
