/** The park's models: whole from every side, nothing new in the opening view, poses that hold together. */
import { describe, expect, it } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { B, newPose, P, personMesh, poseAt, setBones, type PoseName, type SeatKind } from '../../../../../src/renderer/src/engine/park/art/person';
import { FOLDER_H, propMesh, PROP_TINTS } from '../../../../../src/renderer/src/engine/park/art/props';
import { crownMeshes, sceneryMesh, shutMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { handsFree, HELD, MAX_BONES, REACH } from '../../../../../src/renderer/src/engine/park/render/bones';
import { rgb, SUN } from '../../../../../src/renderer/src/engine/park/render/math';
import { AFAR, LINE, VERT, type MeshData } from '../../../../../src/renderer/src/engine/park/render/mesher';
import { CORNER, packing, STROKE } from '../../../../../src/renderer/src/engine/park/render/pack';
import { atOnce } from '../../../../../src/renderer/src/engine/park/later';
import type { PropKind } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { BASKET, BLANKETS, LIDS, PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';

const KINDS = Object.keys(PROP_TINTS) as PropKind[];

function box(d: MeshData): { lo: number[]; hi: number[] } {
  const lo = [9e9, 9e9, 9e9];
  const hi = [-9e9, -9e9, -9e9];
  const see = (a: Float32Array, i: number): void => {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, a[i + k]!);
      hi[k] = Math.max(hi[k]!, a[i + k]!);
    }
  };
  for (let i = 0; i < d.verts.length; i += VERT) see(d.verts, i);
  for (let i = 0; i < d.lines.length; i += LINE) {
    see(d.lines, i);
    see(d.lines, i + 3);
  }
  return { lo, hi };
}
/** the faces of a closed surface cancel out: what is left over is a hole, as a share of the whole surface */
function hole({ verts: v }: MeshData): number {
  const sum = [0, 0, 0];
  let area = 0;
  for (let i = 0; i < v.length; i += VERT * 3) {
    const p = (k: number, j: number): number => v[i + k * VERT + j]!;
    const [a, b] = [1, 2].map((k) => [0, 1, 2].map((j) => p(k, j) - p(0, j))) as [number[], number[]];
    const n = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    area += Math.hypot(...n);
    n.forEach((q, k) => (sum[k]! += q));
  }
  return Math.hypot(...sum) / area;
}

