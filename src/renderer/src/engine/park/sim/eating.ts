/**
 * How somebody eats (pure): the same person always the same way, and with the same favourites. One
 * gulps it down and looks at what the others still have, one closes their eyes over every bite, one is
 * tidy, one talks, one looks at it from all sides first. Everything follows from the time since they
 * sat down: reach for it, up, a bite, chew, the next one, and what they do when nothing is left.
 */
import { hash01, hashString } from '../../core/rng';
import { P, type Food, type Pose } from '../art/person';

export const WAYS = ['gulps', 'savours', 'neat', 'chats', 'studies'] as const;
export type Way = (typeof WAYS)[number];
export interface Eater {
  way: Way;
  /** all there is in the basket, the best first */
  likes: readonly Food[];
}
const FOODS: readonly Food[] = ['sandwich', 'melon', 'riceBall', 'apple', 'cookie'];

/** the hand is at the food on the blanket, and it is up before the chest (s) */
export const TAKE_S = 0.6;
const UP_S = 1.25;
/** to the mouth, and down again */
const RAISE_S = 0.32;

interface Table {
  bites: number;
  /** a look at it before each bite; how long it stays at the mouth; and the chewing after it (s) */
  looks: number;
  hold: number;
  chews: number;
  /** jaws: rad/s */
  pace: number;
  /** what comes when nothing is left (s) */
  after: number;
}
const TABLE: Readonly<Record<Way, Table>> = {
  gulps: { bites: 3, looks: 0, hold: 0.16, chews: 0.75, pace: 17, after: 1.7 },
  savours: { bites: 5, looks: 0.25, hold: 0.34, chews: 2.1, pace: 6.5, after: 1.6 },
  neat: { bites: 6, looks: 0, hold: 0.2, chews: 1.2, pace: 10, after: 1.5 },
  chats: { bites: 4, looks: 0, hold: 0.2, chews: 2.3, pace: 9, after: 0.6 },
  studies: { bites: 4, looks: 1.1, hold: 0.24, chews: 1.3, pace: 9, after: 0.6 }
};
const one = (q: Table): number => q.looks + 2 * RAISE_S + q.hold + q.chews;

const known = new Map<string, Eater>();
/** `key`: the person (`staffId`), else the session */
export function eaterOf(key: string): Eater {
  let e = known.get(key);
  if (!e) {
    const n = hashString(key);
    const likes = FOODS.map((f, i) => ({ f, w: hash01(n, 0xea7 + i * 31) })).sort((a, b) => a.w - b.w).map((q) => q.f);
    known.set(key, (e = { way: WAYS[Math.floor(hash01(n, 0xb17e) * WAYS.length)]!, likes }));
  }
  return e;
}
/** the one they like best of what nobody has taken yet */
export const picks = (e: Eater, gone: readonly Food[]): Food => e.likes.find((f) => !gone.includes(f)) ?? e.likes[0]!;

/** the last bite is down; and they are done with all of it (s) */
export const eatenAt = (e: Eater): number => UP_S + TABLE[e.way].bites * one(TABLE[e.way]);
export const doneAt = (e: Eater): number => eatenAt(e) + TABLE[e.way].after;

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const mix = (a: number, b: number, u: number): number => a + (b - a) * u;

interface Moment {
  /** how many bites are gone */
  gone: number;
  /** time into this one: looking, on the way up, at the mouth, down, chewing */
  s: number;
}
function momentOf(q: Table, s: number): Moment | null {
  const u = s - UP_S;
  if (u < 0) return null;
  const i = Math.floor(u / one(q));
  return i >= q.bites ? null : { gone: i, s: u - i * one(q) };
}
/** when they look over to whoever eats with them */
export function glances(e: Eater, s: number): boolean {
  const q = TABLE[e.way];
  if (s < UP_S) return false;
  const m = momentOf(q, s);
  // nothing left, and the other one still has something
  if (!m) return e.way !== 'neat' || s > doneAt(e);
  const c = m.s - (one(q) - q.chews);
  if (c < 0.25) return false;
  return e.way === 'chats' ? true : e.way === 'savours' || e.way === 'studies' ? m.gone % 2 === 1 && c < 1.3 : e.way === 'neat' && m.gone % 3 === 1;
}
/** somebody looks at them: they may look back, but not with the hand at the mouth */
export function answers(e: Eater, s: number): boolean {
  const q = TABLE[e.way];
  const m = momentOf(q, s);
  return s >= UP_S && (!m || m.s > one(q) - q.chews + 0.2);
}

