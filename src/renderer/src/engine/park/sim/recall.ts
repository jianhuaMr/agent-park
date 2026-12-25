/**
 * What the island remembers, as the park uses and tells it (pure; docs/tasks/V012.md, G). The memory itself
 * (shared/parkMemory.ts) is kept by the main process: here it is only read, and what is new is written
 * down as notes. Without a memory nothing of this happens, and nothing is noted.
 */
import {
  activeDays, daysAway, friendsOf, hungPhotos, localDay, NOTES_MAX, projectMemoryKey, type MemoryNote, type ParkMemory, type PhotoMemory
} from '../../../../../shared/parkMemory';
import { characterOf, TRAITS } from './character';
import { PROP_TINTS } from '../art/props';
import { PHOTO_CARD } from '../art/photoCard';
import { PHOTO_LINE } from '../art/scenery';
import { ROUND, SAPLING, TABLE, type Spot } from '../world/map';
import { pop, type PropList } from './props';
import type { PropKind } from './stage';

/** on so many days at one seat: something of theirs stays there */
export const SEAT_DAYS = 5;
/** … until they were not seen for so many days (ms): it is not a museum */
export const KEEP_MS = 45 * 86_400_000;
/** somebody who comes back after this many days is greeted by their friends */
export const LONG_AWAY_DAYS = 7;
/** they sit there for so long before it counts as their seat today (ms); another one than the seat their things are at, for so long */
export const SEAT_AFTER_MS = 60_000;
export const SEAT_MOVED_MS = 30 * 60_000;
/** who is still here is told this often, and where a project works (ms) */
export const SEEN_EVERY_MS = 5 * 60_000;
/** the young tree has grown when the island was open on so many days: its size is how many of these are reached, less one */
export const SAPLING_DAYS = [1, 3, 7, 14, 30, 60] as const;
/** a new thing comes up in this time (s) */
const COMES_S = 0.55;
/** no step of time counts for more than this (ms): the park was not looked at */
const LONGEST_MS = 5000;

export type Keepsake = Extract<PropKind, `keep${string}`>;
/** what somebody leaves at their place says what they are like */
const LEAVES: Readonly<Record<(typeof TRAITS)[number], readonly Keepsake[]>> = { bookish: ['keepBooks'], dreamy: ['keepHat', 'keepPlant'], social: ['keepFlask'], lively: ['keepFlask', 'keepHat'], playful: ['keepToy'] };
/** who likes to nap has a cushion, whatever else they are */
export function keepsakeOf(staffId: string): Keepsake {
  const c = characterOf(staffId);
  if (c.favourite === 'nap') return 'keepCushion';
  const most = TRAITS.reduce((a, b) => (c[b] > c[a] ? b : a));
  const some = LEAVES[most];
  return some[Math.floor(c.lively * 97) % some.length]!;
}

/** the seats of a round table begin with its number, all the others are at the long one */
const tableOf = (seat: string): string => (seat.startsWith('round') ? seat.slice(0, 6) : 'long');

/** how high the tables are, and what is sat on there (art/scenery.ts) */
const TABLE_Y = 0.762;
const BENCH_Y = 0.424;
/** beside the laptop (m), and so far in from the edge of the long table */
const BESIDE = 0.45;
const FROM_EDGE = 0.17;
/** … at a round table: so far from its middle (m), and to the side of the seat (rad) */
const ROUND_R = 0.5;
const ROUND_SIDE = 0.5;

/** where a thing lies that belongs to a seat: beside the laptop, a cushion on the seat itself */
export function keepsakeAt(seat: Spot, kind: Keepsake): { x: number; y: number; z: number; yaw: number } {
  // toward the viewer, a little askew
  const yaw = 0.5;
  if (kind === 'keepCushion') return { x: seat.x, y: BENCH_Y, z: seat.z, yaw };
  if (seat.id.startsWith('round')) {
    const c = ROUND[Number(seat.id[5])]!;
    // not where the project's board stands
    const a = Math.atan2(seat.x - c.x, seat.z - c.z) + (seat.id[6] === '3' ? -ROUND_SIDE : ROUND_SIDE);
    return { x: c.x + Math.sin(a) * ROUND_R, y: TABLE_Y, z: c.z + Math.cos(a) * ROUND_R, yaw };
  }
  return { x: seat.x + BESIDE, y: TABLE_Y, z: TABLE.z + (seat.z > TABLE.z ? 1 : -1) * (TABLE.w / 2 - FROM_EDGE), yaw };
}

/** the small picture of a photo as bytes (THUMB_W × THUMB_H × 3) */
export function bytesOf(thumb: string): Uint8Array {
  try {
    return Uint8Array.from(atob(thumb), (c) => c.charCodeAt(0));
  } catch {
    // no picture: the card is dark
    return new Uint8Array(0);
  }
}

