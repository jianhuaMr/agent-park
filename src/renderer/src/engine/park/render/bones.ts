/** the most bones a model may have (shader and models agree on it) */
export const MAX_BONES = 16;
/** nothing of a person, of what is in their hands or of their shadow is further from where they stand (m) */
export const REACH = 2;
/** from this bone on it is what people hold now and then: the mug; the folder, the book, the sandwich */
export const HELD = 14;
/** nothing of that is there now: a bone of what is not there makes it as good as nothing */
export function handsFree(bones: Float32Array): boolean {
  for (let i = HELD * 16; i < MAX_BONES * 16; i += 16) if (Math.abs(bones[i]!) + Math.abs(bones[i + 1]!) + Math.abs(bones[i + 2]!) > 0.001) return false;
  return true;
}

/**
 * How a person stands while they are modelled: upright, the legs straight, the arms this far out to
 * the sides (rad), so that they are clear of the body.
 */
export const APART = 0.62;
/**
 * For what bends without a seam, bone by bone up to the shins: the bone before it, where it begins in
 * that one's space, and whether it is turned against it by `APART` (1, -1: the arms). And where it
 * begins in the space of the hips while the person is modelled.
 */
export interface Joint {
  before: number;
  at: readonly [number, number, number];
  turn: number;
}
/** a point in the space of `bone`, in that of the bone before it */
export function stepBack(j: Joint, x: number, y: number, z: number): [number, number, number] {
  const [c, s] = [Math.cos(j.turn * APART), Math.sin(j.turn * APART)];
  return [c * x - s * y + j.at[0], s * x + c * y + j.at[1], z + j.at[2]];
}
const [ARM_X, ARM_Y, UPPER, HIP_X, THIGH] = [0.135, 0.335, 0.2, 0.078, 0.3];
/** hip, torso, head, eyes, arm and forearm left and right, thigh and shin left and right (art/person.ts, `B`) */
export const JOINT: readonly Joint[] = [
  { before: 0, at: [0, 0, 0], turn: 0 },
  { before: 0, at: [0, 0.02, 0], turn: 0 },
  { before: 1, at: [0, 0.42, 0], turn: 0 },
  { before: 2, at: [0, 0.245, 0], turn: 0 },
  { before: 1, at: [ARM_X, ARM_Y, 0], turn: 1 },
  { before: 4, at: [0, -UPPER, 0], turn: 0 },
  { before: 1, at: [-ARM_X, ARM_Y, 0], turn: -1 },
  { before: 6, at: [0, -UPPER, 0], turn: 0 },
  { before: 0, at: [HIP_X, 0, 0], turn: 0 },
  { before: 8, at: [0, -THIGH, 0], turn: 0 },
  { before: 0, at: [-HIP_X, 0, 0], turn: 0 },
  { before: 10, at: [0, -THIGH, 0], turn: 0 }
];
/** where a bone begins in the space of the hips, and how it is turned there */
export function rootOf(bone: number): { at: [number, number, number]; turn: number } {
  let at: [number, number, number] = [0, 0, 0];
  let turn = 0;
  for (let b = bone; b > 0; b = JOINT[b]!.before) {
    at = stepBack(JOINT[b]!, ...at);
    turn += JOINT[b]!.turn;
  }
  return { at, turn };
}
/** a point in the space of the hips while the person is modelled, in that of `bone` */
export function intoBone(root: { at: readonly [number, number, number]; turn: number }, x: number, y: number, z: number): [number, number, number] {
  const [c, s] = [Math.cos(root.turn * APART), Math.sin(root.turn * APART)];
  const [px, py] = [x - root.at[0], y - root.at[1]];
  return [c * px + s * py, -s * px + c * py, z - root.at[2]];
}