describe('the still park', () => {
  for (const map of [PARK_MAP, WIDGET_MAP]) {
    it(`${map.kind}: one crown per tree, each inside its ball and closed`, () => {
      const crowns = crownMeshes(map);
      expect(crowns).toHaveLength(map.trees.length + (map.kind === 'park' ? 1 : 0));
      crowns.forEach((c, i) => {
        const t = map.kind === 'park' ? map.trees[i - 1] : map.trees[i];
        if (t) expect(Math.hypot(c.x - t.x, c.z - t.z)).toBeLessThan(0.3);
        const { verts, lines } = c.mesh;
        expect(verts.length).toBeGreaterThan(0);
        expect(lines.length).toBeGreaterThan(0);
        for (let k = 0; k < verts.length; k += VERT) {
          expect(Math.hypot(verts[k]! - c.x, verts[k + 1]! - c.y, verts[k + 2]! - c.z)).toBeLessThan(c.r + 1e-4);
          expect(verts[k + 14]).toBe(0);
        }
        expect(hole(c.mesh)).toBeLessThan(0.02);
      });
      // the same objects again: nothing is built twice
      expect(crownMeshes(map)).toBe(crowns);
      expect(sceneryMesh(map)).toBe(sceneryMesh(map));
    });

    it(`${map.kind}: the rock below reaches down, and stays behind the cliff in the opening view`, () => {
      const { verts } = sceneryMesh(map);
      const e = (34 * Math.PI) / 180;
      const q = Math.SQRT1_2;
      const cliff = map.kind === 'park' ? -1.3 : -0.55;
      const low = new Map<number, number>();
      const cell = map.A / 12;
      const deep: [number, number][] = [];
      let bottom = 0;
      for (let i = 0; i < verts.length; i += VERT) {
        const [x, y, z] = [verts[i]!, verts[i + 1]!, verts[i + 2]!];
        const at: [number, number] = [(x - z) * q, y * Math.cos(e) - (x + z) * q * Math.sin(e)];
        bottom = Math.min(bottom, y);
        if (y < cliff) deep.push(at);
        else low.set(Math.round(at[0] / cell), Math.min(low.get(Math.round(at[0] / cell)) ?? 9, at[1]));
      }
      expect(bottom).toBeLessThan(-map.B * 0.3);
      expect(deep.length).toBeGreaterThan(100);
      for (const [px, py] of deep) expect(py).toBeGreaterThan(low.get(Math.round(px / cell))!);
    });
  }

  it('a tuft of grass is three blades from every side, and in the opening view the ones it always was', () => {
    const { lines } = sceneryMesh(PARK_MAP);
    const greens = ['#7f9c62', '#8caa6c'].map((c) => rgb(c));
    const blades: number[][] = [];
    for (let i = 0; i < lines.length; i += LINE) {
      if (greens.some((g) => g.every((v, k) => Math.abs(v - lines[i + 6 + k]!) < 1e-6))) blades.push([...lines.subarray(i, i + 6)]);
    }
    expect(blades.length % 3).toBe(0);
    expect(blades.length / 3).toBeGreaterThan(60);
    const q = Math.SQRT1_2;
    const [c, si] = [Math.cos((34 * Math.PI) / 180), Math.sin((34 * Math.PI) / 180)];
    let narrow = 9;
    for (let i = 0; i < blades.length; i += 3) {
      const tuft = blades.slice(i, i + 3);
      const mid = tuft[1]!;
      const [x, z] = [mid[0]!, mid[2]!];
      // as high as the one in the middle looks from the front
      const up = (tip: readonly [number, number, number]): number => tip[1] * c - (tip[0] * q + tip[2] * q) * si;
      const h = up([mid[3]! - x, mid[4]!, mid[5]! - z]) / c;
      expect(h).toBeGreaterThan(0.0899);
      expect(h).toBeLessThan(0.1601);
      for (const [k, d] of [-0.05, 0, 0.055].entries()) {
        const tip = [tuft[k]![3]! - x, tuft[k]![4]!, tuft[k]![5]! - z] as const;
        expect(tip[1]).toBeGreaterThan(0.02);
        // seen from the front: how far to the right, and how far up
        expect(tip[0] * q - tip[2] * q).toBeCloseTo((d * 1.4) / q, 5);
        expect(up(tip)).toBeCloseTo(h * (d ? 0.8 : 1) * c, 5);
      }
      for (let yaw = 0; yaw < 360; yaw += 5) {
        const a = Math.PI / 4 + (yaw * Math.PI) / 180;
        const at = tuft.map((b) => b[3]! * Math.sin(a) - b[5]! * Math.cos(a));
        narrow = Math.min(narrow, Math.max(...at) - Math.min(...at));
      }
    }
    // a flat fan: 0 from the side
    expect(narrow).toBeGreaterThan(0.05);
  });

  it('what keeps the sun out between the beams of the gate stays between them', () => {
    expect(shutMesh(WIDGET_MAP)).toBeUndefined();
    const d = shutMesh(PARK_MAP)!;
    expect(d.lines.length).toBe(0);
    const { lo, hi } = box(d);
    // the lower beam ends at 1.895 m, the upper one begins at 2.07 m and ends at 2.17 m
    expect(lo[1]).toBeGreaterThan(1.86);
    expect(lo[1]).toBeLessThan(1.895);
    expect(hi[1]).toBeGreaterThan(2.07);
    expect(hi[1]).toBeLessThan(2.17);
    // no thicker than the beams, so it throws no shadow that they do not throw
    expect(Math.min(hi[0]! - lo[0]!, hi[2]! - lo[2]!)).toBeLessThan(0.08);
  });

  it('a closed lid sits on its basket', () => {
    const lid = box(propMesh('lid', 0));
    LIDS.forEach((l, k) => {
      const b = BLANKETS[k]!;
      const [cx, cz] = [l.x + (Math.sin(l.yaw) * BASKET.d) / 2, l.z + (Math.cos(l.yaw) * BASKET.d) / 2];
      expect(Math.hypot(cx - b.x, cz - b.z)).toBeCloseTo(Math.hypot(BASKET.x, BASKET.z), 5);
      expect(l.y + 0.01).toBeCloseTo(BASKET.y + BASKET.h, 5);
    });
    expect((lid.lo[2]! + lid.hi[2]!) / 2).toBeCloseTo(BASKET.d / 2, 3);
  });
});

