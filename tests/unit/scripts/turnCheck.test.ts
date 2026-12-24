/** scripts/turn-check: how it reads the time of a picture, and from when a gesture counts. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { Stage, type Row } from '../../../scripts/turn-check/lib.mjs';
import { worst } from '../../../scripts/turn-check/limits.mjs';
import { longestWait, owed, shown, timed, tug } from '../../../scripts/turn-check/motion.mjs';
import { judge } from '../../../scripts/turn-check/run.mjs';
import { SCENES } from '../../../scripts/turn-check/scenes.mjs';
import { atLeast, finished, Incomplete, missing, presented, type Event } from '../../../scripts/turn-check/trace.mjs';

const BEAT = 1000 / 60;
/** the browser tells the time of a frame in tenths of a ms */
const tenth = (ms: number): number => Math.round(ms * 10) / 10;

interface Page {
  ms?: number;
  /** the thread stands still: from when, how long */
  held?: [number, number][];
  /** ms after the beat at which the callbacks of frame `n` begin, and how long they take */
  start?: (n: number) => number;
  work?: number;
  /** inputs, when, and how long each of them is on its way to a page whose thread is free */
  heard?: [string, number, number?][];
  /** does the island stand further on with this frame? */
  turns?: (t: number) => boolean;
}
/**
 * Frames as a browser at 60 hands them out. One that waits behind something else runs late and keeps the
 * time of its beat; then comes the newest beat that has begun meanwhile, and the ones between are never told.
 */
function frames({ ms = 1500, held = [], start = () => 0.5, work = 0.6, heard = [], turns = () => true }: Page): Row[] {
  const rows: Row[] = [];
  const free = (t: number): number => held.reduce((at, [from, long]) => (at >= from && at < from + long ? from + long : at), t);
  let yaw = 0;
  let told = 0;
  for (let k = 0, over = 0, n = 0; k * BEAT < ms; n++) {
    const t = k * BEAT;
    const ran = free(Math.max(over + 0.3, t + start(n)));
    const done = free(ran + work);
    if (turns(t)) yaw += 1;
    const news = heard.slice(told).filter(([, at, way = 0]) => at + way < ran);
    told += news.length;
    rows.push({ t: tenth(t), gap: rows.length ? tenth(t) - rows[rows.length - 1]!.t : 0, ran, done, heard: news.length ? news.map(([what, at]) => [what, at]) : null, painted: turns(t), yaw, pitch: 34, scale: 1, x: 0, y: 0, cpu: work, gpu: 1, presents: 1, draws: 1, commits: 0, asked: 1, heavy: null, said: null });
    over = done;
    k = Math.max(k + 1, Math.floor(done / BEAT));
  }
  return timed(rows);
}
/** a drag from its first px on, the hand moves to the end */
const pull = (o: Page): Row[] => frames({ ...o, heard: [['px', 95]], turns: (t) => t >= 95 });
const wait = (rows: Row[]): number => longestWait(rows, [{ after: owed(rows, 'px'), sure: 1400 }]);
/**
 * What somebody sees who looks at the screen and knows nothing of frames: at every beat it takes the last
 * picture that is finished by then, `before` ms before it: the browser has to take it over. The longest time
 * it shows one and the same, in beats
 */
function sameFor(rows: Row[], before: number): number {
  let [longest, same, was] = [0, 0, -1];
  for (let k = 12; k * BEAT < 1400; k++) {
    const n = rows.filter((r) => r.painted && r.done! + before <= k * BEAT).length;
    same = n === was ? same + 1 : 1;
    was = n;
    longest = Math.max(longest, same);
  }
  return longest;
}
/** forty moments, all over the time between two beats */
const moments = Array.from({ length: 40 }, (_, i) => 700 + i * 5.3);

