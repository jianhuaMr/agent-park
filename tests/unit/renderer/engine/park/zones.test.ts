/** Who works where: one place for each project, kept while they work and ten minutes after. */
import { describe, expect, it } from 'vitest';
import { boardEms, boardText, claim, seating, ZONE_HOLD_MS, type Claim, type Member } from '../../../../../src/renderer/src/engine/park/sim/zones';

/** a long table, two round ones, three patches of lawn */
const SIZES = [9, 4, 4, 4, 4, 4];
const ZONES = SIZES.map((n, z) => Array.from({ length: n }, (_, i) => `z${z}s${i}`));
const crews = (o: Record<string, number>): Map<string, number> => new Map(Object.entries(o));
const zones = (m: Map<string, Claim>): Record<string, number> => Object.fromEntries([...m].map(([k, c]) => [k, c.zone]));
const member = (id: string, project: string, more: Partial<Member> = {}): Member => ({ id, project, active: true, sits: true, seat: null, ...more });

describe('the place of a project', () => {
  it('goes to the larger one first when they come together, and each takes the first that is large enough', () => {
    expect(zones(claim(new Map(), crews({ a: 2, b: 5, c: 3 }), SIZES, 0))).toEqual({ b: 0, c: 1, a: 2 });
    // as many: in the order they came
    expect(zones(claim(new Map(), crews({ a: 3, b: 3 }), SIZES, 0))).toEqual({ a: 0, b: 1 });
    expect(zones(claim(new Map(), crews({ b: 3, a: 3 }), SIZES, 0))).toEqual({ b: 0, a: 1 });
  });
  it('is not given up for somebody who comes later, however many they are', () => {
    const first = claim(new Map(), crews({ a: 1 }), SIZES, 0);
    expect(zones(first)).toEqual({ a: 0 });
    const then = claim(first, crews({ a: 1, big: 8 }), SIZES, 1000);
    // no place is large enough any more: the first that is free
    expect(zones(then)).toEqual({ a: 0, big: 1 });
    // and they stay there when the first one grows
    expect(zones(claim(then, crews({ a: 6, big: 8, c: 2 }), SIZES, 2000))).toEqual({ a: 0, big: 1, c: 2 });
  });
  it('is kept for ten minutes after the last one stopped, and is theirs again when they are back in time', () => {
    const t0 = 5_000_000;
    let c = claim(new Map(), crews({ a: 3 }), SIZES, t0);
    c = claim(c, crews({ a: 0 }), SIZES, t0 + 1000);
    expect(c.get('a')).toEqual({ zone: 0, emptyAt: t0 + 1000 });
    // somebody else comes: not there
    c = claim(c, crews({ b: 4 }), SIZES, t0 + 1000 + ZONE_HOLD_MS - 1);
    expect(zones(c)).toEqual({ a: 0, b: 1 });
    // back in time: as if they had never gone
    const back = claim(c, crews({ a: 1, b: 4 }), SIZES, t0 + 1000 + ZONE_HOLD_MS - 1);
    expect(back.get('a')).toEqual({ zone: 0, emptyAt: null });
    // not back: free from then on, for whoever comes next
    const late = claim(c, crews({ b: 4, d: 2 }), SIZES, t0 + 1000 + ZONE_HOLD_MS);
    expect(zones(late)).toEqual({ b: 1, d: 0 });
  });
  it('is the one they had the last time, if it is free; nobody is moved for it', () => {
    const prefer = (p: string): number | undefined => ({ a: 4, b: 0 })[p];
    expect(zones(claim(new Map(), crews({ a: 2 }), SIZES, 0, prefer))).toEqual({ a: 4 });
    const held = claim(new Map(), crews({ c: 2 }), SIZES, 0);
    expect(zones(claim(held, crews({ c: 2, b: 2 }), SIZES, 1, prefer))).toEqual({ c: 0, b: 1 });
    // nonsense that was remembered counts for nothing
    expect(zones(claim(new Map(), crews({ a: 2 }), SIZES, 0, () => 99))).toEqual({ a: 0 });
    expect(zones(claim(new Map(), crews({ a: 2 }), SIZES, 0, () => -3))).toEqual({ a: 0 });
  });
  it('is the old one only while no free one has room for more of them', () => {
    const prefer = (): number => 4;
    expect(zones(claim(new Map(), crews({ a: SIZES[4]! }), SIZES, 0, prefer))).toEqual({ a: 4 });
    expect(zones(claim(new Map(), crews({ a: SIZES[4]! + 1 }), SIZES, 0, prefer))).toEqual({ a: 0 });
    // the large one is taken: no other one is better than the old one
    const held = claim(new Map(), crews({ c: 9 }), SIZES, 0);
    expect(zones(claim(held, crews({ c: 9, a: 7 }), SIZES, 1, prefer))).toEqual({ c: 0, a: 4 });
  });
  it('is nowhere when every place has its project: they sit on the lawn, wherever there is room', () => {
    const c = claim(new Map(), crews({ a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1 }), SIZES, 0);
    expect(Object.values(zones(c)).sort()).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    expect(c.get('g')!.zone).toBe(-1);
  });
  it('is the same for the same people at the same time, and a clock that was set back loses nothing', () => {
    const input = (): [Map<string, Claim>, Map<string, number>] => [new Map([['x', { zone: 2, emptyAt: 400 }]]), crews({ a: 2, b: 5, c: 3, d: 3 })];
    expect(claim(...input(), SIZES, 1000)).toEqual(claim(...input(), SIZES, 1000));
    // emptied "later" than now: the ten minutes begin again, it is not kept for ever
    const back = claim(new Map([['x', { zone: 2, emptyAt: 9_000_000 }]]), crews({}), SIZES, 1000);
    expect(back.get('x')).toEqual({ zone: 2, emptyAt: 1000 });
  });
});

