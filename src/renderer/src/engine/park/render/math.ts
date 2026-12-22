/**
 * Small matrix / view helpers of the park (pure). The world is seen without perspective, so a
 * camera is only a direction: the picture plane has a right and an up vector, and the third one
 * points into the picture. `VR`, `VU`, `VF` are the front view (from the +x +z corner, looking
 * down): small pictures of people use only that one. `cameraOf` turns it around the island.
 */
export type V3 = readonly [number, number, number];
/** column-major 4x4 */
export type M4 = Float32Array;

/** how far the front view looks down */
export const ELEV = (34 * Math.PI) / 180;
const ce = Math.cos(ELEV);
const se = Math.sin(ELEV);
const Q = Math.SQRT1_2;
export const VR: V3 = [Q, 0, -Q];
export const VU: V3 = [-se * Q, ce, -se * Q];
export const VF: V3 = [-ce * Q, -se, -ce * Q];
/** toward the sun: shadows fall to the right of the picture */
export const SUN: V3 = norm([-0.5, 0.78, 0.42]);

export function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}
/** a world point on the picture plane, in world units: right, up */
export function toPicture(x: number, y: number, z: number): [number, number] {
  return [x * VR[0] + z * VR[2], x * VU[0] + y * VU[1] + z * VU[2]];
}
/** the ground point (y = 0) under a picture-plane point */
export function fromPicture(px: number, py: number): [number, number] {
  const s = px / Q; // x - z
  const t = -py / (se * Q); // x + z
  return [(s + t) / 2, (t - s) / 2];
}

/** a direction to look from; the light turns with it, so every side is lit like the front */
export interface Camera {
  /** radians from the front view: the viewer walks around the island, to their right */
  yaw: number;
  /** radians the view looks down */
  pitch: number;
  r: V3;
  u: V3;
  f: V3;
  /** toward the sun */
  sun: V3;
}
export function cameraOf(yaw: number, pitch: number): Camera {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  // where the viewer stands on the ground: the front corner, turned
  const hx = (cy + sy) * Q;
  const hz = (cy - sy) * Q;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    yaw,
    pitch,
    r: [hz, 0, -hx],
    u: [-sp * hx, cp, -sp * hz],
    f: [-cp * hx, -sp, -cp * hz],
    sun: [SUN[0] * cy + SUN[2] * sy, SUN[1], SUN[2] * cy - SUN[0] * sy]
  };
}
export const FRONT: Camera = cameraOf(0, ELEV);
/** the ground point (y = 0) under a picture-plane point of a camera */
export function onGround(c: Camera, px: number, py: number): [number, number] {
  const cp = c.u[1];
  // along the ground, away from the viewer
  const d = py / Math.max(1e-3, -c.f[1]);
  return [c.r[0] * px + (c.f[0] / cp) * d, c.r[2] * px + (c.f[2] / cp) * d];
}

export function ident(out: M4 = new Float32Array(16)): M4 {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}
export function mul(a: M4, b: M4, out: M4 = new Float32Array(16)): M4 {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4]!;
    const b1 = b[c * 4 + 1]!;
    const b2 = b[c * 4 + 2]!;
    const b3 = b[c * 4 + 3]!;
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b0 + a[4 + r]! * b1 + a[8 + r]! * b2 + a[12 + r]! * b3;
  }
  return out;
}
/** translate, then rotate y, x, z (applied to a point: z first), then scale */
export function trs(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s = 1, sy = s): M4 {
  const cy = Math.cos(ry);
  const sny = Math.sin(ry);
  const cx = Math.cos(rx);
  const snx = Math.sin(rx);
  const cz = Math.cos(rz);
  const snz = Math.sin(rz);
  const o = new Float32Array(16);
  o[0] = (cy * cz + sny * snx * snz) * s;
  o[1] = cx * snz * s;
  o[2] = (-sny * cz + cy * snx * snz) * s;
  o[4] = (-cy * snz + sny * snx * cz) * sy;
  o[5] = cx * cz * sy;
  o[6] = (sny * snz + cy * snx * cz) * sy;
  o[8] = sny * cx * s;
  o[9] = -snx * s;
  o[10] = cy * cx * s;
  o[12] = x;
  o[13] = y;
  o[14] = z;
  o[15] = 1;
  return o;
}
export function apply(m: M4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
  ];
}
/** a direction through the matrix, normalized */
export function applyDir(m: M4, x: number, y: number, z: number): V3 {
  return norm([m[0]! * x + m[4]! * y + m[8]! * z, m[1]! * x + m[5]! * y + m[9]! * z, m[2]! * x + m[6]! * y + m[10]! * z]);
}
export function rgb(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** shortest signed turn from angle a to b */
export function turn(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