describe('props', () => {
  for (const kind of KINDS)
    it(`${kind}: every colour, whole from all sides, of a sensible size`, () => {
      PROP_TINTS[kind].forEach((_, tint) => {
        const d = propMesh(kind, tint);
        for (const a of [d.verts, d.lines]) expect(a.every(Number.isFinite)).toBe(true);
        if (kind !== 'ripple') expect(hole(d)).toBeLessThan(0.02);
        const { lo, hi } = box(d);
        const size = Math.max(...hi.map((v, k) => v - lo[k]!));
        expect(size).toBeGreaterThan(0.15);
        expect(size).toBeLessThan(1.05);
        if (['flag', 'stick', 'folder', 'paper', 'duckWalk', 'sandwich', 'leaf'].includes(kind)) expect(lo[1]).toBeGreaterThan(-0.002);
      });
    });
  it('any tint number finds a colour; the next folder of a pile lies on the last one', () => {
    expect(propMesh('leaf', 7).verts).toEqual(propMesh('leaf', 1).verts);
    expect(propMesh('leaf', Number.NaN).verts).toEqual(propMesh('leaf', 0).verts);
    const { lo, hi } = box(propMesh('folder', 0));
    expect(hi[1]! - lo[1]!).toBeLessThanOrEqual(FOLDER_H);
  });
  it('what is round has fewer corners for the whole island, as people have, in the same size and colours', () => {
    const colours = (v: Float32Array): Set<string> => new Set(Array.from({ length: v.length / VERT }, (_, i) => [...v.subarray(i * VERT + 9, i * VERT + 12)].join(' ')));
    for (const kind of ['flag', 'stick', 'smoke', 'bird', 'duck', 'duckWalk'] as const) {
      const d = propMesh(kind, 1);
      expect(d.afar!.length, kind).toBeLessThan(d.verts.length * 0.75);
      const [near, afar] = [box({ verts: d.verts, lines: d.lines.subarray(0, 0) }), box({ verts: d.afar!, lines: d.lines.subarray(0, 0) })];
      for (const k of [0, 1, 2]) {
        expect(Math.abs(near.lo[k]! - afar.lo[k]!), kind).toBeLessThan(2 * AFAR);
        expect(Math.abs(near.hi[k]! - afar.hi[k]!), kind).toBeLessThan(2 * AFAR);
      }
      expect(colours(d.afar!)).toEqual(colours(d.verts));
    }
  });
  it('a sandwich lies flat, with bread on top, and has no ink between its layers', () => {
    const { verts: v, lines: l } = propMesh('sandwich', 0);
    expect(box(propMesh('sandwich', 0)).lo[1]).toBeCloseTo(0, 6);
    // the only strokes go around the bottom; the rest of the outline is the ink around the whole body
    expect(l.length / LINE).toBe(3);
    for (let i = 0; i < l.length; i += LINE) expect([l[i + 1], l[i + 4]]).toEqual([0, 0]);
    let up = 0;
    for (let i = 0; i < v.length; i += VERT) {
      expect(v[i + 13]).toBeGreaterThan(1);
      if (v[i + 4]! > 0.99 && v[i + 1]! > 0.15) up++;
    }
    expect(up).toBeGreaterThan(3);
  });
  it('the wings of a bird show their faces, not their edges, whether it comes or goes', () => {
    const { verts: v } = propMesh('bird', 0);
    // as the opening view looks down, and as a bird climbs (sim/props.ts)
    const seen = [0, Math.PI].map((yaw) => {
      const e = (34 * Math.PI) / 180;
      const pitch = 0.22;
      // toward the viewer, in the bird's own axes: its beak is up by `pitch`
      const [y, z] = [Math.sin(e), Math.cos(e) * Math.cos(yaw)];
      const eye = [0, y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
      let area = 0;
      for (let i = 0; i < v.length; i += VERT * 3) {
        const p = (k: number, j: number): number => v[i + k * VERT + j]!;
        if (v[i + 12] !== 1 || ![0, 1, 2].every((k) => Math.abs(p(k, 0)) > 0.04) || !(p(1, 2) > -0.15)) continue;
        const [a, b] = [1, 2].map((k) => [0, 1, 2].map((j) => p(k, j) - p(0, j))) as [number[], number[]];
        const n = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
        area += Math.max(0, n[0]! * eye[0]! + n[1]! * eye[1]! + n[2]! * eye[2]!) / 2;
      }
      return area;
    });
    // both wings together, square metres
    for (const a of seen) expect(a).toBeGreaterThan(0.022);
  });
  it('no flag looks like "someone waits for you" or like an error', () => {
    for (const c of PROP_TINTS.flag) {
      const [r, , b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
      expect(r - b).toBeLessThan(40);
    }
  });
});

describe('what people hold now and then', () => {
  it('stands apart in the model, so that it can be left out: the first and the last corners, the last lines', () => {
    const p = atOnce(packing(personMesh(appearanceFor(7, 'main'))));
    for (const s of [p, p.afar!]) {
      const bone = (i: number): number => new Uint8Array(s.corners.verts.buffer, s.corners.verts.byteOffset)[s.corners.index[i]! * CORNER + 30]!;
      const bare = (i: number): number => new Uint8Array(s.bare.verts.buffer, s.bare.verts.byteOffset)[s.bare.index[i]! * 16 + 12]!;
      const [first, last] = s.held;
      expect(first + last).toBeGreaterThan(300);
      for (let i = 0; i < s.count; i++) expect([bone(i) >= HELD, bare(i) >= HELD]).toEqual(Array(2).fill(i < first || i >= s.count - last));
    }
    const [dark, pale] = p.heldLines;
    expect(dark).toBeGreaterThan(10);
    for (let i = 0; i < p.lines; i++) expect(p.strokes[i * STROKE + 30]! >= HELD).toBe(i < p.dark ? i >= p.dark - dark : i >= p.lines - pale);
  });
  it('is nothing that belongs to a thing: those are always drawn whole', () => {
    for (const kind of Object.keys(PROP_TINTS) as PropKind[]) {
      const p = atOnce(packing(propMesh(kind, 0)));
      expect([...p.held, ...p.heldLines]).toEqual([0, 0, 0, 0]);
    }
  });
  it('is there as soon as a pose shows any of it, however small', () => {
    const b = new Float32Array(16 * MAX_BONES);
    for (const seat of ['stand', 'bench', 'table', 'ground'] as SeatKind[])
      for (const k of [null, P.mug, P.folder, P.book, P.food]) {
        const p = poseAt(newPose(), 'stand', seat, 1, 0, 0.37);
        for (const q of [P.mug, P.folder, P.book, P.food]) p[q] = 0;
        if (k !== null) p[k] = 0.04;
        setBones(b, p);
        expect(handsFree(b)).toBe(k === null);
      }
  });
});

describe('poses', () => {
  const NAMES: PoseName[] = ['stand', 'walk', 'lifted', 'land', 'dust', 'wave', 'catch', 'unfold', 'bring', 'ask', 'waitSit', 'carry', 'putDown', 'photoA', 'photoB', 'photoC', 'photoD', 'bookRead', 'eat'];
  const SEATS: SeatKind[] = ['stand', 'bench', 'table', 'ground'];
  const bonesOf = (name: PoseName, seat: SeatKind, t: number, ph = 0): Float32Array => {
    const b = new Float32Array(16 * MAX_BONES);
    setBones(b, poseAt(newPose(), name, seat, t, ph, 0.37));
    return b;
  };
  it('hold together on every seat, and nobody sinks into the ground', () => {
    for (const name of NAMES)
      for (const seat of SEATS)
        for (let t = 0; t < 6; t += 0.37) {
          const b = bonesOf(name, seat, t, t * 3);
          expect(b.every(Number.isFinite), `${name} ${seat}`).toBe(true);
          for (const s of [B.shinL, B.shinR]) expect(b[s * 16 + 13]! - b[s * 16 + 5]! * 0.28, `${name} ${seat}`).toBeGreaterThan(-0.02);
        }
  });
  it('reach no further than the picture leaves room for, their shadow neither', () => {
    // twelve looks, a corner in ten; what is not in the hands is hundreds of metres away
    const looks = Array.from({ length: 12 }, (_, i) => personMesh(appearanceFor(i * 7)).verts);
    const slope = Math.hypot(SUN[0], SUN[2]) / SUN[1];
    let most = 0;
    for (const name of NAMES)
      for (const seat of SEATS)
        for (let t = 0; t < 6; t += 0.61) {
          const b = bonesOf(name, seat, t, t * 3);
          const v = looks[Math.round(t / 0.61) % looks.length]!;
          for (let i = 0; i < v.length; i += VERT * 10) {
            const m = v[i + 14]! * 16;
            const [x, y, z] = [0, 1, 2].map((k) => b[m + k]! * v[i]! + b[m + 4 + k]! * v[i + 1]! + b[m + 8 + k]! * v[i + 2]! + b[m + 12 + k]!) as [number, number, number];
            if (Math.abs(x) > 300 || y < -40) continue;
            most = Math.max(most, Math.hypot(x, y, z), Math.hypot(x, z) + Math.max(0, y) * slope);
          }
        }
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThan(REACH);
  });
  it('one thing at a time in the hands, the others far outside of the picture', () => {
    const { verts } = personMesh(appearanceFor(3));
    const near = (name: PoseName): number[] => {
      const m = bonesOf(name, 'stand', 0.3).subarray(B.thing * 16);
      const n: number[] = [];
      for (let i = 0; i < verts.length; i += VERT) {
        if (verts[i + 14] !== B.thing) continue;
        const x = m[0]! * verts[i]! + m[4]! * verts[i + 1]! + m[8]! * verts[i + 2]! + m[12]!;
        const y = m[1]! * verts[i]! + m[5]! * verts[i + 1]! + m[9]! * verts[i + 2]! + m[13]!;
        if (Math.abs(x) < 1 && y > 0) n.push(i);
        else expect(Math.abs(x) > 300 || y < -40).toBe(true);
      }
      return n;
    };
    expect(near('stand')).toEqual([]);
    const things = (['carry', 'bookRead', 'eat'] as const).map(near);
    for (const n of things) expect(n.length).toBeGreaterThan(30);
    // no corner belongs to two of them
    expect(new Set(things.flat()).size).toBe(things.reduce((n, t) => n + t.length, 0));
  });
  it('who waits for long sits on the ground, the sheet in the left hand', () => {
    const p = poseAt(newPose(), 'waitSit', 'stand', 1, 0, 0.2);
    expect(p[P.hipY]).toBeLessThan(0.2);
    expect(p[P.paper]).toBe(1);
    expect(p[P.one]).toBe(1);
    expect(p[P.hry]! - p[P.hipY]!).toBeGreaterThan(0.45);
  });
});