describe('the time between two pictures', () => {
  it('catches every hold-up of 42 ms, although the time told with the frames looks whole in many of them', () => {
    const all = moments.map((at) => pull({ held: [[at, 42]] }));
    expect(all.filter((r) => wait(r) <= 20)).toHaveLength(0);
    // read by the time of the frames alone: that is how they slipped through
    expect(all.filter((r) => Math.max(...r.map((x) => x.gap)) < 17).length).toBeGreaterThan(10);
  });
  it('catches every hold-up of 34 ms, and of any length those after which the screen shows the same picture for longer', () => {
    expect(moments.map((at) => wait(pull({ held: [[at, 34]] }))).filter((w) => w <= 20)).toHaveLength(0);
    let [lost, whole] = [0, 0];
    for (let ms = 1; ms <= 60; ms += 1.5) for (const at of moments) {
      const r = pull({ held: [[at, ms]] });
      // the time of a frame is told in tenths of a ms: a picture that is ready so close to the edge can be read either way
      const [n, most] = [sameFor(r, 1.1), sameFor(r, 1.3)];
      if (n > 1) lost++;
      if (most === 1) whole++;
      // the rows never say less than the screen shows, and never say that something is lost when nothing is
      if (n > 1 || most === 1) expect(wait(r) > 20, `${ms} ms at ${at}: ${wait(r)} ms, the screen shows one picture for ${n} beats`).toBe(n > 1);
      expect(wait(r)).toBeGreaterThan(n * BEAT - 1);
    }
    expect(Math.min(lost, whole)).toBeGreaterThan(300);
    expect(1600 - lost - whole).toBeLessThan(30);
  });
  it('does not mind when a frame begins late within its own beat', () => {
    expect(wait(pull({}))).toBe(16.7);
    expect(wait(pull({ start: (n) => (n * 7.3) % 14 }))).toBe(16.7);
    expect(wait(pull({ held: [[720, 12]] }))).toBe(16.7);
  });
  it('knows that a picture that is ready only just before the beat does not make it', () => {
    const at = (after: number): number => Math.max(...timed([0, 1, 2, 3].map((n) => ({ t: n * BEAT, ran: n * BEAT + 0.2, done: n * BEAT + (n === 2 ? after : 1) }) as Row)).map((r) => r.wait!));
    expect(at(15.4)).toBe(16.7);
    expect(at(15.7)).toBe(33.3);
  });
  it('counts two pictures within one beat as one', () => {
    // the frame that waited is finished after the beat of the next one, which lies over it at once
    const r = pull({ held: [[701, 30]] });
    const late = r.findIndex((x) => x.done! - x.t > BEAT);
    expect(r[late]!.seen).toBeCloseTo(r[late + 1]!.seen!, 0);
    const whole = shown(pull({}), [{ after: 83.3, sure: 1400, end: 1400 }]);
    expect(shown(r, [{ after: 83.3, sure: 1400, end: 1400 }]).made).toBe(whole.made - 1);
  });
  it('tells whole beats without the tenth of a ms the clock is off', () => {
    const r = pull({ held: [[701, 46]] });
    expect(Math.max(...r.map((x) => x.wait!))).toBe(50);
  });
  it('leaves rows of the own clock of the rig as they are', () => {
    const r = Array.from({ length: 60 }, (_, i) => ({ t: (i * 1000) / 144, gap: 1000 / 144, painted: true, yaw: i }) as Row);
    expect(shown(r, [{ from: 50, sure: 400 }]).longest).toBeCloseTo(1000 / 144, 1);
  });
});