/** somebody as this needs them: a session's person or a colleague without one */
export interface Known {
  staffId: string;
  /** the seat at a table they sit at right now (`Spot.id`); null: none */
  seat: string | null;
  /** their project, and the place it works at (`Zone.id`); null: none */
  project: string | null;
  zone: string | null;
}

export class Recall {
  memory: ParkMemory | null = null;
  /** the photos on the line, the newest first */
  photos: readonly PhotoMemory[] = [];
  /** the photo that was touched, until somebody asks */
  private photo: string | null = null;
  private readonly things = new Map<string, { kind: PropKind; tint: number; x: number; y: number; z: number; yaw: number; seat: string | null; at: number }>();
  /** who is here, and when they were last told to be (epoch ms) */
  private readonly here = new Map<string, number>();
  /** how long somebody has sat at which seat (ms), and which one was told for which day */
  private readonly sits = new Map<string, { seat: string; ms: number; told: string | null }>();
  private readonly places = new Map<string, { zone: string; at: number }>();
  private list: MemoryNote[] = [];
  private last: number | null = null;
  /** the seats of the tables by id */
  private readonly seats: ReadonlyMap<string, Spot>;

  constructor(tables: readonly Spot[], private readonly park: boolean) {
    this.seats = new Map(tables.map((s) => [s.id, s]));
  }

  /** what of it is to be seen */
  private get look(): string {
    return [...this.photos.map((p) => p.id), ...[...this.things].map(([key, q]) => `${key} ${q.kind} ${q.tint} ${q.seat}`)].join();
  }
  /** `t`: the park's own time (s). True: something looks different from now on */
  set(memory: ParkMemory | null, now: number, t: number): boolean {
    const { look } = this;
    this.learn(memory, now, t);
    return this.look !== look;
  }
  private learn(memory: ParkMemory | null, now: number, t: number): void {
    const first = this.memory === null;
    // it was emptied: everybody who is here comes in anew, sits down anew, and nothing from before is told
    if (this.memory?.days.length && memory && !memory.days.length) this.anew();
    this.memory = this.park ? memory : null;
    this.photos = this.memory ? hungPhotos(this.memory) : [];
    if (!this.memory) {
      this.things.clear();
      this.anew();
      this.photo = null;
      return;
    }
    const was = new Map(this.things);
    this.things.clear();
    const put = (key: string, kind: PropKind, tint: number, at: { x: number; y: number; z: number; yaw: number }, seat: string | null): void => {
      const old = was.get(key);
      this.things.set(key, { ...at, kind, tint, seat, at: old && old.kind === kind && old.tint === tint && old.seat === seat ? old.at : first ? -Infinity : t });
    };
    const age = SAPLING_DAYS.filter((d) => activeDays(this.memory!) >= d).length - 1;
    if (age >= 0) put('sapling', 'sapling', age, { x: SAPLING.x, y: 0, z: SAPLING.z, yaw: SAPLING.yaw }, null);
    // one seat, one person's things: whoever sat there on more days
    const owner = new Map<string, { id: string; days: number }>();
    for (const [id, p] of Object.entries(this.memory.people)) {
      const days = p.seatDays ?? 0;
      if (days < SEAT_DAYS || !p.seat || !this.seats.has(p.seat) || now - p.last > KEEP_MS) continue;
      const o = owner.get(p.seat);
      if (!o || days > o.days || (days === o.days && id < o.id)) owner.set(p.seat, { id, days });
    }
    // two of a kind at one table are not of one colour; whoever was here first has theirs for good
    const { people } = this.memory;
    const colours = new Set<string>();
    const all = [...owner].sort(([, p], [, q]) => (people[p.id]!.first < people[q.id]!.first ? -1 : people[p.id]!.first > people[q.id]!.first ? 1 : p.id < q.id ? -1 : 1));
    for (const [seat, { id }] of all) {
      const kind = keepsakeOf(id);
      const n = PROP_TINTS[kind].length;
      const own = Math.floor(characterOf(id).playful * 89) % n;
      const at = (i: number): string => `${tableOf(seat)} ${kind} ${(own + i) % n}`;
      const i = Math.max(0, Array.from({ length: n }, (_, k) => k).findIndex((k) => !colours.has(at(k))));
      colours.add(at(i));
      put(`keep ${id}`, kind, (own + i) % n, keepsakeAt(this.seats.get(seat)!, kind), seat);
    }
  }

  private anew(): void {
    this.here.clear();
    this.sits.clear();
    this.places.clear();
    this.list = [];
  }

  // ------------------------------------------------------------------ asking

