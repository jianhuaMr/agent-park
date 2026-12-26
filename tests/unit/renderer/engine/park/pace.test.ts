import { describe, expect, it } from 'vitest';
import { Breath, Pace } from '../../../../../src/renderer/src/engine/park/view/pace';

/** a card that needs `fix + full * share²` ms a picture, on a display of `hz`; the shares and gaps seen */
function run(p: Pace, hz: number, fix: number, full: number, n: number): { gaps: number[]; shares: number[] } {
  const [gaps, shares] = [[] as number[], [] as number[]];
  const v = 1000 / hz;
  for (let i = 0; i < n; i++) {
    const cost = fix + full * p.share ** 2;
    const gap = Math.max(1, Math.ceil(cost / v - 1e-9)) * v;
    p.next(gap / 1000, 'park');
    gaps.push(gap);
    shares.push(p.share);
  }
  return { gaps, shares };
}
const late = (g: number[], hz: number): number => g.filter((x) => x > 1100 / hz).length;

describe('the pace of the pictures', () => {
  it('leaves the picture alone as long as it is on time, on every display', () => {
    for (const hz of [60, 75, 120, 144, 240]) {
      const p = new Pace();
      const { shares } = run(p, hz, 1, 2, 400);
      expect(Math.min(...shares)).toBe(1);
      expect(p.refresh).toBeCloseTo(1 / hz, 4);
    }
  });

  it('is not alarmed by a late picture now and then', () => {
    const p = new Pace();
    for (let i = 0; i < 600; i++) p.next(i % 12 ? 1 / 60 : 2 / 60, 'park');
    expect(p.share).toBe(1);
  });

  it('does something about it when one picture in six or seven is late, for as long as that lasts', () => {
    // a card that is at its limit, and has something else to do now and then
    const p = new Pace();
    let late = 0;
    for (let i = 0; i < 240; i++) {
      const cost = 15.5 * p.share ** 2 + (i % 13 === 5 || i % 13 === 11 ? 2 : 0);
      const gap = Math.ceil(cost / (1000 / 60));
      if (gap > 1) late++;
      p.next(gap / 60, 'park');
    }
    // without: 37
    expect(late).toBeLessThan(12);
    // so little that nobody sees it
    expect(p.share).toBeGreaterThan(0.9);
  });

  it('takes no single short time for the display', () => {
    const p = new Pace();
    let least = 1;
    // a stumble: one picture late, the next right after it; and times no display has
    for (let i = 0; i < 1200; i++) {
      p.next(i % 9 === 3 ? 1 / 38 : i % 9 === 4 ? 1 / 140 : 1 / 60, 'park');
      if (i % 50 === 0) for (let k = 0; k < 8; k++) p.next(1e-6, 'park');
      least = Math.min(least, p.share);
    }
    expect(least).toBe(1);
    expect(p.refresh).toBeCloseTo(1 / 60, 3);
  });

  it('gives up pixels when it is really too slow, a little at a time, and then stays on time', () => {
    const p = new Pace();
    const { shares, gaps } = run(p, 60, 6, 16, 1800);
    let last = 1;
    for (const s of shares) {
      expect(Math.abs(s / last - 1)).toBeLessThan(0.0151);
      last = s;
    }
    expect(p.share).toBeGreaterThan(0.6);
    expect(p.share).toBeLessThan(0.85);
    // it does not keep trying what was too much
    expect(late(gaps.slice(600), 60)).toBeLessThan(0.03 * 1200);
  });

  it('comes back to all pixels when the trouble is over', () => {
    const p = new Pace();
    run(p, 60, 6, 24, 200);
    expect(p.share).toBeLessThan(0.8);
    run(p, 60, 3, 4, 900);
    expect(p.share).toBe(1);
  });

  it('never goes further down than it may, less so when the display is a fast one', () => {
    const p = new Pace();
    run(p, 60, 30, 30, 600);
    expect(p.share).toBeCloseTo(0.4, 6);
    const q = new Pace();
    run(q, 240, 1, 2, 60);
    let least = 1;
    for (const s of run(q, 240, 8, 3, 900).shares) least = Math.min(least, s);
    expect(least).toBeGreaterThanOrEqual(0.7);
  });

  it('takes the display as it is after the window went to a slower one', () => {
    const p = new Pace();
    run(p, 144, 1, 2, 200);
    // a hand that only holds it, for a moment: nothing is drawn, and the display shows its own time
    for (let i = 0; i < 3; i++) p.next(1 / 60, 'nothing');
    expect(p.refresh).toBeCloseTo(1 / 60, 6);
    expect(Math.min(...run(p, 60, 1, 2, 600).shares)).toBe(1);
    // without that it takes a while, and loses nothing for good
    const q = new Pace();
    run(q, 144, 1, 2, 200);
    run(q, 60, 1, 2, 2400);
    expect(q.refresh).toBeCloseTo(1 / 60, 3);
    expect(q.share).toBe(1);
  });
});

