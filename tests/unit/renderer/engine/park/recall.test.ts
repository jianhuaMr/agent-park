/** What the island remembers, in the park: photos, seats and what lies there, the young tree, and what is told. */
import { describe, expect, it } from 'vitest';
import { applyNotes, emptyParkMemory, localDay, projectMemoryKey, seatDaysOf, type MemoryNote, type ParkMemory, type PersonMemory } from '../../../../../src/shared/parkMemory';
import { usedMemory } from '../../../../../src/renderer/src/mock/fakeMemory';
import { PHOTO_LINE } from '../../../../../src/renderer/src/engine/park/art/scenery';
import { bytesOf, KEEP_MS, keepsakeAt, keepsakeOf, Recall, SAPLING_DAYS, SEAT_AFTER_MS, SEAT_DAYS, SEAT_MOVED_MS, SEEN_EVERY_MS, type Keepsake, type Known } from '../../../../../src/renderer/src/engine/park/sim/recall';
import { PARK_MAP, ROUND, SAPLING, TABLE, WIDGET_MAP, type Spot } from '../../../../../src/renderer/src/engine/park/world/map';
import { ParkSim } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Prop } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { agent, dist, idle, NOW, World } from './people';

const DAY = 86_400_000;
const KEEPS: readonly Keepsake[] = ['keepBooks', 'keepCushion', 'keepFlask', 'keepPlant', 'keepHat', 'keepToy'];
const tables: Spot[] = PARK_MAP.zones.flatMap((z) => z.seats).filter((s) => s.seat === 'table');
const person = (p: Partial<PersonMemory>): PersonMemory => ({ first: '1970-01-01', last: NOW - DAY, visits: 5, with: {}, ...p });
const memory = (people: Record<string, Partial<PersonMemory>>, more: Partial<ParkMemory> = {}): ParkMemory => ({ ...emptyParkMemory(), days: ['1970-01-01'], people: Object.fromEntries(Object.entries(people).map(([id, p]) => [id, person(p)])), ...more });
const days = (n: number): string[] => Array.from({ length: n }, (_, i) => localDay(NOW - i * DAY)).reverse();
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const at = (id: string, more = {}): ReturnType<typeof agent> => agent(id, { staffId: `s-${id}`, ...more });
const kept = (w: World): string[] => w.props().filter((p) => p.kind.startsWith('keep')).map((p) => p.kind);
const notes = (w: World): MemoryNote[] => {
  const out: MemoryNote[] = [];
  w.sim.notes(out);
  return out;
};

describe('without a memory', () => {
  it.each([['none', undefined], ['one that could not be read', null], ['an empty one', emptyParkMemory()]])('%s: the park is as it was, step by step', (_, m) => {
    const run = (given: boolean): string => {
      const w = new World([at('a'), at('b', { project: { key: 'q', cwd: '/q', name: 'q' } })], true, names(5), 3);
      if (given && m !== undefined) w.sim.remember(m);
      let s = '';
      w.run(120, () => void (s += [...w.sim.actors.values()].map((a) => `${a.x.toFixed(3)} ${a.z.toFixed(3)}`).join()));
      expect(w.props().filter((p) => p.kind === 'sapling' || p.kind.startsWith('keep'))).toEqual([]);
      expect(w.touches().filter((t) => t.kind === 'photo')).toEqual([]);
      expect(w.sim.photos).toEqual([]);
      return s;
    };
    expect(run(true)).toBe(run(false));
  });
  it('nothing is told', () => {
    const w = new World([at('a')], true, names(3));
    w.run(400, undefined, 0.2);
    expect(notes(w)).toEqual([]);
  });
  it('taken away again, everything of it is gone', () => {
    const w = new World([], true, names(2));
    w.sim.remember(usedMemory(60, NOW, [{ staffId: 'p0', project: 'p' }]));
    expect(kept(w)).toHaveLength(1);
    expect(w.sim.remember(null)).toBe(true);
    expect(w.props().filter((p) => p.kind === 'sapling' || p.kind.startsWith('keep'))).toEqual([]);
    expect(w.sim.photos).toEqual([]);
  });
  it('a small park has no room for it', () => {
    const w = new World([], true, names(2), 1, WIDGET_MAP);
    w.sim.remember(usedMemory(60, NOW, [{ staffId: 'p0', project: 'p' }]));
    expect(w.props().filter((p) => p.kind === 'sapling' || p.kind.startsWith('keep'))).toEqual([]);
    expect(w.sim.photos).toEqual([]);
  });
});

