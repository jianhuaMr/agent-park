/**
 * Laying out something large ahead of its time. The first layout of a kind of page costs far more
 * than any later one: fonts are looked up, letters measured, styles worked out. Done piece by piece
 * in free moments (engine/park/later.ts: never while an island moves or a hand is on it), out of
 * sight and out of reach, the page then opens as quickly as the second time.
 */
import type { Chore } from '../../engine/park/later';

/** letters in one piece, about: one is measured in a millisecond or two */
const PIECE = 40;

/** what is needed of an element (tests bring their own) */
export interface Part {
  readonly children: ArrayLike<unknown>;
  readonly textContent: string | null;
  readonly style: { display: string };
  getBoundingClientRect(): unknown;
}

/** the parts of `el` with a few words each, in their order */
export function pieces(el: Part): Part[] {
  const parts = Array.from(el.children).filter((c): c is Part => 'style' in (c as object));
  if (parts.length === 0 || (el.textContent ?? '').length <= PIECE) return [el];
  return parts.flatMap(pieces);
}

/**
 * `make` gives a page that is in no document yet, `show` puts it where it is laid out unseen and
 * gives back how it is taken away; `wanted` ends it early: it was opened for real meanwhile.
 */
export function* layAhead<P extends Part>(make: () => P | null, show: (page: P) => () => void, wanted: () => boolean): Chore {
  if (!wanted()) return;
  const page = make();
  if (!page) return;
  yield;
  const all = pieces(page);
  for (const p of all) p.style.display = 'none';
  const away = show(page);
  try {
    for (const p of all) {
      if (!wanted()) return;
      p.style.display = '';
      // asked for its size, it is laid out now, in this step
      p.getBoundingClientRect();
      yield;
    }
  } finally {
    away();
  }
}
