/** Where everybody stands for the photo: two loose rows in front of the big tree (pure). */
import type { PathFinder } from '../world/path';
import { TREE, type Spot } from '../world/map';

export const PHOTO_MAX = 16;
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