describe('the photos on the line', () => {
  const m = usedMemory(60, NOW + 100 * DAY, []);
  it('six at most hang there, the newest nearest to the tree, and a touch asks for the right one, once', () => {
    const w = new World([], true, names(2));
    w.sim.remember(m);
    expect(m.photos.length).toBeGreaterThan(6);
    expect(w.sim.photos.map((p) => p.id)).toEqual(m.photos.slice(-6).reverse().map((p) => p.id));
    const t = w.touches().filter((q) => q.kind === 'photo');
    expect(t).toHaveLength(6);
    t.forEach((q, i) => expect(Math.hypot(q.x - PHOTO_LINE[i]!.x, q.z - PHOTO_LINE[i]!.z)).toBeLessThan(0.01));
    expect(w.sim.takePhotoId()).toBeNull();
    expect(w.sim.touch('photo', 2, 0, 0)).toBe(true);
    expect(w.sim.takePhotoId()).toBe(m.photos[m.photos.length - 3]!.id);
    expect(w.sim.takePhotoId()).toBeNull();
    expect(w.sim.touch('photo', 6, 0, 0)).toBe(false);
  });
  it('a picture that is none makes a dark card, not an error', () => {
    expect(bytesOf('***')).toEqual(new Uint8Array(0));
    expect(bytesOf(btoa('abc'))).toEqual(new Uint8Array([97, 98, 99]));
  });
  it('free people look at them now and then; with none on the line nobody does', () => {
    const looks = (given: ParkMemory | null): number => {
      const w = new World([], true, names(6), 2);
      w.sim.settle();
      w.sim.remember(given);
      const pastimes = (w.sim as unknown as { plays: { pastimes: { only: string | null } } }).plays.pastimes;
      pastimes.only = 'photos';
      let n = 0;
      w.run(200, () => void (n = Math.max(n, [...w.sim.actors.values()].filter((a) => a.spot?.id.startsWith('photos')).length)));
      return n;
    };
    expect(looks(m)).toBeGreaterThan(0);
    expect(looks(null)).toBe(0);
  });
});

describe('the young tree', () => {
  it.each([[0, -1], [1, 0], [2, 0], [3, 1], [6, 1], [7, 2], [14, 3], [29, 3], [30, 4], [59, 4], [60, 5], [300, 5]])('after %i days it is of size %i', (n, size) => {
    const w = new World([], true, []);
    w.sim.remember({ ...emptyParkMemory(), days: days(n) });
    expect(w.props('sapling').map((p) => p.tint)).toEqual(size < 0 ? [] : [size]);
  });
  it('grows in front of everybody when the day comes, and not again', () => {
    const w = new World([], true, []);
    w.sim.remember({ ...emptyParkMemory(), days: days(SAPLING_DAYS[2] - 1) });
    w.run(5);
    expect(w.sim.moving).toBe(false);
    expect(w.sim.remember({ ...emptyParkMemory(), days: days(SAPLING_DAYS[2]) })).toBe(true);
    expect(w.sim.moving).toBe(true);
    w.run(2);
    expect(w.sim.moving).toBe(false);
    expect(w.props('sapling')[0]!.scale).toBeCloseTo(1, 2);
    expect(w.sim.remember({ ...emptyParkMemory(), days: days(SAPLING_DAYS[2] + 1) })).toBe(false);
    expect(w.sim.moving).toBe(false);
  });
  it('nobody walks through it, and its place is beside the way in', () => {
    const w = new World([], true, []);
    expect(w.sim.paths.isOpen(SAPLING.x, SAPLING.z)).toBe(false);
    for (const s of [...PARK_MAP.leisure, ...PARK_MAP.ask, ...PARK_MAP.teams.flat()]) expect(dist(s, SAPLING), s.id).toBeGreaterThan(0.6);
  });
});

