/**
 * The browser's own record of the main thread of a page: when each frame was really finished, when it was on
 * the screen, and how long the longest single piece of work was.
 */
import { max } from './motion.mjs';

/** @typedef {import('./lib.mjs').Row} Row */
/** @typedef {{ name: string, ph: string, ts: number, dur?: number, pid: number, tid: number, id?: string, id2?: { local?: string }, args?: any }} Raw */
/** something that happened on the thread, in order; `at`: ms on the clock of the page, `long`: ms @typedef {{ name: string, ph: string, at: number, long: number, id?: string, args?: any }} Event */

const ZERO = 'rig:zero';

/** the part of the browser that hands the pictures of a page on to the card: on a thread of its own */
const HANDS_ON = 'PipelineReporter';

/**
 * @param {import('./lib.mjs').Stage} s @param {() => Promise<unknown>} play
 * @param {{ tasks?: boolean, witness?: boolean }} [o] `tasks`: also every single piece of work (`longestTask`), `witness`: what `presented` asks for
 * @returns {Promise<Event[]>}
 */
export async function recorded(s, play, { tasks = false, witness = false } = {}) {
  /** @type {Raw[]} */
  const seen = [];
  const take = (/** @type {{ value: any[] }} */ d) => void seen.push(...d.value);
  s.cdp.on('Tracing.dataCollected', take);
  await s.cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: `${tasks ? 'toplevel,' : ''}${witness ? 'cc,benchmark,' : ''}devtools.timeline,blink.user_timing` });
  /** @type {number} */
  let zero;
  try {
    zero = await s.eval(`performance.mark('${ZERO}').startTime`);
    await play();
    // the last pictures are still on their way to the screen
    await new Promise((done) => setTimeout(done, 200));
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
    .filter((e) => e.pid === z.pid && (e.tid === z.tid || e.name === HANDS_ON) && e.ph !== 'M')
    .sort((a, b) => a.ts - b.ts)
    .map((e) => ({ name: e.name, ph: e.ph, at: zero + (e.ts - z.ts) / 1000, long: (e.dur ?? 0) / 1000, id: e.id2?.local ?? e.id, args: e.args }));
}

/**
 * The frames of a live run with the time at which the thread had finished their pictures (`done`), and the one
 * at which they came on the screen (`came`). A frame is not over with its callbacks: what they go on with in a
 * promise, what watches the size of something, layout and paint come before the picture leaves the thread, and a
 * hold-up there keeps it from the screen like any other. The browser writes down where all of that begins and
 * ends. After that the thread is free, but the picture is not there yet: whatever holds the card up (an image
 * that is sent to it, another canvas, what is read back) holds it up as well, and nobody on the page notices.
 * The browser says of every frame by its name when its picture was shown
 * @param {Row[]} rows times on the clock of the page @param {Event[]} log @returns {Row[]}
 */
export function finished(rows, log) {
  /** @type {Map<string, number>} */
  const came = new Map();
  for (const e of log) if (e.name === 'AnimationFrame::Presentation' && e.args?.id) came.set(e.args.id, e.at);
  /** @type {{ from: number, to: number, came?: number }[]} */
  const frames = [];
  let from = NaN;
  let id = '';
  for (const e of log) {
    if (e.name === 'AnimationFrame' && e.ph === 'b') id = e.args?.id ?? '';
    if (e.name !== 'AnimationFrame::Render') continue;
    if (e.ph === 'b') from = e.at;
    else if (from <= e.at) frames.push({ from, to: e.at, came: came.get(id) }), (from = NaN), (id = '');
  }
  // the clock of the page is rounded to a tenth of a ms, and a frame of an empty page takes no longer: it is the
  // one that lies nearest. After a hold-up two frames run right behind each other, with less than two tenths
  // between them: only beginning and end together tell them apart. A frame that is not in the record keeps what
  // the page says of it
  const off = (/** @type {{ from: number, to: number } | undefined} */ f, /** @type {number} */ ran, /** @type {number} */ done) => (f ? Math.max(f.from - ran, done - f.to, 0) : Infinity);
  let i = 0;
  return rows.map((r) => {
    if (r.ran === undefined || r.done === undefined) return r;
    while (i + 1 < frames.length && off(frames[i + 1], r.ran, r.done) <= off(frames[i], r.ran, r.done)) i++;
    const f = frames[i];
    return f && f.from < r.done + 0.5 && f.to > r.ran - 0.5 ? { ...r, done: Math.max(f.to, r.done), ...(f.came === undefined ? {} : { came: f.came }) } : r;
  });
}

/** when the record of a run began @param {Event[]} log @returns {number} ms on the clock of the page */
export const began = (log) => log.find((e) => e.name === ZERO)?.at ?? NaN;

/**
 * When whole new pictures of the page came on the screen, as the part of the browser says that hands them on:
 * a record of its own, kept for its own count of lost pictures, and nothing the rows are read from
 * @param {Event[]} log of a run with `witness` @returns {number[]} ms on the clock of the page
 */
export function presented(log) {
  /** @type {Map<string | undefined, Event>} */
  const open = new Map();
  /** @type {number[]} */
  const on = [];
  // one ends in the same moment in which the next one of the same name begins
  for (const e of log.filter((x) => x.name === HANDS_ON).sort((a, b) => a.at - b.at || (a.ph === 'e' ? -1 : 1))) {
    if (e.ph === 'b') open.set(e.id, e);
    if (e.ph !== 'e') continue;
    const of = open.get(e.id)?.args;
    open.delete(e.id);
    if ((of?.frame_reporter ?? of?.chrome_frame_reporter)?.state === 'STATE_PRESENTED_ALL') on.push(e.at);
  }
  return on.sort((a, b) => a - b);
}

/**
 * @param {Event[]} log of a run with `tasks` @param {number} from ms after its beginning @param {number} to
 * @returns {{ task: number, what: string, waited: number }} ms; NaN when there is no record
 */
export function longestTask(log, from, to) {
  const zero = began(log);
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
