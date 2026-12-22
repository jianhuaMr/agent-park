/**
 * The models of the park's people, each look made once: the island and the small pictures of the
 * same person (portrait.ts) take the same numbers. Bounded; who is asked for again costs nothing.
 */
import { appearanceKey, type Appearance } from '../core/appearance';
import { personSteps } from './art/person';
import { atOnce } from './later';
import { packing, type Packed } from './render/pack';

/** looks that are kept */
const KEEP = 48;
const made = new Map<string, Packed>();

export const lookKey = (a: Appearance): string => `${appearanceKey(a)}|${a.seed}`;

/** piece by piece (later.ts); at once if somebody has asked for it before */
export function* personModel(a: Appearance): Generator<void, Packed> {
  const key = lookKey(a);
  let p = made.get(key);
  if (p) made.delete(key);
  else {
    const mesh = yield* personSteps(a);
    yield;
    p = yield* packing(mesh);
  }
  made.set(key, p);
  for (const k of made.keys()) {
    if (made.size <= KEEP) break;
    made.delete(k);
  }
  return p;
}
/** … all of it now: somebody the next picture cannot do without */
export const personNow = (a: Appearance): Packed => atOnce(personModel(a));
