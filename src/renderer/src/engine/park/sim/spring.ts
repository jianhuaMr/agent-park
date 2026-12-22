/**
 * A critically damped spring (pure): on its way as fast as it can be without swinging over, with the
 * speed it already has. Worked out as a function of time: 60 and 144 steps a second give the same.
 */
export interface Spring {
  at: number;
  /** per second */
  v: number;
}
export const spring = (at = 0): Spring => ({ at, v: 0 });

/** `rate` per second: 99% of the way after 6.6 / rate */
export function pull(s: Spring, goal: number, rate: number, dt: number): void {
  const d = s.at - goal;
  const c = s.v + rate * d;
  const e = Math.exp(-rate * dt);
  s.at = goal + (d + c * dt) * e;
  s.v = (s.v - rate * c * dt) * e;
}
/** closer than `near`, and too slow to be seen */
export const stands = (s: Spring, goal: number, near: number): boolean => Math.abs(s.at - goal) < near && Math.abs(s.v) < near * 40;
export function rest(s: Spring, at: number): void {
  s.at = at;
  s.v = 0;
}
