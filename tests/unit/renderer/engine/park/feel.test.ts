import { describe, expect, it } from 'vitest';
import { GIVE, HALF_TURN, Heavy, rubber, SMALL, Spring, TILT, TURN, type Weight } from '../../../../../src/renderer/src/engine/park/view/feel';

const DEG = Math.PI / 180;
/** px a second, over a window this wide */
const WIDE = 1424;
interface Look {
  t: number;
  /** degrees, and degrees a second */
  at: number;
  speed: number;
}
/**
 * A hand on something heavy, `hz` pictures a second: it goes `path(t)` degrees until `up`, and then
 * the thing is alone. Everything that was seen, until `until`.
 */
function pull(w: Weight, path: (t: number) => number, up: number, until: number, hz = 60): Look[] {
  const h = new Heavy(w, 0);
  const out: Look[] = [{ t: 0, at: 0, speed: 0 }];
  h.grab();
  let gone = false;
  for (let i = 1; i <= until * hz; i++) {
    const [a, b] = [(i - 1) / hz, i / hz];
    if (!gone) h.drag((path(Math.min(b, up)) - path(a)) * DEG);
    if (!gone && up <= b) {
      h.release(up - a);
      gone = true;
    }
    h.step(1 / hz);
    out.push({ t: b, at: h.at / DEG, speed: h.speed / DEG });
  }
  return out;
}
/** a hand at an even speed (degrees a second it asks for) */
const even = (v: number) => (t: number): number => v * t;
const at = (l: Look[], t: number): Look => l.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
/** a drag as people do it: a third of the window in a second */
const usual = (WIDE / 3 / WIDE) * HALF_TURN;

describe('the island in the hand', () => {
  it('moves in the very first picture, but only a little: heavy, not late', () => {
    const l = pull(TURN, even(usual), 9, 0.1);
    expect(l[1]!.at).toBeGreaterThan(0.01);
    expect(l[1]!.at).toBeLessThan(0.35 * usual / 60);
  });

  it('needs a quarter to a third of a second to its speed, and never swings', () => {
    const l = pull(TURN, even(usual), 9, 3);
    const top = Math.max(...l.map((x) => x.speed));
    const there = l.find((x) => x.speed > 0.9 * usual)!;
    expect(there.t).toBeGreaterThan(0.2);
    expect(there.t).toBeLessThan(0.36);
    expect(top).toBeLessThan(usual * 1.03);
    // the further it is behind, the more of the hand slips: a little less than asked for
    expect(l.at(-1)!.speed).toBeGreaterThan(usual * 0.96);
  });

  it('stands within 0.4 s of a hand that stops, without coming back', () => {
    const l = pull(TURN, (t) => usual * Math.min(t, 1), 9, 3);
    const end = l.at(-1)!.at;
    expect(Math.abs(end - usual)).toBeLessThan(0.03 * usual);
    for (const x of l) {
      expect(x.at).toBeLessThan(end + 0.05);
      if (x.t >= 1.4) expect(Math.abs(end - x.at)).toBeLessThan(1);
    }
  });

  it('turns half around over the whole window', () => {
    const l = pull(TURN, (t) => HALF_TURN * Math.min(t / 2.6, 1), 9, 4);
    expect(Math.abs(l.at(-1)!.at - HALF_TURN)).toBeLessThan(0.05 * HALF_TURN);
  });

  it('is not turned faster or further by a yank, and never above its ceiling', () => {
    const calm = pull(TURN, (t) => 90 * Math.min(t / 1.1, 1), 1.1, 4);
    const yank = pull(TURN, (t) => 90 * Math.min(t / 0.12, 1), 0.12, 4);
    expect(yank.at(-1)!.at).toBeLessThan(calm.at(-1)!.at);
    for (const w of [TURN, SMALL, TILT])
      for (const v of [100, 300, 2000, 20000]) for (const x of pull(w, even(v), 2, 4)) expect(Math.abs(x.speed)).toBeLessThanOrEqual(w.top + 1e-6);
    // and near it smoothly: the closer, the less it gains
    const l = pull(TURN, even(400), 9, 2);
    let last = Infinity;
    for (const x of l.slice(15).map((y, i) => y.speed - l[i + 14]!.speed)) {
      expect(x).toBeLessThanOrEqual(last + 1e-9);
      last = x;
    }
  });

  it('rolls on for a moment when let go, and stops: the faster, the longer', () => {
    let last = 0;
    for (const v of [30, usual, 80, 100]) {
      const l = pull(TURN, even(v), 1.5, 5);
      const left = at(l, 1.5);
      const end = l.at(-1)!.at;
      const still = l.find((x) => x.t > 1.5 && Math.abs(x.speed) < 0.5)!;
      expect(end - left.at).toBeGreaterThan(last);
      last = end - left.at;
      expect(last).toBeLessThan(30);
      expect(still.t - 1.5).toBeLessThan(0.9);
      if (v >= usual) expect(still.t - 1.5).toBeGreaterThan(0.6);
    }
  });

  it('is the same movement at 30, 60, 144 and 240 pictures a second, also where the hand lets go', () => {
    const path = (t: number): number => 70 * t - 18 * Math.cos(5 * t) + 18;
    const want = pull(TURN, path, 1.234, 4, 960);
    for (const hz of [30, 60, 144, 240]) {
      const l = pull(TURN, path, 1.234, 4, hz);
      for (const x of l) if (x.t > 0.5) expect(Math.abs(x.at - at(want, x.t).at), `${hz} ${x.t}`).toBeLessThan(0.35);
      expect(Math.abs(l.at(-1)!.at - want.at(-1)!.at)).toBeLessThan(hz < 60 ? 0.2 : 0.06);
    }
  });

  it('may be taken and sent anywhere at any moment, and never leaps', () => {
    for (let run = 0; run < 40; run++) {
      const h = new Heavy(TURN, 0, -0.9, 0.9);
      let [a, v] = [h.at, h.speed];
      const dice = (n: number): number => (Math.imul(run * 7919 + n * 104729, 2654435761) >>> 0) / 2 ** 32;
      for (let i = 0; i < 600; i++) {
        const d = dice(i);
        if (d < 0.02) h.grab();
        else if (d < 0.04) h.release(dice(i + 1) / 120);
        else if (d < 0.05) h.go((dice(i + 2) - 0.5) * 3);
        else if (d < 0.052) h.forget();
        h.drag((dice(i + 3) - 0.45) * 0.03);
        h.step(1 / 120);
        // no further than its speed takes it, no more speed than its pull (and an end) can give
        expect(Math.abs(h.at - a)).toBeLessThan((TURN.top * 1.02 * DEG) / 120);
        expect(Math.abs(h.speed - v)).toBeLessThan((Math.max(TURN.pull, TURN.roll * 10) * 1.05 * DEG) / 120);
        [a, v] = [h.at, h.speed];
      }
    }
  });

  it('gives at an end like rubber, and comes back', () => {
    const h = new Heavy(TILT, 0, -1, 0.2);
    h.grab();
    let last = 0;
    const steps: number[] = [];
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 90; k++) {
        if (k < 30) h.drag(0.25 / 30);
        h.step(1 / 60);
      }
      steps.push(h.at - last);
      last = h.at;
    }
    expect(h.at).toBeGreaterThan(0.2);
    expect(h.at).toBeLessThan(0.2 + GIVE.tilt.most * DEG);
    expect(steps[3]!).toBeLessThan(steps[2]! * 0.7);
    h.release();
    for (let k = 0; k < 90; k++) h.step(1 / 60);
    expect(h.at).toBe(0.2);
    expect(h.busy).toBe(false);
    // thrown at an end: caught there, a little beyond, and back
    h.set(0);
    h.grab();
    let most = 0;
    for (let k = 0; k < 200; k++) {
      if (k < 12) h.drag(0.02);
      if (k === 12) h.release();
      h.step(1 / 60);
      most = Math.max(most, h.at);
    }
    expect(most).toBeLessThan(0.2 + GIVE.tilt.most * DEG);
    expect(h.at).toBeLessThanOrEqual(0.2);
  });

  it('a click leaves it where it was', () => {
    const h = new Heavy(TURN, 1);
    h.grab();
    h.drag(0.01);
    h.step(1 / 60);
    h.forget();
    for (let k = 0; k < 60; k++) h.step(1 / 60);
    expect(h.at).toBe(1);
    expect(h.busy).toBe(false);
  });
});