describe('their own seat', () => {
  const used = { 's-a': { seat: 'round12', seatDays: 9 }, 's-b': { seat: 'near2', seatDays: 2 } };
  const m = memory(used, { projects: Object.fromEntries([['a', 'round1'], ['b', 'long'], ['p', 'round1']].map(([key, zone]) => [projectMemoryKey(key!), { zone: zone!, last: NOW }])) });
  it('they sit there again, whoever comes first', () => {
    for (const order of [['a', 'b'], ['b', 'a']]) {
      const w = new World([]);
      w.sim.remember(m);
      w.set(order.map((id) => at(id, { project: { key: id, cwd: `/${id}`, name: id } })));
      expect([w.a('a').home?.id, w.a('b').home?.id]).toEqual(['round12', 'near2']);
      // … and two of one project sit at one table: one of these
      const one = new World([]);
      one.sim.remember(m);
      one.set(order.map((id) => at(id)));
      expect(['round12', 'near2'].filter((s) => [one.a('a').home?.id, one.a('b').home?.id].includes(s))).toHaveLength(1);
    }
  });
  it('comes back when the island remembers a moment after it opened, but nobody gets up for it later', () => {
    const late = (sec: number): string | undefined => {
      const w = new World([at('a')]);
      w.run(sec);
      w.sim.remember(m);
      w.run(0.1);
      return w.a('a').home?.id;
    };
    const without = new World([at('a')]).a('a').home?.id;
    expect(without).not.toBe('round12');
    expect(late(0.5)).toBe('round12');
    expect(late(5)).toBe(without);
  });
  it('a project goes back to its table, whatever table its people were used to', () => {
    const w = new World([]);
    w.sim.remember(memory({ 's-a': { seat: 'far1', seatDays: 9 } }, { projects: { [projectMemoryKey('p')]: { zone: 'round1', last: NOW } } }));
    w.set([at('a')]);
    expect(w.a('a').home?.id.startsWith('round1')).toBe(true);
  });
  it('a new project sits where there is room for all of it, wherever one of them was used to sit', () => {
    const w = new World([]);
    w.sim.remember(memory(used));
    w.set(names(7).map((id, i) => at(id, { staffId: i ? id : 's-a' })));
    const homes = names(7).map((id) => w.a(id).home!.id);
    expect(homes.every((id) => tables.some((s) => s.id === id)), homes.join()).toBe(true);
    expect(new Set(homes.map((id) => PARK_MAP.zones.findIndex((z) => z.seats.some((s) => s.id === id)))).size).toBe(1);
  });
  it('a project that has grown does not go back to a table that is too small for it', () => {
    const w = new World([]);
    w.sim.remember(m);
    w.set(names(7).map((id) => at(id)));
    expect(names(7).filter((id) => w.a(id).home!.id.startsWith('round1'))).toEqual([]);
    // (as many as have room there do)
    const v = new World([]);
    v.sim.remember(m);
    v.set(names(4).map((id) => at(id)));
    expect(names(4).every((id) => v.a(id).home!.id.startsWith('round1'))).toBe(true);
  });
  it('somebody else sits there only when no other seat is free', () => {
    const id = new World([at('x')]).a('x').home!.id;
    const w = new World([]);
    w.sim.remember(memory({ away: { seat: id, seatDays: SEAT_DAYS } }));
    const zone = PARK_MAP.zones.find((z) => z.seats.some((s) => s.id === id))!;
    const n = zone.seats.length;
    for (let i = 1; i <= n; i++) {
      w.set(Array.from({ length: i }, (_, k) => at(`x${k}`)));
      const there = [...w.sim.actors.values()].filter((a) => a.home?.id === id).length;
      expect(there, `${i} people`).toBe(i < n ? 0 : 1);
    }
  });
});

