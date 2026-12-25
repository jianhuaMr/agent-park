/**
 * Where people spend a while that is not a seat (pure): a patch of grass to lie on, flowers, the edge
 * of the water, a place for two to stand and talk. All of it on open ground, off the paths, the
 * desks and the patches a project may come to (tests/unit/renderer/engine/park/pastimes.test.ts).
 */
import { BENCHES, POND, ROUND, TO_VIEWER, type Pt, type Spot } from './map';

const at = (id: string, x: number, z: number, yaw: number, seat: Spot['seat'] = 'stand'): Spot => ({ id, x, z, yaw, seat });
const toward = (x: number, z: number, [tx, tz]: Pt): number => Math.atan2(tx - x, tz - z);

/** room to lie on the back: the head is 0.9 m behind the hips, the feet 0.6 m ahead */
export const SKY: readonly Spot[] = [
  at('sky0', -6.6, -2.5, TO_VIEWER + 0.75, 'ground'), at('sky1', 0.35, 4.3, TO_VIEWER - 0.8, 'ground'), at('sky2', 7.25, 4.45, TO_VIEWER - 0.85, 'ground'), at('sky3', -1.9, -7.0, TO_VIEWER + 0.8, 'ground')
];

/** the groups of flowers there is room beside (art/scenery.ts, `meadow`): they crouch behind them or at their side, seen from the front */
const FLOWERS: readonly (readonly [Pt, number])[] = [[[4.48, 4.94], -0.25], [[-3.56, 4.58], -1.05], [[-6.78, -4.0], 0.2], [[4.91, -4.17], 0.9]];
export const FLOWER_SPOTS: readonly Spot[] = FLOWERS.map(([[x, z], turn], i) => at(`flowers${i}`, x - Math.sin(TO_VIEWER + turn) * 0.66, z - Math.cos(TO_VIEWER + turn) * 0.66, TO_VIEWER + turn));

/** at the edge of the pond, looking over the water */
export const WATER_SPOTS: readonly Spot[] = ([[-5.23, -0.06], [-4.57, 0.89], [-7.3, 3.93]] as const).map(([x, z], i) => at(`water${i}`, x, z, toward(x, z, [POND.x, POND.z])));

/** the middle between two who stand and talk */
export const MEETINGS: readonly Pt[] = [[0.35, 4.3], [-3.0, 3.3], [7.4, 4.75], [7.72, -0.85], [-6.6, -2.5], [3.75, 4.45]];
/** … how far each is from it, side by side as the front view has it, and how much both turn to whoever looks */
const APART = 0.46;
const OPEN = 0.42;
/** … and for two whose hands meet (art/person.ts, HAND_AT.highFive) */
export const HANDS_APART = 0.35;
export function meeting(i: number, apart = APART): [Spot, Spot] {
  const [x, z] = MEETINGS[i]!;
  const d = apart * Math.SQRT1_2;
  const right = (3 * Math.PI) / 4;
  return [at(`meet${i}a`, x - d, z + d, right - OPEN), at(`meet${i}b`, x + d, z - d, right - Math.PI + OPEN)];
}

/** beside a round table, looking at what is on it */
export function onlooker(k: number): Spot {
  const c = ROUND[k]!;
  // (the board of the project is between two other stools)
  const a = 1.5;
  const r = c.r + 0.52;
  return at(`onlooker${k}`, c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, a + Math.PI);
}

/** in front of the line of photos (art/scenery.ts, PHOTO_LINE), between the long table and the bench */
export const PHOTO_SPOTS: readonly Spot[] = [at('photos0', -0.55, -4.0, 2.95), at('photos1', 0.85, -4.45, -2.85)];

/** two who sit side by side on a bench: the ids of their places */
export const BESIDE: readonly (readonly [string, string])[] = BENCHES.map((_, k) => [`bench${k}0`, `bench${k}1`] as const);

/** the places on a blanket, those first where the face is seen from the front */
export const faceOn = (seats: readonly Spot[]): Spot[] => [...seats].sort((p, q) => Math.cos(q.yaw - TO_VIEWER) - Math.cos(p.yaw - TO_VIEWER));
