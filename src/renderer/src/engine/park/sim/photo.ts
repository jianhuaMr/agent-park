/** The group photo (pure): where everybody stands in front of the big tree, and whose face cannot be seen. */
import type { PathFinder } from '../world/path';
import { TREE, type Spot } from '../world/map';

export const PHOTO_MAX = 16;
/** the camera of the photo looks down at least this much: below it the front row hides the back row */
export const PHOTO_PITCH_MIN = (20 * Math.PI) / 180;
const GAP = 0.66;
/** nobody stands closer to anybody */
const APART = 0.52;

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
    const p = paths.nearestOpen(x, z, (px, pz) => free(px, pz) && out.every((o) => Math.hypot(o.x - px, o.z - pz) > APART)) ?? [x, z];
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

/** the camera of the photo: `yaw` = toward the viewer, as Spot.yaw; `pitch` = radians it looks down */
class Eye {
  private readonly s: number;
  private readonly c: number;
  private readonly sp: number;
  private readonly cp: number;
  /** [side, low end up, low end near, high end up, high end near, radius] of whatever stands before a face */
  private readonly before: (readonly [number, number, number, number, number, number])[] = [];
  constructor(yaw: number, pitch: number) {
    [this.s, this.c, this.sp, this.cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  }
  right(x: number, z: number): number {
    return x * this.c - z * this.s;
  }
  private up(x: number, y: number, z: number): number {
    return y * this.cp - (x * this.s + z * this.c) * this.sp;
  }
  private near(x: number, y: number, z: number): number {
    return y * this.sp + (x * this.s + z * this.c) * this.cp;
  }
  /** a post from `low` to `high` with round ends, `w` thick, against the face at (fx, fy, fn) */
  private post(x: number, z: number, low: number, high: number, w: number, fx: number, fy: number, fn: number, r: number): void {
    const side = this.right(x, z) - fx;
    if (Math.abs(side) >= r + w) return;
    const [u0, u1] = [this.up(x, low, z) - fy, this.up(x, high, z) - fy];
    const [n0, n1] = [this.near(x, low, z) - fn, this.near(x, high, z) - fn];
    if (Math.max(n0, n1) > 0 && u1 + w > -r && u0 - w < r) this.before.push([side, u0, n0, u1, n1, w]);
  }
  /** how much of the face of `p` is hidden, 0 … 1, by heads and bodies of all these or the trunk. Raised arms, hats and leaves are not counted */
  hidden(p: Shape, ...all: (readonly Shape[])[]): number {
    const y = headY(p);
    const [fx, fy, fn] = [this.right(p.x, p.z), this.up(p.x, y, p.z), this.near(p.x, y, p.z)];
    const r = HEAD_R * p.scale;
    const { before } = this;
    before.length = 0;
    for (const list of all) for (const o of list) {
      if (o === p) continue;
      this.post(o.x, o.z, headY(o), headY(o), HEAD_R * o.scale, fx, fy, fn, r);
      this.post(o.x, o.z, BODY_R * o.scale, (o.hip + SHOULDER) * o.scale, BODY_R * o.scale, fx, fy, fn, r);
    }
    this.post(TREE.x, TREE.z, 0, TRUNK.top, TRUNK.r, fx, fy, fn, r);
    if (!before.length) return 0;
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
    return n / DOTS.length;
  }
}
const headY = (p: Shape): number => (p.hip + FACE) * p.scale;

/** How many faces of `group` are hidden by more than half, also by the `others`, who are not in the photo */
export function hiddenFaces(group: readonly Shape[], others: readonly Shape[], yaw: number, pitch: number): number {
  const eye = new Eye(yaw, pitch);
  return group.filter((p) => eye.hidden(p, group, others) > 0.5).length;
}

/** new places are taken for cameras that look down this much: what hides a face may be higher than another one */
const PITCHES = [PHOTO_PITCH_MIN, PHOTO_PITCH_MIN + 0.15];
/** … and with a little less of a face hidden than the half that counts */
const CLEAR = 0.4;
/** where else somebody may stand: beside and in front of their place, the nearest first */
const ELSEWHERE = Array.from({ length: 21 * 15 }, (_, i) => [((i % 21) - 10) * 0.3, (Math.floor(i / 21) - 5) * 0.3] as const)
  .filter(([a, b]) => a || b)
  .sort((p, q) => Math.hypot(...p) - Math.hypot(...q));

/**
 * Somebody who is not in the photo sits before a face, or keeps one of the group off a place in the
 * gaps: who cannot be seen steps aside, to the nearest place where they are and hide nobody else.
 * Moves `spots`; `free` as in photoSpots. Returns how many faces are still hidden
 */
export function stepAside(spots: Spot[], others: readonly Shape[], yaw: number, paths: PathFinder, free: (x: number, z: number) => boolean): number {
  const eyes = PITCHES.map((p) => new Eye(yaw, p));
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const group = spots.map((p): Shape => ({ x: p.x, z: p.z, hip: 0.6, scale: 1 }));
  const share = (p: Shape): number => Math.max(...eyes.map((e) => e.hidden(p, group, others)));
  const seen = group.map((p) => share(p) <= CLEAR);
  group.forEach((p, i) => {
    if (seen[i]) return;
    const { x, z } = p;
    for (const [side, ahead] of ELSEWHERE) {
      // the first one is the middle, and stays in it
      if (!i && side) continue;
      p.x = x + c * side + s * ahead;
      p.z = z - s * side + c * ahead;
      if (!paths.isOpen(p.x, p.z) || !free(p.x, p.z) || group.some((o) => o !== p && Math.hypot(o.x - p.x, o.z - p.z) <= APART) || share(p) > CLEAR) continue;
      if (group.some((o, k) => o !== p && seen[k] && share(o) > CLEAR)) continue;
      seen[i] = true;
      [spots[i]!.x, spots[i]!.z] = [p.x, p.z];
      return;
    }
    [p.x, p.z] = [x, z];
  });
  return group.filter((p) => eyes.some((e) => e.hidden(p, group, others) > 0.5)).length;
}