describe('something of their own beside the seat', () => {
  it('from the fifth day on, also while they are away, until they were not seen for long', () => {
    const has = (p: Partial<PersonMemory>): number => {
      const w = new World([]);
      w.sim.remember(memory({ a: { seat: 'far1', ...p } }));
      return kept(w).length;
    };
    expect(has({ seatDays: SEAT_DAYS - 1 })).toBe(0);
    expect(has({ seatDays: SEAT_DAYS })).toBe(1);
    expect(has({ seatDays: 30, last: NOW - KEEP_MS + DAY })).toBe(1);
    expect(has({ seatDays: 30, last: NOW - KEEP_MS - DAY })).toBe(0);
    expect(has({ seatDays: 30, seat: 'nowhere' })).toBe(0);
    expect(has({})).toBe(0);
  });
  it('the memory may be there before anybody is: what is long past is not shown then either', () => {
    const s = new ParkSim(PARK_MAP, 1);
    const kept = (): number => {
      const out: Prop[] = [];
      s.props(out);
      return out.filter((p) => p.kind.startsWith('keep')).length;
    };
    const m = memory({ a: { seat: 'far1', seatDays: 30, last: NOW - KEEP_MS - DAY }, b: { seat: 'far2', seatDays: 30 } });
    s.remember(m, NOW);
    expect(kept()).toBe(1);
  });
  it('one seat, one thing: of whoever sat there on more days', () => {
    const w = new World([]);
    w.sim.remember(memory({ a: { seat: 'far1', seatDays: 6 }, b: { seat: 'far1', seatDays: 8 } }));
    expect(kept(w)).toEqual([keepsakeOf('b')]);
  });
  it('two of a kind at one table are of two colours, whoever sits there, and each keeps theirs', () => {
    const ids = Array.from({ length: 80 }, (_, i) => `staff-${i}`);
    const colour = new Map<string, number>();
    for (const kind of KEEPS) {
      const three = ids.filter((id) => keepsakeOf(id) === kind).slice(0, 3);
      const look = (order: string[]): Map<string, number | undefined> => {
        const r = new Recall(tables, true);
        r.set(memory(Object.fromEntries(order.map((id) => [id, { seat: `round1${three.indexOf(id)}`, seatDays: 9, first: `2026-01-0${three.indexOf(id) + 1}` }]))), NOW, 0);
        return new Map([...(r as unknown as { things: Map<string, Prop> }).things].filter(([k]) => k.startsWith('keep ')).map(([k, p]) => [k, p.tint]));
      };
      const a = look(three);
      expect(new Set(a.values()).size, kind).toBe(3);
      expect(look([...three].reverse())).toEqual(new Map([...a].reverse()));
      // the first one keeps it when another one comes
      expect(look(three.slice(0, 1)).get(`keep ${three[0]}`)).toBe(a.get(`keep ${three[0]}`));
      colour.set(kind, a.size);
    }
    expect(colour.size).toBe(KEEPS.length);
  });
  it('always the same for the same person, and every kind belongs to somebody', () => {
    const got = new Set(Array.from({ length: 300 }, (_, i) => keepsakeOf(`staff-${i}`)));
    expect([...got].sort()).toEqual([...KEEPS].sort());
    for (let i = 0; i < 50; i++) expect(keepsakeOf(`staff-${i}`)).toBe(keepsakeOf(`staff-${i}`));
  });
  it('lies on the table, clear of the laptops, the cup, the sign and each other; a cushion on the seat', () => {
    const lying = tables.map((s) => ({ s, p: keepsakeAt(s, 'keepBooks') }));
    for (const { s, p } of lying) {
      expect(dist(s, p), s.id).toBeLessThan(0.95);
      if (s.id.startsWith('round')) {
        const c = ROUND[Number(s.id[5])]!;
        expect(dist(c, p), s.id).toBeLessThan(0.55);
      } else {
        expect(Math.abs(p.z - TABLE.z), s.id).toBeLessThan(TABLE.w / 2);
        expect(Math.abs(p.x - TABLE.x), s.id).toBeLessThan(TABLE.len / 2);
      }
      for (const o of lying) if (o.s !== s) expect(dist(o.p, p), `${s.id} ${o.s.id}`).toBeGreaterThan(0.2);
      for (const z of PARK_MAP.zones) expect(dist(z.sign, p), `${s.id} ${z.id}`).toBeGreaterThan(0.15);
      expect(dist(keepsakeAt(s, 'keepCushion'), s)).toBe(0);
    }
  });
});

