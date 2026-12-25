/** What the island remembers, without a disk: what is let in, how it adds up, how it fades. */
import { describe, expect, it } from 'vitest';
import {
  activeDays,
  addPhoto,
  applyNotes,
  CELLS_KEPT,
  DAYS_KEPT,
  daysAway,
  daysBetween,
  decay,
  emptyParkMemory,
  FRIENDS_KEPT,
  friendsOf,
  hungPhotos,
  isPhotoId,
  isThumb,
  localDay,
  NOTE_SECONDS_MAX,
  NOTE_TIMES_MAX,
  NOTES_MAX,
  PEOPLE_KEPT,
  PHOTOS_HUNG,
  PHOTOS_KEPT,
  projectMemoryKey,
  sanitizeParkMemory,
  SAT_MAX,
  seatDaysOf,
  THUMB_H,
  THUMB_W,
  WALKED_MAX,
  type MemoryNote,
  type ParkMemory,
  type PersonMemory
} from '@shared/parkMemory';

/** noon of a local date, so that no time zone moves it to another day */
const noon = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 12).getTime();
const NOW = noon(2031, 3, 10);
const DAY_MS = 86_400_000;
const THUMB = 'A'.repeat(THUMB_W * THUMB_H * 4);
const photoId = (n: number): string => `${(1_000_000 + n).toString(36).padStart(8, '0')}-${n.toString(16).padStart(8, '0')}`;
const somebody = (over: Partial<PersonMemory> = {}): PersonMemory => ({ first: '2031-01-02', last: NOW - DAY_MS, visits: 3, with: {}, ...over });
const frozen = <T>(v: T): T => {
  if (typeof v === 'object' && v !== null) {
    Object.values(v).forEach(frozen);
    Object.freeze(v);
  }
  return v;
};