describe('time for the rest of the window', () => {
  it('a card that keeps up is left alone, also after a hitch', () => {
    const b = new Breath();
    for (const by of [0, 0.02, 0.09]) b.late(by);
    expect([b.behind, b.free(0)]).toEqual([false, true]);
    // one picture came late, but the card is quick with the next one: that was something else
    b.late(0.3);
    expect(b.behind).toBe(true);
    b.painted(1000, () => true);
    expect(b.free(1001)).toBe(false);
    expect(b.look(1016)).toBe(true);
    expect([b.behind, b.free(1016)]).toEqual([false, true]);
  });

  it('a card that is far behind rests after a picture for as long as that one took, and a second at most', () => {
    for (const [took, rest] of [[80, 80], [400, 400], [3000, 1000]] as const) {
      const b = new Breath();
      b.late(0.5);
      let there = false;
      b.painted(1000, () => there);
      expect(b.look(1000 + took - 1)).toBe(false);
      expect(b.free(1000 + took - 1)).toBe(false);
      there = true;
      expect(b.look(1000 + took)).toBe(true);
      expect(b.free(1000 + took + rest - 1)).toBe(false);
      expect(b.free(1000 + took + rest)).toBe(true);
      expect(b.behind).toBe(true);
    }
  });

  it('a card that never answers is not waited for without end', () => {
    const b = new Breath();
    b.late(0.5);
    b.painted(0, () => false);
    expect(b.look(3999)).toBe(false);
    expect(b.look(4000)).toBe(true);
    expect(b.free(5000)).toBe(true);
  });
});

describe('without a graphics card', () => {
  it('two pictures in a row that take tenths of a second: the least at once; a single one is a stumble', () => {
    const p = new Pace();
    p.begin();
    for (let i = 0; i < 20; i++) p.next(1 / 60, 'park');
    p.next(0.3, 'park');
    expect(p.share).toBeGreaterThan(0.95);
    for (let i = 0; i < 20; i++) p.next(1 / 60, 'park');
    expect(p.share).toBeGreaterThan(0.8);
    expect(p.crawls).toBe(false);
    p.next(0.3, 'park');
    p.next(0.3, 'park');
    expect([p.share, p.crawls]).toEqual([0.4, true]);
    for (let i = 0; i < 4; i++) p.next(1 / 60, 'park');
    expect(p.crawls).toBe(false);
  });
  it('a long one and a short one in turn are as slow; a card that makes twenty a second is not', () => {
    const [a, b] = [new Pace(), new Pace()];
    for (let i = 0; i < 8; i++) {
      a.next(i % 2 ? 0.01 : 0.22, 'park');
      b.next(0.05, 'park');
    }
    expect([a.crawls, b.crawls]).toEqual([true, false]);
    expect(b.share).toBeGreaterThan(0.85);
  });
  it('one at the end of a movement and one at the start of the next are not in a row', () => {
    const p = new Pace();
    p.begin();
    p.next(0.3, 'park');
    p.begin();
    p.next(0.3, 'park');
    expect(p.share).toBeGreaterThan(0.95);
  });
});
