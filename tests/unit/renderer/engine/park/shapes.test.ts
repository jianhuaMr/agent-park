/** How the models are made: round where one can come close, closed, nothing over the edge of the island. */
import { describe, expect, it } from 'vitest';
import { cupOn } from '../../../../../src/renderer/src/engine/park/art/cup';
import { crownMeshes, joined, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { B, newPose, personMesh, poseAt, setBones } from '../../../../../src/renderer/src/engine/park/art/person';
import type { V3 } from '../../../../../src/renderer/src/engine/park/render/math';
import { MAX_BONES } from '../../../../../src/renderer/src/engine/park/render/bones';
import { AFAR, around, LINE, Mesher, NEARBY, PAINT, RIM, VERT, type MeshData } from '../../../../../src/renderer/src/engine/park/render/mesher';
import { CORNER, packing, STROKE } from '../../../../../src/renderer/src/engine/park/render/pack';
import { atOnce } from '../../../../../src/renderer/src/engine/park/later';
import { PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';

/** px per metre from as close as one gets (orbit.ts) */
const CLOSEST = 260;
const make = (f: (m: Mesher) => void, bend = 0): MeshData => {
  const m = new Mesher(() => 0.5, bend);
  f(m);
  return m.build();
};
/** edges that only one triangle has: a gap one can look through */
function open({ verts: v }: MeshData): number {
  const name = (i: number): string => [0, 1, 2].map((k) => Math.round(v[i + k]! * 1e5)).join();
  const count = new Map<string, number>();
  for (let i = 0; i < v.length; i += VERT * 3) {
    const p = [0, 1, 2].map((k) => name(i + k * VERT));
    if (new Set(p).size < 3) continue;
    for (let k = 0; k < 3; k++) {
      const e = [p[k]!, p[(k + 1) % 3]!].sort().join('|');
      count.set(e, (count.get(e) ?? 0) + 1);
    }
  }
  return [...count.values()].filter((n) => n % 2).length;
}

describe('round things', () => {
  it('have so many corners that no edge shows from as close as one gets, and no more than they need', () => {
    for (const r of [0.02, 0.07, 0.15, 0.3, 0.6, 1, 2.1, 4]) {
      const n = around(r);
      expect(r * (1 - Math.cos(Math.PI / n)) * CLOSEST, `${r} m`).toBeLessThan(0.3);
      if (n > 8) expect(r * (1 - Math.cos(Math.PI / (n - 1))) * CLOSEST, `${r} m`).toBeGreaterThan(0.2);
    }
  });
  const way = [0, 1, 2, 3, 4].map((k): V3 => [Math.sin(k * 0.7) * 0.8, -k * 0.3, k * 0.2]);
  const shapes: Record<string, (m: Mesher) => void> = {
    ball: (m) => m.ball(0, 0, 0, 1, 0.8, 1.1, '#fff'),
    'bumpy ball': (m) => m.ball(0, 0, 0, 1, 1, 1, '#fff', { bump: (t, p) => 1 + 0.1 * Math.sin(3 * p + 5 * t) }),
    limb: (m) => m.limb([0, 0, 0], [0.4, 1, -0.2], 0.1, 0.05, '#fff'),
    tube: (m) => m.tube([{ y: 0, rx: 0.4 }, { y: 1, rx: 0.2 }], '#fff', { n: 24 }),
    hose: (m) => m.hose(way, [0.12, 0.1, 0.08, 0.06, 0.03], '#fff')
  };
  it('are closed and look outward, seen close and from afar', () => {
    for (const [name, f] of Object.entries(shapes))
      for (const bend of [0, AFAR]) {
        const d = make(f, bend);
        expect(open(d), `${name} ${bend}`).toBe(0);
        const v = d.verts;
        for (let i = 0; i < v.length; i += VERT * 3) {
          const [a, b, c] = [0, 1, 2].map((k) => i + k * VERT) as [number, number, number];
          const e = [0, 1, 2].map((k) => v[b + k]! - v[a + k]!) as [number, number, number];
          const g = [0, 1, 2].map((k) => v[c + k]! - v[a + k]!) as [number, number, number];
          const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
          expect([0, 1, 2].reduce((s, k) => s + n[k]! * (v[a + 3 + k]! + v[b + 3 + k]! + v[c + 3 + k]!), 0), `${name} ${bend}`).toBeGreaterThan(-1e-9);
        }
      }
  });
  it('meet in one point at the top, however bumpy they are around it', () => {
    const { verts: v } = make((m) => m.ball(0, 0, 0, 1, 1, 1, '#fff', { nLon: 20, bump: (t, p) => 1 + 0.2 * Math.sin(3 * p + 1) * Math.cos(t) }));
    const tops = new Set<number>();
    for (let i = 0; i < v.length; i += VERT) if (Math.hypot(v[i]!, v[i + 2]!) < 1e-6 && v[i + 1]! > 0) tops.add(v[i + 1]!);
    expect(tops.size).toBe(1);
  });
  it('leave out what lies inside of another one, and nothing that can be seen', () => {
    const apart = make((m) => m.ball(0, 0, 0, 1, 1, 1, '#fff'));
    const inside = (p: V3): number => (Math.hypot(p[0] - 0.8, p[1], p[2]) < 0.95 ? 1 : 0);
    const cut = make((m) => m.ball(0, 0, 0, 1, 1, 1, '#fff', { inside }));
    expect(cut.verts.length).toBeLessThan(apart.verts.length);
    const has = new Set<string>();
    const key = (v: Float32Array, i: number): string => v.subarray(i, i + VERT * 3).join();
    for (let i = 0; i < cut.verts.length; i += VERT * 3) has.add(key(cut.verts, i));
    for (let i = 0; i < apart.verts.length; i += VERT * 3) {
      const hidden = [0, 1, 2].every((k) => inside([apart.verts[i + k * VERT]!, apart.verts[i + k * VERT + 1]!, apart.verts[i + k * VERT + 2]!]));
      expect(has.has(key(apart.verts, i))).toBe(!hidden);
    }
  });
  it('a curved skin goes through its points and is shaded smoothly', () => {
    const rows = [0, 0.5, 1].map((y) => Array.from({ length: 9 }, (_, i): V3 => [Math.sin(i / 8 - 0.5), y, Math.cos(i / 8 - 0.5)]));
    const { verts: v, lines } = make((m) => m.skin(rows, '#fff'));
    expect(v.length / VERT).toBe(2 * 8 * 6);
    expect(lines.length).toBe(0);
    for (let i = 0; i < v.length; i += VERT) {
      expect(Math.hypot(v[i]!, v[i + 2]!)).toBeCloseTo(1, 5);
      // it looks outward
      expect(v[i]! * v[i + 3]! + v[i + 2]! * v[i + 5]!).toBeGreaterThan(0.99);
    }
  });
});

describe('the look from afar', () => {
  it('is as round where it ends as the other one is from the closest, with no more corners than that needs', () => {
    for (const r of [0.05, 0.13, 0.3, 1, 2.1]) {
      const sides = (bend: number): number =>
        make((m) => m.tube([{ y: 0, rx: r }, { y: 1, rx: r }], '#fff', { n: around(r), capTop: false, capBottom: false }), bend).verts.length / VERT / 6;
      // how far the middle of a side is from the round thing it stands for
      const flat = (n: number): number => r * (1 - Math.cos(Math.PI / n)) * NEARBY;
      const n = sides(AFAR);
      expect(flat(n), `${r} m`).toBeLessThan(0.4);
      // … but eight, or one sees them in the smallest things
      if (n > 8) expect(flat(n - 1), `${r} m`).toBeGreaterThan(0.33);
      expect(n, `${r} m`).toBeLessThan(sides(0));
    }
  });
  const box = (v: Float32Array): number[] => {
    const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < v.length; i += VERT) for (let k = 0; k < 3; k++) {
      o[k] = Math.min(o[k]!, v[i + k]!);
      o[k + 3] = Math.max(o[k + 3]!, v[i + k]!);
    }
    return o;
  };
  const paints = (v: Float32Array): string => [...new Set(Array.from({ length: v.length / VERT }, (_, i) => [...v.subarray(i * VERT + 9, i * VERT + 12), Math.floor(v[i * VERT + 14]!), v[i * VERT + 15]].join()))].sort().join(' ');
  it('shows the same things in the same colours at the same places, with far fewer triangles', () => {
    const all: [string, MeshData, number][] = [['still', sceneryMesh(PARK_MAP), 0.75], ['widget', sceneryMesh(WIDGET_MAP), 0.8]];
    crownMeshes(PARK_MAP).forEach((c, i) => all.push([`crown ${i}`, joined(c.mesh, c.hang), 0.75]));
    for (const seed of [1, 7, 23, 40]) all.push([`person ${seed}`, personMesh(appearanceFor(seed)), 0.7]);
    for (const [name, d, share] of all) {
      expect(d.afar!.length / d.verts.length, name).toBeLessThan(share);
      if (!name.startsWith('person')) expect(paints(d.afar!), name).toBe(paints(d.verts));
      else {
        // their clothes go softly from one shade into the next: between other corners there are other shades of them
        const [far, near] = [d.afar!, d.verts].map((v) => paints(v).split(' ').map((p) => p.split(',').map(Number)));
        for (const p of far!) expect(near!.some((q) => q[3] === p[3] && q[4] === p[4] && [0, 1, 2].every((k) => Math.abs(q[k]! - p[k]!) < 0.03)), `${name} ${p.join()}`).toBe(true);
      }
      box(d.afar!).forEach((x, i) => expect(Math.abs(x - box(d.verts)[i]!), `${name} ${i}`).toBeLessThan(0.03));
    }
  });
});

describe('ink', () => {
  it('presses as hard at the end of one piece as at the beginning of the next', () => {
    const { lines: l } = make((m) => m.line([[0, 0, 0], [1, 0, 0], [2, 0, 1], [3, 0, 0]], 1));
    // gpu.ts: the pressure is read at seed + 3 * (0 … 1)
    for (let i = LINE; i < l.length; i += LINE) expect(l[i + 12]!).toBeCloseTo(l[i - LINE + 12]! + 3, 4);
  });
  it('knows the end of the ground from all other lines', () => {
    const { lines } = sceneryMesh(PARK_MAP);
    let n = 0;
    for (let i = 0; i < lines.length; i += LINE)
      if (lines[i + 12]! > RIM) {
        n++;
        expect(lines[i + 1]!).toBeCloseTo(0, 6);
      } else expect(lines[i + 12]!).toBeLessThan(RIM * 0.9);
    expect(n).toBeGreaterThan(40);
  });
});

describe('the island', () => {
  for (const map of [PARK_MAP, WIDGET_MAP])
    it(`${map.kind}: nothing flat on the lawn stands out over its edge`, () => {
      const { verts: v, lines: l } = sceneryMesh(map);
      // the edge of the lawn, from the ink along it
      const rim: [number, number][] = [];
      for (let i = 0; i < l.length; i += LINE) if (l[i + 12]! > RIM) rim.push([l[i]!, l[i + 2]!]);
      expect(rim.length).toBeGreaterThan(20);
      const inside = (x: number, z: number): boolean => {
        let on = false;
        for (let i = 0, j = rim.length - 1; i < rim.length; j = i++) {
          const [[ax, az], [bx, bz]] = [rim[i]!, rim[j]!];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) on = !on;
        }
        return on;
      };
      let far = 0;
      for (let i = 0; i < v.length; i += VERT) {
        const [x, y, z] = [v[i]!, v[i + 1]!, v[i + 2]!];
        // flat pieces that look up: ways, blankets, places
        if (y < 0.0005 || y > 0.06 || v[i + 4]! < 0.9 || v[i + 15]! === PAINT.lawn) continue;
        const k = 1 - 0.004 / Math.hypot(x, z);
        expect(inside(x * k, z * k), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
        far = Math.max(far, Math.hypot(x / map.A, z / map.B));
      }
      if (map.kind === 'park') expect(far).toBeGreaterThan(0.9);
    });

  it('what hangs in a crown and carries it belongs to that crown, and does not count as its leaves', () => {
    const crowns = crownMeshes(PARK_MAP);
    const { verts: still } = sceneryMesh(PARK_MAP);
    // of a tree nothing but its flowers and stones around it is left in the still park: trunk and limbs go thin, too
    for (const c of crowns) {
      expect(c.hang.verts.length).toBeGreaterThan(0);
      const both = joined(c.mesh, c.hang);
      expect(both.verts.length).toBe(c.mesh.verts.length + c.hang.verts.length);
      expect(both.lines.length).toBe(c.mesh.lines.length + c.hang.lines.length);
      for (let i = 0; i < c.hang.verts.length; i += VERT) expect(c.hang.verts[i + 14]).toBe(0);
    }
    for (let i = 0; i < still.length; i += VERT) expect(still[i + 14]).toBe(0);
  });
});

describe('packed for the graphics card', () => {
  it('round things first, dark lines first, nothing lost', () => {
    const d = joined(make((m) => {
      m.box(0, 0, 0, 1, 1, 1, '#abc');
      m.line([[0, 0, 0], [1, 0, 0]], 1, '#b9a684');
    }), make((m) => m.ball(0, 2, 0, 1, 1, 1, '#abc')));
    const p = atOnce(packing(d));
    expect(p.count).toBe(d.verts.length / VERT);
    expect(p.round).toBe(p.count - 36);
    expect(p.lines).toBe(d.lines.length / LINE);
    expect(p.dark).toBe(p.lines - 1);
    expect(p.strokes.length).toBe(p.lines * STROKE);
    expect(CORNER % 4).toBe(0);
  });
  it('lawn and water always lie level: only what does is painted as such', () => {
    for (const map of [PARK_MAP, WIDGET_MAP]) {
      const still = sceneryMesh(map);
      const crowns = crownMeshes(map).map((c) => joined(c.mesh, c.hang));
      for (const d of [still, ...crowns])
        for (const verts of [d.verts, d.afar!]) {
          const p = atOnce(packing({ verts, lines: d.lines }));
          const byte = new Uint8Array(p.corners.verts.buffer, p.corners.verts.byteOffset);
          let astray = 0;
          p.corners.index.forEach((k, i) => {
            const paint = byte[k * CORNER + 29]!;
            if ((paint === PAINT.lawn || paint === PAINT.water) && (i < p.round || i >= p.round + p.level)) astray++;
          });
          expect(astray).toBe(0);
          if (d === still) expect(p.level).toBeGreaterThan(100);
        }
    }
  });
});

describe('hands', () => {
  // cups, papers and food are placed against a ball of 5 cm at the end of the arm: a finger that leaves it toward them comes through
  it('do not reach further toward what they hold than the ball things are placed against', () => {
    for (const seed of [1, 7, 20, 33, 46]) {
      const { verts: v, afar } = personMesh(appearanceFor(seed));
      for (const list of [v, afar!]) {
        let n = 0;
        for (let i = 0; i < list.length; i += VERT) {
          if ((list[i + 14] !== B.foreL && list[i + 14] !== B.foreR) || list[i + 1]! > -0.17) continue;
          n++;
          expect(list[i + 2], `${seed} forward`).toBeLessThan(0.05);
          expect(list[i + 1], `${seed} down`).toBeGreaterThan(-0.2555);
          expect(Math.abs(list[i]!), `${seed} aside`).toBeLessThan(0.055);
        }
        expect(n).toBeGreaterThan(50);
      }
    }
  });
});

describe('sand', () => {
  it('is all painted as level ground, also where a way sinks to the grass at the end of the lawn', () => {
    const { verts: v } = sceneryMesh(PARK_MAP);
    let n = 0;
    for (let i = 0; i < v.length; i += VERT) {
      if (v[i + 15] !== PAINT.sand || v[i + 4]! < 0.5) continue;
      n++;
      expect([v[i + 4], v[i + 12]]).toEqual([1, 1]);
    }
    expect(n).toBeGreaterThan(300);
  });
});

describe('shoes', () => {
  it('of somebody who stands do not go into the lawn', () => {
    const { verts: v } = personMesh(appearanceFor(3));
    const m = new Float32Array(MAX_BONES * 16);
    setBones(m, poseAt(newPose(), 'stand', 'stand', 0, 0, 0));
    for (const bone of [B.shinL, B.shinR]) {
      const o = bone * 16;
      let low = 1;
      for (let i = 0; i < v.length; i += VERT) if (v[i + 14] === bone) low = Math.min(low, m[o + 1]! * v[i]! + m[o + 5]! * v[i + 1]! + m[o + 9]! * v[i + 2]! + m[o + 13]!);
      expect(low).toBeGreaterThan(-0.014);
      expect(low).toBeLessThan(0.002);
    }
  });
});

describe('a cup', () => {
  it('is lit from inside where one looks into it', () => {
    const v = make((m) => cupOn(m, '#ffffff')).verts;
    for (let i = 0; i < v.length; i += VERT * 3) {
      const p = [0, 1, 2].map((k) => [v[i + k * VERT]!, v[i + k * VERT + 1]!, v[i + k * VERT + 2]!]);
      const [a, b] = [1, 2].map((k) => p[k]!.map((q, j) => q - p[0]![j]!));
      const n = [a![1]! * b![2]! - a![2]! * b![1]!, a![2]! * b![0]! - a![0]! * b![2]!, a![0]! * b![1]! - a![1]! * b![0]!];
      const mean = [3, 4, 5].map((k) => v[i + k]! + v[i + VERT + k]! + v[i + 2 * VERT + k]!);
      expect(n[0]! * mean[0]! + n[1]! * mean[1]! + n[2]! * mean[2]!).toBeGreaterThan(-1e-9);
    }
  });
});
