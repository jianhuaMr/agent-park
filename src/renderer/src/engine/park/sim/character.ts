/**
 * What somebody is like (pure): how much they are drawn to each kind of pastime, and the one thing
 * they like best. It follows from who they are (`staffId`) and is the same every day. It only says
 * what they do while they are free: a state never looks at it.
 */
import { hash01, hashString } from '../../core/rng';
import { habitOf, type Habit } from './life';

export interface Character {
  /** likes company, 0 … 1 */
  social: number;
  /** likes to be up and about */
  lively: number;
  bookish: number;
  /** likes to look at things and think of nothing */
  dreamy: number;
  playful: number;
  /** … and what they like best: one of the five habits (life.ts) */
  favourite: Habit;
}
export const TRAITS = ['social', 'lively', 'bookish', 'dreamy', 'playful'] as const;
/** a favourite says something about somebody: at least so much of it */
const GOES_WITH: Readonly<Record<Habit, (typeof TRAITS)[number]>> = { ducks: 'playful', nap: 'dreamy', mug: 'social', stroll: 'lively', book: 'bookish' };
const AT_LEAST = 0.6;

const known = new Map<string, Character>();
/** `key`: the person (`staffId`), else the session */
export function characterOf(key: string): Character {
  let c = known.get(key);
  if (c) return c;
  const n = hashString(key);
  const favourite = habitOf(key);
  c = { social: 0, lively: 0, bookish: 0, dreamy: 0, playful: 0, favourite };
  TRAITS.forEach((trait, i) => (c![trait] = hash01(n, 0xc4a2 + i * 97)));
  const own = GOES_WITH[favourite];
  c[own] = Math.max(c[own], AT_LEAST + 0.4 * c[own]);
  known.set(key, c);
  return c;
}