describe('when a frame is finished', () => {
  const row = (t: number, ran = t + 0.4): Row => ({ t, ran, done: ran + 0.8 }) as Row;
  const mark = (ph: string, at: number): Event => ({ name: 'AnimationFrame::Render', ph, at, long: 0 });
  /** the browser says of a frame when it began and when it was laid out and painted */
  const frame = (from: number, to: number): Event[] => [mark('b', from), { name: 'UpdateLayoutTree', ph: 'X', at: to - 0.2, long: 0.1 }, mark('e', to)];
  const done = (rows: Row[], log: Event[]): number[] => finished(rows, log).map((r) => Math.round(r.done! * 10) / 10);
  it('is over when the page is laid out and painted, not with its callbacks', () => {
    // the second frame goes on for 22 ms in a promise; the third one runs late, and right within its own beat
    const rows = [row(0), row(16.7), row(33.3, 40.2)];
    const log = [...frame(0.3, 1.6), ...frame(17, 39.9), ...frame(40.1, 41.7)];
    expect(done(rows, log)).toEqual([1.6, 39.9, 41.7]);
    expect(timed(rows).map((r) => Math.round(r.wait!))).toEqual([0, 17, 17]);
    expect(timed(finished(rows, log)).map((r) => Math.round(r.wait!))).toEqual([0, 33, 17]);
  });
  it('takes nothing from another frame, and nothing without a record', () => {
    const rows = [row(0), row(16.7), row(33.3)];
    expect(done(rows, [...frame(0.3, 1.6), ...frame(33.6, 34.8)])).toEqual([1.6, 17.9, 34.8]);
    expect(done(rows, [])).toEqual([1.2, 17.9, 34.5]);
    // the record begins in the middle of a frame, or before the first one that is told
    expect(done(rows, [mark('e', 0.9), ...frame(17, 18.2)])).toEqual([1.2, 18.2, 34.5]);
    expect(done(rows, [...frame(-16.3, -15), ...frame(0.3, 1.6)])).toEqual([1.6, 17.9, 34.5]);
  });
  it('leaves rows of the own clock of the rig alone', () => {
    const rows = [{ t: 0 }, { t: 16.7 }] as Row[];
    expect(finished(rows, frame(0.3, 1.6))).toEqual(rows);
  });
});

