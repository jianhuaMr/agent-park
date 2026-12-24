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