describe('the seats at it', () => {
  it('are taken best first, by the people of that project only', () => {
    const p = seating(new Map(), [member('a0', 'a'), member('b0', 'b'), member('a1', 'a'), member('a2', 'a'), member('b1', 'b')], 0, { zones: ZONES });
    expect(zones(p.claims)).toEqual({ a: 0, b: 1 });
    expect(Object.fromEntries([...p.seats].map(([id, s]) => [id, s.seat]))).toEqual({ a0: 'z0s0', a1: 'z0s1', a2: 'z0s2', b0: 'z1s0', b1: 'z1s1' });
  });
  it('stay with who has them: nobody moves up when a neighbour goes, or because somebody new comes', () => {
    const first = seating(new Map(), [member('a0', 'a'), member('a1', 'a'), member('a2', 'a')], 0, { zones: ZONES });
    const kept = (id: string): Partial<Member> => ({ seat: first.seats.get(id)!.seat, under: first.seats.get(id)!.under });
    const then = seating(first.claims, [member('a2', 'a', kept('a2')), member('a3', 'a'), member('a1', 'a', kept('a1'))], 1, { zones: ZONES });
    expect(then.seats.get('a1')!.seat).toBe('z0s1');
    expect(then.seats.get('a2')!.seat).toBe('z0s2');
    expect(then.seats.get('a3')!.seat).toBe('z0s0');
  });
  it('run out: who is one too many sits on the lawn, under the same place, and stays there while they work', () => {
    const many = Array.from({ length: 6 }, (_, i) => member(`b${i}`, 'b'));
    const first = seating(new Map([['a', { zone: 0, emptyAt: null }]]), [member('a0', 'a', { seat: 'z0s0', under: 0 }), ...many], 0, { zones: ZONES });
    expect(first.claims.get('b')!.zone).toBe(1);
    expect(many.map((m) => first.seats.get(m.id)!.seat)).toEqual(['z1s0', 'z1s1', 'z1s2', 'z1s3', null, null]);
    expect(first.seats.get('b5')).toEqual({ seat: null, under: 1 });
    // a seat gets free: who works on the lawn is not made to move for it
    const then = seating(first.claims, many.slice(1).map((m) => ({ ...m, ...first.seats.get(m.id)! })), 1, { zones: ZONES });
    expect(then.seats.get('b4')).toEqual({ seat: null, under: 1 });
    // who has nothing to do goes over to it, the next time they are placed
    const free = seating(first.claims, many.slice(1).map((m) => ({ ...m, ...first.seats.get(m.id)!, active: m.id !== 'b4' })), 1, { zones: ZONES });
    expect(free.seats.get('b4')).toEqual({ seat: 'z1s0', under: 1 });
  });
  it('are not for a lead who sits with the helpers, and nobody holds a place who has nothing to do', () => {
    const p = seating(new Map(), [member('lead', 'a', { sits: false }), member('free', 'b', { active: false }), member('c0', 'c')], 0, { zones: ZONES });
    expect(p.seats.has('lead')).toBe(false);
    // the lead's project has no place, nor has the one whose only one is free; that one sits on the lawn
    expect(zones(p.claims)).toEqual({ c: 0 });
    expect(p.seats.get('free')).toEqual({ seat: null, under: -1 });
  });
  it('leave out what cannot be sat on now, and what somebody comes back to while there is room', () => {
    const blocked = (s: string): boolean => s === 'z0s0';
    const p = seating(new Map(), [member('a0', 'a'), member('a1', 'a')], 0, { zones: ZONES, blocked, spare: new Set(['z0s1']) });
    expect([p.seats.get('a0')!.seat, p.seats.get('a1')!.seat]).toEqual(['z0s2', 'z0s3']);
    // the seat somebody had the last time is theirs again
    const liked = seating(new Map(), [member('a0', 'a'), member('a1', 'a', { liked: 'z0s0' })], 0, { zones: ZONES });
    expect([liked.seats.get('a0')!.seat, liked.seats.get('a1')!.seat]).toEqual(['z0s1', 'z0s0']);
  });
});

describe('the name on a board', () => {
  it('is 8 CJK characters wide at most, Latin letters half as wide, and ends with … when cut', () => {
    expect(boardText('agent-park')).toBe('agent-park');
    expect(boardText('一二三四五六七八')).toBe('一二三四五六七八');
    expect(boardText('一二三四五六七八九')).toBe('一二三四五六七…');
    expect(boardText('sixteen-letters-')).toBe('sixteen-letters-');
    const cut = boardText('a-folder-with-a-very-long-name-that-goes-on');
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(16);
    expect(boardText('  spaced   out ')).toBe('spaced out');
  });
  it('needs a board about as wide as it is written: narrow letters a narrower one', () => {
    expect(boardEms('公园')).toBe(2);
    expect(boardEms('illit')).toBeLessThan(boardEms('admin'));
    expect(boardEms('admin')).toBeLessThan(boardEms('WWWWW'));
    expect(boardEms('')).toBe(0);
  });
});
