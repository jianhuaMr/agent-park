/**
 * (v0.1.2) What the island remembers (docs/tasks/V012.md G): counts, dates, places and small
 * pictures. No names, no paths, no words of any conversation. It lives in the app's own data folder
 * (`park-memory.json`), is written by the main process only, and can be emptied in the settings.
 *
 * The engine reads a `ParkMemory` and tells what is new as `MemoryNote`s; the main process adds
 * them up. Whatever cannot be read counts as empty.
 */

export const PARK_MEMORY_VERSION = 1;
/** the ground is counted in squares of this size (m) */
export const MEMORY_CELL = 0.5;
/** photos kept on disk, and how many of them hang on the line */
export const PHOTOS_KEPT = 24;
export const PHOTOS_HUNG = 6;
/** the small picture of a photo: so many coloured squares */
export const THUMB_W = 48;
export const THUMB_H = 32;
/** each person keeps the counts of this many others */
export const FRIENDS_KEPT = 12;
/** days kept in `days` */
export const DAYS_KEPT = 400;
/** people, projects and squares of the lawn kept (the oldest, the faintest go first) */
export const PEOPLE_KEPT = 500;
export const PROJECTS_KEPT = 200;
export const CELLS_KEPT = 4000;
/** a square holds no more than this: person-seconds sat (300 person-minutes, the deepest mark), times walked */
export const SAT_MAX = 18_000;
export const WALKED_MAX = 3_000;
/** what a day takes from the marks on the lawn, and below what a square is forgotten */
export const FADE_PER_DAY = 0.02;
export const SAT_MIN = 5;
export const WALKED_MIN = 0.5;
/** one call of `applyNotes` takes this many notes; one note adds no more than this to a square */
export const NOTES_MAX = 400;
export const NOTE_SECONDS_MAX = 3_600;
export const NOTE_TIMES_MAX = 100;
/** a note may be this much older than the moment it is added up */
export const NOTE_AGE_MAX = 24 * 3_600_000;

export interface PersonMemory {
  /** local date of the first time, 'YYYY-MM-DD' */
  first: string;
  /** epoch ms they were last seen in the park */
  last: number;
  /** how many times they came in */
  visits: number;
  /** the place at a table that is theirs (a `Spot.id` of world/map.ts), and on how many days they sat there */
  seat?: string;
  seatDays?: number;
  /** the last local date that counted for `seatDays` */
  seatDay?: string;
  /** with whom they were in the park at the same time, by staff id: how many visits */
  with: Record<string, number>;
}

export interface PhotoMemory {
  id: string;
  /** epoch ms */
  at: number;
  /** base64 of THUMB_W × THUMB_H × 3 bytes, RGB, rows from the top */
  thumb: string;
}

export interface ParkMemory {
  v: typeof PARK_MEMORY_VERSION;
  /** local dates the park was open on, oldest first */
  days: string[];
  /** by staff id */
  people: Record<string, PersonMemory>;
  /** by the hashed project key (`projectMemoryKey`): where its people sat last (a zone id of world/map.ts) */
  projects: Record<string, { zone: string; last: number }>;
  /** person-seconds sat on the lawn, by square (`cellKey`) */
  sat: Record<string, number>;
  /** times somebody walked through a square of the lawn */
  walked: Record<string, number>;
  /** newest last */
  photos: PhotoMemory[];
  /** the local date up to which the marks on the lawn have faded (`decay`) */
  faded?: string;
}

export type MemoryNote =
  /** somebody came into the park; `with`: who was there */
  | { kind: 'came'; staffId: string; at: number; with: string[] }
  /** somebody is still there (told now and then, so that `last` is true after a crash) */
  | { kind: 'seen'; staffId: string; at: number }
  /** somebody sat down at their table place */
  | { kind: 'seat'; staffId: string; seat: string; at: number }
  | { kind: 'zone'; project: string; zone: string; at: number }
  | { kind: 'sat'; cell: string; seconds: number }
  | { kind: 'walked'; cell: string; times: number };

export function emptyParkMemory(): ParkMemory {
  return { v: PARK_MEMORY_VERSION, days: [], people: {}, projects: {}, sat: {}, walked: {}, photos: [] };
}

export function cellKey(x: number, z: number): string {
  return `${Math.floor(x / MEMORY_CELL)},${Math.floor(z / MEMORY_CELL)}`;
}

