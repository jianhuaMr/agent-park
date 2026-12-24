/** The card of the group photo: what it says, what it never says, and where things stand. */
import { describe, expect, it } from 'vitest';
import { cardText, layoutCard, PHOTO_H, PHOTO_W, photoName, type CardText } from '../../../../src/renderer/src/ui/lib/photoCard';

const at = new Date(2026, 0, 31, 23, 59).getTime();
/** wide letters count double, about like a real font */
const measure = (t: string, size: number, weight: number): number =>
  [...t].reduce((w, c) => w + (c > '\u2e80' ? 1 : 0.55), 0) * size * (weight === 700 ? 1.08 : 1);

describe('the words', () => {
  it('the local date and the count, in the language of the app', () => {
    expect(cardText('zh-CN', at, 7)).toEqual({ date: '2026年1月31日', count: { before: '今天完成 ', n: '7', after: ' 件' } });
    expect(cardText('en', at, 28)).toEqual({ date: 'January 31, 2026', count: { before: '', n: '28', after: ' finished today' } });
  });

  it('no line when the count is not known, 0 or nonsense', () => {
    for (const n of [undefined, 0, -1, 1.5, Number.NaN, Infinity]) expect(cardText('zh-CN', at, n).count, String(n)).toBeNull();
  });

  it('the name for the file', () => {
    expect(photoName('zh-CN', at)).toBe('合影 2026-01-31');
    expect(photoName('en', at)).toBe('Group photo 2026-01-31');
  });
});

describe('the layout', () => {
  const texts: [string, CardText][] = [
    ['zh 7', cardText('zh-CN', at, 7)],
    ['zh none', cardText('zh-CN', at, undefined)],
    ['en 28', cardText('en', at, 28)],
    ['very long', { date: 'x'.repeat(60), count: { before: 'y'.repeat(40), n: '12345', after: 'z'.repeat(40) } }]
  ];
  for (const [name, text] of texts) {
    for (const [w, h] of [[PHOTO_W, PHOTO_H], [600, 400]] as const) {
      it(`${name}, ${w} x ${h}: everything on the paper, nothing over the picture or over other words`, () => {
        const l = layoutCard(w, h, text, measure);
        expect(l.photo).toEqual({ x: Math.round(w * 0.05), y: Math.round(w * 0.05), w, h });
        expect(l.w).toBe(w + 2 * l.photo.x);
        const bottom = l.photo.y + l.photo.h;
        expect(l.mark.y).toBeGreaterThan(bottom);
        expect(l.mark.y + l.mark.size).toBeLessThan(l.h);
        let right = l.mark.x + l.mark.size;
        for (const r of l.runs) {
          expect(r.x).toBeGreaterThanOrEqual(right - 0.01);
          right = r.x + measure(r.text, r.size, r.weight);
          expect(l.baseline - r.size).toBeGreaterThan(bottom);
          expect(l.baseline + r.size * 0.3).toBeLessThan(l.h);
        }
        expect(right).toBeLessThanOrEqual(l.photo.x + w + 0.01);
        // the count ends where the picture ends
        if (text.count) expect(right).toBeCloseTo(l.photo.x + w, 1);
        expect(l.runs.map((r) => r.text).join('')).toBe(text.date + (text.count ? text.count.before + text.count.n + text.count.after : ''));
      });
    }
  }
});
