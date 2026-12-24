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