/** the pose `s` seconds after they sat down before it, over the one of somebody who sits on the ground */
export function eatPose(p: Pose, e: Eater, s: number, t: number): void {
  const q = TABLE[e.way];
  const hy = p[P.hipY]!;
  const rest = [-0.12, hy + 0.27, 0.3] as const;
  const right = (x: number, y: number, z: number): void => {
    p[P.hrx] = x; p[P.hry] = y; p[P.hrz] = z;
  };
  const left = (x: number, y: number, z: number): void => {
    p[P.hlx] = x; p[P.hly] = y; p[P.hlz] = z;
  };
  p[P.food] = 0;
  p[P.headY] = 0;
  if (s < 0) {
    // it is on its way out of the basket
    p[P.headX] = 0.06; p[P.torsoX] = 0.04;
    return;
  }
  if (s < UP_S) {
    const out = ease(s / (TAKE_S - 0.08));
    const back = ease((s - TAKE_S - 0.04) / (UP_S - TAKE_S - 0.04));
    const lean = out * (1 - back);
    p[P.torsoX] = 0.6 * lean + 0.04; p[P.headX] = -0.02 * lean + 0.12 * back; p[P.torsoY] = 0.12 * lean;
    const lap = [-0.1, hy + 0.1, 0.24] as const;
    const at = (i: 0 | 1 | 2, g: number): number => mix(mix(lap[i], g, out), rest[i], back);
    right(at(0, -0.05), at(1, 0.09), at(2, 0.4));
    left(0.17, hy + 0.06 - 0.03 * lean, 0.2);
    p[P.food] = s >= TAKE_S ? 1 : 0;
    return;
  }
  const m = momentOf(q, s);
  if (!m) return over(p, e, s - eatenAt(e), hy, t, right, left);
  const up = m.s - q.looks;
  const mouth = ease(up / RAISE_S) * (1 - ease((up - RAISE_S - q.hold) / RAISE_S));
  const bitten = up >= RAISE_S + q.hold * 0.5;
  const eaten = m.gone + (bitten ? 1 : 0);
  p[P.food] = eaten >= q.bites ? 0 : 1 - 0.55 * (eaten / q.bites);
  const c = m.s - (one(q) - q.chews);
  // from the bite on the jaws work, less and less
  const jaw = bitten ? Math.max(0, Math.sin((up - RAISE_S) * q.pace)) * (1 - ease((c - q.chews + 0.35) / 0.35)) : 0;
  right(mix(rest[0], -0.05, mouth), mix(rest[1], hy + 0.475, mouth), mix(rest[2], 0.285, mouth));
  left(0.1, hy + 0.1, 0.24);
  // the head comes to meet it, and goes back a little with the bite
  p[P.torsoX] = 0.04 + 0.1 * mouth;
  p[P.headX] = 0.05 + 0.1 * mouth - (bitten ? 0.07 * mouth : 0) + jaw * 0.05;
  p[P.headZ] = jaw * 0.025;
  switch (e.way) {
    case 'gulps':
      // over it, both hands, no time to lose
      p[P.torsoX]! += 0.1;
      left(-p[P.hrx]! + 0.05, p[P.hry]! - 0.01, p[P.hrz]!);
      break;
    case 'savours':
      if (c > 0.1 && c < q.chews * 0.75) {
        p[P.blink] = 0.1;
        p[P.headX]! -= 0.1; p[P.headZ]! += 0.09;
      }
      break;
    case 'neat':
      // a hand under it for the crumbs
      left(mix(0.1, 0.05, mouth), mix(hy + 0.13, hy + 0.4, mouth), mix(0.26, 0.3, mouth));
      break;
    case 'chats': {
      if (c < 0.7) break;
      const a = t * 3.1;
      left(0.2 + Math.sin(a) * 0.05, hy + 0.27 + Math.sin(a * 0.7 + 1) * 0.05, 0.29);
      p[P.headZ] = Math.sin(a * 0.4) * 0.06;
      break;
    }
    case 'studies':
      if (m.s < q.looks) {
        // up before the eyes, and once around it
        const u = Math.sin((m.s / q.looks) * Math.PI);
        right(mix(rest[0], -0.09, u), mix(rest[1], hy + 0.42, u), mix(rest[2], 0.38, u));
        p[P.headZ] = Math.sin((m.s / q.looks) * Math.PI * 2) * 0.17; p[P.headX] = 0.06;
      }
      break;
  }
}
/** nothing is left */
function over(p: Pose, e: Eater, s: number, hy: number, t: number, right: (x: number, y: number, z: number) => void, left: (x: number, y: number, z: number) => void): void {
  right(-0.1, hy + 0.1, 0.24);
  left(0.1, hy + 0.1, 0.24);
  p[P.torsoX] = 0.03; p[P.headX] = 0.02;
  const { after } = TABLE[e.way];
  if (s >= after) {
    if (e.way === 'gulps') p[P.torsoX] = 0.1;
    return;
  }
  const on = ease(s / 0.25) * (1 - ease((s - after + 0.35) / 0.35));
  if (e.way === 'gulps') {
    // a pat on the belly
    p[P.torsoX] = 0.03 - 0.16 * on; p[P.headX] = -0.04 * on;
    right(mix(-0.1, -0.06, on), hy + 0.1 + 0.06 * on, mix(0.24, 0.2, on) + Math.max(0, Math.sin(t * 13)) * 0.05 * on);
  } else if (e.way === 'savours') {
    p[P.torsoX] = 0.03 - 0.1 * on; p[P.headX] = -0.16 * on; p[P.headZ] = 0.08 * on;
    if (on > 0.4) p[P.blink] = 0.1;
  } else if (e.way === 'neat') {
    // the crumbs off the fingers
    const a = Math.sin(t * 15) * 0.035 * on;
    right(mix(-0.1, -0.045, on), hy + 0.1 + 0.13 * on + a, mix(0.24, 0.31, on));
    left(mix(0.1, 0.045, on), hy + 0.1 + 0.13 * on - a, mix(0.24, 0.31, on));
    p[P.headX] = 0.16 * on;
  }
}