describe('when a picture came on the screen', () => {
  /** a drag whose frames are all finished in time; `way`: beats from the beat of picture `n` to the screen, null: it never came */
  const drag = (way: (n: number) => number | null, turns: (t: number) => boolean = (t) => t >= 95): Row[] =>
    timed(frames({ heard: [['px', 95]], turns }).map(({ seen: _seen, wait: _wait, on: _on, ...r }, n) => {
      const w = way(n);
      return w === null ? r : { ...r, came: r.t + w * BEAT + 0.1 };
    }));
  const all = (rows: Row[]): number => Math.max(...rows.map((r) => r.wait!));
  it('says nothing of a way that is the same for all, long or short', () => {
    for (const beats of [1, 2, 3]) {
      expect(wait(drag(() => beats))).toBe(16.7);
      expect(all(drag(() => beats))).toBe(16.7);
    }
  });
  it('catches what the card holds back, although the thread was in time', () => {
    // the pictures after it wait behind it and stay late: the screen stood still once
    const once = drag((n) => (n < 40 ? 1 : 3));
    expect(wait(once)).toBe(50);
    expect(all(once)).toBe(50);
    expect(Math.max(...once.map((r) => r.gap))).toBeLessThan(17);
    expect(wait(drag((n) => (n < 70 ? 2 : 3)))).toBe(33.3);
    expect(shown(once, [{ after: owed(once, 'px'), sure: 1400 }]).worst).toBeLessThan(59.4);
  });
  it('counts a picture that never came, and does not know of the last ones', () => {
    const lost = drag((n) => (n === 40 || n === 41 ? null : 2));
    expect(wait(lost)).toBe(50);
    expect(all(lost)).toBe(50);
    expect(wait(drag((n) => (n > 80 ? null : 2)))).toBe(16.7);
    expect(wait(drag(() => null))).toBe(16.7);
  });
  it('counts from the input when the first pictures did not come', () => {
    expect(wait(drag((n) => (n === 6 || n === 7 ? null : 2)))).toBe(50);
  });
  it('keeps the worse of the two readings', () => {
    const r = timed(pull({ held: [[701, 46]] }).map(({ seen: _seen, wait: _wait, on: _on, ...x }) => ({ ...x, came: x.t + 3 * BEAT })));
    expect(wait(r)).toBe(50);
    expect(shown(r, [{ after: owed(r, 'px'), sure: 1400 }]).made).toBeLessThan(shown(drag(() => 3), [{ after: 83.3, sure: 1400 }]).made);
  });
  it('does not take a rest for a loss: a frame without a picture is told as there at once', () => {
    // a picture now and then, as in a park in which nothing is dragged
    const rest = drag((n) => (n % 6 ? 0 : 1), (t) => Math.round(t / BEAT) % 6 === 0);
    expect(all(rest)).toBe(16.7);
  });
  it('goes by the name the browser gives each frame', () => {
    const at = (name: string, ph: string, ms: number, id?: string): Event => ({ name, ph, at: ms, long: 0, args: id ? { id } : {} });
    const frame = (id: string, from: number): Event[] => [at('AnimationFrame', 'b', from - 14, id), at('AnimationFrame::Render', 'b', from), at('AnimationFrame::Render', 'e', from + 1.2)];
    const rows = [0.3, 17, 33.6].map((ran) => ({ t: ran - 0.3, ran, done: ran + 0.8 }) as Row);
    const log = [...frame('a', 0.2), ...frame('b', 16.9), ...frame('c', 33.5), at('AnimationFrame::Presentation', 'n', 33.4, 'a'), at('AnimationFrame::Presentation', 'n', 66.8, 'c')];
    expect(finished(rows, log.sort((p, q) => p.at - q.at)).map((r) => r.came)).toEqual([33.4, undefined, 66.8]);
  });
  it('finds a frame of a tenth of a ms, with a clock that is told in tenths', () => {
    // over before the page says it began, and the next one begins right after it
    const at = (name: string, ph: string, ms: number, id?: string): Event => ({ name, ph, at: ms, long: 0, args: id ? { id } : {} });
    const frame = (id: string, from: number, to: number, came: number): Event[] => [at('AnimationFrame', 'b', from, id), at('AnimationFrame::Render', 'b', from), at('AnimationFrame::Render', 'e', to), at('AnimationFrame::Presentation', 'n', came, id)];
    const rows = [16.8, 33.6, 34, 50.2].map((ran) => ({ t: ran, ran, done: ran }) as Row);
    const log = [...frame('a', 16.62, 16.71, 33), ...frame('b', 33.44, 33.52, 50), ...frame('c', 33.94, 34.01, 66), ...frame('d', 50.21, 50.3, 83)];
    expect(finished(rows, log).map((r) => r.came)).toEqual([33, 50, 66, 83]);
  });
  it('has a witness that counts whole pictures only', () => {
    const step = (id: string, ph: string, at: number, state = 'STATE_PRESENTED_ALL'): Event => ({ name: 'PipelineReporter', ph, at, long: 0, id, args: ph === 'b' ? { frame_reporter: { state } } : {} });
    expect(presented([step('1', 'b', 0), step('1', 'e', 33), step('1', 'b', 33, 'STATE_DROPPED'), step('2', 'b', 20), step('2', 'e', 50), step('1', 'e', 60)])).toEqual([33, 50]);
  });
});

describe('which frame of the record is which of the page', () => {
  it('tells two frames apart that run right behind each other after a hold-up', () => {
    // as the browser wrote it down; the page rounds to a tenth of a ms, so the second begins nearer to the end of the first
    const page = [{ t: 0, ran: 0.2, done: 0.9 }, { t: 33.4, ran: 52.4, done: 52.8 }, { t: 50, ran: 53.1, done: 53.4 }].map((r) => ({ ...r, painted: true }) as Row);
    const log = [[0.26, 0.91, 33.4], [52.434, 53.017, 83.4], [53.194, 53.588, 133.4]].flatMap(([from, to, came], n): Event[] => [
      { name: 'AnimationFrame', ph: 'b', at: from! - 0.02, long: 0, args: { id: `f${n}` } },
      { name: 'AnimationFrame::Render', ph: 'b', at: from!, long: 0 },
      { name: 'AnimationFrame::Render', ph: 'e', at: to!, long: 0 },
      { name: 'AnimationFrame::Presentation', ph: 'n', at: came!, long: 0, args: { id: `f${n}` } }
    ]);
    const rows = finished(page, log);
    expect(rows.map((r) => r.came)).toEqual([33.4, 83.4, 133.4]);
    expect(missing(rows, { lost: false })).toBe('');
    // the record of the second of them is gone: that is still seen
    expect(missing(finished(page, log.slice(0, 8)), { lost: false })).toMatch(/^2 of 2/);
  });
});

