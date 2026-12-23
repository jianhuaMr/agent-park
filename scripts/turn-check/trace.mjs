/**
 * The browser's own record of the main thread of a page: when each frame was really finished, when it was on
 * the screen, and how long the longest single piece of work was.
 */
import { max } from './motion.mjs';

/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {{ name: string, ph: string, ts: number, dur?: number, pid: number, tid: number, args?: any }} Raw */
/** something that happened on the thread, in order; `at`: ms on the clock of the page, `long`: ms @typedef {{ name: string, ph: string, at: number, long: number, args?: any }} Event */

const ZERO = 'rig:zero';

/**
 * @param {import('./lib.mjs').Stage} s @param {() => Promise<unknown>} play
 * @param {boolean} [tasks] also every single piece of work (`longestTask`)
 * @returns {Promise<Event[]>}
 */
export async function recorded(s, play, tasks = false) {
  /** @type {Raw[]} */
  const seen = [];
  const take = (/** @type {{ value: any[] }} */ d) => void seen.push(...d.value);
  s.cdp.on('Tracing.dataCollected', take);
  await s.cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: `${tasks ? 'toplevel,' : ''}devtools.timeline,blink.user_timing` });
  /** @type {number} */
  let zero;
  try {
    zero = await s.eval(`performance.mark('${ZERO}').startTime`);
    await play();
  } finally {
    // the browser keeps one record at a time: whatever went wrong, the next one must be able to begin
    const over = new Promise((done) => s.cdp.once('Tracing.tracingComplete', () => done(0)));
    await s.cdp.send('Tracing.end');
    await over;
    s.cdp.off('Tracing.dataCollected', take);
  }
  const z = seen.find((e) => e.name === ZERO);
  if (!z) return [];
  return seen
    .filter((e) => e.pid === z.pid && e.tid === z.tid && e.ph !== 'M')
    .sort((a, b) => a.ts - b.ts)
    .map((e) => ({ name: e.name, ph: e.ph, at: zero + (e.ts - z.ts) / 1000, long: (e.dur ?? 0) / 1000, args: e.args }));
}

/**
 * The frames of a live run with the time at which the thread had finished their pictures. A frame is not over
 * with its callbacks: what they go on with in a promise, what watches the size of something, layout and paint
 * come before the picture leaves the thread, and a hold-up there keeps it from the screen like any other. The
 * browser writes down where all of that begins and ends; only the wait for the screen follows, and that is
 * nobody's work
 * @param {Row[]} rows times on the clock of the page @param {Event[]} log @returns {Row[]}
 */
export function finished(rows, log) {
  /** @type {{ from: number, to: number }[]} */
  const frames = [];
  let from = NaN;
  for (const e of log) {
    if (e.name !== 'AnimationFrame::Render') continue;
    if (e.ph === 'b') from = e.at;
    else if (from <= e.at) frames.push({ from, to: e.at }), (from = NaN);
  }
  let i = 0;
  return rows.map((r) => {
    if (r.ran === undefined || r.done === undefined) return r;
    while (i < frames.length && /** @type {{ to: number }} */ (frames[i]).to < r.ran) i++;
    const f = frames[i];
    // the clock of the page is rounded; a frame that is not in the record keeps what the page says of it
    return f && f.from < r.done + 0.5 ? { ...r, done: Math.max(f.to, r.done) } : r;
  });
}

/**
 * When pictures of the page came on the screen, as the part of the browser says that puts them there: another
 * process than the one that makes them, and nothing the rows are read from
 * @param {Event[]} log @returns {number[]} ms on the clock of the page
 */
export const presented = (log) => log.filter((e) => e.name === 'AnimationFrame::Presentation').map((e) => e.at).sort((a, b) => a - b);

/**
 * @param {Event[]} log of a run with `tasks` @param {number} from ms after its beginning @param {number} to
 * @returns {{ task: number, what: string, waited: number }} ms; NaN when there is no record
 */
export function longestTask(log, from, to) {
  const zero = log.find((e) => e.name === ZERO)?.at ?? NaN;
  const mine = log.filter((e) => e.ph === 'X' && e.at > zero + from && e.at < zero + to);
  // The piece of work that makes a picture ends with a wait: the browser takes the finished page over at
  // the next beat of the screen, and until then the thread stands still. That is counted neither here
  // nor by the eye (16.9 ms with nobody coming in at all, 1.6 of them work): of that piece only what
  // happens in it counts. Page code that waits for the card (a picture read back) is inside and stays in
  const inner = mine.filter((e) => !/RunTask$/.test(e.name));
  /** @param {Event} t ms */
  const worked = (t) => {
    const end = t.at + t.long;
    if (!/BeginMainFrame/.test(JSON.stringify(t.args ?? {}))) return t.long;
    let sum = 0;
    let to = t.at;
    for (const e of inner) {
      if (e.at < t.at || e.at > end) continue;
      const stop = Math.min(end, e.at + e.long);
      if (stop > to) sum += stop - Math.max(to, e.at);
      to = Math.max(to, stop);
    }
    return sum;
  };
  // one and the same piece is written down under two names, only one of them says where it comes from
  const tasks = mine.filter((e) => e.name === 'ThreadControllerImpl::RunTask').map((e) => ({ e, ms: worked(e) })).sort((p, q) => q.ms - p.ms);
  const work = tasks[0]?.e;
  const inside = work && inner.filter((e) => e.at >= work.at && e.at <= work.at + work.long).sort((p, q) => q.long - p.long)[0];
  return { task: tasks[0]?.ms ?? NaN, what: inside?.name ?? '', waited: max(tasks.map((x) => x.e.long - x.ms)) };
}