/** a project's key as the memory holds it: a short hash, so that no path is written down */
export function projectMemoryKey(key: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** local date 'YYYY-MM-DD' of an epoch ms */
export function localDay(at: number): string {
  const d = new Date(at);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ------------------------------------------------------------------ what is let in */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** staff ids, places and zones: short plain words, never a sentence or a path */
const ID = /^[A-Za-z0-9_.:-]{1,80}$/;
const PROJECT = /^[0-9a-z]{1,8}$/;
const CELL = /^-?\d{1,4},-?\d{1,4}$/;
const PHOTO_ID = /^[0-9a-z]{6,12}-[0-9a-f]{8}$/;
const THUMB = new RegExp(`^[A-Za-z0-9+/]{${(THUMB_W * THUMB_H * 3 * 4) / 3}}$`);
const VISITS_MAX = 1_000_000;
/** a later time than any this program will see (year 2255): keeps a broken number out */
const AT_MAX = 9e12;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isId(v: unknown): v is string {
  return typeof v === 'string' && ID.test(v) && v !== '__proto__' && v !== 'constructor' && v !== 'prototype';
}

export function isDay(v: unknown): v is string {
  const m = typeof v === 'string' ? DAY.exec(v) : null;
  return !!m && +m[2]! >= 1 && +m[2]! <= 12 && +m[3]! >= 1 && +m[3]! <= 31;
}

/** the id the main process gives a kept photo: time and chance, nothing else; also its file's name */
export function isPhotoId(v: unknown): v is string {
  return typeof v === 'string' && PHOTO_ID.test(v);
}

export function isThumb(v: unknown): v is string {
  return typeof v === 'string' && THUMB.test(v);
}

function isAt(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= AT_MAX;
}

function count(v: unknown, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(max, Math.floor(v)) : 0;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/** the `n` entries with the most of `by`; among equals the earlier ones */
function most<T>(entries: [string, T][], n: number, by: (v: T, key: string) => number): [string, T][] {
  if (entries.length <= n) return entries;
  const keep = new Set(
    entries
      .map((e, i) => ({ key: e[0], v: by(e[1], e[0]), i }))
      .sort((a, b) => b.v - a.v || a.i - b.i)
      .slice(0, n)
      .map((e) => e.key)
  );
  return entries.filter((e) => keep.has(e[0]));
}

function friends(v: unknown): Record<string, number> {
  const all: [string, number][] = [];
  if (isObj(v)) {
    for (const [id, n] of Object.entries(v)) {
      const c = count(n, VISITS_MAX);
      if (isId(id) && c > 0) all.push([id, c]);
    }
  }
  return Object.fromEntries(most(all, FRIENDS_KEPT, (n) => n));
}

function person(v: unknown): PersonMemory | null {
  if (!isObj(v) || !isDay(v.first) || !isAt(v.last)) return null;
  const visits = count(v.visits, VISITS_MAX);
  if (!visits) return null;
  const out: PersonMemory = { first: v.first, last: v.last, visits, with: friends(v.with) };
  const seatDays = count(v.seatDays, VISITS_MAX);
  if (isId(v.seat) && seatDays > 0 && isDay(v.seatDay)) {
    out.seat = v.seat;
    out.seatDays = seatDays;
    out.seatDay = v.seatDay;
  }
  return out;
}

function cells(v: unknown, max: number): Record<string, number> {
  const all: [string, number][] = [];
  if (isObj(v)) {
    for (const [key, n] of Object.entries(v)) {
      if (CELL.test(key) && typeof n === 'number' && Number.isFinite(n) && n >= 0.01) all.push([key, round2(Math.min(max, n))]);
    }
  }
  return Object.fromEntries(most(all, CELLS_KEPT, (n) => n));
}

/**
 * A memory out of whatever was read: what cannot be understood, or is of another version, is empty; every
 * entry is checked by itself and the lists are cut to their lengths. Never throws.
 */
export function sanitizeParkMemory(input: unknown): ParkMemory {
  const out = emptyParkMemory();
  try {
    if (!isObj(input) || input.v !== PARK_MEMORY_VERSION) return out;
    if (Array.isArray(input.days)) out.days = [...new Set(input.days.filter(isDay))].sort().slice(-DAYS_KEPT);
    if (isObj(input.people)) {
      const all: [string, PersonMemory][] = [];
      for (const [id, v] of Object.entries(input.people)) {
        const p = isId(id) ? person(v) : null;
        if (p) all.push([id, p]);
      }
      out.people = Object.fromEntries(most(all, PEOPLE_KEPT, (p) => p.last));
    }
    if (isObj(input.projects)) {
      const all: [string, { zone: string; last: number }][] = [];
      for (const [key, v] of Object.entries(input.projects)) {
        if (PROJECT.test(key) && isObj(v) && isId(v.zone) && isAt(v.last)) all.push([key, { zone: v.zone, last: v.last }]);
      }
      out.projects = Object.fromEntries(most(all, PROJECTS_KEPT, (p) => p.last));
    }
    out.sat = cells(input.sat, SAT_MAX);
    out.walked = cells(input.walked, WALKED_MAX);
    if (Array.isArray(input.photos)) {
      const seen = new Set<string>();
      for (const v of input.photos) {
        if (!isObj(v) || !isPhotoId(v.id) || !isAt(v.at) || !isThumb(v.thumb) || seen.has(v.id)) continue;
        seen.add(v.id);
        out.photos.push({ id: v.id, at: v.at, thumb: v.thumb });
      }
      out.photos = out.photos.slice(-PHOTOS_KEPT);
    }
    if (isDay(input.faded)) out.faded = input.faded;
    return out;
  } catch {
    return emptyParkMemory();
  }
}

/* ------------------------------------------------------------------ adding up */

/** whole local dates from one to the other (negative: `to` is the earlier one) */
export function daysBetween(from: string, to: string): number {
  const ms = (day: string): number => {
    const m = DAY.exec(day);
    return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) : NaN;
  };
  const d = Math.round((ms(to) - ms(from)) / 86_400_000);
  return Number.isFinite(d) ? d : 0;
}

/** a note's own time, when it is a moment of the last day; else now */
function noteAt(v: unknown, now: number): number {
  return isAt(v) && v <= now && v >= now - NOTE_AGE_MAX ? v : now;
}

function addDay(days: string[], day: string): string[] {
  if (days.includes(day)) return days;
  return [...days, day].sort().slice(-DAYS_KEPT);
}

/** one more for `id` among the friends of `p`; over the length the fewest go, but never the one just counted */
function met(p: PersonMemory, id: string): PersonMemory {
  const next = { ...p.with, [id]: Math.min(VISITS_MAX, (p.with[id] ?? 0) + 1) };
  return { ...p, with: Object.fromEntries(most(Object.entries(next), FRIENDS_KEPT, (n, key) => (key === id ? Infinity : n))) };
}

function addCell(cellsNow: Record<string, number>, key: string, add: number, max: number): Record<string, number> {
  const next = { ...cellsNow, [key]: round2(Math.min(max, (cellsNow[key] ?? 0) + add)) };
  const all = Object.entries(next);
  if (all.length <= CELLS_KEPT) return next;
  // full: the faintest goes, but not the square just stepped on
  return Object.fromEntries(most(all, CELLS_KEPT, (n, k) => (k === key ? Infinity : n)));
}

function amount(v: unknown, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, v) : 0;
}

/**
 * The memory with what is new added up; the one passed in is left as it was. `notes` come from a page: at
 * most NOTES_MAX of them are read, and one that is not what it should be is dropped. Somebody who is seen
 * or sits down without having come in (the memory was emptied meanwhile) counts as having come in then.
 */
export function applyNotes(memory: ParkMemory, notes: unknown, now: number): ParkMemory {
  if (!Array.isArray(notes) || notes.length === 0) return memory;
  let m = decay(memory, now);
  let people = m.people;
  const here = (id: string, at: number): PersonMemory => people[id] ?? { first: localDay(at), last: at, visits: 1, with: {} };
  const put = (id: string, p: PersonMemory): void => {
    people = { ...people, [id]: p };
  };
  for (const n of notes.slice(0, NOTES_MAX) as unknown[]) {
    if (!isObj(n)) continue;
    switch (n.kind) {
      case 'came': {
        if (!isId(n.staffId)) break;
        const id = n.staffId;
        const at = noteAt(n.at, now);
        const known = people[id];
        let p: PersonMemory = known
          ? { ...known, visits: Math.min(VISITS_MAX, known.visits + 1), last: Math.max(known.last, at) }
          : here(id, at);
        const others = Array.isArray(n.with) ? [...new Set(n.with.slice(0, 64).filter(isId))].filter((o) => o !== id) : [];
        for (const o of others) {
          p = met(p, o);
          const other = people[o];
          if (other) put(o, met(other, id));
        }
        put(id, p);
        m = { ...m, days: addDay(m.days, localDay(at)) };
        break;
      }
      case 'seen': {
        if (!isId(n.staffId)) break;
        const at = noteAt(n.at, now);
        const p = here(n.staffId, at);
        put(n.staffId, { ...p, last: Math.max(p.last, at) });
        m = { ...m, days: addDay(m.days, localDay(at)) };
        break;
      }
      case 'seat': {
        if (!isId(n.staffId) || !isId(n.seat)) break;
        const at = noteAt(n.at, now);
        const day = localDay(at);
        const p = here(n.staffId, at);
        if (p.seat !== n.seat) put(n.staffId, { ...p, seat: n.seat, seatDays: 1, seatDay: day });
        else if (p.seatDay !== day) put(n.staffId, { ...p, seatDays: Math.min(VISITS_MAX, (p.seatDays ?? 0) + 1), seatDay: day });
        break;
      }
      case 'zone': {
        if (typeof n.project !== 'string' || !PROJECT.test(n.project) || !isId(n.zone)) break;
        const all = Object.entries({ ...m.projects, [n.project]: { zone: n.zone, last: noteAt(n.at, now) } });
        m = { ...m, projects: Object.fromEntries(most(all, PROJECTS_KEPT, (p) => p.last)) };
        break;
      }
      case 'sat': {
        const add = amount(n.seconds, NOTE_SECONDS_MAX);
        if (typeof n.cell === 'string' && CELL.test(n.cell) && add > 0) m = { ...m, sat: addCell(m.sat, n.cell, add, SAT_MAX) };
        break;
      }
      case 'walked': {
        const add = amount(n.times, NOTE_TIMES_MAX);
        if (typeof n.cell === 'string' && CELL.test(n.cell) && add > 0) m = { ...m, walked: addCell(m.walked, n.cell, add, WALKED_MAX) };
        break;
      }
      default:
        break;
    }
  }
  if (people !== m.people) {
    const all = Object.entries(people);
    m = { ...m, people: all.length > PEOPLE_KEPT ? Object.fromEntries(most(all, PEOPLE_KEPT, (p) => p.last)) : people };
  }
  // nothing was understood and no date went by: the very object that came in, so nobody writes or tells for nothing
  return m;
}

function fade(cellsNow: Record<string, number>, factor: number, min: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(cellsNow)) {
    const next = v * factor;
    if (next >= min) out[key] = round2(next);
  }
  return out;
}

