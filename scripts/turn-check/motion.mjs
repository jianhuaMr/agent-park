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
// ---------------------------------------------------------------- when a picture was there, in real time

/**
 * ms between two beats of the screen, read from the times of the frames: as often as they come when
 * nothing is lost. Each of them is a tenth of a ms off, all together are not
 * @param {Row[]} rows
 */
export function beat(rows) {
  const gaps = rows.slice(1).map((r, i) => r.t - /** @type {Row} */ (rows[i]).t).filter((g) => g > 1);
  const low = part(gaps, 0.1);
  const near = gaps.filter((g) => Math.abs(g - low) < low * 0.05);
  return near.length ? near.reduce((a, b) => a + b, 0) / near.length : 1000 / 60;
}
/** a time that is a number of beats but for half a ms, told as such, to a tenth @param {number} ms @param {number} every */
function whole(ms, every) {
  const n = Math.round(ms / every);
  return Math.round(10 * (Math.abs(ms - n * every) < 0.5 ? n * every : ms)) / 10;
}
/**
 * ms the browser needs to take a finished picture over before the next beat: with the thread held to the
 * quarter of a ms, one that was finished 15.5 ms after its beat still came with the next one, one after 15.7
 * did not, on a screen of 60 (16.7)
 */
const HAND_OVER = 1.2;
/** beats over the usual way after which a picture that has not come by the end of the record will not come any more */
const ON_ITS_WAY = 4;
/**
 * When each picture of a live run was there, read twice.
 *
 * `seen`, by the thread of the page. A frame carries the time of the beat it was meant for (`t`), and keeps
 * it when the thread was held and it ran late: read by that time alone, a page that stood still for 42 ms
 * looks whole. It was there with the last beat before it was finished: a frame that is a few ms late within
 * its own beat has lost nothing, one that is not ready for the next beat is a beat late. The browser may have
 * a picture in reserve and hide that from the eye (selftest.mjs `held`); it need not.
 *
 * `on`, by the screen: a picture that was finished in time can still be kept from it by the card. From its
 * beat to the screen a picture takes one to three beats, on one and the same page now this and now that, and
 * as long as all of them take the same nobody sees it: that usual way is taken off, and what is left is
 * longer only for those that came later than the others. NaN: it never came, a newer one was faster. Nothing
 * for a frame without a picture. Where the browser says nothing, on the rig's own clock and at the very end
 * of a record, the thread has the word; at the end only as long as a picture may still have been on its way
 * when the record was over (`end`). A record that is not whole never comes here (trace.mjs `missing`).
 *
 * `wait`: from the picture before to this one, by the time it carries, by the thread or by the screen,
 * whichever is longest; whole beats are told as such
 * @param {Row[]} rows @param {number} [end] until when the record of the browser goes, on the clock of the rows
 * @returns {Row[]}
 */
export function timed(rows, end = -Infinity) {
  const every = beat(rows);
  const way = part(rows.filter((r) => r.painted && r.came !== undefined).map((r) => /** @type {number} */ (r.came) - r.t), 0.5);
  const known = rows.findLastIndex((r) => r.painted && r.came !== undefined);
  /** @type {{ t: number, seen: number } | null} */
  let was = null;
  // the picture before on the screen; none once a frame came without one: what stands still is not late
  let last = NaN;
  return rows.map((r, i) => {
    const seen = r.t + Math.max(0, Math.floor(((r.done ?? r.t) - r.t + HAND_OVER) / every)) * every;
    const on = !r.painted ? undefined : i > known && !(r.t + way + ON_ITS_WAY * every < end) ? seen : (r.came ?? NaN) - way;
    const wait = was ? whole(Math.max(r.t - was.t, seen - was.seen, on !== undefined && on > last ? on - last : 0), every) : 0;
    was = { t: r.t, seen };
    if (on === undefined) last = NaN;
    else if (!Number.isNaN(on)) last = on;
    return { ...r, seen, wait, ...(on === undefined ? {} : { on }) };
  });
}
/** by the thread @param {Row} r */
const there = (r) => r.seen ?? r.t;
/** by the screen @param {Row} r */
const shows = (r) => r.on ?? there(r);
/**
 * The beat before the first picture that an input owes. What a hand does is heard before the next frame,
 * and that frame is to show it (V011 D2: it begins to move in the very first one). Where the thread was
 * held in between, the input lay there too, and the time counts from before the hold-up. The way of an
 * input to a page whose thread is free is the browser's: a step of the wheel takes it two or three beats
 * @param {Row[]} rows
 * @param {string} what a key, 'wheel', 'dblclick', 'px' (the first px of a pull), 'drag' (more than the 4 px of a click), 'along' (the report after that one: a push aside does not catch up on those px)
 * @param {number} [since] ms: the first one from then on
 * @returns {number} NaN: there was no such input
 */
