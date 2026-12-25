/**
 * Who works where (pure): the people of one project sit together, whatever tool they use. A project
 * has one place to itself: the long table, a round table, then a patch of the lawn. The same people
 * and the same times give the same places.
 *
 * Who comes together chooses in the order of their number; after that, who comes first. A project
 * keeps its place while somebody of it works there, and for a while after the last one went: nobody
 * moves because of others. Who is free does not hold a place. And what is written on its board.
 */
import { clipUnits } from '../../text';

/** the name on a board is as wide as 8 CJK characters at most; a Latin letter counts as half of one */
const BOARD_UNITS = 16;
/** a project's name as it fits on its board */
export const boardText = (name: string): string => clipUnits(name, BOARD_UNITS);
/** about how wide that is written, as a multiple of the letters' height: enough to choose a board for it */
export function boardEms(text: string): number {
  let w = 0;
  for (const c of text) w += c > '\u2e7f' ? 1 : /[iljftrI.,:;'|!()[\]\- ]/.test(c) ? 0.36 : /[mwMW@%…]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.68 : 0.57;
  return w;
}

/** a place is kept this long after the last one of its project stopped working there */
export const ZONE_HOLD_MS = 600_000;

export interface Claim {
  /** the place, by its number; -1: there was none left, they sit on the lawn wherever there is room */
  zone: number;
  /** since when nobody of the project works (epoch ms); null: somebody does */
  emptyAt: number | null;
}
export type Claims = ReadonlyMap<string, Claim>;

export interface Member {
  id: string;
  /** the project (`ProjectInfo.key`) */
  project: string;
  /** has something to do, or had until a moment ago: only they hold a place */
  active: boolean;
  /** needs a seat of the place (a lead with helpers sits on a blanket instead) */
  sits: boolean;
  /** the seat they have (by its id); null: none, or one on the lawn */
  seat: string | null;
  /** the place the seat, or the one on the lawn, was given under (as `Claim.zone`); undefined: they have none */
  under?: number;
  /** the seat they had the last time, if it is free */
  liked?: string | null;
}
export interface Seating {
  /** null: on the lawn */
  seat: string | null;
  under: number;
}
export interface Plan {
  claims: Map<string, Claim>;
  /** by `Member.id`, for everybody who `sits` */
  seats: Map<string, Seating>;
}
export interface Rules {
  /** the seats of every place (by id), best first */
  zones: readonly (readonly string[])[];
  /** the place a project had the last time (the island remembers): theirs again if it is free and has room for them */
  prefer?: (project: string) => number | undefined;
  /** nobody can sit there right now */
  blocked?: (seat: string) => boolean;
  /** seats somebody comes back to: rather not, while there is room */
  spare?: ReadonlySet<string>;
}

/** the place of every project. `crews`: how many of each work right now, in the order they came */
export function claim(prev: Claims, crews: ReadonlyMap<string, number>, sizes: readonly number[], now: number, prefer?: Rules['prefer']): Map<string, Claim> {
  const out = new Map<string, Claim>();
  const taken = new Set<number>();
  for (const [key, c] of prev) {
    const works = (crews.get(key) ?? 0) > 0;
    // (a clock that was set back: the time begins again)
    const emptyAt = works ? null : Math.min(c.emptyAt ?? now, now);
    if (emptyAt !== null && now - emptyAt >= ZONE_HOLD_MS) continue;
    out.set(key, { zone: c.zone, emptyAt });
    taken.add(c.zone);
  }
  const fresh = [...crews].filter(([key, n]) => n > 0 && !out.has(key)).map(([key, n], i) => ({ key, n, i }));
  fresh.sort((a, b) => b.n - a.n || a.i - b.i);
  for (const { key, n } of fresh) {
    const free = (z: number | undefined): z is number => z !== undefined && z >= 0 && z < sizes.length && !taken.has(z);
    const liked = prefer?.(key);
    // the old place, unless fewer of them find a seat there than at another one
    const room = (z: number): number => Math.min(n, sizes[z]!);
    let zone = free(liked) && !sizes.some((_, z) => free(z) && room(z) > room(liked)) ? liked : sizes.findIndex((size, z) => free(z) && size >= n);
    if (zone < 0) zone = sizes.findIndex((_, z) => free(z));
    out.set(key, { zone, emptyAt: null });
    if (zone >= 0) taken.add(zone);
  }
  return out;
}

/** the places of the projects, and a seat for everybody: the one they have, if it still is in their project's place */
export function seating(prev: Claims, members: readonly Member[], now: number, rules: Rules): Plan {
  const crews = new Map<string, number>();
  for (const m of members) crews.set(m.project, (crews.get(m.project) ?? 0) + (m.active && m.sits ? 1 : 0));
  const claims = claim(prev, crews, rules.zones.map((z) => z.length), now, rules.prefer);
  const zoneOf = (m: Member): number => claims.get(m.project)?.zone ?? -1;
  const seats = new Map<string, Seating>();
  const taken = new Set<string>();
  const need: Member[] = [];
  for (const m of members) {
    if (!m.sits) continue;
    const zone = zoneOf(m);
    const list = rules.zones[zone] ?? [];
    const here = m.seat !== null && list.includes(m.seat) && !taken.has(m.seat);
    // on the lawn they stay while they work; who is free moves up to the table unseen
    const lawn = m.seat === null && m.under === zone && (m.active || zone < 0);
    if (here) {
      taken.add(m.seat!);
      seats.set(m.id, { seat: m.seat, under: zone });
    } else if (lawn) seats.set(m.id, { seat: null, under: zone });
    else need.push(m);
  }
  const free = (s: string): boolean => !taken.has(s) && !rules.blocked?.(s);
  // first everybody the seat they had, then the others what is left
  for (const m of need) {
    const zone = zoneOf(m);
    if (!m.liked || !rules.zones[zone]?.includes(m.liked) || !free(m.liked)) continue;
    taken.add(m.liked);
    seats.set(m.id, { seat: m.liked, under: zone });
  }
  for (const m of need) {
    if (seats.has(m.id)) continue;
    const zone = zoneOf(m);
    const list = (rules.zones[zone] ?? []).filter(free);
    const seat = list.find((s) => !rules.spare?.has(s)) ?? list[0] ?? null;
    if (seat) taken.add(seat);
    seats.set(m.id, { seat, under: zone });
  }
  return { claims, seats };
}
