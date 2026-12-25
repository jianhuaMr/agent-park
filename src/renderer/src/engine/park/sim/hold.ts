/**
 * Something small in somebody's hand or on their head (pure): where it is in the world, from the
 * pose they have in this picture. For props that are not part of the figure itself (a cup, a hat, …).
 */
import { HEAD_TOP, P, type Pose } from '../art/person';
import { apply, mul, trs, type M4 } from '../render/math';
import type { PropKind } from './stage';
import type { PropList } from './props';

/** where: in the left or the right hand, between the two, or on top of the head */
export type Hold = 'left' | 'right' | 'hands' | 'head';
/** what of somebody counts for it (an `Actor` is one) */
export interface Holder {
  x: number;
  /** how far their feet are over the ground */
  y: number;
  z: number;
  yaw: number;
  scale: number;
  pose: Pose;
}
export interface Held {
  x: number;
  y: number;
  z: number;
  /** the way they face, the head's turn included when it is on the head */
  yaw: number;
}
/** the head sits this high over the hips (as art/person.ts builds it), and its top that much higher */
const HEAD = 0.56;
const NECK = HEAD_TOP - HEAD;
const [hip, torso, head, one] = Array.from({ length: 4 }, () => new Float32Array(16)) as [M4, M4, M4, M4];

/**
 * The point of `a` something is held at, in the world. `up`, `ahead`: so far over it and in front of
 * it, in their own size (a cup stands on the hand, a hat sits a little into the hair)
 */
export function heldAt(a: Holder, where: Hold, up = 0, ahead = 0, out: Held = { x: 0, y: 0, z: 0, yaw: 0 }): Held {
  const p = a.pose;
  let [x, y, z] = [0, 0, 0];
  let yaw = a.yaw;
  if (where === 'head') {
    // the same chain as the figure's bones
    trs(0, p[P.hipY]!, p[P.hipZ]!, 0, 0, 0, 1, 1, hip);
    mul(hip, trs(0, 0.02, 0, p[P.torsoY]!, p[P.torsoX]!, p[P.torsoZ]!, 1, 1, one), torso);
    mul(torso, trs(0, NECK, 0, p[P.headY]!, p[P.headX]!, p[P.headZ]!, 1, 1, one), head);
    [x, y, z] = apply(head, 0, HEAD + up, ahead);
    yaw += p[P.torsoY]! + p[P.headY]!;
  } else {
    const [l, r] = [where !== 'right' ? 1 : 0, where !== 'left' ? 1 : 0];
    x = (p[P.hlx]! * l + p[P.hrx]! * r) / (l + r);
    y = (p[P.hly]! * l + p[P.hry]! * r) / (l + r) + up;
    z = (p[P.hlz]! * l + p[P.hrz]! * r) / (l + r) + ahead;
  }
  const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
  out.x = a.x + (x * c + z * s) * a.scale;
  out.y = a.y + y * a.scale;
  out.z = a.z + (z * c - x * s) * a.scale;
  out.yaw = yaw;
  return out;
}

const at: Held = { x: 0, y: 0, z: 0, yaw: 0 };
/** puts a prop there: it turns with them, and is as large as they are */
export function hold(out: PropList, kind: PropKind, a: Holder, where: Hold, opts: { up?: number; ahead?: number; tint?: number; fade?: number; scale?: number } = {}): void {
  heldAt(a, where, opts.up, opts.ahead, at);
  out.put(kind, at.x, at.y, at.z, at.yaw, 0, 0, a.scale * (opts.scale ?? 1), opts.fade ?? 0, opts.tint ?? 0);
}
