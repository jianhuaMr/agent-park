/**
 * What a run of frames says about a movement (pure). Times in ms from the start of the run, angles in
 * degrees, speeds per second. `key` is any number of a row: yaw, pitch, x, y, scale.
 */
/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {'yaw' | 'pitch' | 'x' | 'y' | 'scale'} Key */

/** @param {Row} r @param {Key} key */
const val = (r, key) => /** @type {number} */ (r[key]);

/** speed between each frame and the one before (first: 0) @param {Row[]} rows @param {Key} [key] */
export function speeds(rows, key = 'yaw') {
  return rows.map((r, i) => (i ? (val(r, key) - val(/** @type {Row} */ (rows[i - 1]), key)) / ((r.t - /** @type {Row} */ (rows[i - 1]).t) / 1000) : 0));
}
/** @param {Row[]} rows @param {number} a @param {number} b */
export const between = (rows, a, b) => rows.filter((r) => r.t >= a - 1e-6 && r.t <= b + 1e-6);
/** @param {number[]} v */
export const max = (v) => v.reduce((a, b) => Math.max(a, b), 0);
/**
 * the highest speed, over a sixtieth of a second: a camera that moves only every few frames has the
 * speed the eye sees, not that of the single step
 * @param {Row[]} rows @param {Key} [key]
 */
export function top(rows, key = 'yaw') {
  let most = 0;
  let j = 0;
  for (let i = 1; i < rows.length; i++) {
    const b = /** @type {Row} */ (rows[i]);
    while (b.t - /** @type {Row} */ (rows[j + 1]).t >= 16.6) j++;
    const a = /** @type {Row} */ (rows[j]);
    if (b.t - a.t >= 16.6) most = Math.max(most, Math.abs(val(b, key) - val(a, key)) / ((b.t - a.t) / 1000));
  }
  return most;
}
/** @param {number[]} v @param {number} q share */
export function part(v, q) {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? /** @type {number} */ (s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]) : NaN;
}
/** @param {Row[]} rows @param {number} t @param {Key} [key] value at a time, straight between two frames */
export function atTime(rows, t, key = 'yaw') {
  const i = rows.findIndex((r) => r.t >= t - 1e-6);
  if (i <= 0) return val(/** @type {Row} */ (i ? rows[rows.length - 1] : rows[0]), key);
  const [a, b] = [/** @type {Row} */ (rows[i - 1]), /** @type {Row} */ (rows[i])];
  return val(a, key) + ((val(b, key) - val(a, key)) * (t - a.t)) / (b.t - a.t);
}

/** s from `from` until `share` of the highest speed is reached @param {Row[]} rows @param {number} from */
export function rise(rows, from, share = 0.9) {
  const r = rows.filter((x) => x.t >= from - 1e-6);
  const v = speeds(r).map(Math.abs);
  const goal = max(v) * share;
  const i = v.findIndex((x) => x >= goal);
  // the speed between two frames is the speed in the middle of them
  const step = i > 0 ? /** @type {Row} */ (r[i]).t - /** @type {Row} */ (r[i - 1]).t : 0;
  return goal > 0 && i > 0 ? (/** @type {Row} */ (r[i]).t - step / 2 - from) / 1000 : NaN;
}
/**
 * s from `from` until it stays within `near` of where it ends and slower than `slow`; NaN when it
 * is still on its way at the end of the run
 * @param {Row[]} rows @param {number} from @param {{ near?: number, slow: number, key?: Key }} o
 */
export function settled(rows, from, o) {
  const key = o.key ?? 'yaw';
  const r = rows.filter((x) => x.t >= from - 1e-6);
  const v = speeds(r, key);
  const end = val(/** @type {Row} */ (r[r.length - 1]), key);
  let last = 0;
  r.forEach((x, i) => {
    if (Math.abs(/** @type {number} */ (v[i])) > o.slow || Math.abs(val(x, key) - end) > (o.near ?? Infinity)) last = i + 1;
  });
  return last < r.length ? (/** @type {Row} */ (r[last]).t - from) / 1000 : NaN;
}
/** all it went against the way it goes on the whole @param {Row[]} rows @param {Key} [key] */
export function wayBack(rows, key = 'yaw') {
  if (rows.length < 2) return 0;
  const way = Math.sign(val(/** @type {Row} */ (rows[rows.length - 1]), key) - val(/** @type {Row} */ (rows[0]), key)) || 1;
  // every step back counts: many tiny ones are a swing, too
  let back = 0;
  for (let i = 1; i < rows.length; i++) back += Math.max(0, -way * (val(/** @type {Row} */ (rows[i]), key) - val(/** @type {Row} */ (rows[i - 1]), key)));
  return back;
}
/**
 * largest change of speed from one frame to the next. The first two frames after a rest (50 ms) are left
 * out: how long the first one lasted nobody can know, so its step says nothing about a push
 * @param {Row[]} rows @param {Key} [key]
 */
