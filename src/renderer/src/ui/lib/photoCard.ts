/**
 * The group photo as a card to keep or to send: the picture on paper, below it the park's small
 * tree, the date and, when something was handed in today, how many pieces. No names, no projects,
 * no version: the card is passed on.
 *
 * `layoutCard` is pure (text widths come in from outside), `drawCard` needs a 2D context.
 * The count is the one day total of the whole program (docs/PARK.md): it stands on this card only,
 * never in the park, the widget or on the board (tests/unit/trust/noCounters.test.ts).
 */
import type { Locale } from '@shared/types';
import { translate } from '../../i18n';

/** the picture asked of the engine; the card around it is a little larger */
export const PHOTO_W = 2160;
export const PHOTO_H = 1440;

const PAPER = '#fffdf6';
const PAPER_EDGE = 'rgba(59, 51, 44, 0.16)';
const INK = '#3b332c';
const INK_SOFT = '#6f6557';
const LEAF = '#2c5733';
const FONT = "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";

export interface CardText {
  date: string;
  /** null: not known, or nothing yet: the line is left out */
  count: { before: string; n: string; after: string } | null;
}

/** what the card says; `finished` = `OfficeStats.today.finished` at the moment of the picture */
export function cardText(locale: Locale, at: number, finished: number | undefined): CardText {
  const date = new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(at);
  if (finished === undefined || !Number.isInteger(finished) || finished <= 0) return { date, count: null };
  const n = String(finished);
  const [before = '', after = ''] = translate(locale, 'photo.today', { n: '\u0000' }).split('\u0000');
  return { date, count: { before, n, after } };
}

