/** The park's models: whole from every side, nothing new in the opening view, poses that hold together. */
import { describe, expect, it } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { B, eatOf, HAND_AT, MOMENT, newPose, ONCE, P, personMesh, poseAt, setBones, type Food, type PoseName, type SeatKind } from '../../../../../src/renderer/src/engine/park/art/person';
import { BOARD, butterflyTint, BUTTERFLIES, doorTint, FOLDER_H, propMesh, PROP_TINTS, SAPLING_H, SIGN, signFace, signTint, SQUIRREL, TRAIL_L } from '../../../../../src/renderer/src/engine/park/art/props';
import { afloatMeshes, crownMeshes, DOOR_STEP, PHOTO_LINE, sceneryMesh, shutMesh, TREE_DOOR } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { handsFree, HELD, MAX_BONES, REACH } from '../../../../../src/renderer/src/engine/park/render/bones';
import { PHOTO_CARD } from '../../../../../src/renderer/src/engine/park/art/photoCard';
import { rgb, SUN } from '../../../../../src/renderer/src/engine/park/render/math';
import { AFAR, LINE, VERT, type MeshData } from '../../../../../src/renderer/src/engine/park/render/mesher';
import { CORNER, packing, STROKE } from '../../../../../src/renderer/src/engine/park/render/pack';
import { atOnce } from '../../../../../src/renderer/src/engine/park/later';
import type { PropKind } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { BASKET, BLANKETS, edge, EXIT, GATE, LIDS, PARK_MAP, PATH, TREE, WIDGET_MAP, POND } from '../../../../../src/renderer/src/engine/park/world/map';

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
  it('the water and what lies on it are things of their own, in the park alone', () => {
    const [water, ...on] = afloatMeshes(PARK_MAP);
    expect(on).toHaveLength(7);
    for (const d of [water!, ...on]) {
      expect(d.verts.length + d.lines.length).toBeGreaterThan(0);
      for (let i = 0; i < d.verts.length; i += VERT) {
        expect(Math.hypot(d.verts[i]! - POND.x, d.verts[i + 2]! - POND.z)).toBeLessThan(2.2);
        expect(d.verts[i + 14]).toBe(0);
      }
    }
    // the glints are lines alone: they are looked for where they are, not in the middle of the island
    for (const d of on) {
      const [x, , z, r] = atOnce(packing(d)).ball;
      expect(Math.hypot(x - POND.x, z - POND.z)).toBeLessThan(1.6);
      expect(r).toBeGreaterThan(0.1);
    }
    expect(afloatMeshes(WIDGET_MAP)).toHaveLength(0);
  });
  for (const map of [PARK_MAP, WIDGET_MAP]) {
    it(`${map.kind}: one crown per tree, each inside its ball and closed`, () => {
      const crowns = crownMeshes(map);
      expect(crowns).toHaveLength(map.trees.length + (map.kind === 'park' ? 1 : 0));
      crowns.forEach((c, i) => {
        const t = map.kind === 'park' ? map.trees[i - 1] : map.trees[i];
        if (t) expect(Math.hypot(c.x - t.x, c.z - t.z)).toBeLessThan(0.3);
        const { verts } = c.mesh;
        expect(verts.length).toBeGreaterThan(0);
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

  it('a tuft of grass is three blades from every side, and in the opening view always the same ones', () => {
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
        expect(tip[0] * q - tip[2] * q).toBeCloseTo(((d * 1.4) / q) * (h / 0.125), 5);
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

/**
 * Smaller than 0.15 m on purpose, and how small at most: a cup for one hand, a stone to skim, an acorn
 * a squirrel carries, a frog on a lily pad, a butterfly with its wings closed. All of them are seen from near, where somebody plays.
 */
const SMALL: Partial<Record<PropKind, number>> = { cup: 0.09, stone: 0.1, acorn: 0.12, frog: 0.13, butterfly: 0.13 };

describe('what v0.1.2 adds to the still park', () => {
  it('the way out: two short posts beside the path where it leaves the lawn, lower and plainer than the arch', () => {
    const end = PATH[0]!;
    expect(Math.abs(EXIT.z - end[1])).toBeLessThan(0.05);
    expect(end[0] - EXIT.x).toBeGreaterThan(0.2);
    expect(end[0] - EXIT.x).toBeLessThan(1);
    const [a, b] = EXIT.posts;
    // one on each side, room to walk between them, both on the lawn
    expect((a.z - EXIT.z) * (b.z - EXIT.z)).toBeLessThan(0);
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(1.2);
    for (const p of EXIT.posts) {
      expect(edge(PARK_MAP, p.x, p.z)).toBeLessThan(0.97);
      // the arch of the way in is more than two metres
      expect(p.h).toBeLessThan(1.2);
      expect(Math.hypot(p.x - GATE.x, p.z - GATE.z)).toBeGreaterThan(10);
      expect(p.h).toBeGreaterThan(0.6);
    }
    // they are in the model: something white-ish stands exactly that high there
    const { verts: v } = sceneryMesh(PARK_MAP);
    for (const p of EXIT.posts) {
      let top = 0;
      for (let i = 0; i < v.length; i += VERT) if (Math.hypot(v[i]! - p.x, v[i + 2]! - p.z) < 0.09) top = Math.max(top, v[i + 1]!);
      expect(top).toBeGreaterThan(p.h - 0.01);
      expect(top).toBeLessThan(p.h + 0.04);
    }
  });
  it('six photos hang on the line between the flags: none touches a flag or its neighbour, none is in the leaves', () => {
    expect(PHOTO_LINE.length).toBe(6);
    const { verts: v } = sceneryMesh(PARK_MAP);
    const half = PHOTO_CARD.w / 2;
    PHOTO_LINE.forEach((p, i) => {
      // 0 is the nearest to the tree
      if (i) expect(Math.hypot(p.x - TREE.x, p.z - TREE.z)).toBeGreaterThan(Math.hypot(PHOTO_LINE[i - 1]!.x - TREE.x, PHOTO_LINE[i - 1]!.z - TREE.z));
      if (i) expect(Math.hypot(p.x - PHOTO_LINE[i - 1]!.x, p.z - PHOTO_LINE[i - 1]!.z)).toBeGreaterThan(PHOTO_CARD.w + 0.1);
      expect(Math.hypot(p.x - TREE.x, p.z - TREE.z)).toBeGreaterThan(2.2);
      // along the card: nothing of the scenery hangs where the card does
      const [ax, az] = [Math.cos(p.yaw), -Math.sin(p.yaw)];
      for (let k = 0; k < v.length; k += VERT) {
        const [dx, dy, dz] = [v[k]! - p.x, v[k + 1]! - p.y, v[k + 2]! - p.z];
        if (dy > -0.02 || dy < -PHOTO_CARD.h - 0.03) continue;
        const [along, off] = [dx * ax + dz * az, -dx * az + dz * ax];
        expect(Math.abs(off) < 0.12 && Math.abs(along) < half + 0.01, `photo ${i}`).toBe(false);
      }
      expect(p.y).toBeGreaterThan(2.2);
    });
  });
});

describe('props', () => {
  for (const kind of KINDS)
    it(`${kind}: every colour, whole from all sides, of a sensible size`, () => {
      PROP_TINTS[kind].forEach((_, tint) => {
        const d = propMesh(kind, tint);
        for (const a of [d.verts, d.lines]) expect(a.every(Number.isFinite)).toBe(true);
        // (a basket is open at the top, its lid is another thing; grass is nothing but lines)
        if (!['ripple', 'hamper', 'tuft'].includes(kind)) expect(hole(d)).toBeLessThan(0.02);
        const { lo, hi } = box(d);
        const size = Math.max(...hi.map((v, k) => v - lo[k]!));
        // what fits into a hand or sits on a lily pad is as small as it is; nothing is a speck
        if (kind in SMALL) expect(size).toBeGreaterThan(SMALL[kind]!);
        else expect(size).toBeGreaterThan(0.15);
        // a young tree outgrows the rule, and stays below the people
        if (kind === 'sapling') expect(size).toBeLessThan(1.2);
        // the board of a project is as wide as its name
        else if (kind === 'sign') expect(size).toBeLessThan(1.6);
        // a blanket is one for six
        else if (kind === 'rug' || kind === 'rugRoll') expect(size).toBeLessThan(2.5);
        else expect(size).toBeLessThan(1.05);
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
      // what has eight corners around it from close by has no fewer from afar
      if (kind === 'stick') {
        expect(d.afar, kind).toBeUndefined();
        continue;
      }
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
  it('the sign has a board as wide as its name needs, that leans back, and stands on what it is put on', () => {
    const n = SIGN.ems.length;
    // the narrowest that is wide enough, and the widest for all that are longer
    expect([0.5, 2.6, 2.7, 8.3, 20].map((em) => signTint(em, false))).toEqual([0, 0, 1, n - 1, n - 1]);
    expect(signTint(2.7, true)).toBe(n + 1);
    // eight CJK characters fit on the widest one
    expect(signFace(signTint(8, false)).room).toBeGreaterThanOrEqual(8 * SIGN.ink);
    PROP_TINTS.sign.forEach((_, tint) => {
      const { lo, hi } = box(propMesh('sign', tint));
      const { w, room, y } = signFace(tint);
      expect(hi[0]! - lo[0]!).toBeCloseTo(w, 2);
      expect(w).toBeGreaterThan(room + 0.05);
      expect(lo[1]).toBeCloseTo(0, 3);
      const half = (SIGN.h / 2) * Math.cos(SIGN.lean);
      expect(hi[1]!).toBeGreaterThanOrEqual(y + half - 0.001);
      expect(hi[1]!).toBeLessThan(y + half + 0.02);
      expect(y).toBe(tint < n ? SIGN.table : SIGN.lawn);
      expect(SIGN.ink).toBeLessThan(SIGN.h * 0.8);
    });
  });
  it('what lies on the ground or on a table lies on it', () => {
    for (const kind of ['cup', 'apple', 'cookie', 'melon', 'crumbs', 'birdSit', 'boat', 'frog', 'squirrel', 'acorn', 'board', 'keepBooks', 'keepCushion', 'keepFlask', 'keepPlant', 'keepHat', 'keepToy', 'duckling', 'door'] as const)
      PROP_TINTS[kind].forEach((_, tint) => {
        const { lo } = box(propMesh(kind, tint));
        expect(lo[1], kind).toBeGreaterThan(-0.008);
        expect(lo[1], kind).toBeLessThan(0.008);
      });
    // worn grass and a trail: thin, just over the lawn, and a trail goes on where the last piece ends
    for (const kind of ['worn', 'trail'] as const) {
      const { lo, hi } = box(propMesh(kind, 0));
      expect(lo[1]).toBeGreaterThan(0.003);
      expect(hi[1]).toBeLessThan(0.012);
    }
    const t = box(propMesh('trail', 0));
    expect([t.lo[2], t.hi[2]]).toEqual([-TRAIL_L / 2, TRAIL_L / 2].map((v) => expect.closeTo(v, 4)));
    const b = box(propMesh('board', 0));
    expect(b.hi[0]! - b.lo[0]!).toBeCloseTo(BOARD.w, 3);
  });
  it('a sapling grows with its number and never past the last', () => {
    const top = SAPLING_H.map((_, age) => box(propMesh('sapling', age)).hi[1]!);
    top.forEach((h, age) => {
      expect(h, `${age}`).toBeLessThanOrEqual(SAPLING_H[age]! + 0.07);
      expect(h, `${age}`).toBeGreaterThan(SAPLING_H[age]! - 0.1);
    });
    for (let age = 2; age < top.length; age++) expect(top[age]!).toBeGreaterThan(top[age - 1]! + 0.1);
    expect(PROP_TINTS.sapling.length).toBe(SAPLING_H.length);
  });
  it('a squirrel sits up shorter and taller than it runs; a butterfly keeps its colour whatever its wings do', () => {
    const [run, sit] = [SQUIRREL.run, SQUIRREL.sit].map((t) => box(propMesh('squirrel', t)));
    expect(sit!.hi[2]! - sit!.lo[2]!).toBeLessThan(run!.hi[2]! - run!.lo[2]! - 0.1);
    expect(PROP_TINTS.butterfly.length).toBe(BUTTERFLIES * 3);
    for (let c = 0; c < BUTTERFLIES; c++) {
      const tints = [0, 0.5, 1].map((open) => butterflyTint(c, open));
      expect(new Set(tints).size).toBe(3);
      for (const t of tints) expect(PROP_TINTS.butterfly[t]).toBe(PROP_TINTS.butterfly[c]);
      // open wings are the widest, closed ones the highest
      const [shut, , open] = tints.map((t) => box(propMesh('butterfly', t)));
      expect(open!.hi[0]! - open!.lo[0]!).toBeGreaterThan(shut!.hi[0]! - shut!.lo[0]! + 0.05);
      expect(shut!.hi[1]!).toBeGreaterThan(open!.hi[1]! + 0.04);
    }
  });
  it('the little door opens step by step, over the closed one of the tree', () => {
    expect([0, 0.5, 1, 7, -1, Number.NaN].map(doorTint)).toEqual([0, 2, 4, 4, 0, 0]);
    const reach = PROP_TINTS.door.map((_, t) => box(propMesh('door', t)).hi[2]!);
    for (let t = 1; t < reach.length; t++) expect(reach[t]!).toBeGreaterThan(reach[t - 1]!);
    // no wider or higher than the frame, whose foot is on the bark of the big tree
    const { lo, hi } = box(propMesh('door', 0));
    expect(hi[1]!).toBeLessThan(TREE_DOOR.h + 0.07);
    expect(Math.max(-lo[0]!, hi[0]!)).toBeLessThan(TREE_DOOR.w + 0.08);
    expect(DOOR_STEP).toBeLessThan(0.1);
    const d = Math.hypot(TREE_DOOR.x - TREE.x, TREE_DOOR.z - TREE.z);
    expect(d).toBeGreaterThan(0.25);
    expect(d).toBeLessThan(TREE.bench);
    // it looks away from the trunk
    expect(Math.sin(TREE_DOOR.yaw) * (TREE_DOOR.x - TREE.x) + Math.cos(TREE_DOOR.yaw) * (TREE_DOOR.z - TREE.z)).toBeGreaterThan(d * 0.9);
  });
  it('no new thing is the amber of "someone waits for you"', () => {
    for (const kind of KINDS)
      for (const c of PROP_TINTS[kind]) {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
        // amber: strong red, middling green, hardly any blue
        expect(r > 215 && g > 140 && g < 205 && b < 90, `${kind} ${c}`).toBe(false);
      }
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
      for (const k of [null, P.mug, P.folder, P.book, P.food, P.phones, P.apple, P.riceBall, P.cookie, P.melon]) {
        const p = poseAt(newPose(), 'stand', seat, 1, 0, 0.37);
        for (const q of [P.mug, P.folder, P.book, P.food, P.phones, P.apple, P.riceBall, P.cookie, P.melon]) p[q] = 0;
        if (k !== null) p[k] = 0.04;
        setBones(b, p);
        expect(handsFree(b)).toBe(k === null);
      }
  });
});

describe('poses', () => {
  // v0.1.2: what people do among themselves
  const NEW: PoseName[] = ['music', 'stretch', 'sky', 'crouch', 'point', 'talk', 'listen', 'ponder', 'chessMove', 'offer', 'akimbo', 'tiptoe', 'pluck', 'cheer', 'relief', 'lookUp', 'toss', 'waveBig', 'highFive', 'scoot', 'sitBack'];
  const NAMES: PoseName[] = ['stand', 'walk', 'lifted', 'land', 'dust', 'wave', 'catch', 'unfold', 'bring', 'ask', 'waitSit', 'carry', 'putDown', 'photoA', 'photoB', 'photoC', 'photoD', 'bookRead', 'eat', ...NEW];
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
            const m = Math.floor(v[i + 14]!) * 16;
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
  it('every new pose is its own: none of them is another one under a new name', () => {
    expect(NEW.length).toBe(21);
    const at = (name: PoseName, seat: SeatKind): number[] => [...poseAt(newPose(), name, seat, 1.3, name in ONCE ? ONCE[name as keyof typeof ONCE] * 0.45 : 1.3, 0.37)];
    const far = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    // on the seat where each of them belongs (away from a table a chess move is pondering: see the next test)
    const seat = (name: PoseName): SeatKind => (name === 'sky' ? 'ground' : name === 'chessMove' ? 'table' : name === 'scoot' || name === 'sitBack' ? 'bench' : 'stand');
    for (const name of NEW) {
      for (const other of ['stand', 'walk', 'wave', 'ask', ...NEW] as PoseName[]) if (other !== name && !(other === 'chessMove' && seat(name) !== 'table')) expect(far(at(name, seat(name)), at(other, seat(name))), `${name} / ${other}`).toBeGreaterThan(0.04);
    }
  });
  it('what makes no sense on a seat is what does there: nobody plays chess standing or lies on a bench', () => {
    const same = (a: PoseName, sa: SeatKind, b: PoseName, sb: SeatKind): void => expect([...poseAt(newPose(), a, sa, 1.3, 0.5, 0.37)], `${a} ${sa}`).toEqual([...poseAt(newPose(), b, sb, 1.3, 0.5, 0.37)]);
    for (const seat of ['stand', 'bench', 'ground'] as const) same('chessMove', seat, 'ponder', seat);
    same('scoot', 'stand', 'stand', 'stand');
    same('sitBack', 'stand', 'stand', 'stand');
    for (const seat of SEATS) {
      same('sky', seat, 'sky', 'ground');
      same('crouch', seat, 'crouch', 'stand');
      same('tiptoe', seat, 'tiptoe', 'stand');
    }
  });
  it('what is done once begins and ends where the person was, and takes about a second', () => {
    for (const [name, long] of Object.entries(ONCE) as [keyof typeof ONCE, number][]) {
      expect(long).toBeGreaterThanOrEqual(0.6);
      expect(long).toBeLessThanOrEqual(2.2);
      for (const seat of SEATS) {
        const rest = [...poseAt(newPose(), name, seat, 2, -1, 0.37)];
        for (const ph of [0, long, long + 5]) {
          const p = poseAt(newPose(), name, seat, 2, ph, 0.37);
          rest.forEach((v, i) => expect(Math.abs(p[i]! - v), `${name} ${seat} ${ph} ${i}`).toBeLessThan(1e-6));
        }
        // no jump on the way: a sixtieth of a second moves a hand a few centimetres at most, even in a throw
        let last = poseAt(newPose(), name, seat, 2, 0, 0.37);
        for (let ph = 1 / 60; ph <= long; ph += 1 / 60) {
          const p = poseAt(newPose(), name, seat, 2, ph, 0.37);
          for (const i of [P.hlx, P.hly, P.hlz, P.hrx, P.hry, P.hrz, P.hipY]) expect(Math.abs(p[i]! - last[i]!), `${name} ${seat} ${ph.toFixed(2)}`).toBeLessThan(0.1);
          last = p;
        }
      }
    }
    for (const [name, at] of Object.entries(MOMENT) as [keyof typeof MOMENT, number][]) expect(at).toBeLessThan(ONCE[name]);
  });
  it('the hand is where the other one, the stone, the leaf or the chess piece is when it matters', () => {
    for (const [name, at] of Object.entries(MOMENT) as [keyof typeof MOMENT, number][]) {
      const p = poseAt(newPose(), name, name === 'chessMove' ? 'table' : 'stand', 2, at, 0.37);
      const to = HAND_AT[name];
      expect(Math.hypot(p[P.hrx]! - to[0], p[P.hry]! - to[1], p[P.hrz]! - to[2]), name).toBeLessThan(0.03);
    }
    const p = poseAt(newPose(), 'offer', 'stand', 2, 0, 0.37);
    expect(Math.hypot(p[P.hrx]! - HAND_AT.offer[0], p[P.hry]! - HAND_AT.offer[1], p[P.hrz]! - HAND_AT.offer[2])).toBeLessThan(0.03);
    expect(p[P.mug]).toBe(1);
  });
  it('who listens to music wears headphones, and nobody else is given a pair', () => {
    for (const seat of SEATS) expect(poseAt(newPose(), 'music', seat, 1, 0, 0.3)[P.phones]).toBe(1);
    for (const name of NAMES) if (name !== 'music') expect(poseAt(newPose(), name, 'stand', 1, 0.4, 0.3)[P.phones], name).toBe(0);
    // they are on the head: within its reach, above the neck
    const { verts } = personMesh(appearanceFor(3));
    const m = bonesOf('music', 'stand', 0.3).subarray(B.thing * 16);
    let n = 0;
    for (let i = 0; i < verts.length; i += VERT) {
      if (verts[i + 14] !== B.thing) continue;
      const [x, y] = [0, 1].map((k) => m[k]! * verts[i]! + m[4 + k]! * verts[i + 1]! + m[8 + k]! * verts[i + 2]! + m[12 + k]!) as [number, number];
      if (Math.abs(x) > 300 || y < -40) continue;
      n++;
      expect(Math.abs(x)).toBeLessThan(0.45);
      expect(y).toBeGreaterThan(0.95);
      expect(y).toBeLessThan(1.75);
    }
    expect(n).toBeGreaterThan(60);
  });
  it('one food at a time: whichever is eaten is in the hand, the others far away', () => {
    const { verts } = personMesh(appearanceFor(3));
    const shown = (food: Food): number[] => {
      const b = new Float32Array(16 * MAX_BONES);
      setBones(b, eatOf(poseAt(newPose(), 'eat', 'ground', 0.3, 0, 0.37), food));
      const m = b.subarray(B.thing * 16);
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
    const foods = (['sandwich', 'apple', 'riceBall', 'cookie', 'melon'] as const).map(shown);
    for (const n of foods) expect(n.length).toBeGreaterThan(30);
    expect(new Set(foods.flat()).size).toBe(foods.reduce((n, t) => n + t.length, 0));
    const p = eatOf(poseAt(newPose(), 'eat', 'ground', 0.3, 0, 0.37), 'apple');
    expect([p[P.food], p[P.apple]]).toEqual([0, 1]);
  });
  it('who waits for long sits on the ground, the sheet in the left hand', () => {
    const p = poseAt(newPose(), 'waitSit', 'stand', 1, 0, 0.2);
    expect(p[P.hipY]).toBeLessThan(0.2);
    expect(p[P.paper]).toBe(1);
    expect(p[P.one]).toBe(1);
    expect(p[P.hry]! - p[P.hipY]!).toBeGreaterThan(0.45);
  });
});

describe('how a body holds itself', () => {
  const bones = new Float32Array(MAX_BONES * 16);
  const joint = (i: number): [number, number, number] => [bones[i * 16 + 12]!, bones[i * 16 + 13]!, bones[i * 16 + 14]!];
  it('whoever stands does not stand in a crouch: the knees are all but under the hips', () => {
    for (const name of ['stand', 'talk', 'listen', 'ponder', 'akimbo', 'wave', 'offer', 'cheer'] as const) {
      setBones(bones, poseAt(newPose(), name, 'stand', 1, 0.3, 0.4));
      for (const [thigh, shin] of [[B.thighL, B.shinL], [B.thighR, B.shinR]] as const) expect(joint(shin)[2] - joint(thigh)[2], name).toBeLessThan(0.06);
    }
  });
  it('an elbow never flips over while the hand goes up', () => {
    const p = poseAt(newPose(), 'stand', 'stand', 0, 0, 0);
    let last: [number, number, number] | null = null;
    for (let u = 0; u <= 1; u += 0.01) {
      p[P.hrx] = -0.25 - 0.15 * u; p[P.hry] = 0.62 + 0.7 * u; p[P.hrz] = 0.05 + 0.15 * Math.sin(u * Math.PI);
      setBones(bones, p);
      const now = joint(B.foreR);
      if (last) expect(Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]), u.toFixed(2)).toBeLessThan(0.05);
      last = now;
    }
  });
});