export function owed(rows, what, since = 0) {
  for (const [i, r] of rows.entries()) {
    const h = r.heard?.find(([w, t]) => w === what && t >= since);
    if (!h) continue;
    if (!i) return r.t - beat(rows);
    let k = i - 1;
    // frames that were there a beat or more late, and after the input
    for (let f = /** @type {Row} */ (rows[k]); k && there(f) - f.t > 1 && there(f) > h[1]; f = /** @type {Row} */ (rows[k])) k--;
    return there(/** @type {Row} */ (rows[k]));
  }
  return NaN;
}
/**
 * One movement in real time. `after`: the beat before its first picture is owed (`owed`). Until `sure` the
 * hand moves all the time, so that every frame owes a picture of it; until `end` nothing new sets it going,
 * so that a movement that goes on after a stop stood still in between. `from` instead of `after`: it goes
 * on already. Without any of them: from its first picture to its last one
 * @typedef {{ after?: number, from?: number, sure?: number, end?: number }} Going
 */
/**
 * What the eye gets of movements in real time: the times between one picture that shows them further on
 * and the next, whatever the frames of the page did meanwhile. The time between two frames cannot tell:
 * a page whose thread is free has its frames in time also when it paints nothing for half a second, and
 * the frames in which nothing moved are the very ones that were lost. Read by the thread and by the screen
 * (`timed`), each by itself: the worse of the two stands.
 * @param {Row[]} rows @param {Going[]} goings @param {(now: Row, was: Row) => boolean} [moved]
 * @returns {{ longest: number, made: number, time: number, worst: number }} ms, pictures, ms, pictures a
 * second in the worst second of them (of the whole movement when it is shorter); NaN when an input was not
 * there, or brought no picture
 */
export function shown(rows, goings, moved = turned) {
  const [a, b] = [reading(rows, goings, moved, there), reading(rows, goings, moved, shows)];
  return { ...(b.longest <= a.longest && b.worst >= a.worst ? a : b), longest: Math.max(a.longest, b.longest), worst: Math.min(a.worst, b.worst) };
}
/** @param {Row[]} rows @param {Going[]} goings @param {(now: Row, was: Row) => boolean} moved @param {(r: Row) => number} when it was there @returns {ReturnType<typeof shown>} */
function reading(rows, goings, moved, when) {
  /** @type {Row[]} */
  const seen = [];
  let was = rows[0];
  for (const r of rows.slice(1)) if (r.painted && moved(r, /** @type {Row} */ (was))) seen.push((was = r));
  const every = beat(rows);
  /** @type {number[]} */
  const waits = [];
  let made = 0;
  let worst = Infinity;
  let none = !seen.length;
  for (const { after, from = Infinity, sure = -Infinity, end = Infinity } of goings) {
    // one that never came on the screen is no picture there
    const mine = seen.filter((r) => r.t <= end && !Number.isNaN(when(r)));
    // at `from` it goes on already: a picture that is much older belongs to what was before
    let last = after ?? (from < Infinity ? Math.max(from - 17, ...mine.filter((r) => r.t <= from).map(when)) : mine[0] ? when(mine[0]) : NaN);
    const at = [last];
    // two within one beat are one: the second lies over the first before anybody has seen it
    for (const r of mine) if (when(r) > last + 1) waits.push(when(r) - last), at.push((last = when(r)));
    made += at.length - 1;
    if (after !== undefined && (Number.isNaN(after) || at.length < 2)) none = true;
    if (sure > last) waits.push(sure - last);
    worst = Math.min(worst, slowest(at, sure > last + 1.5 * every ? sure : last));
  }
  return none ? { longest: NaN, made: 0, time: NaN, worst: NaN } : { longest: whole(max(waits), every), made, time: waits.reduce((a, b) => a + b, 0), worst };
}
/** pictures a second in the worst second of them @param {number[]} at when they were there, the first one is the start @param {number} end */
function slowest(at, end) {
  const all = at[at.length - 1] === end ? at : [...at, end];
  const count = (/** @type {number} */ i, /** @type {number} */ j) => (1000 * (Math.min(j, at.length - 1) - i)) / (/** @type {number} */ (all[j]) - /** @type {number} */ (all[i]));
  let worst = Infinity;
  for (let i = 0, j = 0; i < all.length - 1; i++) {
    while (j < all.length && /** @type {number} */ (all[j]) - /** @type {number} */ (all[i]) < 999) j++;
    if (j === all.length) return i ? worst : count(0, all.length - 1);
    worst = Math.min(worst, count(i, j));
  }
  return worst;
}
/**
 * the longest time between two pictures of a movement, ms: as the eye sees it, and the longest frame in
 * which it moved, which also counts the one that set it going
 * @param {Row[]} rows @param {Going[]} goings @param {(now: Row, was: Row) => boolean} [moved]
 */
export function longestWait(rows, goings, moved = turned) {
  const frames = rows.filter((r, i) => i && moved(r, /** @type {Row} */ (rows[i - 1]))).map((r) => r.wait ?? r.gap);
  const { longest } = shown(rows, goings, moved);
  return Number.isNaN(longest) ? NaN : Math.max(longest, max(frames));
}
/** a hand's way there and back to rest as people move: slow, fast, slow; 0..1 @param {number} u */
export const reach = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 - 15 * u + 6 * u * u));
/** a hand that pulls at once, 8 px in the first 30 ms: `reach` goes 1 px in its first 80 ms, and an answer that comes too late would hide behind that @param {number} ms */
export const tug = (ms) => 8 * Math.max(0, Math.min(1, ms / 30));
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