describe('what is let in', () => {
  it('whatever is not a memory of this version is empty, and nothing throws', () => {
    const empty = emptyParkMemory();
    const hostile = Object.create(null, { v: { get: () => { throw new Error('no'); }, enumerable: true } }) as unknown;
    for (const v of [undefined, null, 7, 'x', [], {}, { v: 2, days: ['2031-01-01'] }, { v: '1' }, hostile]) expect(sanitizeParkMemory(v)).toEqual(empty);
    expect(sanitizeParkMemory({ v: 1, days: 'no', people: [], projects: 3, sat: null, walked: 'x', photos: {} })).toEqual(empty);
  });

  it('a whole memory comes through as it is', () => {
    const m: ParkMemory = {
      v: 1,
      days: ['2031-03-08', '2031-03-09'],
      people: { 's-1abc': somebody({ seat: 'table3', seatDays: 4, seatDay: '2031-03-09', with: { 's-2': 2 } }), 's-2': somebody() },
      projects: { [projectMemoryKey('some/where')]: { zone: 'round1', last: NOW } },
      sat: { '3,-4': 120.5 },
      walked: { '-10,7': 14 },
      photos: [{ id: photoId(1), at: NOW, thumb: THUMB }],
      faded: '2031-03-09'
    };
    expect(sanitizeParkMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('every entry is checked by itself', () => {
    const m = sanitizeParkMemory({
      v: 1,
      days: ['2031-03-09', '2031-03-09', '2031-13-01', '2031-3-9', 5, '2031-03-08'],
      people: {
        good: somebody(),
        'no date': somebody({ first: 'yesterday' }),
        'a name with spaces': somebody(),
        __proto__x: somebody({ visits: 0 }),
        constructor: somebody(),
        lastless: { ...somebody(), last: Number.NaN },
        seat: { ...somebody(), seat: '../../etc', seatDays: 3, seatDay: '2031-03-09' },
        friends: somebody({ with: { ok: 2, 'not ok': 3, zero: 0, word: 'x' as unknown as number } })
      },
      projects: { ok12: { zone: 'table', last: 5 }, '/home/somebody/project': { zone: 'table', last: 5 }, bad: { zone: 'a b', last: 5 }, late: { zone: 'table', last: 1e99 } },
      sat: { '1,2': 30, '1;2': 30, '99999,1': 30, '3,4': -1, '5,6': SAT_MAX * 10, '7,8': 'x' },
      walked: { '0,0': WALKED_MAX + 1, 'a,b': 1 },
      photos: [
        { id: photoId(1), at: 5, thumb: THUMB },
        { id: photoId(1), at: 6, thumb: THUMB },
        { id: '../x', at: 5, thumb: THUMB },
        { id: photoId(2), at: 5, thumb: THUMB.slice(1) },
        { id: photoId(3), at: 'now', thumb: THUMB }
      ],
      faded: 'never',
      more: 'ignored'
    });
    expect(m.days).toEqual(['2031-03-08', '2031-03-09']);
    expect(Object.keys(m.people).sort()).toEqual(['friends', 'good', 'seat']);
    expect(m.people.seat).toEqual(somebody());
    expect(m.people.friends!.with).toEqual({ ok: 2 });
    expect(m.projects).toEqual({ ok12: { zone: 'table', last: 5 } });
    expect(m.sat).toEqual({ '1,2': 30, '5,6': SAT_MAX });
    expect(m.walked).toEqual({ '0,0': WALKED_MAX });
    expect(m.photos).toEqual([{ id: photoId(1), at: 5, thumb: THUMB }]);
    expect(m).not.toHaveProperty('faded');
    expect(m).not.toHaveProperty('more');
  });

  it('the lists are cut to their lengths: the latest people, the most friends, the deepest squares, the newest photos and days', () => {
    const people: Record<string, PersonMemory> = {};
    for (let i = 0; i < PEOPLE_KEPT + 20; i++) people[`p${i}`] = somebody({ last: i });
    const withMany: Record<string, number> = {};
    for (let i = 0; i < FRIENDS_KEPT + 5; i++) withMany[`f${i}`] = i + 1;
    people.pmany = somebody({ last: 1e6, with: withMany });
    const sat: Record<string, number> = {};
    for (let i = 0; i < CELLS_KEPT + 50; i++) sat[`${i % 100},${Math.floor(i / 100)}`] = i + 1;
    const days = Array.from({ length: DAYS_KEPT + 30 }, (_, i) => localDay(noon(2029, 1, 1) + i * DAY_MS));
    const photos = Array.from({ length: PHOTOS_KEPT + 3 }, (_, i) => ({ id: photoId(i), at: i, thumb: THUMB }));
    const m = sanitizeParkMemory({ v: 1, days, people, sat, walked: {}, projects: {}, photos });

    expect(Object.keys(m.people)).toHaveLength(PEOPLE_KEPT);
    expect(m.people).not.toHaveProperty('p0');
    expect(m.people).toHaveProperty('p519');
    expect(Object.keys(m.people.pmany!.with).sort()).toEqual(Array.from({ length: FRIENDS_KEPT }, (_, i) => `f${i + 5}`).sort());
    expect(Object.keys(m.sat)).toHaveLength(CELLS_KEPT);
    expect(m.sat).not.toHaveProperty('0,0');
    expect(m.sat).toHaveProperty('49,40');
    expect(m.days).toHaveLength(DAYS_KEPT);
    expect(m.days[0]).toBe(days[30]);
    expect(m.photos.map((p) => p.id)).toEqual(photos.slice(3).map((p) => p.id));
  });

  it('names of photos and small pictures', () => {
    expect(isPhotoId(photoId(7))).toBe(true);
    for (const v of ['', 'x', '../../a', `${photoId(7)}.png`, `${photoId(7)}/..`, photoId(7).toUpperCase(), 7, null]) expect(isPhotoId(v)).toBe(false);
    expect(isThumb(THUMB)).toBe(true);
    for (const v of [THUMB + 'A', THUMB.slice(4), THUMB.replace('A', '-'), '', 4]) expect(isThumb(v)).toBe(false);
  });
});

describe('adding up', () => {
  const start = frozen(decay(emptyParkMemory(), NOW));
  const add = (m: ParkMemory, notes: unknown, now = NOW): ParkMemory => applyNotes(frozen(m), notes, now);

  it('coming in: a visit, the first and the last time, the day, and those who were there, both ways', () => {
    let m = add(start, [{ kind: 'came', staffId: 'a', at: NOW - 5000, with: [] }]);
    expect(m.people.a).toEqual({ first: localDay(NOW), last: NOW - 5000, visits: 1, with: {} });
    expect(m.days).toEqual([localDay(NOW)]);
    expect(start.people).toEqual({}); // the one passed in is as it was

    m = add(m, [{ kind: 'came', staffId: 'b', at: NOW, with: ['a', 'a', 'b', 'nobody yet', 'c'] }]);
    expect(m.people.b).toEqual({ first: localDay(NOW), last: NOW, visits: 1, with: { a: 1, c: 1 } });
    expect(m.people.a!.with).toEqual({ b: 1 });
    expect(m.people).not.toHaveProperty('c'); // only who came in is a person

    const later = NOW + 3 * DAY_MS;
    m = add(m, [{ kind: 'came', staffId: 'a', at: later, with: ['b'] }], later);
    expect(m.people.a).toMatchObject({ first: localDay(NOW), last: later, visits: 2, with: { b: 2 } });
    expect(m.people.b!.with).toEqual({ a: 2, c: 1 });
    expect(m.days).toEqual([localDay(NOW), localDay(later)]);
    expect(activeDays(m)).toBe(2);
  });

  it('friends: the twelve met most often; a new one is counted before the fewest goes', () => {
    const many: Record<string, number> = {};
    for (let i = 0; i < FRIENDS_KEPT; i++) many[`f${i}`] = i + 2;
    const m = add({ ...start, people: { a: somebody({ with: many }) } }, [{ kind: 'came', staffId: 'a', at: NOW, with: ['new'] }]);
    expect(Object.keys(m.people.a!.with)).toHaveLength(FRIENDS_KEPT);
    expect(m.people.a!.with.new).toBe(1);
    expect(m.people.a!.with).not.toHaveProperty('f0');
    expect(friendsOf(m, 'a', 2)).toEqual(['f11', 'f10']);
    expect(friendsOf(m, 'nobody')).toEqual([]);
  });

  it('still there: only the last time moves; somebody unknown counts as having come in', () => {
    let m = add({ ...start, people: { a: somebody() } }, [{ kind: 'seen', staffId: 'a', at: NOW }]);
    expect(m.people.a).toEqual(somebody({ last: NOW }));
    m = add(m, [{ kind: 'seen', staffId: 'a', at: NOW - 60_000 }]);
    expect(m.people.a!.last).toBe(NOW); // never back
    m = add(m, [{ kind: 'seen', staffId: 'z', at: NOW }]);
    expect(m.people.z).toEqual({ first: localDay(NOW), last: NOW, visits: 1, with: {} });
  });

  it('a seat: one day for every local date; another seat begins at one', () => {
    let m = add({ ...start, people: { a: somebody() } }, [{ kind: 'seat', staffId: 'a', seat: 'table2', at: NOW }]);
    expect(m.people.a).toMatchObject({ seat: 'table2', seatDays: 1, seatDay: localDay(NOW) });
    const same = add(m, [{ kind: 'seat', staffId: 'a', seat: 'table2', at: NOW }]);
    expect(same).toBe(m); // the same day again: nothing new
    for (let d = 1; d <= 4; d++) {
      const at = NOW + d * DAY_MS;
      m = add(m, [{ kind: 'seat', staffId: 'a', seat: 'table2', at }, { kind: 'seat', staffId: 'a', seat: 'table2', at }], at);
    }
    expect(seatDaysOf(m, 'a')).toBe(5);
    const at = NOW + 5 * DAY_MS;
    m = add(m, [{ kind: 'seat', staffId: 'a', seat: 'round0', at }], at);
    expect(m.people.a).toMatchObject({ seat: 'round0', seatDays: 1, seatDay: localDay(at) });
    expect(seatDaysOf(m, 'nobody')).toBe(0);
  });

  it('a project: where its people sat last, by the key it is given', () => {
    const key = projectMemoryKey('/a/place/on/disk');
    expect(key).toMatch(/^[0-9a-z]{1,7}$/);
    let m = add(start, [{ kind: 'zone', project: key, zone: 'table', at: NOW - 10 }]);
    m = add(m, [{ kind: 'zone', project: key, zone: 'round1', at: NOW }]);
    expect(m.projects).toEqual({ [key]: { zone: 'round1', last: NOW } });
    // a path is not a key: it is not written down
    expect(add(m, [{ kind: 'zone', project: '/a/place/on/disk', zone: 'table', at: NOW }])).toBe(m);
  });

  it('the lawn: seconds sat and times walked by square, each with its most', () => {
    let m = add(start, [
      { kind: 'sat', cell: '1,2', seconds: 20 },
      { kind: 'sat', cell: '1,2', seconds: 0.25 },
      { kind: 'walked', cell: '-3,0', times: 1 },
      { kind: 'walked', cell: '-3,0', times: 2 }
    ]);
    expect(m.sat).toEqual({ '1,2': 20.25 });
    expect(m.walked).toEqual({ '-3,0': 3 });
    m = add(m, [{ kind: 'sat', cell: '1,2', seconds: 1e9 }, { kind: 'walked', cell: '-3,0', times: 1e9 }]);
    expect(m.sat['1,2']).toBe(20.25 + NOTE_SECONDS_MAX);
    expect(m.walked['-3,0']).toBe(3 + NOTE_TIMES_MAX);
    for (let i = 0; i < 10; i++) m = add(m, Array.from({ length: 10 }, () => ({ kind: 'sat', cell: '1,2', seconds: NOTE_SECONDS_MAX })));
    expect(m.sat['1,2']).toBe(SAT_MAX);
  });

  it('a full lawn: the faintest square goes, not the one just stepped on', () => {
    const sat: Record<string, number> = {};
    for (let i = 0; i < CELLS_KEPT; i++) sat[`${i % 100},${Math.floor(i / 100)}`] = 10 + i;
    const m = add({ ...start, sat }, [{ kind: 'sat', cell: '-1,-1', seconds: 1 }]);
    expect(Object.keys(m.sat)).toHaveLength(CELLS_KEPT);
    expect(m.sat['-1,-1']).toBe(1);
    expect(m.sat).not.toHaveProperty('0,0');
  });

  it('what is not a note is dropped, the rest of the call counts', () => {
    const bad: unknown[] = [
      null,
      7,
      'came',
      {},
      { kind: 'left', staffId: 'a' },
      { kind: 'came', staffId: 'a b', at: NOW, with: [] },
      { kind: 'came', staffId: '__proto__', at: NOW, with: [] },
      { kind: 'seen', staffId: 5, at: NOW },
      { kind: 'seat', staffId: 'a', seat: 'in the/middle', at: NOW },
      { kind: 'zone', project: 'KEY', zone: 'table', at: NOW },
      { kind: 'sat', cell: '1,2', seconds: -4 },
      { kind: 'sat', cell: '1,2', seconds: Number.NaN },
      { kind: 'sat', cell: 'x', seconds: 4 },
      { kind: 'walked', cell: '1,2', times: '3' }
    ];
    expect(add(start, bad)).toBe(start);
    for (const v of [undefined, null, 'x', {}, []]) expect(add(start, v)).toBe(start);
    const m = add(start, [...bad, { kind: 'came', staffId: 'a', at: NOW, with: 'everybody' }]);
    expect(Object.keys(m.people)).toEqual(['a']);
    expect(({} as Record<string, unknown>).visits).toBeUndefined();
  });

  it('a time that is not of the last day is now; one call takes so many notes', () => {
    let m = add(start, [{ kind: 'came', staffId: 'a', at: NOW + 10 * DAY_MS, with: [] }, { kind: 'came', staffId: 'b', at: 12, with: [] }, { kind: 'came', staffId: 'c', with: [] }]);
    expect([m.people.a!.last, m.people.b!.last, m.people.c!.last]).toEqual([NOW, NOW, NOW]);
    expect(m.days).toEqual([localDay(NOW)]);
    const notes: MemoryNote[] = Array.from({ length: NOTES_MAX + 50 }, () => ({ kind: 'walked', cell: '0,0', times: 1 }));
    m = add(start, notes);
    expect(m.walked['0,0']).toBe(NOTES_MAX);
  });
});

describe('fading', () => {
  it('2 % for every local date that went by, all at once; the same day changes nothing', () => {
    const m: ParkMemory = frozen({ ...emptyParkMemory(), sat: { '0,0': 1000, '1,1': 5.05 }, walked: { '0,0': 100, '2,2': 0.51 }, faded: localDay(NOW) });
    expect(decay(m, NOW + 3_600_000)).toBe(m);
    const one = decay(m, NOW + DAY_MS);
    expect(one).toMatchObject({ sat: { '0,0': 980 }, walked: { '0,0': 98 }, faded: localDay(NOW + DAY_MS) });
    expect(one.sat).not.toHaveProperty('1,1'); // too faint to be seen: forgotten
    expect(one.walked).not.toHaveProperty('2,2');
    const ten = decay(m, NOW + 10 * DAY_MS);
    expect(ten.sat['0,0']).toBeCloseTo(1000 * 0.98 ** 10, 1);
    // day by day or all at once: the same
    let step = m;
    for (let d = 1; d <= 10; d++) step = decay(step, NOW + d * DAY_MS);
    expect(step.sat['0,0']).toBeCloseTo(ten.sat['0,0']!, 0);
  });

  it('a memory that never faded begins today; a clock that went back fades nothing', () => {
    const fresh = frozen({ ...emptyParkMemory(), sat: { '0,0': 100 } });
    expect(decay(fresh, NOW)).toEqual({ ...fresh, faded: localDay(NOW) });
    const m = frozen({ ...fresh, faded: localDay(NOW) });
    expect(decay(m, NOW - 5 * DAY_MS)).toBe(m);
  });

  it('adding up fades first', () => {
    const m = frozen({ ...emptyParkMemory(), sat: { '0,0': 1000 }, faded: localDay(NOW) });
    const next = applyNotes(m, [{ kind: 'sat', cell: '0,0', seconds: 10 }], NOW + DAY_MS);
    expect(next.sat['0,0']).toBe(990);
    expect(next.faded).toBe(localDay(NOW + DAY_MS));
  });

  it('whole local dates between two days', () => {
    expect(daysBetween('2031-02-27', '2031-03-02')).toBe(3);
    expect(daysBetween('2032-02-27', '2032-03-02')).toBe(4);
    expect(daysBetween('2031-03-02', '2031-02-27')).toBe(-3);
    expect(daysBetween('x', '2031-02-27')).toBe(0);
  });
});

describe('photos and asking', () => {
  it('over the number kept the oldest go, and their names are told', () => {
    let m = emptyParkMemory();
    const dropped: string[] = [];
    for (let i = 0; i < PHOTOS_KEPT + 2; i++) {
      const r = addPhoto(frozen(m), { id: photoId(i), at: NOW + i, thumb: THUMB });
      m = r.memory;
      dropped.push(...r.dropped);
    }
    expect(m.photos).toHaveLength(PHOTOS_KEPT);
    expect(dropped).toEqual([photoId(0), photoId(1)]);
    expect(m.photos[0]!.id).toBe(photoId(2));
    expect(hungPhotos(m).map((p) => p.id)).toEqual(Array.from({ length: PHOTOS_HUNG }, (_, i) => photoId(PHOTOS_KEPT + 1 - i)));
    // not a photo: nothing changes
    expect(addPhoto(m, { id: 'x', at: NOW, thumb: THUMB })).toEqual({ memory: m, dropped: [] });
    expect(addPhoto(m, { id: photoId(99), at: NOW, thumb: 'x' }).memory).toBe(m);
  });

  it('how long somebody was away, in local dates', () => {
    const m = { ...emptyParkMemory(), people: { a: somebody({ last: NOW - 8 * DAY_MS }), b: somebody({ last: NOW - 1000 }) } };
    expect(daysAway(m, 'a', NOW)).toBe(8);
    expect(daysAway(m, 'b', NOW)).toBe(0);
    expect(daysAway(m, 'nobody', NOW)).toBeNull();
  });
});