/**
 * The marks on the lawn fade by FADE_PER_DAY for every local date that went by since they last did, all at
 * once; a square too faint to be seen is forgotten. The same object when no date went by (or the clock went back).
 */
export function decay(memory: ParkMemory, now: number): ParkMemory {
  const today = localDay(now);
  if (memory.faded === today) return memory;
  if (!memory.faded) return { ...memory, faded: today };
  const days = daysBetween(memory.faded, today);
  if (days <= 0) return memory;
  const factor = Math.pow(1 - FADE_PER_DAY, days);
  return { ...memory, sat: fade(memory.sat, factor, SAT_MIN), walked: fade(memory.walked, factor, WALKED_MIN), faded: today };
}

/** the memory with one more photo; `dropped`: the ids of those that went for it (their files go too) */
export function addPhoto(memory: ParkMemory, photo: PhotoMemory): { memory: ParkMemory; dropped: string[] } {
  if (!isPhotoId(photo.id) || !isAt(photo.at) || !isThumb(photo.thumb)) return { memory, dropped: [] };
  const all = [...memory.photos.filter((p) => p.id !== photo.id), { id: photo.id, at: photo.at, thumb: photo.thumb }];
  const cut = Math.max(0, all.length - PHOTOS_KEPT);
  return { memory: { ...memory, photos: all.slice(cut) }, dropped: all.slice(0, cut).map((p) => p.id) };
}

/* ------------------------------------------------------------------ asking */

/** on how many days the park was open */
export function activeDays(memory: ParkMemory): number {
  return memory.days.length;
}

/** whole local dates since somebody was last seen; null: never */
export function daysAway(memory: ParkMemory, staffId: string, now: number): number | null {
  const p = memory.people[staffId];
  return p ? Math.max(0, daysBetween(localDay(p.last), localDay(now))) : null;
}

/** with whom somebody was in the park most often, the most first */
export function friendsOf(memory: ParkMemory, staffId: string, n: number = FRIENDS_KEPT): string[] {
  const p = memory.people[staffId];
  if (!p) return [];
  return Object.entries(p.with)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, Math.max(0, n))
    .map((e) => e[0]);
}

/** on how many days somebody sat at the place that is theirs; 0: they have none */
export function seatDaysOf(memory: ParkMemory, staffId: string): number {
  const p = memory.people[staffId];
  return p?.seat ? (p.seatDays ?? 0) : 0;
}

/** the photos on the line: the newest PHOTOS_HUNG, the newest first */
export function hungPhotos(memory: ParkMemory): PhotoMemory[] {
  return memory.photos.slice(-PHOTOS_HUNG).reverse();
}