describe('rubber and springs', () => {
  it('follow at first, then less and less, never further than they may', () => {
    const g = { most: 7, soft: 0.6 };
    expect(rubber(0, g)).toBe(0);
    expect(rubber(0.01, g)).toBeCloseTo(0.006, 4);
    let last = 0;
    let slope = Infinity;
    for (let d = 1; d < 400; d++) {
      const x = rubber(d, g);
      expect(x - last).toBeLessThan(slope);
      slope = x - last;
      last = x;
    }
    expect(last).toBeLessThan(7);
    expect(rubber(-30, g)).toBe(-rubber(30, g));
  });

  it('are the same at every number of pictures, and go on unbroken to a new goal', () => {
    const run = (hz: number): Spring => {
      const s = new Spring(0, 8);
      s.go(1);
      for (let i = 0; i < 0.25 * hz; i++) s.step(1 / hz, 1e-6);
      s.go(-2);
      for (let i = 0; i < 0.25 * hz; i++) s.step(1 / hz, 1e-6);
      return s;
    };
    const [a, b] = [run(60), run(1200)];
    expect(a.at).toBeCloseTo(b.at, 9);
    expect(a.speed).toBeCloseTo(b.speed, 8);
    const s = new Spring(0, 8);
    s.go(1);
    for (let i = 0; i < 12; i++) s.step(1 / 60, 1e-6);
    const { at, speed } = s;
    s.go(-3);
    s.step(1e-6, 1e-9);
    expect(s.at).toBeCloseTo(at, 5);
    expect(s.speed).toBeCloseTo(speed, 2);
    let n = 0;
    while (s.step(1 / 60, 1e-4) && n++ < 1000) expect(s.at).toBeGreaterThan(-3.0001);
    expect(s.at).toBe(-3);
    expect(n).toBeLessThan(120);
  });
});
