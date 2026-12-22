/** The browser's own record of its main thread: how long the longest single piece of work was. */
import { max } from './motion.mjs';

/**
 * @param {import('./lib.mjs').Stage} s
 * @param {(from: () => Promise<unknown>, to: () => Promise<unknown>) => Promise<void>} play calls `from` where the record begins to count and `to` where it ends
 * @param {number} [lead] ms after `from` that are left out
 * @returns {Promise<{ task: number, what: string, waited: number }>} ms; NaN when there is no record
 */
export async function traced(s, play, lead = 0) {
  /** @type {{ name: string, ph: string, ts: number, dur?: number, pid: number, tid: number, args?: { name?: string } }[]} */
  const seen = [];
  const take = (/** @type {{ value: any[] }} */ d) => void seen.push(...d.value);
  s.cdp.on('Tracing.dataCollected', take);
  await s.cdp.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'toplevel,devtools.timeline,blink.user_timing' });
  await play(() => s.eval("performance.mark('rig:from')"), () => s.eval("performance.mark('rig:to')"));
  const over = new Promise((done) => s.cdp.once('Tracing.tracingComplete', () => done(0)));
  await s.cdp.send('Tracing.end');
  await over;
  s.cdp.off('Tracing.dataCollected', take);
  const a = seen.find((e) => e.name === 'rig:from');
  const b = seen.find((e) => e.name === 'rig:to');
  const mine = a && b ? seen.filter((e) => e.pid === a.pid && e.tid === a.tid && e.ph === 'X' && e.ts > a.ts + lead * 1000 && e.ts < b.ts) : [];
  // The piece of work that makes a picture ends with a wait: the browser takes the finished page over at
  // the next beat of the screen, and until then the thread stands still. That is counted neither here
  // nor by the eye (16.9 ms with nobody coming in at all, 1.6 of them work): of that piece only what
  // happens in it counts. Page code that waits for the card (a picture read back) is inside and stays in
  const inner = mine.filter((e) => !/RunTask$/.test(e.name)).sort((p, q) => p.ts - q.ts);
  /** @param {typeof mine[number]} t ms */
  const worked = (t) => {
    const end = t.ts + (t.dur ?? 0);
    if (!/BeginMainFrame/.test(JSON.stringify(t.args ?? {}))) return (t.dur ?? 0) / 1000;
    let sum = 0;
    let to = t.ts;
    for (const e of inner) {
      if (e.ts < t.ts || e.ts > end) continue;
      const stop = Math.min(end, e.ts + (e.dur ?? 0));
      if (stop > to) sum += stop - Math.max(to, e.ts);
      to = Math.max(to, stop);
    }
    return sum / 1000;
  };
  // one and the same piece is written down under two names, only one of them says where it comes from
  const tasks = mine.filter((e) => e.name === 'ThreadControllerImpl::RunTask').map((e) => ({ e, ms: worked(e) })).sort((p, q) => q.ms - p.ms);
  const work = tasks[0]?.e;
  const inside = work && inner.filter((e) => e.ts >= work.ts && e.ts <= work.ts + (work.dur ?? 0)).sort((p, q) => (q.dur ?? 0) - (p.dur ?? 0))[0];
  return { task: tasks[0]?.ms ?? NaN, what: inside?.name ?? '', waited: max(tasks.map((x) => (x.e.dur ?? 0) / 1000 - x.ms)) };
}