describe('a record with a hole in it', () => {
  type Told = [at: number, Event];
  /** what the page wrote down of a drag whose thread is free, and the record of the browser of it; `way`: beats from the beat of picture `n` to the screen, null: it never came */
  const drag = (way: (n: number) => number | null = () => 2, o: Page = {}): { page: Row[]; log: Told[] } => {
    const page = frames({ heard: [['px', 95]], turns: (t) => t >= 95, ...o }).map(({ seen: _seen, wait: _wait, on: _on, ...r }) => r);
    const log = page.flatMap((r, n): Told[] => {
      const w = way(n);
      const e = (name: string, ph: string, at: number): Told => [at, { name, ph, at, long: 0, id: '0x7', args: /Render/.test(name) ? {} : { id: `f${n}` } }];
      return [e('AnimationFrame', 'b', r.ran! - 0.2), e('AnimationFrame::Render', 'b', r.ran!), e('AnimationFrame::Render', 'e', r.done!), e('AnimationFrame', 'e', r.done!), ...(w === null ? [] : [e('AnimationFrame::Presentation', 'n', r.t + w * BEAT + 0.1)])];
    });
    return { page, log: log.sort((a, b) => a[0] - b[0]) };
  };
  /** what the rig makes of it when everything between two moments is gone: why it reads nothing, or the longest wait */
  const read = ({ page, log }: ReturnType<typeof drag>, from = 0, to = 0, lost = to > from): number | string => {
    const rows = finished(page, log.filter(([at]) => at < from || at >= to).map(([, e]) => e));
    return missing(rows, { lost }) || wait(timed(rows, 1700));
  };
  it('reads a whole record as ever, a picture that never came included', () => {
    expect(read(drag())).toBe(16.7);
    expect(read(drag((n) => (n === 40 || n === 41 ? null : 2)))).toBe(50);
  });
  it('knows no length of half a second that nobody saw', () => {
    // all the pictures were there; read as lost ones they were a hold-up of more than 400 ms
    expect(read(drag(), 600, 1000)).toMatch(/^2\d of \d+ frames, between 5\d\d and 9\d\d ms$/);
    const gone = finished(drag().page, drag().log.filter(([at]) => at < 600 || at >= 1000).map(([, e]) => e));
    expect(wait(timed(gone))).toBeGreaterThan(400);
  });
  it('goes by the frames of the page also when the browser does not own up to it', () => {
    expect(read(drag(), 600, 1000, false)).toMatch(/frames/);
  });
  it('does not take the news that is gone for a picture that is lost, once the browser says that it lost some', () => {
    // every frame is there, two pictures of them are not
    const d = drag((n) => (n === 40 || n === 41 ? null : 2));
    expect(missing(finished(d.page, d.log.map(([, e]) => e)), { lost: true })).toMatch(/^2 of/);
  });
  it('reads a record in which something else is gone, but every picture is there', () => {
    const d = drag((n) => (n < 40 ? 1 : 3));
    const rows = finished(d.page, d.log.map(([, e]) => e));
    expect(missing(rows, { lost: true })).toBe('');
    expect(wait(timed(rows))).toBe(50);
    // only of the work on the thread nobody could tell
    expect(missing(rows, { lost: true, tasks: true })).toMatch(/work/);
    expect(missing(rows, { lost: false, tasks: true })).toBe('');
  });
  it('lets no real loss through and makes none up, wherever the hole is and however long', () => {
    const real = [drag(), drag((n) => (n < 50 ? 1 : 3)), drag((n) => (n > 47 && n < 53 ? null : 2)), drag(() => 2, { held: [[803, 60]] })];
    const truth = real.map((d) => read(d) as number);
    expect(truth.map((x) => x > 20)).toEqual([false, true, true, true]);
    let [told, whole] = [0, 0];
    for (const [k, d] of real.entries()) for (let from = 760; from < 900; from += 1.7) for (const long of [0.3, 0.9, 2, 7, 17, 40, 130, 500]) {
      const r = read(d, from, from + long);
      if (typeof r === 'string') told++;
      else whole++, expect(r, `${long} ms gone from ${from}`).toBe(truth[k]);
      // when it does not own up to it, a small hole may still look like a lost picture, never the other way round
      const q = read(d, from, from + long, false);
      if (typeof q === 'number') expect(q).toBeGreaterThanOrEqual(truth[k]!);
    }
    expect(Math.min(told, whole)).toBeGreaterThan(300);
  });
  it('takes the beginning of one frame and the end of another for no frame', () => {
    const d = drag();
    // the end of one, and everything up to the beginning of the callbacks of the third after it
    const [a, b] = [d.page[40]!, d.page[43]!];
    const rows = finished(d.page, d.log.filter(([at]) => at < a.done! || at > b.ran!).map(([, e]) => e));
    expect(rows.flatMap((r, i) => (r.told ? [] : [i]))).toEqual([40, 41, 42, 43]);
    expect(rows[40]!.done).toBe(a.done);
  });
  it('knows that a picture did not come when the record goes on for long enough without it', () => {
    // the card stands still from 1100 ms on, until the end of the record and beyond
    const d = drag((n) => (n > 66 ? null : 2));
    expect(read(d)).toBeGreaterThan(250);
    // the last ones may still be on their way
    const rows = finished(d.page, d.log.map(([, e]) => e));
    expect(wait(timed(rows, 1130))).toBe(16.7);
  });
  /** what is told of the length of a wait when everything between two moments is gone */
  const least = ({ page, log }: ReturnType<typeof drag>, from: number, to: number): number => atLeast(finished(page, log.filter(([at]) => at < from || at >= to).map(([, e]) => e)), 1700);
  it('tells the hold-up that its whole parts show, whether the thread or the card was the cause', () => {
    /** the card keeps the four pictures after picture `n` until the fifth is there */
    const card = (n: number): ReturnType<typeof drag> => drag((k) => (k > n && k < n + 5 ? n + 7 - k : 2));
    // before the hole, and after it
    expect(least(card(24), 900, 1300)).toBe(83.3);
    expect(least(card(80), 600, 900)).toBe(83.3);
    // nothing is said of what lies in the hole itself …
    expect(least(card(24), 300, 700)).toBe(16.7);
    // … unless it was the thread: the page has written that down by itself
    const thread = drag(() => 2, { held: [[803, 60]] });
    expect(wait(timed(thread.page))).toBe(50);
    expect(least(thread, 760, 900)).toBe(50);
  });
  it('never tells of a wait longer than any there was, wherever the hole is and however long', () => {
    const real = [drag(), drag((n) => (n < 50 ? 1 : 3)), drag((n) => (n > 47 && n < 53 ? null : 2)), drag(() => 2, { held: [[803, 60]] })];
    let shown = 0;
    for (const [k, d] of real.entries()) {
      const truth = Math.max(...timed(finished(d.page, d.log.map(([, e]) => e)), 1700).slice(1).map((r) => r.wait!));
      expect(truth > 20).toBe(k > 0);
      for (let from = 700; from < 960; from += 1.7) for (const long of [0.3, 0.9, 2, 7, 17, 40, 130, 500]) {
        const n = least(d, from, from + long);
        expect(n, `${long} ms gone from ${from}`).toBeLessThanOrEqual(truth);
        if (k && n > 20) shown++;
      }
    }
    expect(shown).toBeGreaterThan(300);
  });
  it('is nothing at all without a single picture', () => {
    expect(read(drag(() => null))).toMatch(/does not say/);
    expect(missing(finished(drag().page, []), { lost: false })).toMatch(/frames/);
  });
});

