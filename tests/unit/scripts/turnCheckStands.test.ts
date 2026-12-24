/** scripts/turn-check/park/stands.mjs: what one turn during the group photo proves, and what counts as a miss. */
import { describe, expect, it } from 'vitest';
import { standing, STILL, verdict, type Turn } from '../../../scripts/turn-check/park/stands.mjs';

const first = { a: '0 0', b: '1 0', c: '2 0' };
const moved = { a: '5 0', b: '6 0', c: '7 0' };
const at: Turn['at'] = { a: [0, 0], b: [1, 0], c: [2, 0] };
const faces = (...seen: number[]): Turn['there'] => seen.map((s, i) => ({ id: 'abc'[i]!, seen: s }));
const look = (seen = [0.9, 0.9, 0.9], past = [3, 0, 7]): Turn['looks'][number] => ({ faces: faces(...seen), past });
/** all is well: every face is to be seen, and nobody goes anywhere */
const turn = (o: Partial<Turn> = {}): Turn => ({ first, way: [first, first], set: [first], there: faces(0.9, 0.8, 0.95), then: first, at, still: [at, at], looks: [look(), look()], ...o });
const told = (o: Partial<Turn>): string[] => standing(turn(o)).bad.map(([n, what]) => `${n} ${what}`);

describe('whether a face is hidden', () => {
  it('is only said where the round of a head and the pixels of a person agree', () => {
    expect([0.05, 0.39, 0.41, 0.5, 0.69, 0.71, 1].map((s) => verdict(faces(0.9, s)))).toEqual(['hidden', 'hidden', 'open', 'open', 'open', 'seen', 'seen']);
  });

  it('is not said of one that may be seen outside of the picture', () => {
    const cut = (seen: number, out: number): Turn['there'] => [...faces(0.9), { id: 'z', seen, out }];
    expect([cut(0, 1), cut(0.2, 0.3), cut(0.1, 0.1), cut(0.75, 0.25)].map(verdict)).toEqual(['open', 'open', 'hidden', 'seen']);
    // one that is outside does not excuse another one that is hidden
    expect(verdict([...cut(0, 1), { id: 'y', seen: 0.1 }])).toBe('hidden');
  });
});

describe('a turn during the group photo', () => {
  it('proves that they stay where all are seen, and that they go where one is hidden', () => {
    expect(standing(turn())).toEqual({ bad: [], proves: 'staying' });
    expect(standing(turn({ there: faces(0.9, 0.2, 0.9), then: moved }))).toEqual({ bad: [], proves: 'going' });
  });

  it('proves nothing with a face at the half, whether they go or stay, and is no miss either', () => {
    for (const then of [first, moved]) for (const s of [0.42, 0.5, 0.68]) expect(standing(turn({ there: faces(0.9, s, 0.9), then }))).toEqual({ bad: [], proves: null });
    // who rightly stayed is seen as much as before
    expect(told({ there: faces(0.9, 0.46, 0.9), looks: [look([0.9, 0.46, 0.9]), look([0.9, 0.44, 0.9])] })).toEqual([]);
  });

  it('is a miss when somebody goes without a reason, on the way, or stays hidden', () => {
    expect(told({ way: [first, moved, moved], then: moved })).toEqual(['3 took another place on the way', '3 went at rest, although every face is to be seen']);
    expect(told({ then: { ...first, c: '9 9' } })).toEqual(['1 went at rest, although every face is to be seen']);
    expect(told({ there: faces(0.1, 0.2, 0.9) })).toEqual(['2 faces hidden, and nobody took another place']);
  });

  it('leaves no room at the half to those who took new places, or were clearly seen', () => {
    const looks = [look(), look([0.9, 0.46, 0.9])];
    expect(told({ there: faces(0.9, 0.2, 0.9), then: moved, looks })).toEqual(['1 faces hidden once they are done']);
    expect(told({ there: faces(0.9, 0.5, 0.9), then: moved, looks })).toEqual(['1 faces hidden once they are done']);
    expect(told({ looks })).toEqual(['1 faces hidden once they are done']);
    expect(told({ there: faces(0.9, 0.46, 0.9), looks: [look([0.9, 0.3, 0.9])] })).toEqual(['1 faces hidden once they are done']);
  });

  it('is a miss when somebody leaves the photo, at any time', () => {
    const { a, b } = first;
    for (const o of [{ way: [{ a, b }] }, { set: [{ a, b }, first] }, { then: { a, b } }, { still: [{ a: at.a!, b: at.b! }] }]) expect(told(o)).toEqual(['1 left the photo, or came to it']);
  });

  it('is a miss when they do not keep still, look elsewhere, or never stand', () => {
    expect(told({ still: [at, { ...at, b: [1 + STILL * 0.9, 0] }] })).toEqual([]);
    expect(told({ still: [at, { ...at, b: [1, STILL * 1.1] }, at] })).toEqual(['1 did not stay where they stood']);
    expect(told({ looks: [look(undefined, [19, 0, 0]), look(undefined, [0, 21, 30])] })).toEqual(['2 look past the viewer']);
    // … and then nobody knows whether they would still have gone
    expect(told({ then: null, there: faces(0.1, 0.9, 0.9) })).toEqual(['1 time they never stand and look here']);
  });
});
