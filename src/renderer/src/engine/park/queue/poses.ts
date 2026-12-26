/**
 * What the people of the little queue do with their hands (pure): the park's poses, plus carrying,
 * presenting and running. A pose here is the park's pose list with the two laptops behind it: the
 * open one and the closed one, each with its place and turn, so that everything blends alike.
 */
import { B, P, poseAt, setBones, type Pose } from '../art/person';
import { mul, trs, type M4 } from '../render/math';

export type Doing = 'stand' | 'mug' | 'nap' | 'type' | 'still' | 'carry' | 'run' | 'present' | 'ask' | 'error' | 'deliver';

const Z = P.size;
/** open laptop: size, x, y, z, turn; closed laptop: size, x, y, z, turn, tilt; how much longer the raised arm is */
export const PROPS = { open: Z, ox: Z + 1, oy: Z + 2, oz: Z + 3, ory: Z + 4, shut: Z + 5, sx: Z + 6, sy: Z + 7, sz: Z + 8, sry: Z + 9, srz: Z + 10, arm: Z + 11, size: Z + 12 } as const;
const Q = PROPS;
const HIP = 0.6;

function left(p: Pose, x: number, y: number, z: number): void {
  p[P.hlx] = x;
  p[P.hly] = y;
  p[P.hlz] = z;
}
function right(p: Pose, x: number, y: number, z: number): void {
  p[P.hrx] = x;
  p[P.hry] = y;
  p[P.hrz] = z;
}
/** the closed laptop under the left arm */
function underArm(p: Pose): void {
  p[Q.shut] = 1;
  p[Q.sx] = 0.262;
  p[Q.sy] = 0.775;
  p[Q.sz] = 0.05;
  p[Q.srz] = 0.1;
  left(p, 0.31, 0.665, 0.09);
}

/** the wanted pose at the person's own time `t` (s); `ph` = walking phase (rad), `k` = their rhythm (0..1) */
export function poseOf(out: Float32Array, d: Doing, t: number, ph: number, k: number): Float32Array {
  const p = out;
  const breathe = Math.sin(t * 1.7 + k * 9) * 0.006;
  switch (d) {
    case 'nap':
      poseAt(p, 'nap', 'ground', t, 0, k);
      break;
    case 'mug':
      poseAt(p, 'mug', 'stand', t, 0, k);
      break;
    case 'carry':
    case 'run': {
      poseAt(p, 'walk', 'stand', t, ph, k);
      underArm(p);
      if (d === 'carry') break;
      const a = Math.sin(ph);
      const c = Math.cos(ph);
      p[P.hipY] = HIP + 0.02 + Math.abs(c) * 0.055;
      p[P.flz] = a * 0.34;
      p[P.fly] = 0.06 + Math.max(0, c) * 0.24;
      p[P.frz] = -a * 0.34;
      p[P.fry] = 0.06 + Math.max(0, -c) * 0.24;
      p[P.torsoX] = 0.24;
      p[P.torsoY] = -a * 0.16;
      p[P.headX] = -0.16;
      right(p, -0.27, 0.83 + a * 0.1, 0.1 + a * 0.24);
      break;
    }
    case 'type': {
      poseAt(p, 'stand', 'stand', t, 0, k);
      const q = t * 10 + k * 20;
      p[Q.open] = 1;
      p[Q.oy] = 0.765;
      p[Q.oz] = 0.33;
      left(p, 0.12, 0.735, 0.27);
      right(p, -0.09 + Math.sin(q * 0.31) * 0.03, 0.83 + Math.max(0, Math.sin(q)) * 0.03, 0.25);
      p[P.torsoX] = 0.05 + breathe;
      p[P.headX] = 0.17 + Math.sin(t * 0.7 + k * 5) * 0.03;
      p[P.headY] = Math.sin(t * 0.45 + k * 7) * 0.08;
      break;
    }
    case 'present': {
      // the screen toward the user, the other hand up
      poseAt(p, 'raiseOn', 'stand', t, 0, k);
      p[Q.open] = 1.12;
      p[Q.ox] = 0.1;
      p[Q.oy] = 0.79;
      p[Q.oz] = 0.3;
      p[Q.ory] = Math.PI;
      left(p, 0.25, 0.775, 0.26);
      // well over the head: the arm of these big-headed people only just reaches its top
      right(p, -0.31 + Math.sin(t * 4.2 + k) * 0.035, 1.34, 0.05);
      p[Q.arm] = 0.42;
      break;
    }
    case 'ask':
      // a guess: the laptop stays shut, the hand only half way up
      poseAt(p, 'stand', 'stand', t, 0, k);
      p[Q.shut] = 1;
      p[Q.sx] = 0.05;
      p[Q.sy] = 0.82;
      p[Q.sz] = 0.2;
      p[Q.sry] = Math.PI / 2;
      left(p, 0.04, 0.75, 0.25);
      right(p, -0.37, 1.2 + Math.sin(t * 2.1 + k) * 0.02, 0.12);
      p[P.headY] = 0;
      p[P.headZ] = -0.14;
      p[P.headX] = -0.04;
      break;
    case 'error':
      poseAt(p, 'error', 'stand', t, 0, k);
      underArm(p);
      p[P.headY] = Math.sin(t * 1.3 + k) * 0.12;
      break;
    case 'deliver':
      poseAt(p, 'hold', 'stand', t, 0, k);
      left(p, 0.13, 0.8, 0.33);
      right(p, -0.13, 0.8, 0.33);
      p[P.torsoX] = 0.06;
      p[P.headX] = -0.1;
      break;
    case 'still':
      poseAt(p, 'still', 'stand', 0, 0, k);
      underArm(p);
      break;
    default:
      poseAt(p, 'stand', 'stand', t, 0, k);
      underArm(p);
  }
  // the shut laptop goes away and comes back at the arm, not at the feet
  if (!p[Q.shut]) {
    p[Q.sx] = 0.2;
    p[Q.sy] = 0.78;
    p[Q.sz] = 0.1;
  }
  if (!p[Q.open]) {
    p[Q.oy] = 0.77;
    p[Q.oz] = 0.28;
  }
  return p;
}

/** bones of the person, with the open laptop where the pose wants it */
export function setQueueBones(bones: Float32Array, p: Float32Array): void {
  setBones(bones, p);
  const long = p[Q.arm]!;
  if (long > 0.01) {
    const [arm, fore] = [B.armR * 16, B.foreR * 16];
    for (let i = 0; i < 3; i++) {
      bones[fore + 12 + i]! += (bones[fore + 12 + i]! - bones[arm + 12 + i]!) * long;
      bones[arm + 4 + i]! *= 1 + long;
      bones[fore + 4 + i]! *= 1 + long;
    }
  }
  const s = p[Q.open]!;
  if (s > 0.05) bones.set(trs(p[Q.ox]!, p[Q.oy]!, p[Q.oz]!, p[Q.ory]!, 0, 0, s), B.laptop * 16);
}

/** where the shut laptop is, from the person's own place; null = put away */
export function shutLaptop(model: M4, p: Float32Array): M4 | null {
  const s = p[Q.shut]!;
  return s > 0.05 ? mul(model, trs(p[Q.sx]!, p[Q.sy]!, p[Q.sz]!, p[Q.sry]!, 0, p[Q.srz]!, s)) : null;
}
