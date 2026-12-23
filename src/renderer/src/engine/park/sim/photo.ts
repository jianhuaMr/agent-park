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
const DOTS = 40;
const DOT_X = Array.from({ length: DOTS }, (_, i) => Math.sqrt((i + 0.5) / DOTS) * Math.cos(i * 2.39996));
const DOT_Y = Array.from({ length: DOTS }, (_, i) => Math.sqrt((i + 0.5) / DOTS) * Math.sin(i * 2.39996));
/** so many of them hidden, and one more, is a hidden face */
const HALF = DOTS / 2;

/** somebody as a camera with a certain yaw sees them, however much it looks down */
interface Body {
  /** to the right, and toward the viewer */
  side: number;
  depth: number;
  /** heights: middle of the head, both ends of the body */
  head: number;
  low: number;
  high: number;
  headR: number;
  bodyR: number;
}

/**
 * Everybody the camera of the photo sees; `yaw` = toward the viewer, as Spot.yaw. A press on the button is
 * one picture, and mostly the first time this code runs at all: nothing is worked out twice, and the
 * points of a face are only looked at when somebody is before it
 */
class Crowd {
  readonly all: Body[] = [];
  private readonly s: number;
  private readonly c: number;
  /** what stands before a face, seen from its middle: side, low end up and near, from there to the high end, radius (six numbers each) */
  private readonly posts: number[] = [];
  private readonly around: Body[] = [];
  private readonly trunk: Body;
  constructor(yaw: number) {
    this.s = Math.sin(yaw);
    this.c = Math.cos(yaw);
    this.trunk = { side: 0, depth: 0, head: 0, low: 0, high: TRUNK.top, headR: 0, bodyR: TRUNK.r };
    this.move(this.trunk, TREE.x, TREE.z);
  }
  add(p: Shape): Body {
    const { hip, scale } = p;
    const b: Body = { side: 0, depth: 0, head: (hip + FACE) * scale, low: BODY_R * scale, high: (hip + SHOULDER) * scale, headR: HEAD_R * scale, bodyR: BODY_R * scale };
    this.move(b, p.x, p.z);
    this.all.push(b);
    return b;
  }
  move(b: Body, x: number, z: number): void {
    b.side = x * this.c - z * this.s;
    b.depth = x * this.s + z * this.c;
  }
  /**
   * Whether more than `most` points of the face of `f` are hidden by heads and bodies or the trunk, for a camera
   * that looks down any of `pitches`. Raised arms, hats and leaves are not counted.
   * `by`: only somebody new there can have changed it, and without them it was not so
   */
  hides(f: Body, pitches: readonly number[], most: number, by?: Body): boolean {
    const { all, around, posts, trunk } = this;
    const r = f.headR;
    if (by && Math.abs(by.side - f.side) >= r + by.headR) return false;
    around.length = 0;
    for (let i = 0; i < all.length; i++) {
      const o = all[i]!;
      const d = o.side - f.side;
      if (d < r + o.headR && -d < r + o.headR && o !== f) around.push(o);
    }
    for (let i = 0; i < pitches.length; i++) {
      const sp = Math.sin(pitches[i]!);
      const cp = Math.cos(pitches[i]!);
      posts.length = 0;
      if (by) {
        this.stand(by, f, sp, cp);
        if (!posts.length) continue;
        posts.length = 0;
      }
      for (let k = 0; k < around.length; k++) this.stand(around[k]!, f, sp, cp);
      this.post(trunk, 0, TRUNK.top, TRUNK.r, f, sp, cp);
      if (posts.length && this.covered(r, most)) return true;
    }
    return false;
  }
  private stand(o: Body, f: Body, sp: number, cp: number): void {
    this.post(o, o.head, o.head, o.headR, f, sp, cp);
    this.post(o, o.low, o.high, o.bodyR, f, sp, cp);
  }
  /** a post from `low` to `high` with round ends, `w` thick, against the face of `f` */
  private post(o: Body, low: number, high: number, w: number, f: Body, sp: number, cp: number): void {
    const r = f.headR;
    const side = o.side - f.side;
    if (side >= r + w || -side >= r + w) return;
    const fn = f.head * sp + f.depth * cp;
    const n0 = low * sp + o.depth * cp - fn;
    const n1 = high * sp + o.depth * cp - fn;
    if (n0 <= 0 && n1 <= 0) return;
    const fy = f.head * cp - f.depth * sp;
    const u0 = low * cp - o.depth * sp - fy;
    const u1 = high * cp - o.depth * sp - fy;
    if (u1 + w > -r && u0 - w < r) this.posts.push(side, u0, n0, u1 - u0, n1 - n0, w);
  }
  /** more than `most` points of a face with the radius `r` are behind the posts */
  private covered(r: number, most: number): boolean {
    const { posts } = this;
    const n = posts.length;
    let left = most;
    for (let i = 0; i < DOTS; i++) {
      // the rest is too few
      if (DOTS - i <= left) return false;
      const px = DOT_X[i]! * r;
      const py = DOT_Y[i]! * r;
      for (let k = 0; k < n; k += 6) {
        const w = posts[k + 5]!;
        const dx = px - posts[k]!;
        if (dx >= w || -dx >= w) continue;
        const up = posts[k + 3]!;
        let dy = py - posts[k + 1]!;
        let near = posts[k + 2]!;
        if (up > 1e-6 && dy > 0) {
          const t = dy < up ? dy / up : 1;
          dy -= up * t;
          near += posts[k + 4]! * t;
        }
        if (near <= 0 || dx * dx + dy * dy >= w * w) continue;
        if (--left < 0) return true;
        break;
      }
    }
    return false;
  }
}

/** How many faces of `group` are hidden by more than half, also by the `others`, who are not in the photo */
export function hiddenFaces(group: readonly Shape[], others: readonly Shape[], yaw: number, pitch: number): number {
  const crowd = new Crowd(yaw);
  const faces = group.map((p) => crowd.add(p));
  for (const o of others) crowd.add(o);
  return faces.filter((f) => crowd.hides(f, [pitch], HALF)).length;
}

/** new places are taken for cameras that look down this much: what hides a face may be higher than another one */
const PITCHES = [PHOTO_PITCH_MIN, PHOTO_PITCH_MIN + 0.15];
/** … and with a little less of a face hidden than the half that counts */
const CLEAR = 0.4 * DOTS;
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
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const crowd = new Crowd(yaw);
  const group = spots.map((p) => crowd.add({ x: p.x, z: p.z, hip: 0.6, scale: 1 }));
  for (const o of others) crowd.add(o);
  const seen = group.map((f) => !crowd.hides(f, PITCHES, CLEAR));
  group.forEach((f, i) => {
    if (seen[i]) return;
    const spot = spots[i]!;
    for (const [side, ahead] of ELSEWHERE) {
      // the first one is the middle, and stays in it
      if (!i && side) continue;
      const x = spot.x + c * side + s * ahead;
      const z = spot.z - s * side + c * ahead;
      if (!paths.isOpen(x, z) || !free(x, z) || spots.some((o) => o !== spot && Math.hypot(o.x - x, o.z - z) <= APART)) continue;
      crowd.move(f, x, z);
      if (crowd.hides(f, PITCHES, CLEAR) || group.some((o, k) => o !== f && seen[k] && crowd.hides(o, PITCHES, CLEAR, f))) continue;
      seen[i] = true;
      [spot.x, spot.z] = [x, z];
      return;
    }
    crowd.move(f, spot.x, spot.z);
  });
  // who can be seen stayed so whoever moved
  return group.filter((f, i) => !seen[i] && crowd.hides(f, PITCHES, HALF)).length;
}