describe('from when a gesture counts', () => {
  const key = (late: number): Row[] => frames({ heard: [['Home', 201]], turns: (t) => t > 201 + late && t < 900 });
  const gap = (r: Row[], what = 'Home'): number => longestWait(r, [{ after: owed(r, what) }]);
  it('owes a picture in the very first frame after the input', () => {
    expect(gap(key(0))).toBe(16.7);
    expect(gap(key(17))).toBe(33.3);
    expect(gap(key(300))).toBeGreaterThan(300);
  });
  it('is no reading when nobody heard the input, or when it brought no picture', () => {
    expect(gap(key(0), 'wheel')).toBeNaN();
    expect(gap(frames({ heard: [['Home', 201]], turns: () => false }))).toBeNaN();
    expect(gap(frames({ heard: [['Home', 201]], turns: (t) => t < 150 }))).toBeNaN();
  });
  it('counts what an input lay there unheard', () => {
    // pressed right after the thread had stopped listening, for eight beats
    const r = frames({ held: [[202, 133]], heard: [['Home', 203]], turns: (t) => t > 199 });
    expect(gap(r)).toBeGreaterThan(130);
  });
  it('counts a hold-up between the input and the frame that hears it, also when a late frame came in between', () => {
    const r = frames({ held: [[202, 42]], heard: [['Home', 210, 34.5]], turns: (t) => t > 230 });
    expect(r.find((x) => x.heard)!.t).toBeCloseTo(233.3, 1);
    expect(gap(r)).toBe(33.3);
  });
  it('leaves out the way of the browser itself: a step of the wheel comes beats later to a page that is free', () => {
    const r = frames({ heard: [['wheel', 201, 40]], turns: (t) => t > 242 });
    expect(gap(r, 'wheel')).toBe(16.7);
  });
  it('misses the first 95 ms of a pull that bring nothing', () => {
    const r = frames({ heard: [['px', 105]], turns: (t) => t > 195 });
    expect(wait(r)).toBeGreaterThan(90);
  });
  it('has a hand that goes its first px at once', () => {
    expect(tug(0)).toBe(0);
    expect(tug(4)).toBeGreaterThan(1);
    expect(tug(30)).toBe(8);
    expect(tug(900)).toBe(8);
  });
});

