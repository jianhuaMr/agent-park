/**
 * How far out somebody in the hand may hang (pure). They hang from the point that was pressed, and that
 * is high above the ground: seen from low down the ground under the pointer lies metres behind them. The
 * pointer is over the island as long as anything between that ground and their feet is on it, and so long
 * they are exactly where the hand wants them, also out in front of the edge. A pointer beyond the island
 * takes them along ever less, and soon not at all: the way back to the grass stays short.
 */
import type { Camera } from '../render/math';
import { edge, type ParkMap, type Pt } from '../world/map';
import { GIVE, rubber } from './feel';

/** thirds of the way that are left out, one after the other: then the nearest point is known to a hair */
const THIRDS = 40;

/** `ground`: the point of the ground under the pointer; `place`: where the hand wants their feet to be */
export function reach(map: ParkMap, cam: Camera, ground: Pt, place: Pt): Pt {
  if (edge(map, ...place) <= 1 || edge(map, ...ground) <= 1) return place;
  const on = (t: number): Pt => [ground[0] + (place[0] - ground[0]) * t, ground[1] + (place[1] - ground[1]) * t];
  let [a, b] = [0, 1];
  for (let i = 0; i < THIRDS; i++) {
    const d = (b - a) / 3;
    if (edge(map, ...on(a + d)) < edge(map, ...on(b - d))) b -= d;
    else a += d;
  }
  const [x, z] = on((a + b) / 2);
  const e = edge(map, x, z);
  if (e <= 1) return place;
  // back to the edge, and of that way as much as it gives: in the picture, where a step into the depth is short
  const [dx, dz] = [x / e - x, z / e - z];
  const { r, u } = cam;
  const far = Math.hypot(dx * r[0] + dz * r[2], dx * u[0] + dz * u[2]);
  const k = 1 - rubber(far, GIVE.hand) / far;
  return [place[0] + dx * k, place[1] + dz * k];
}