  /** the place a project had the last time (`Zone.id`) */
  zoneOf(project: string): string | undefined {
    return this.memory?.projects[projectMemoryKey(project)]?.zone;
  }
  /** the seat somebody had the last time */
  seatOf(staffId: string): Spot | null {
    return this.seats.get(this.memory?.people[staffId]?.seat ?? '') ?? null;
  }
  /** seats where somebody's things are: the others rather take another one */
  get kept(): string[] {
    const out: string[] = [];
    for (const q of this.things.values()) if (q.seat) out.push(q.seat);
    return out;
  }
  get sapling(): boolean {
    return this.things.has('sapling');
  }
  newcomer(staffId: string | null | undefined): boolean {
    return !!staffId && this.memory !== null && !this.memory.people[staffId];
  }
  /** whom somebody was here with most often, when they come back after a long time; null: they were here lately, or never */
  missed(staffId: string | null | undefined, now: number): string[] | null {
    if (!staffId || !this.memory) return null;
    const away = daysAway(this.memory, staffId, now);
    return away !== null && away >= LONG_AWAY_DAYS ? friendsOf(this.memory, staffId) : null;
  }

  // ------------------------------------------------------------------ the photos

  touch(index: number): boolean {
    const p = this.photos[index];
    if (!p) return false;
    this.photo = p.id;
    return true;
  }
  take(): string | null {
    const id = this.photo;
    this.photo = null;
    return id;
  }
  /** the balls around them, for the pointer: the peg is over the card */
  touches(put: (index: number, x: number, y: number, z: number, r: number) => void): void {
    this.photos.forEach((_, i) => {
      const p = PHOTO_LINE[i];
      if (p) put(i, p.x, p.y - PHOTO_CARD.peg - PHOTO_CARD.h / 2, p.z, PHOTO_CARD.w * 0.56);
    });
  }

  // ------------------------------------------------------------------ telling

  private note(n: MemoryNote): void {
    if (this.list.length < NOTES_MAX) this.list.push(n);
  }
  /** who is here now, once a second or so. Only time in which the park was looked at counts for a seat */
  tell(people: readonly Known[], now: number): void {
    if (!this.memory) return;
    const dt = Math.min(LONGEST_MS, Math.max(0, now - (this.last ?? now)));
    this.last = now;
    const day = localDay(now);
    const gone = new Set(this.here.keys());
    for (const p of people) {
      const at = this.here.get(p.staffId);
      if (at === undefined) {
        // each two of them once: with those who are here already
        this.note({ kind: 'came', staffId: p.staffId, at: now, with: [...this.here.keys()] });
        this.here.set(p.staffId, now);
      } else if (now - at >= SEEN_EVERY_MS || localDay(at) !== day) {
        this.note({ kind: 'seen', staffId: p.staffId, at: now });
        this.here.set(p.staffId, now);
      }
      gone.delete(p.staffId);
      if (p.seat) this.sat(p.staffId, p.seat, dt, day, now);
      if (!p.project || !p.zone) continue;
      const key = projectMemoryKey(p.project);
      const had = this.places.get(key);
      if (had?.zone === p.zone && now - had.at < 12 * SEEN_EVERY_MS) continue;
      this.places.set(key, { zone: p.zone, at: now });
      this.note({ kind: 'zone', project: key, zone: p.zone, at: now });
    }
    for (const id of gone) this.here.delete(id);
  }
  private sat(id: string, seat: string, dt: number, day: string, now: number): void {
    let s = this.sits.get(id);
    if (!s || s.seat !== seat) this.sits.set(id, (s = { seat, ms: 0, told: null }));
    s.ms += dt;
    if (s.told === day) return;
    const p = this.memory!.people[id];
    // an hour of help at another table does not cost anybody the place their things are at
    const settled = p?.seat && p.seat !== seat && (p.seatDays ?? 0) >= SEAT_DAYS;
    if (s.ms < (settled ? SEAT_MOVED_MS : SEAT_AFTER_MS)) return;
    s.told = day;
    this.note({ kind: 'seat', staffId: id, seat, at: now });
  }
  notes(out: MemoryNote[]): void {
    out.push(...this.list);
    this.list = [];
  }
  /** the clock was set back */
  shift(ms: number): void {
    if (this.last !== null) this.last -= ms;
    for (const [id, at] of this.here) this.here.set(id, at - ms);
    for (const p of this.places.values()) p.at -= ms;
  }

  // ------------------------------------------------------------------ the picture

  busy(t: number): boolean {
    for (const q of this.things.values()) if (t - q.at < COMES_S) return true;
    return false;
  }
  /** everything stands there, at once */
  still(): void {
    for (const q of this.things.values()) q.at = -Infinity;
  }
  draw(t: number, out: PropList): void {
    for (const q of this.things.values()) out.put(q.kind, q.x, q.y, q.z, q.yaw, 0, 0, pop(Math.min(1, (t - q.at) / COMES_S)) || 0.01, 0, q.tint);
  }
}
