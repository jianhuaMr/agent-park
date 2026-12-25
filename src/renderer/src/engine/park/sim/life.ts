/**
 * What people do while they are free (pure): one small habit each, the same one every day, and now
 * and then a stroll. Never while a state has something to say.
 */
import { hash01, hashString } from '../../core/rng';
import type { PoseName, SeatKind } from '../art/person';
import { STROLLS, type Pt, type Spot } from '../world/map';

export type Habit = 'ducks' | 'nap' | 'mug' | 'stroll' | 'book';
export const HABITS: readonly Habit[] = ['ducks', 'nap', 'mug', 'stroll', 'book'];

/** sit or stand this long before the next stroll, where strolls are all there is (the second screen) */
export const PAUSE_MS: readonly [number, number] = [30_000, 90_000];
export const MAX_STROLLERS = 2;
/** how fast they go for a walk, and to whatever else they do for their own pleasure (m/s) */
export const STROLL_V = 0.95;
export const LEISURE_V = 1.1;
/** from one who sets out to the next: while the pointer was over the picture a moment ago, and else (ms) */
export const QUIET_MS: readonly [number, number] = [23_000, 40_000];
export const QUIET_ALONE_MS: readonly [number, number] = [60_000, 120_000];

/** how long nobody sets out after somebody did; `u`: 0 … 1, another one each time; `attended`: somebody watches closely */
export function quietMs(u: number, attended: boolean): number {
  const [a, b] = attended ? QUIET_MS : QUIET_ALONE_MS;
  return a + (b - a) * u;
}

/** the second screen, from the end of a stroll to the next: while the picture is alive anyway, because somebody works or waits … */
const BESIDE_MS = 35_000;
/** … and while nobody does: it stands still then, and nothing is painted; longer after a long stroll */
const STILL_MS = 120_000;
const STILL_SHARE = 3.2;
export const stillMs = (took: number, alive: boolean): number => (alive ? BESIDE_MS : Math.max(STILL_MS, took * STILL_SHARE));

/** by the person (`staffId`), not by the session */
export function habitOf(key: string): Habit {
  return HABITS[Math.floor(hash01(hashString(key), 0x4ab17) * HABITS.length)]!;
}

/** the leisure places in the order this habit likes them */
export function placesFor(h: Habit, leisure: readonly Spot[]): Spot[] {
  const like = (s: Spot): number => {
    const at = (...ids: string[]): boolean => ids.some((i) => s.id.startsWith(i));
    switch (h) {
      case 'ducks':
        return at('pond') ? 0 : 1;
      case 'nap':
        return at('tree') ? 0 : at('grass') ? 1 : s.seat === 'stand' ? 3 : 2;
      case 'mug':
        return at('bench') ? 0 : at('tree') ? 1 : s.seat === 'stand' ? 3 : 2;
      case 'book':
        return at('grass') ? 0 : at('bench') ? 1 : s.seat === 'stand' ? 3 : 2;
      case 'stroll':
        return at('bench1', 'grass') ? 0 : s.seat === 'stand' ? 2 : 1;
    }
  };
  return leisure.map((s, i) => ({ s, k: like(s) * 100 + i })).sort((a, b) => a.k - b.k).map((q) => q.s);
}

export function habitPose(h: Habit, seat: SeatKind): PoseName {
  if (seat === 'stand') return 'stand';
  return h === 'nap' ? 'nap' : h === 'book' ? 'bookRead' : h === 'mug' ? 'mug' : 'rest';
}

export function pauseMs(h: Habit, k: number, n: number): number {
  const u = hash01(Math.floor(k * 1e6), n * 31 + 7);
  // who likes to walk walks more often
  const [a, b] = h === 'stroll' ? [PAUSE_MS[0], 50_000] : [50_000, PAUSE_MS[1]];
  return a + (b - a) * u;
}

/** a few points not far from each other, never the same round twice in a row */
export function strollPoints(h: Habit, k: number, n: number, from: Pt): Pt[] {
  const out: Pt[] = [];
  const used = new Set<number>();
  let at = from;
  for (let i = 0; i < (h === 'stroll' ? 3 : 2); i++) {
    const near = STROLLS.map((p, j) => ({ j, p, d: Math.hypot(p[0] - at[0], p[1] - at[1]) })).filter((q) => !used.has(q.j) && q.d > 1.5).sort((a, b) => a.d - b.d).slice(0, 4);
    const q = near[Math.floor(hash01(Math.floor(k * 1e6) + i, n + 101) * near.length)];
    if (!q) break;
    used.add(q.j);
    out.push(q.p);
    at = q.p;
  }
  return out;
}
