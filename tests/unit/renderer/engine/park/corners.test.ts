/** The three corners of a triangle say the same about how it is painted: the card may ask any of them (gpu.ts, `init`). */
import { describe, expect, it } from 'vitest';
import { appearanceFor } from '../../../../../src/renderer/src/engine/core/appearance';
import { personMesh } from '../../../../../src/renderer/src/engine/park/art/person';
import { propMesh, PROP_TINTS } from '../../../../../src/renderer/src/engine/park/art/props';
import { crownMeshes, sceneryMesh } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { tableMesh } from '../../../../../src/renderer/src/engine/park/art/shots';
import { groundMesh, shutLaptopMesh, sleepingDuckMesh } from '../../../../../src/renderer/src/engine/park/queue/ground';
import { VERT, type MeshData } from '../../../../../src/renderer/src/engine/park/render/mesher';
import type { PropKind } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { PARK_MAP, WIDGET_MAP } from '../../../../../src/renderer/src/engine/park/world/map';

/** places of `flat` and of the kind of paint in a corner */
const FLAT = [12, 15] as const;
/** triangles whose corners differ in one of them */
function mixed(d: MeshData): number {
  let n = 0;
  for (const v of [d.verts, d.afar ?? d.verts])
    for (let i = 0; i < v.length; i += VERT * 3) if (FLAT.some((k) => v[i + k] !== v[i + VERT + k] || v[i + k] !== v[i + 2 * VERT + k])) n++;
  return n;
}

describe('every triangle is painted in one way', () => {
  it('in the park, on the small island and in the queue', () => {
    for (const map of [PARK_MAP, WIDGET_MAP]) for (const d of [sceneryMesh(map), ...crownMeshes(map).flatMap((c) => [c.mesh, c.hang])]) expect(mixed(d)).toBe(0);
    for (const d of [groundMesh(6), shutLaptopMesh(), sleepingDuckMesh(), tableMesh()]) expect(mixed(d)).toBe(0);
  });
  it('on small things and on people', () => {
    for (const kind of Object.keys(PROP_TINTS) as PropKind[]) for (let i = 0; i < PROP_TINTS[kind].length; i++) expect(mixed(propMesh(kind, i)), kind).toBe(0);
    for (let seed = 0; seed < 40; seed++) for (const kind of ['main', 'subagent'] as const) expect(mixed(personMesh(appearanceFor(seed * 7919, kind)))).toBe(0);
  });
  it('and one that is not would be seen', () => {
    const d = sceneryMesh(WIDGET_MAP);
    const verts = d.verts.slice();
    verts[FLAT[0]] = verts[FLAT[0]] ? 0 : 1;
    expect(mixed({ verts, lines: d.lines })).toBeGreaterThan(0);
  });
});
