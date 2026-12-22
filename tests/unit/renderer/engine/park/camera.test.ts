import { describe, expect, it } from 'vitest';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { cameraOf, cross, dot, ELEV, FRONT, fromPicture, onGround, SUN, toPicture, VF, VR, VU } from '../../../../../src/renderer/src/engine/park/render/math';
import { weld } from '../../../../../src/renderer/src/engine/park/render/weld';
import { headBox } from '../../../../../src/renderer/src/engine/park/view/heads';
import { Orbit, outlineOf, PITCH_MAX, PITCH_MIN, UNIT } from '../../../../../src/renderer/src/engine/park/view/orbit';
import { blobOf, covers, Veils } from '../../../../../src/renderer/src/engine/park/view/veil';
import { PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';

const same = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9): void => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(a[i]!).toBeCloseTo(b[i]!, digits);
};
const YAWS = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);
const PITCHES = [14, 20, 27, 34, 45, 57, 68].map((d) => (d * Math.PI) / 180);

const still = sceneryMesh(PARK_MAP);
const crowns = crownMeshes(PARK_MAP).map((c) => c.mesh);
const outline = outlineOf([still.verts, ...crowns.map((c) => c.verts)]);
const orbit = (w = 1424, h = 861, dpr = 1): Orbit => {
  const o = new Orbit(PARK_MAP.bounds, outline);
  o.size(w, h, dpr);
  return o;
};

describe('the camera', () => {
  it('is the old fixed view at the front', () => {
    same(FRONT.r, VR);
    same(FRONT.u, VU);
    same(FRONT.f, VF);
    same(FRONT.sun, SUN);
  });

  it('is a right-angled frame everywhere, with the light always from the same side of the picture', () => {
    const light = [dot(SUN, VR), SUN[1]];
    for (const yaw of YAWS)
      for (const pitch of PITCHES) {
        const c = cameraOf(yaw, pitch);
        same(cross(c.r, c.u), [-c.f[0], -c.f[1], -c.f[2]]);
        for (const v of [c.r, c.u, c.f, c.sun]) expect(Math.hypot(...v)).toBeCloseTo(1, 9);
        same([dot(c.sun, c.r), c.sun[1]], light);
      }
  });

  it('finds the ground under a point of the picture', () => {
    same(onGround(FRONT, 1.3, -2.4), fromPicture(1.3, -2.4));
    for (const yaw of YAWS)
      for (const pitch of PITCHES) {
        const c = cameraOf(yaw, pitch);
        const [x, z] = [3.7, -5.1];
        same(onGround(c, dot([x, 0, z], c.r), dot([x, 0, z], c.u)), [x, z], 7);
      }
  });
});

