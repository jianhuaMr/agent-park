/** scripts/turn-check/park/page.js: what the rig takes out of a picture to see what it covers. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('a tree crown taken out of the picture', () => {
  it('leaves none of the parts it is drawn in: what is round, what lies level, its outline and its lines', () => {
    const w: { __probe: object; __park?: { nothing: (m: object) => typeof tree } } = { __probe: { engine: () => ({}) } };
    const page = { createElement: () => ({ getContext: () => null }) };
    new Function('window', 'document', readFileSync(resolve(import.meta.dirname, '../../../scripts/turn-check/park/page.js'), 'utf8'))(w, page);
    const skin = { count: 40008, round: 38430, level: 6, held: [3, 9], type: 5125, bareType: 5123, body: { a: 1 }, bare: { b: 1 } };
    const tree = { near: skin, afar: { ...skin, count: 20706, round: 19128 }, inkCount: 70, markCount: 12, heldLines: [2, 1], ball: [1, 2, 3, 4], buffers: [] };
    const none = w.__park!.nothing(tree);
    for (const s of [none.near, none.afar]) expect(s).toEqual({ ...skin, count: 0, round: 0, level: 0, held: [0, 0] });
    expect(none).toMatchObject({ inkCount: 0, markCount: 0, heldLines: [0, 0], ball: [1, 2, 3, 4] });
    // the crown itself goes back into the picture afterwards
    expect(tree.near.round).toBe(38430);
  });
});