describe('what is told', () => {
  const known = (staffId: string, more: Partial<Known> = {}): Known => ({ staffId, seat: null, project: null, zone: null, ...more });
  const told = (r: Recall): MemoryNote[] => {
    const out: MemoryNote[] = [];
    r.notes(out);
    return out;
  };
  const one = (m: ParkMemory = memory({})): Recall => {
    const r = new Recall(tables, true);
    r.set(m, NOW, 0);
    return r;
  };
  it('who came in, with those who are here, each two of them once; then that they are still here', () => {
    const r = one();
    r.tell([known('a'), known('b')], NOW);
    expect(told(r)).toEqual([{ kind: 'came', staffId: 'a', at: NOW, with: [] }, { kind: 'came', staffId: 'b', at: NOW, with: ['a'] }]);
    r.tell([known('a'), known('b')], NOW + 1000);
    expect(told(r)).toEqual([]);
    r.tell([known('a'), known('b')], NOW + SEEN_EVERY_MS);
    expect(told(r).map((n) => n.kind)).toEqual(['seen', 'seen']);
    r.tell([known('b')], NOW + SEEN_EVERY_MS + 1000);
    r.tell([known('a'), known('b')], NOW + SEEN_EVERY_MS + 2000);
    expect(told(r)).toEqual([{ kind: 'came', staffId: 'a', at: NOW + SEEN_EVERY_MS + 2000, with: ['b'] }]);
  });
  it('a seat once a day, after a minute at it; time nobody looked at does not count', () => {
    const r = one();
    let now = NOW;
    const sit = (ms: number, step = 1000): void => {
      for (const end = now + ms; now < end; ) r.tell([known('a', { seat: 'far1' })], (now += step));
    };
    sit(SEAT_AFTER_MS - 5000);
    // away for two hours: one step
    r.tell([known('a', { seat: 'far1' })], (now += 7_200_000));
    expect(told(r).filter((n) => n.kind === 'seat')).toEqual([]);
    sit(5000);
    expect(told(r).filter((n) => n.kind === 'seat')).toEqual([{ kind: 'seat', staffId: 'a', seat: 'far1', at: expect.any(Number) as number }]);
    sit(300_000);
    expect(told(r).filter((n) => n.kind === 'seat')).toEqual([]);
    now += DAY;
    sit(2000);
    expect(told(r).filter((n) => n.kind === 'seat')).toHaveLength(1);
  });
  it('emptied while they sit there: they came anew, their seat and table are noted anew the same day, and nothing of before is', () => {
    const r = one(memory({}, { days: ['2026-06-09'] }));
    let now = NOW;
    const sit = (n: number, ids = ['a']): void => {
      for (let i = 0; i < n; i++) r.tell(ids.map((id) => known(id, { seat: 'far1', project: '/x', zone: 'long' })), (now += 1000));
    };
    sit(SEAT_AFTER_MS / 1000 + 5);
    const kinds = told(r).map((n) => n.kind);
    expect(new Set(kinds)).toEqual(new Set(['came', 'seat', 'zone']));
    // (somebody comes, and it is not told before the page empties it all)
    sit(1, ['a', 'b']);
    r.set(emptyParkMemory(), now, 0);
    r.tell([known('a', { seat: 'far1', project: '/x', zone: 'long' })], (now += 1000));
    const then = told(r);
    expect(then.filter((n) => n.kind === 'came')).toEqual([{ kind: 'came', staffId: 'a', at: now, with: [] }]);
    sit(SEAT_AFTER_MS / 1000 + 5);
    expect([...then, ...told(r)].map((n) => n.kind).filter((k) => k !== 'seen').sort()).toEqual(['came', 'seat', 'zone']);
    // the same empty one again is no news
    r.set(emptyParkMemory(), now, 0);
    sit(5);
    expect(told(r)).toEqual([]);
  });
  it('an hour of help at another table does not take the place away where their things are', () => {
    const r = one(memory({ a: { seat: 'far1', seatDays: SEAT_DAYS } }));
    let now = NOW;
    const until = (): number => {
      for (let i = 0; i < 4000; i++) {
        r.tell([known('a', { seat: 'round01' })], (now += 1000));
        if (told(r).some((n) => n.kind === 'seat')) return now - NOW;
      }
      return Infinity;
    };
    expect(until()).toBeGreaterThanOrEqual(SEAT_MOVED_MS);
  });
  it('where a project works, by its hash and never by its path', () => {
    const r = one();
    r.tell([known('a', { project: '/home/x/secret', zone: 'long' }), known('b', { project: '/home/x/secret', zone: 'long' })], NOW);
    const zones = told(r).filter((n) => n.kind === 'zone');
    expect(zones).toEqual([{ kind: 'zone', project: projectMemoryKey('/home/x/secret'), zone: 'long', at: NOW }]);
    expect(JSON.stringify(zones)).not.toContain('secret');
  });
  it('the clock set back does not stop it, and a memory that was emptied starts anew', () => {
    const r = one();
    r.tell([known('a')], NOW);
    r.shift(3_600_000);
    told(r);
    r.tell([known('a')], NOW - 3_600_000 + SEEN_EVERY_MS);
    expect(told(r)).toEqual([{ kind: 'seen', staffId: 'a', at: NOW - 3_600_000 + SEEN_EVERY_MS }]);
    r.set(emptyParkMemory(), NOW, 0);
    r.tell([known('a')], NOW);
    expect(told(r)).toEqual([{ kind: 'came', staffId: 'a', at: NOW, with: [] }]);
  });
  it('from a real park, day after day: after five days at one place there is something of theirs', () => {
    let m: ParkMemory = emptyParkMemory();
    let home = '';
    for (let day = 0; day < SEAT_DAYS; day++) {
      const w = new World([]);
      w.now = NOW + day * DAY;
      w.sim.remember(m);
      expect(kept(w)).toEqual([]);
      w.set([at('a', { statusSince: w.now, lastActivityAt: w.now })]);
      w.run(90, undefined, 0.1);
      home ||= w.a('a').home!.id;
      expect(w.a('a').home!.id).toBe(home);
      const list = notes(w);
      expect(list.map((n) => n.kind)).toEqual(expect.arrayContaining(['came', 'zone', 'seat']));
      m = applyNotes(m, list, w.now);
    }
    expect(seatDaysOf(m, 's-a')).toBe(SEAT_DAYS);
    const w = new World([]);
    w.now = NOW + 6 * DAY;
    w.sim.remember(m);
    w.run(0.1);
    expect(kept(w)).toEqual([keepsakeOf('s-a')]);
  });
  it('whoever is new to the island looks around for longer under the arch', () => {
    const w = new World([]);
    w.sim.remember(memory({ 's-old': {} }));
    expect(w.sim.newcomer('x', 's-new')).toBe(true);
    expect(w.sim.newcomer('x', 's-old')).toBe(false);
    expect(w.sim.newcomer('x', null)).toBe(false);
  });
  it('nothing in it says anything that is not made up', () => {
    const w = new World([at('a', idle)], true, names(2));
    w.sim.remember(emptyParkMemory());
    w.run(200, undefined, 0.1);
    for (const n of notes(w)) expect(['came', 'seen', 'seat', 'zone']).toContain(n.kind);
  });
});