describe('the orbit', () => {
  it('shows the front exactly where it always was', () => {
    const [l, b, r, t] = PARK_MAP.bounds;
    const o = orbit();
    expect(o.view.scale).toBeCloseTo(Math.min(1424 / (r - l), 861 / (t - b)), 9);
    same([o.view.x, o.view.y], [(l + r) / 2, (b + t) / 2]);
    expect(o.view.cam).toBe(FRONT);
    const [px, py] = toPicture(2, 1, -3);
    same(o.toScreen(2, 1, -3), [712 + (px - o.view.x) * o.view.scale, 430.5 - (py - o.view.y) * o.view.scale], 7);
  });

  it('has the whole island in the window from every side, and never jumps in size', () => {
    for (const [w, h] of [[1424, 861], [700, 900], [1900, 600]] as const) {
      const o = orbit(w, h);
      // the island's own corners: rim, crowns, underside
      const pts: [number, number, number][] = [];
      for (const v of [still.verts, ...crowns.map((c) => c.verts)]) for (let i = 0; i < v.length; i += 16 * 37) pts.push([v[i]!, v[i + 1]!, v[i + 2]!]);
      for (const pitch of PITCHES)
        for (const yaw of YAWS) {
          // near the front the view is the old one, which lets the underside hang out of the picture
          if (Math.hypot(Math.min(yaw, Math.PI * 2 - yaw), pitch - ELEV) < 0.5) continue;
          o.pose = { ...o.pose, yaw, pitch };
          for (const p of pts) {
            const [x, y] = o.toScreen(...p);
            expect(x > -1 && x < w + 1 && y > -1 && y < h + 1, `${yaw} ${pitch} ${p.join()}`).toBe(true);
          }
        }
      o.home(0);
      let last = o.view.scale;
      for (let i = 0; i < 720; i++) {
        o.turnBy(Math.PI / 360, 0);
        expect(Math.abs(o.view.scale / last - 1)).toBeLessThan(0.02);
        last = o.view.scale;
      }
    }
  });

  it('keeps the place under the pointer while zooming, and under the hand while moving aside', () => {
    const o = orbit();
    o.pose = { ...o.pose, yaw: 1.1, scale: 5 };
    const [sx, sy] = [800, 380];
    const p = o.ground(sx, sy);
    o.zoomBy(1.4, sx - 712, 430.5 - sy);
    same(o.toScreen(p[0], 0, p[1]), [sx, sy], 5);
    o.pan(30, -12);
    same(o.toScreen(p[0], 0, p[1]), [sx + 30, sy - 12], 5);
  });

  it('limits the tilt, not the turn, and comes back to the front by the shorter way', () => {
    const o = orbit();
    o.turnBy(9, 5);
    expect(o.pose).toMatchObject({ yaw: 9, pitch: PITCH_MAX });
    o.turnBy(0, -9);
    expect(o.pose.pitch).toBe(PITCH_MIN);
    o.home(700);
    let n = 0;
    while (o.busy && n++ < 200) o.step(1 / 60);
    expect(n).toBeLessThan(60);
    expect(o.pose).toEqual({ yaw: Math.PI * 2, pitch: ELEV, scale: 'auto', x: 0, y: null, z: 0 });
    // a whole turn away it is still the same picture
    same([o.view.x, o.view.y, o.view.scale], [orbit().view.x, orbit().view.y, orbit().view.scale], 6);
  });

  it('follows somebody, and may be turned meanwhile', () => {
    const o = orbit();
    o.fly({ x: 5, y: 0.8, z: 2, scale: 6 }, 500);
    for (let i = 0; i < 60; i++) {
      o.follow({ x: 5 - i * 0.02, y: 0.8, z: 2 });
      o.step(1 / 60);
    }
    o.turnBy(1, 0.1);
    for (let i = 0; i < 90; i++) o.step(1 / 60);
    const [x, y] = o.toScreen(5 - 59 * 0.02, 0.8, 2);
    expect(Math.hypot(x - 712, y - 430.5)).toBeLessThan(3);
  });

  it('a push runs out by itself; a touch stops it', () => {
    const o = orbit();
    o.spin(3, 0);
    let n = 0;
    while (o.busy && n++ < 1000) o.step(1 / 60);
    expect(n).toBeLessThan(150);
    expect(o.pose.yaw).toBeGreaterThan(0.5);
    o.spin(3, 0);
    o.stop();
    expect(o.busy).toBe(false);
    expect(o.step(1 / 60)).toBe(false);
  });

  it('says the scale it is going to have, so that repeated presses add up', () => {
    const o = orbit();
    const s = o.scale;
    o.fly({ scale: s * 1.2 }, 200);
    o.step(1 / 60);
    expect(o.scale).toBeCloseTo(s * 1.2, 6);
    expect(o.view.scale / UNIT).toBeLessThan(s * 1.19);
  });

  it('the widget always shows all of its island', () => {
    const o = new Orbit(WIDGET_MAP.bounds, outlineOf([sceneryMesh(WIDGET_MAP).verts]), true);
    o.size(300, 200, 1);
    const s = o.view.scale;
    o.pose = { ...o.pose, scale: 9 };
    expect(o.view.scale).toBe(s);
  });
});

describe('tree crowns in the way', () => {
  it('grow thin only while somebody stands behind them', () => {
    const v = new Veils(crowns);
    const b = blobOf(crowns[0]!);
    const c = cameraOf(2, ELEV);
    const at = (d: number): number[] => [b.x + c.f[0] * d, b.y + c.f[1] * d, b.z + c.f[2] * d];
    expect(covers(b, c, ...(at(4) as [number, number, number]), 0.9)).toBe(true);
    expect(covers(b, c, ...(at(-4) as [number, number, number]), 0.9)).toBe(false);
    expect(v.step(0.1, c, at(4), false)).toBe(true);
    expect(v.thin[0]).toBeGreaterThan(0);
    expect(v.thin[0]).toBeLessThan(1);
    expect(v.step(1, c, at(4), false)).toBe(false);
    expect(v.thin[0]).toBe(1);
    v.step(1, c, [], false);
    expect(v.thin[0]).toBe(0);
    v.step(0, c, at(4), true);
    expect(v.thin[0]).toBe(1);
  });
});

describe('heads at the edge', () => {
  it('stand inside the picture, on the right side, clear of the buttons and of one another', () => {
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (const [x, y] of [[-300, 400], [-300, 402], [1700, 830], [1700, 845], [700, -50], [700, 400]] as const) {
      const b = headBox(x, y, 1424, 861, 1, taken);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(1424);
      expect(b.y + b.h).toBeLessThanOrEqual(861);
      expect(b.x + b.w > 1424 - 60 && b.y + b.h > 861 - 170).toBe(false);
      for (const q of taken) expect(Math.abs(q.x - b.x) >= b.w || Math.abs(q.y - b.y) >= b.h).toBe(true);
      taken.push(b);
    }
    expect(taken[0]!.x).toBeLessThan(40);
    expect(taken[2]!.x).toBeGreaterThan(1300);
    expect(taken[4]!.y).toBeLessThan(40);
  });
});

describe('welding', () => {
  it('keeps every corner of every triangle and is much smaller', () => {
    const { verts, index } = weld(still.verts, 16);
    expect(index.length * 16).toBe(still.verts.length);
    expect(verts.length * 3).toBeLessThan(still.verts.length);
    let wrong = 0;
    for (let i = 0; i < index.length; i++) for (let k = 0; k < 16; k++) if (verts[index[i]! * 16 + k] !== still.verts[i * 16 + k]) wrong++;
    expect(wrong).toBe(0);
  });
});