describe('pictures a second', () => {
  const going = { sure: 5900 };
  const read = (o: Page): ReturnType<typeof shown> => {
    const r = pull({ ms: 6000, ...o });
    return shown(r, [{ after: owed(r, 'px'), ...going }]);
  }
  it('is that of the worst second: one hold-up in six seconds is not lost in the mean', () => {
    const [good, bad] = [read({}), read({ held: [[3003, 42]] })];
    expect(good.worst).toBeCloseTo(60, 1);
    expect((1000 * bad.made) / bad.time).toBeGreaterThan(59.4);
    expect(bad.worst).toBeLessThan(59.4);
  });
  it('counts the end of a movement that stops before the hand does', () => {
    const r = frames({ ms: 3000, heard: [['px', 95]], turns: (t) => t >= 95 && t < 2000 });
    expect(shown(r, [{ after: owed(r, 'px'), sure: 2500 }]).worst).toBeLessThan(40);
  });
  it('takes a movement shorter than a second as a whole', () => {
    const r = frames({ heard: [['px', 95]], turns: (t) => t >= 95 && t < 600 });
    expect(shown(r, [{ after: owed(r, 'px') }]).worst).toBeCloseTo(60, 0);
  });
});

describe('a scene that breaks off', () => {
  /** the row `big.move` of a scene that tells it once for each of its three pages */
  const told = async (pages: (number | Error)[]) => {
    const [was, pictures] = [SCENES.large!, mkdtempSync(join(tmpdir(), 'turn-check-'))];
    SCENES.large = async ({ say }) => {
      for (const p of pages) if (typeof p === 'number') say('big.move', p, 'a page');
      else throw p;
    };
    try {
      const found = await judge({} as Browser, { main: '', scenes: ['large'], pictures });
      expect(found).toHaveLength(1);
      return found[0]!;
    } finally {
      SCENES.large = was;
      rmSync(pictures, { recursive: true, force: true });
    }
  };
  const hole = new Incomplete('record incomplete: 9 of 58 frames');
  it('passes with three good pages, and the worst of them stands', async () => {
    expect(await told([60, 59.9, 60])).toMatchObject({ value: 59.9, ok: true });
    expect(await told([60, 31, 60])).toMatchObject({ value: 31, ok: false });
  });
  it('is not passed on the first page when the record of the second has a hole', async () => {
    expect(await told([60, hole])).toEqual({ id: 'big.move', value: NaN, note: 'record incomplete: 9 of 58 frames; until then 60', ok: false });
    expect(await told([hole])).toEqual({ id: 'big.move', value: NaN, note: 'record incomplete: 9 of 58 frames', ok: false });
  });
  it('nor when it broke off for another reason, or told nothing at all', async () => {
    expect(await told([60, new Error('the page is gone')])).toEqual({ id: 'big.move', value: NaN, note: 'the scene broke off; until then 60', ok: false });
    expect(await told([])).toMatchObject({ value: NaN, note: 'not measured', ok: false });
  });
  it('and a loss that was read before stays the loss it was', async () => {
    expect(await told([31, hole])).toEqual({ id: 'big.move', value: 31, ok: false, note: 'a page; then record incomplete: 9 of 58 frames' });
  });
  it('and one is not replaced by a page on which nothing could be read', async () => {
    expect(await told([31, NaN, 60])).toMatchObject({ value: 31, ok: false });
    expect(await told([NaN, 31, 60])).toMatchObject({ value: 31, ok: false });
    expect(await told([60, NaN, 60])).toMatchObject({ value: NaN, ok: false });
    expect(worst('gap.max', [16.7, 150, NaN])).toBe(150);
    expect(worst('gap.max', [16.7, NaN])).toBeNaN();
    expect(worst('gap.max', [16.7, 16.6])).toBe(16.7);
    expect(worst('gap.max', [])).toBeNaN();
  });
  it('and so does one of a scene that tells its rows only after all of its pages', async () => {
    // the scene of the guests as it is, on pages that are made up: the record of the second one has a hole
    const guests = async (held: [number, number][]) => {
      const [was, pictures] = [Stage.open, mkdtempSync(join(tmpdir(), 'turn-check-'))];
      let opened = 0;
      Stage.open = (async () => {
        const n = ++opened;
        const live = async (): Promise<Row[]> => {
          if (n === 2) throw hole;
          return frames({ ms: 3700, held, heard: [['px', 95]], turns: (t) => t >= 95 });
        };
        return { errors: [], log: [], empty: async () => ({ x: 0, y: 0 }), box: async () => ({ x: 0, y: 0, w: 1000, h: 800 }), eval: async () => undefined, close: async () => undefined, live };
      }) as unknown as typeof Stage.open;
      try {
        return (await judge({} as Browser, { main: '', scenes: ['guests'], pictures })).find((f) => f.id === 'guests.gap')!;
      } finally {
        Stage.open = was;
        rmSync(pictures, { recursive: true, force: true });
      }
    };
    const lost = await guests([[803, 150]]);
    expect(lost.ok).toBe(false);
    expect(lost.value).toBeGreaterThan(140);
    expect(lost.note).toMatch(/^1 of three pages: 1[45678]\d\.\d; then record incomplete: 9 of 58 frames$/);
    expect(await guests([])).toEqual({ id: 'guests.gap', value: NaN, ok: false, note: 'record incomplete: 9 of 58 frames; until then 16.7' });
  });
});
