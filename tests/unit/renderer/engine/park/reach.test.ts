/** Somebody in the hand near the edge of the island: where the hand wants them as long as it is over the island, and not much further. */
import { describe, expect, it } from 'vitest';
import { cameraOf, onGround, type Camera } from '../../../../../src/renderer/src/engine/park/render/math';
import { reach } from '../../../../../src/renderer/src/engine/park/view/reach';
import { edge, PARK_MAP, type Pt } from '../../../../../src/renderer/src/engine/park/world/map';

const DEG = Math.PI / 180;
/** the ground plane where a point of the picture (m, from the island's middle) is `up` m above it */
const under = (cam: Camera, x: number, y: number, up: number): Pt => {
  const [gx, gz] = onGround(cam, x, y - up * cam.u[1]);
  return [gx, gz];
};
const seen = (cam: Camera, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const [dx, dz] = [ax - bx, az - bz];
  return Math.hypot(dx * cam.r[0] + dz * cam.r[2], dx * cam.u[0] + dz * cam.u[2]);
};
const VIEWS = [14, 34, 68].flatMap((pitch) => [0, 50, 130, 235].map((yaw) => cameraOf(yaw * DEG, pitch * DEG)));
/** how far above the ground the point is that is held: somebody up in the air, pressed at the legs, the chest, the head */
const HOLDS = [0.75, 1.3, 1.9];

describe('the reach of a hand with somebody in it', () => {
  it('is all of the island, whatever part of them is held and however far out in front of it they hang', () => {
    let [n, out] = [0, 0];
    for (const cam of VIEWS)
      for (const up of HOLDS)
        for (let x = -11; x <= 11; x += 0.5)
          for (let y = -10; y <= 10; y += 0.5) {
            const ground = under(cam, x, y, 0);
            if (edge(PARK_MAP, ...ground) > 1) continue;
            const place = under(cam, x, y, up);
            expect(reach(PARK_MAP, cam, ground, place)).toEqual(place);
            n++;
            out = Math.max(out, edge(PARK_MAP, ...place));
          }
    expect(n).toBeGreaterThan(5000);
    // from low down that is far out
    expect(out).toBeGreaterThan(1.5);
  });

  it('is theirs as well when they are over the island and only the ground under the pointer is not, or when it lies between the two', () => {
    expect(reach(PARK_MAP, VIEWS[0]!, [-9, -9], [2, 3])).toEqual([2, 3]);
    expect(reach(PARK_MAP, VIEWS[0]!, [-12, -12], [12, 12])).toEqual([12, 12]);
  });

  it('ends softly beyond the edge: they follow ever less, without a jump, and hang at most 60 cm of the picture further out', () => {
    const step = 0.02;
    for (const cam of VIEWS)
      for (const up of HOLDS)
        for (let a = 0; a < 360; a += 36) {
          let [was, left, most, beyond] = [null as Pt | null, false, 0, 0];
          for (let d = 0; d < 18; d += step) {
            const [x, y] = [Math.cos(a * DEG) * d, Math.sin(a * DEG) * d];
            const [ground, want] = [under(cam, x, y, 0), under(cam, x, y, up)];
            const at = reach(PARK_MAP, cam, ground, want);
            const lag = seen(cam, at, want);
            if (was) expect(seen(cam, at, was)).toBeLessThan(step * 1.02);
            // no way back into the hand
            expect(lag).toBeGreaterThan(most - 1e-6);
            most = Math.max(most, lag);
            left ||= lag > 0;
            // 10 cm beyond it they have come along most of the way: a hard end would leave them behind by all of it
            if (left && ++beyond === 5) expect(lag).toBeLessThan(0.04);
            was = at;
            if (!left) continue;
            // moved in by those 60 cm, something between the ground and their feet is over the island
            const [gx, gz] = [ground[0] + at[0] - want[0], ground[1] + at[1] - want[1]];
            let near = Infinity;
            for (let t = 0; t <= 1; t += 1 / 32) {
              const [px, pz] = [gx + (at[0] - gx) * t, gz + (at[1] - gz) * t];
              const e = edge(PARK_MAP, px, pz);
              if (e > 1) near = Math.min(near, seen(cam, [px, pz], [px / e, pz / e]));
              else near = 0;
            }
            expect(near).toBeLessThan(0.62);
          }
          expect(left).toBe(true);
          expect(most).toBeGreaterThan(5);
        }
  });
});
