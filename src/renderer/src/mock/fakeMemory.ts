/**
 * What an island remembers that has been in use for a while, made up: for the playground
 * (`&memory=<days>`) and the browser mock (the same parameter), so that both a new island and an old one
 * can be looked at. No real person, project or photo is in it.
 */
import { emptyParkMemory, localDay, projectMemoryKey, type ParkMemory, type PhotoMemory } from '@shared/parkMemory';
import { sampleThumb } from '../engine/park/art/study';
import { PARK_MAP } from '../engine/park/world/map';

const DAY_MS = 86_400_000;
/** a photo about every so many days */
const PHOTO_DAYS = 6;

export interface Regular {
  staffId: string;
  /** their project's key; none: a colleague without one */
  project?: string;
}

/** another picture each time: seen from the other side, in another light */
function thumb(k: number): string {
  const t = sampleThumb();
  const [w, h] = [48, t.length / 3 / 48];
  const light = [1, 0.94, 0.88, 0.97, 0.9, 1][k % 6]!;
  let s = '';
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) s += String.fromCharCode(Math.round(t[(y * w + (k % 2 ? w - 1 - x : x)) * 3 + c]! * (c === 2 ? light : 1 - (1 - light) / 2)));
  return btoa(s);
}

/**
 * The island was open on `days` days up to yesterday, with these people. `away`: this one was not there for
 * so many days now (null: everybody was there yesterday)
 */
export function usedMemory(days: number, now: number, people: readonly Regular[], away: { staffId: string; days: number } | null = null): ParkMemory {
  const m = emptyParkMemory();
  if (days <= 0) return m;
  m.faded = localDay(now);
  m.days = Array.from({ length: days }, (_, i) => localDay(now - (days - i) * DAY_MS));
  const projects = [...new Set(people.flatMap((p) => (p.project ? [p.project] : [])))];
  // a big one at the long table, the others at the small ones
  const zones = ['round0', 'long', 'round1'];
  projects.slice(0, zones.length).forEach((key, i) => (m.projects[projectMemoryKey(key)] = { zone: zones[i]!, last: now - DAY_MS }));
  const used = new Map<string, number>();
  people.forEach((p, i) => {
    const zone = PARK_MAP.zones.find((z) => z.id === zones[projects.indexOf(p.project ?? '')]);
    const n = used.get(zone?.id ?? '') ?? 0;
    const seat = zone?.seats[n];
    if (zone) used.set(zone.id, n + 1);
    const last = now - (away?.staffId === p.staffId ? away.days : 1) * DAY_MS;
    m.people[p.staffId] = {
      first: m.days[0]!, last, visits: days,
      ...(seat ? { seat: seat.id, seatDays: Math.max(1, days - (i % 4)), seatDay: localDay(last) } : {}),
      with: Object.fromEntries(people.filter((o) => o !== p).map((o, k) => [o.staffId, Math.max(1, days - ((i + k) % 5) * 3)]))
    };
  });
  for (let k = Math.min(20, Math.floor(days / PHOTO_DAYS)); k > 0; k--) {
    const at = now - k * PHOTO_DAYS * DAY_MS;
    m.photos.push({ id: `${at.toString(36).padStart(8, '0')}-${k.toString(16).padStart(8, '0')}`, at, thumb: thumb(k) } satisfies PhotoMemory);
  }
  return m;
}
