/** scripts/turn-check: how it reads the time of a picture, and from when a gesture counts. */
import { describe, expect, it } from 'vitest';
import type { Row } from '../../../scripts/turn-check/lib.mjs';
import { longestWait, owed, shown, timed, tug } from '../../../scripts/turn-check/motion.mjs';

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
/** forty moments, all over the time between two beats */
const moments = Array.from({ length: 40 }, (_, i) => 700 + i * 5.3);

describe('the time between two pictures', () => {
  it('catches every hold-up of 42 ms, although the time told with the frames looks whole in many of them', () => {
    const all = moments.map((at) => pull({ held: [[at, 42]] }));
    expect(all.filter((r) => wait(r) <= 20)).toHaveLength(0);
    // read by the time of the frames alone: that is how they slipped through
    expect(all.filter((r) => Math.max(...r.map((x) => x.gap)) < 17).length).toBeGreaterThan(10);
  });
  it('catches every hold-up of 34 ms, and of 25 ms those that cost a picture', () => {
    expect(moments.map((at) => wait(pull({ held: [[at, 34]] }))).filter((w) => w <= 20)).toHaveLength(0);
    const short = moments.map((at) => pull({ held: [[at, 25]] }));
    const lost = short.filter((r) => r.some((x) => x.done! - x.t > BEAT));
    expect(lost.length).toBeGreaterThan(10);
    expect(lost.length).toBeLessThan(moments.length);
    expect(short.filter((r) => wait(r) > 20)).toEqual(lost);
  });
  it('does not mind when a frame begins late within its own beat', () => {
    expect(wait(pull({}))).toBe(16.7);
    expect(wait(pull({ start: (n) => (n * 7.3) % 14 }))).toBe(16.7);
    expect(wait(pull({ held: [[720, 12]] }))).toBe(16.7);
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
