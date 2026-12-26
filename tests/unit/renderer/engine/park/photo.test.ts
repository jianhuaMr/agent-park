/** The places of the group photo: the count of hidden faces against a plain one, and no work done twice. */
import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../../../../src/renderer/src/engine/core/rng';
import { hiddenFaces, PHOTO_PITCH_MIN, photoSpots, stepAside, type Shape } from '../../../../../src/renderer/src/engine/park/sim/photo';
import { PARK_MAP, TREE } from '../../../../../src/renderer/src/engine/park/world/map';
import { PathFinder } from '../../../../../src/renderer/src/engine/park/world/path';
import { agent, known, steps, waiting, World } from './people';

/** more than half of the head of `p` is hidden, or nearly all from the brows to the mouth; point by point, without any way around the work */
const gone = (p: Shape, all: readonly Shape[], yaw: number, pitch: number): boolean => covered(p, all, yaw, pitch, 0, 0.675, 0.25) > 0.5 || covered(p, all, yaw, pitch, 0.23, 0.645, 0.15) > 0.8;
function covered(p: Shape, all: readonly Shape[], yaw: number, pitch: number, ahead: number, up: number, size: number): number {
  const [s, c, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  /** as the camera sees a point: to the right, up, near */
  const see = (x: number, y: number, z: number): number[] => [x * c - z * s, y * cp - (x * s + z * c) * sp, y * sp + (x * s + z * c) * cp];
  const face = see(p.x + s * ahead * p.scale, (p.hip + up) * p.scale, p.z + c * ahead * p.scale);
  const posts = all.filter((o) => o !== p).flatMap((o) => [
    [see(o.x, (o.hip + 0.705) * o.scale, o.z), see(o.x, (o.hip + 0.705) * o.scale, o.z), 0.32 * o.scale],
    [see(o.x, 0.2 * o.scale, o.z), see(o.x, (o.hip + 0.36) * o.scale, o.z), 0.2 * o.scale]
  ] as [number[], number[], number][]);
  posts.push([see(TREE.x, 0, TREE.z), see(TREE.x, 2.7, TREE.z), 0.34]);
  for (const t of PARK_MAP.trees) if (t.kind === 'pine') for (let i = 0; i < 4; i++) {
    const at = see(t.x, (0.72 + i * 0.55) * t.s, t.z);
    posts.push([at, at, (0.84 - i * 0.18) * t.s]);
  }
  let n = 0;
  for (let i = 0; i < 40; i++) {
    const r = Math.sqrt((i + 0.5) / 40) * size * p.scale;
    const x = face[0]! + r * Math.cos(i * 2.39996);
    const y = face[1]! + r * Math.sin(i * 2.39996);
    if (posts.some(([a, b, w]) => {
      const t = b[1]! - a[1]! > 1e-6 ? Math.max(0, Math.min(1, (y - a[1]!) / (b[1]! - a[1]!))) : 0;
      return Math.hypot(x - a[0]!, y - a[1]! - (b[1]! - a[1]!) * t) < w && a[2]! + (b[2]! - a[2]!) * t > face[2]!;
    })) n++;
  }
  return n / 40;
}
const PITCHES = [PHOTO_PITCH_MIN, PHOTO_PITCH_MIN + 0.15];

describe('the places of the photo', () => {
  it('somebody is hidden exactly when more than half of the points of the head are, or most of those around the eyes, from anywhere', () => {
    const r = mulberry32(5);
    let hidden = 0;
    for (let i = 0; i < 400; i++) {
      const shapes = Array.from({ length: 1 + Math.floor(r() * 24) }, (): Shape => ({ x: TREE.x + (r() - 0.5) * 7, z: TREE.z + (r() - 0.5) * 7, hip: [0.6, 0.52, 0.13][Math.floor(r() * 3)]!, scale: r() < 0.6 ? 1 : 0.6 + r() * 0.5 }));
      const group = shapes.slice(0, 16);
      const [yaw, pitch] = [r() * 6.3, r() * 1.4];
      const n = group.filter((p) => gone(p, shapes, yaw, pitch)).length;
      expect(hiddenFaces(group, shapes.slice(16), yaw, pitch), `view ${i}`).toBe(n);
      hidden += n;
    }
    expect(hidden).toBeGreaterThan(200);
  });
  it('hair that looks over the head before it is no face: a group is seen from where it stands for, and hardly from its end', () => {
    const paths = new PathFinder(PARK_MAP);
    for (const n of [4, 8, 16]) {
      const spots = photoSpots(n, 0.8, paths);
      expect(stepAside(spots, [], 0.8, paths, () => true)).toBe(0);
      const group = spots.map((s): Shape => ({ x: s.x, z: s.z, hip: 0.6, scale: 1 }));
      for (const deg of [20, 22, 34]) {
        const pitch = (deg * Math.PI) / 180;
        expect(hiddenFaces(group, [], 0.8, pitch), `${n} from the front, ${deg}`).toBe(0);
        // the rows seen along: of all but the first of each there is only the hair, from higher up a little more
        // (four are no rows: one of them stands aside from the board of the long table)
        if (n > 4) expect(hiddenFaces(group, [], 0.8 + Math.PI / 2, pitch), `${n} from the end, ${deg}`).toBeGreaterThanOrEqual(deg < 30 ? n / 2 : n / 8);
      }
    }
  });
  it('whoever cannot be seen steps aside, and everybody else still can', () => {
    const r = mulberry32(9);
    const paths = new PathFinder(PARK_MAP);
    let aside = 0;
    for (let i = 0; i < 300; i++) {
      const others = Array.from({ length: Math.floor(r() * (i % 2 ? 20 : 120)) }, (): Shape => ({ x: TREE.x + (r() - 0.5) * 9, z: TREE.z + (r() - 0.5) * 9, hip: 0.6, scale: 1 }));
      const yaw = r() * 6.3;
      const free = (x: number, z: number): boolean => others.every((o) => Math.hypot(o.x - x, o.z - z) >= 0.4);
      const spots = photoSpots(1 + Math.floor(r() * 16), yaw, paths, free);
      const was = JSON.stringify(spots);
      const left = stepAside(spots, others, yaw, paths, free);
      if (JSON.stringify(spots) !== was) aside++;
      const group = spots.map((s): Shape => ({ x: s.x, z: s.z, hip: 0.6, scale: 1 }));
      expect(group.filter((p) => PITCHES.some((q) => gone(p, [...group, ...others], yaw, q))).length, `crowd ${i}`).toBe(left);
    }
    expect(aside).toBeGreaterThan(100);
  });
  it('looks at everybody once, however many faces there are to see', () => {
    const paths = new PathFinder(PARK_MAP);
    let looks = 0;
    const others = Array.from({ length: 15 }, (_, i): Shape => {
      const at = { x: TREE.x + Math.cos(i) * 4, z: TREE.z + Math.sin(i) * 4 };
      return { get x() { looks++; return at.x; }, get z() { return at.z; }, hip: 0.6, scale: 1 };
    });
    const spots = photoSpots(16, 0.8, paths);
    stepAside(spots, others, 0.8, paths, () => true);
    expect(looks).toBe(others.length);
    looks = 0;
    hiddenFaces(spots.map((s): Shape => ({ x: s.x, z: s.z, hip: 0.6, scale: 1 })), others, 0.8, PHOTO_PITCH_MIN);
    expect(looks).toBe(others.length);
  });
  it('asks once whose place is whose, not again for every place it tries', () => {
    const w = new World(known(Array.from({ length: 30 }, (_, i) => agent(`a${i}`, i % 5 ? steps(1, 4) : waiting))), true, ['r0', 'r1']);
    w.run(1);
    w.sim.gather(true, 0.8);
    const own = vi.spyOn(w.sim, 'own');
    for (const yaw of [0.8 + Math.PI, 2.1, 4]) {
      own.mockClear();
      w.sim.gather(true, yaw);
      // the place that is kept for them, and the flags beside it
      expect(own.mock.calls.length).toBeLessThanOrEqual(2 * w.sim.actors.size);
    }
  });
});
