/** The way of a paper plane from hand to hand: up, around the big tree, down again (pure). */
import { clamp } from '../render/math';
import { TREE } from '../world/map';

/** the crown of the big tree, and some air */
const KEEP = 3.0;

export interface PlaneAt {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export function planeSeconds(d: number): number {
  return 1.6 + 0.8 * clamp((d - 3) / 11, 0, 1);
}

/** how far to the side the way has to swing (world x / z), so that it does not cut through the tree */
export function detour(ax: number, az: number, bx: number, bz: number): readonly [number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 0.01) return [0, 0];
  const u = clamp(((TREE.x - ax) * dx + (TREE.z - az) * dz) / l2, 0.12, 0.88);
  const px = ax + dx * u - TREE.x;
  const pz = az + dz * u - TREE.z;
  const d = Math.hypot(px, pz);
  const l = Math.sqrt(l2);
  // also a free way is not a ruler: a slight curve
  // who sits under the tree is reached from the side as well, but not in a wide circle
  const keep = Math.min(KEEP, Math.hypot(ax - TREE.x, az - TREE.z) + 0.6, Math.hypot(bx - TREE.x, bz - TREE.z) + 0.6);
  if (d >= keep) return [(-dz / l) * 0.35, (dx / l) * 0.35];
  const s = Math.min(6, (keep - d) / (4 * u * (1 - u)));
  // straight through the trunk: any side is as good
  const nx = d < 0.05 ? -dz / l : px / d;
  const nz = d < 0.05 ? dx / l : pz / d;
  return [nx * s, nz * s];
}

export function planeAt(out: PlaneAt, u: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, side: readonly [number, number]): PlaneAt {
  // quick out of the hand, slower at the end
  const e = u + 0.22 * u * (1 - u);
  const d = Math.hypot(bx - ax, bz - az);
  const top = 0.55 + d * 0.09;
  const b = 4 * e * (1 - e);
  const db = 4 * (1 - 2 * e);
  out.x = ax + (bx - ax) * e + side[0] * b;
  out.y = ay + (by - ay) * e + top * b;
  out.z = az + (bz - az) * e + side[1] * b;
  const vx = bx - ax + side[0] * db;
  const vy = by - ay + top * db;
  const vz = bz - az + side[1] * db;
  out.yaw = Math.atan2(vx, vz);
  out.pitch = -Math.atan2(vy, Math.hypot(vx, vz)) * 0.8;
  // it leans into the turn: how the heading changes along the way
  const ax2 = -8 * side[0];
  const az2 = -8 * side[1];
  const bend = (vz * ax2 - vx * az2) / Math.max(0.5, vx * vx + vz * vz);
  out.roll = clamp(-bend * 0.45, -0.75, 0.75) + Math.sin(u * 17) * 0.07;
  return out;
}
