/**
 * What one turn during the group photo says about the rule “new places only once the island stands, and only
 * where more than half of a face is hidden” (pure; tests/unit/scripts/turnCheckStands.test.ts).
 *
 * Where somebody stands, stays or goes is read from the simulation, so it is so or it is not. Only how much of
 * a face shows is an estimate: the product goes by the round of an average head, this rig by the pixels of the
 * very person, with their hair, hat and arms. Close to the half the two may differ with nobody at fault. So a
 * face counts as hidden only below `HIDDEN` and as seen only above `SEEN`; between, the turn is `open`: it is no
 * proof for either side, and no miss, and the scene turns the island once more.
 *
 * Both were measured: groups of 9 and 15 in the places for one side, seen from every 20 degrees around and from
 * 20 to 60 above. Where the product finds nobody hidden the least seen face shows 47 % or more; where it finds
 * somebody, 60 % or less.
 */

/** shares of a face */
export const HIDDEN = 0.4;
export const SEEN = 0.7;
/** m: whoever stands does not go further than this */
export const STILL = 0.05;
/** degrees past the viewer, as photo.look */
export const PAST = 20;

/** @typedef {{ id: string, seen: number, out?: number }} Face `seen` of 1; `out`: so much of it lies outside of the picture, where nobody can tell */
/** @typedef {Record<string, string>} Places who has which place */
/** @typedef {Record<string, [x: number, z: number]>} Where */
/**
 * @typedef {object} Turn
 * @property {Places} first before the hand came
 * @property {Places[]} way in every picture until the island stood
 * @property {Places[]} set … and from then on, while they take their places
 * @property {Face[]} there their faces in the old places among the others and the trunk, once all of them look to where the camera is now
 * @property {Places | null} then the places when the engine says that all of them stand; null: it never says so
 * @property {Where} at … and where they are
 * @property {Where[]} still … and in every picture of the seconds after it
 * @property {{ faces: Face[], past: number[] }[]} looks what the screen shows of them in these seconds
 */

/** @param {Face[]} f */
export const least = (f) => Math.min(1, ...f.map((q) => q.seen));
/** by more than half, whatever may be outside @param {Face} q */
const hidden = (q) => q.seen + (q.out ?? 0) < HIDDEN;
/** @param {Face[]} f @returns {'hidden' | 'seen' | 'open'} whether anybody's face is hidden by more than half */
export const verdict = (f) => (f.some(hidden) ? 'hidden' : least(f) > SEEN ? 'seen' : 'open');
/** who has another place @param {Places} a @param {Places} b */
export const other = (a, b) => Object.keys(a).filter((id) => id in b && a[id] !== b[id]).length;
/** who is in one of the two groups only @param {object} a @param {object} b */
export const away = (a, b) => Object.keys({ ...a, ...b }).filter((id) => !(id in a && id in b)).length;
/** who has moved @param {Where} a @param {Where} b */
export const strayed = (a, b) => Object.entries(a).filter(([id, [x, z]]) => b[id] && Math.hypot(b[id][0] - x, b[id][1] - z) > STILL).length;
const most = (/** @type {number[]} */ v) => v.reduce((a, b) => Math.max(a, b), 0);

/** @param {Turn} t @returns {{ bad: [n: number, what: string][], proves: 'going' | 'staying' | null }} */
export function standing(t) {
  const had = verdict(t.there);
  const then = t.then ?? t.first;
  const went = other(t.first, then);
  // new places have room to spare beside the half. Only who rightly stayed, with a face just at it, is still there
  const half = had === 'open' && !went ? HIDDEN : 0.5;
  /** @type {[number, string][]} */
  const all = [
    [t.then ? 0 : 1, 'time they never stand and look here'],
    [most(t.way.map((w) => other(t.first, w))), 'took another place on the way'],
    [had === 'seen' ? went : 0, 'went at rest, although every face is to be seen'],
    [t.then && had === 'hidden' && !went ? t.there.filter(hidden).length : 0, 'faces hidden, and nobody took another place'],
    // nobody hides anybody by going away: all of them stay in the picture
    [most([...[...t.way, ...t.set].map((w) => away(t.first, w)), away(t.first, then), ...t.still.map((w) => away(t.at, w))]), 'left the photo, or came to it'],
    [most(t.still.map((w) => strayed(t.at, w))), 'did not stay where they stood'],
    [most(t.looks.map((l) => l.faces.filter((f) => f.seen < half).length)), 'faces hidden once they are done'],
    [most(t.looks.map((l) => l.past.filter((d) => d > PAST).length)), 'look past the viewer']
  ];
  return { bad: all.filter(([n]) => n > 0), proves: had === 'hidden' ? 'going' : had === 'seen' ? 'staying' : null };
}