export function kick(rows, key = 'yaw') {
  const v = speeds(rows, key).map((x) => (Math.abs(x) < 1e-6 ? 0 : x));
  let most = 0;
  let rest = 99;
  let since = 9;
  for (let i = 1; i < v.length; i++) {
    const [a, b] = [/** @type {number} */ (v[i - 1]), /** @type {number} */ (v[i])];
    if (a === 0) rest += /** @type {Row} */ (rows[i]).t - /** @type {Row} */ (rows[i - 1]).t;
    if (b !== 0 && a === 0 && rest >= 50) since = 0;
    else since++;
    if (b !== 0) rest = 0;
    if (since >= 2) most = Math.max(most, Math.abs(b - a));
  }
  return most;
}
/**
 * The test for a jump that needs no opinion about how strong a push may be: a push changes the speed
 * a quarter as much in a quarter of the time, a jump changes it just as much. In %.
 * @param {Row[]} slow at 120 frames @param {Row[]} fast at 480 @param {Key} [key]
 */
export function jumps(slow, fast, key = 'yaw') {
  const a = kick(slow, key);
  // hardly any movement: nothing that could jump
  const least = key === 'yaw' || key === 'pitch' ? 0.5 : key === 'scale' ? 0.5 : 5;
  return a < least ? 0 : (100 * kick(fast, key)) / a;
}
/** @param {Row} a @param {Row} b did the island turn between them? */
export const turned = (a, b) => a.yaw !== b.yaw;
/** @param {Row} a @param {Row} b did the camera move at all, or somebody it keeps an eye on? */
export const shifted = (a, b) => /** @type {Key[]} */ (['yaw', 'pitch', 'x', 'y', 'scale']).some((k) => a[k] !== b[k]);
/**
 * One movement in real time. Between `from` and `sure` the hand moves all the time, so that every frame
 * owes a picture of it; until `end` nothing new sets it going, so that a movement that goes on after a
 * stop stood still in between. Without `from` and `sure`: from its first picture to its last one
 * @typedef {{ from?: number, sure?: number, end?: number }} Going
 */
/**
 * What the eye gets of movements in real time: the times between one picture that shows them further on
 * and the next, whatever the frames of the page did meanwhile. The time between two frames cannot tell:
 * a page whose thread is free has its frames in time also when it paints nothing for half a second, and
 * the frames in which nothing moved are the very ones that were lost.
 * @param {Row[]} rows @param {Going[]} goings @param {(now: Row, was: Row) => boolean} [moved]
 * @returns {{ longest: number, made: number, time: number }} ms, pictures, ms; NaN when there was no picture
 */
export function shown(rows, goings, moved = turned) {
  /** @type {Row[]} */
  const seen = [];
  let was = rows[0];
  for (const r of rows.slice(1)) if (r.painted && moved(r, /** @type {Row} */ (was))) seen.push((was = r));
  /** @type {number[]} */
  const waits = [];
  let made = 0;
  for (const { from = Infinity, sure = -Infinity, end = Infinity } of goings) {
    const mine = seen.filter((r) => r.t <= end);
    // at `from` it goes on already: a picture that is much older belongs to what was before
    let last = from < Infinity ? Math.max(from - 17, ...mine.filter((r) => r.t <= from).map((r) => r.t)) : (mine[0]?.t ?? NaN);
    for (const r of mine) if (r.t > last) waits.push(r.t - last), (last = r.t), made++;
    if (sure > last) waits.push(sure - last);
  }
  return seen.length ? { longest: max(waits), made, time: waits.reduce((a, b) => a + b, 0) } : { longest: NaN, made: 0, time: NaN };
}
/**
 * the longest time between two pictures of a movement, ms: as the eye sees it, and the longest frame in
 * which it moved, which also counts the one that set it going
 * @param {Row[]} rows @param {Going[]} goings @param {(now: Row, was: Row) => boolean} [moved]
 */
export function longestWait(rows, goings, moved = turned) {
  const frames = rows.filter((r, i) => i && moved(r, /** @type {Row} */ (rows[i - 1]))).map((r) => r.gap);
  const { longest } = shown(rows, goings, moved);
  return Number.isNaN(longest) ? NaN : Math.max(longest, max(frames));
}
/** a hand's way there and back to rest as people move: slow, fast, slow; 0..1 @param {number} u */
export const reach = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 - 15 * u + 6 * u * u));
/**
 * share of the frames of a movement that brought a new picture, %. A frame that neither moves nor
 * paints between two that do is a lost one: a loop held at 30 looks whole when only the frames that
 * moved are counted. A stop of a tenth of a second and more is a rest, not a loss
 * @param {Row[]} rows @param {Key[]} keys
 */
export function painted(rows, keys = ['yaw']) {
  let frames = 0;
  let made = 0;
  let since = -1;
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [/** @type {Row} */ (rows[i - 1]), /** @type {Row} */ (rows[i])];
    if (!keys.some((k) => val(a, k) !== val(b, k))) continue;
    frames += since > 0 && b.t - /** @type {Row} */ (rows[since]).t < 100 ? i - since : 1;
    since = i;
    if (b.painted) made++;
  }
  return frames ? (100 * made) / frames : NaN;
}