/** "合影 2026-01-31": the name offered in the save dialog (the main process cleans it again) */
export function photoName(locale: Locale, at: number): string {
  const d = new Date(at);
  const two = (v: number): string => String(v).padStart(2, '0');
  return `${translate(locale, 'photo.open')} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export interface TextRun {
  text: string;
  x: number;
  size: number;
  weight: 500 | 700;
  color: string;
}
export interface CardLayout {
  w: number;
  h: number;
  photo: { x: number; y: number; w: number; h: number };
  mark: { x: number; y: number; size: number };
  /** one line for all the words */
  baseline: number;
  runs: TextRun[];
}

/** width of `text` at `size` px */
export type Measure = (text: string, size: number, weight: number) => number;

const SIDE = 0.05;
const FOOT = 0.16;
const TEXT = 0.026;
/** the number is a little larger than its words */
const NUMBER = 1.42;

export function layoutCard(photoW: number, photoH: number, text: CardText, measure: Measure): CardLayout {
  const side = Math.round(photoW * SIDE);
  const foot = Math.round(photoH * FOOT);
  const w = photoW + 2 * side;
  const h = photoH + side + foot;
  const photo = { x: side, y: side, w: photoW, h: photoH };

  const parts = (size: number): { left: number; mark: number; gap: number; date: number; count: number[] } => {
    const mark = size * 1.9;
    const gap = size * 0.5;
    const date = measure(text.date, size, 500);
    const c = text.count;
    const count = c ? [measure(c.before, size, 500), measure(c.n, size * NUMBER, 700), measure(c.after, size, 500)] : [];
    return { left: mark + gap + date, mark, gap, date, count };
  };
  // both ends on one line, a clear space between them; long words make all of it smaller
  let size = photoW * TEXT;
  let p = parts(size);
  for (let i = 0; i < 40 && p.left + p.count.reduce((a, b) => a + b, 0) + size * 2 > photoW; i++) p = parts((size *= 0.94));

  const middle = side + photoH + foot / 2;
  const baseline = Math.round(middle + size * 0.36);
  const runs: TextRun[] = [{ text: text.date, x: photo.x + p.mark + p.gap, size, weight: 500, color: INK }];
  if (text.count) {
    let x = photo.x + photoW - p.count.reduce((a, b) => a + b, 0);
    const words = [text.count.before, text.count.n, text.count.after];
    words.forEach((t, i) => {
      if (t) runs.push(i === 1 ? { text: t, x, size: size * NUMBER, weight: 700, color: LEAF } : { text: t, x, size, weight: 500, color: INK_SOFT });
      x += p.count[i]!;
    });
  }
  return { w, h, photo, mark: { x: photo.x, y: middle - p.mark / 2, size: p.mark }, baseline, runs };
}

const font = (size: number, weight: number): string => `${weight} ${size}px ${FONT}`;

/** the logo's tree, few lines (a 100 x 100 drawing) */
const CROWN = 'M31 62A17 17 0 0 1 14 40A18 18 0 0 1 30 18A21 21 0 0 1 67 13A19 19 0 0 1 88 36A17 17 0 0 1 74 62Q52 68 31 62Z';
const LIGHT = 'M18 38A15 15 0 0 1 32 22A18 18 0 0 1 62 17Q66 28 56 34Q42 44 26 44Q18 44 18 38Z';
const TRUNK = 'M46 63Q48 80 38 90Q50 86 62 90Q54 80 55 63Z';
const GRASS = 'M20 91Q50 84 82 91';

function drawMark(ctx: CanvasRenderingContext2D, m: CardLayout['mark']): void {
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.scale(m.size / 100, m.size / 100);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.4;
  const fill = (d: string, color: string): void => {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(d));
  };
  fill(TRUNK, '#a5714f');
  ctx.stroke(new Path2D(TRUNK));
  fill(CROWN, '#6fa565');
  fill(LIGHT, '#9fc985');
  ctx.stroke(new Path2D(CROWN));
  ctx.stroke(new Path2D(GRASS));
  ctx.restore();
}

/** the pen line round the picture: by hand, so not quite straight */
function frame(ctx: CanvasRenderingContext2D, r: CardLayout['photo']): void {
  const a = r.w / 1500;
  const wave = (t: number, k: number): number => Math.sin(t * 9 + k) * a * 0.6 + Math.sin(t * 23 + k * 2) * a * 0.4;
  const n = 48;
  ctx.beginPath();
  const side = (x0: number, y0: number, x1: number, y1: number, k: number): void => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const d = wave(t, k) * Math.sin(Math.PI * t);
      const x = x0 + (x1 - x0) * t + (y1 === y0 ? 0 : d);
      const y = y0 + (y1 - y0) * t + (y1 === y0 ? d : 0);
      if (k === 0 && i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };
  side(r.x, r.y, r.x + r.w, r.y, 0);
  side(r.x + r.w, r.y, r.x + r.w, r.y + r.h, 1);
  side(r.x + r.w, r.y + r.h, r.x, r.y + r.h, 2);
  side(r.x, r.y + r.h, r.x, r.y, 3);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, r.w / 720);
  ctx.strokeStyle = INK;
  ctx.stroke();
}

export function drawCard(ctx: CanvasRenderingContext2D, l: CardLayout, photo: CanvasImageSource): void {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, l.w, l.h);
  // a white page around the card must not swallow it
  const edge = Math.max(1, l.w / 1200);
  ctx.strokeStyle = PAPER_EDGE;
  ctx.lineWidth = edge;
  ctx.strokeRect(edge / 2, edge / 2, l.w - edge, l.h - edge);

  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, l.photo.x, l.photo.y, l.photo.w, l.photo.h);
  frame(ctx, l.photo);

  drawMark(ctx, l.mark);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const r of l.runs) {
    ctx.font = font(r.size, r.weight);
    ctx.fillStyle = r.color;
    ctx.fillText(r.text, r.x, l.baseline);
  }
}

/** The finished card on a canvas of its own; null: no 2D context to be had. */
export function composeCard(photo: HTMLCanvasElement, text: CardText): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const l = layoutCard(photo.width, photo.height, text, (t, size, weight) => {
    ctx.font = font(size, weight);
    return ctx.measureText(t).width;
  });
  c.width = l.w;
  c.height = l.h;
  drawCard(ctx, l, photo);
  return c;
}
