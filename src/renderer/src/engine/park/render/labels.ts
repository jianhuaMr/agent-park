/** Names and speech bubbles of the park, drawn on the page's canvas over the picture. */
import type { AttentionLevel } from '../../../../../shared/attention';
import { LEGEND_COLOR, LEGEND_INK, type LegendKey } from '../../../../../shared/legend';
import { INK } from './mesher';

export const FONT = '"PingFang SC","Microsoft YaHei UI","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';
const PAPER = '#fffdf7';

export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** a name written on the picture: ink with a paper halo, so it needs no box */
export function drawName(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, d: number, o: { muted?: boolean; bold?: boolean } = {}): LabelBox {
  const s = 12 * d;
  ctx.font = `${o.bold ? 700 : 600} ${s}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.6 * d;
  ctx.strokeStyle = 'rgba(255,253,247,0.92)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = o.muted ? '#7d776f' : INK;
  ctx.fillText(text, x, y);
  const w = ctx.measureText(text).width;
  return { x: x - w / 2, y: y - s / 2, w, h: s };
}

/**
 * Dark ink on wood: a project's name on its board, the letters `s` px high, their middle at (x, y); `flat`: how
 * much of their height is left where the face does not look straight at the viewer. Never wider than `room`: a
 * little too long and the letters are smaller, more than that and the end is left out.
 */
const BOARD_INK = '#43342a';
/** … and so much smaller at the least */
const SQUEEZE = 0.92;
export function drawBoardName(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, s: number, flat: number, room: number): void {
  ctx.font = `600 ${s}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let w = ctx.measureText(text).width;
  for (let l = [...text.replace(/…$/, '')]; w * SQUEEZE > room && l.length > 1; w = ctx.measureText(text).width) {
    l = l.slice(0, -1);
    text = `${l.join('').trimEnd()}…`;
  }
  const k = Math.min(1, room / w);
  ctx.setTransform(k, 0, 0, k * flat, x, y);
  ctx.fillStyle = BOARD_INK;
  ctx.fillText(text, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

const clampTail = (v: number, max: number): number => Math.max(0, Math.min(max, v));

const GLYPH: Partial<Record<AttentionLevel, string>> = { waiting: '!', maybeWaiting: '?', error: '×', unconfirmed: '?' };

/** in the park a name has a line of its own above what is said: such a bubble is narrow, and hides less of whoever sits beside */
const stacked = (name: string, text: string, small: boolean): boolean => !small && name !== '' && text !== '';
/** from one line to the next, of the letters' height */
const LEADING = 1.32;

export function measureBubble(ctx: CanvasRenderingContext2D, name: string, text: string, level: AttentionLevel, d: number, small = false, single = false): { w: number; h: number } {
  const s = (small ? 11 : 12.5) * d;
  ctx.font = `700 ${s}px ${FONT}`;
  const two = !single && stacked(name, text, small);
  let w = name ? ctx.measureText(name).width + (text && !two ? 6 * d : 0) : 0;
  ctx.font = `500 ${s}px ${FONT}`;
  const line = text ? ctx.measureText(text).width : 0;
  const mark = GLYPH[level] || level === 'delivered' ? s * 1.35 + 5 * d : 0;
  // the mark is beside the name
  w = two ? Math.max(mark + w, line) : mark + w + line;
  return { w: w + 18 * d, h: s * (two ? 1 + LEADING : 1) + 13 * d };
}

/** only the sign of a state, as a round mark (the widget, where a bubble would cover a face) */
export function drawMark(ctx: CanvasRenderingContext2D, b: LabelBox, level: AttentionLevel, d: number): void {
  const key = (level === 'offline' ? 'calm' : level) as LegendKey;
  const r = b.w / 2;
  ctx.beginPath();
  ctx.arc(b.x + r, b.y + r, r - 0.7 * d, 0, 7);
  ctx.fillStyle = LEGEND_COLOR[key];
  ctx.fill();
  ctx.lineWidth = 1.3 * d;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = LEGEND_INK[key];
  ctx.font = `800 ${b.w * 0.72}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(GLYPH[level] ?? '', b.x + r, b.y + r + 0.4 * d);
}

/** a hand-drawn paper bubble with its tail at (tx, ty), all of it in one line (the widget, which stays as it was) */
export function drawBubble(ctx: CanvasRenderingContext2D, b: LabelBox, tx: number, ty: number, name: string, text: string, level: AttentionLevel, d: number, small = false): void {
  drawSpeech(ctx, b, name, text, level, d, small, true);
  drawTail(ctx, b, tx, ty, level, d, small);
}

const fillOf = (level: AttentionLevel): string => (level === 'waiting' ? LEGEND_COLOR.waiting : level === 'error' ? '#fbe3e1' : level === 'maybeWaiting' ? '#faf1d3' : PAPER);
const widthOf = (level: AttentionLevel): number => (level === 'waiting' || level === 'error' ? 1.7 : 1.3);

/** where the tail of a bubble that ends at `y` ends, for a head at `ty`: one that stepped aside reaches further */
export function tipOf(y: number, ty: number, d: number, small = false): number {
  return Math.min(ty, y + 9 * d + (small ? 0 : clampTail((ty - y - 9 * d) * 0.5, 16 * d)));
}

/** what points from a bubble to its person at (tx, ty); drawn over the bubble */
export function drawTail(ctx: CanvasRenderingContext2D, b: LabelBox, tx: number, ty: number, level: AttentionLevel, d: number, small = false): void {
  if (ty <= b.y + b.h + 2 * d) return;
  const cx = Math.max(b.x + 12 * d, Math.min(b.x + b.w - 12 * d, tx));
  const y = b.y + b.h;
  const tip = tipOf(y, ty, d, small);
  ctx.lineJoin = 'round';
  ctx.lineWidth = widthOf(level) * d;
  ctx.strokeStyle = INK;
  ctx.fillStyle = fillOf(level);
  ctx.beginPath();
  ctx.moveTo(cx - 5 * d, y - 0.8 * d);
  ctx.lineTo(cx + (tx - cx) * 0.3, tip);
  ctx.lineTo(cx + 5 * d, y - 0.8 * d);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 5 * d, y);
  ctx.lineTo(cx + (tx - cx) * 0.3, tip);
  ctx.lineTo(cx + 5 * d, y);
  ctx.stroke();
}

/** the bubble itself: paper and words */
export function drawSpeech(ctx: CanvasRenderingContext2D, b: LabelBox, name: string, text: string, level: AttentionLevel, d: number, small = false, single = false): void {
  const s = (small ? 11 : 12.5) * d;
  const key = (level === 'offline' ? 'calm' : level) as LegendKey;
  const fill = fillOf(level);
  const ink = level === 'waiting' ? LEGEND_INK.waiting : INK;
  ctx.lineJoin = 'round';
  ctx.lineWidth = widthOf(level) * d;
  ctx.strokeStyle = INK;
  ctx.save();
  ctx.fillStyle = 'rgba(70,72,100,0.2)';
  round(ctx, b.x + 2 * d, b.y + 3 * d, b.w, b.h, 9 * d);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = fill;
  round(ctx, b.x, b.y, b.w, b.h, 9 * d);
  ctx.fill();
  ctx.stroke();
  let x = b.x + 9 * d;
  const two = !single && stacked(name, text, small);
  // the middle of the first line, or of the only one
  const mid = b.y + b.h / 2 - (two ? (s * LEADING) / 2 : 0);
  const my = mid + 0.5 * d;
  ctx.textBaseline = 'middle';
  const g = GLYPH[level];
  const r = (s * 1.35) / 2;
  if (g) {
    ctx.beginPath();
    ctx.arc(x + r, mid, r, 0, 7);
    ctx.fillStyle = level === 'waiting' ? INK : LEGEND_COLOR[key];
    ctx.fill();
    ctx.lineWidth = 1.1 * d;
    ctx.stroke();
    ctx.fillStyle = level === 'waiting' ? LEGEND_COLOR.waiting : LEGEND_INK[key];
    ctx.font = `800 ${s}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(g, x + r, my);
    x += r * 2 + 5 * d;
  } else if (level === 'delivered') {
    ctx.fillStyle = LEGEND_COLOR.delivered;
    ctx.lineWidth = 1.1 * d;
    ctx.beginPath();
    ctx.rect(x + r * 0.35, mid - r * 0.85, r * 1.3, r * 1.7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (const q of [-0.3, 0.25]) {
      ctx.moveTo(x + r * 0.65, mid + r * q);
      ctx.lineTo(x + r * 1.35, mid + r * q);
    }
    ctx.stroke();
    x += r * 2 + 5 * d;
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  if (name) {
    ctx.font = `700 ${s}px ${FONT}`;
    ctx.fillText(name, x, my);
    x += ctx.measureText(name).width + 6 * d;
  }
  if (text) {
    ctx.font = `500 ${s}px ${FONT}`;
    if (two) ctx.fillText(text, b.x + 9 * d, my + s * LEADING);
    else ctx.fillText(text, x, my);
  }
}

/** the round mark of a state; for a delivery its small blue page */
export function drawSignMark(ctx: CanvasRenderingContext2D, b: LabelBox, level: AttentionLevel, d: number): void {
  if (level !== 'delivered') {
    drawMark(ctx, b, level, d);
    return;
  }
  const w = b.w * 0.78;
  const x = b.x + (b.w - w) / 2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.3 * d;
  ctx.strokeStyle = INK;
  ctx.fillStyle = LEGEND_COLOR.delivered;
  round(ctx, x, b.y, w, b.h, 2.5 * d);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1.2 * d;
  ctx.beginPath();
  for (const q of [0.34, 0.54, 0.74]) {
    ctx.moveTo(x + w * 0.24, b.y + b.h * q);
    ctx.lineTo(x + w * (q > 0.7 ? 0.55 : 0.76), b.y + b.h * q);
  }
  ctx.stroke();
}

/** one label, painted once: where it lies on the sheet, and where its own corner is on it (px) */
export interface Stamp {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** from the corner of the stamp to the corner of the label's box */
  pad: number;
  /** size of the box itself */
  w: number;
  h: number;
}
const SHEET = 1024;
const SHEET_MAX = 4096;
const FINE_MAX = 2048;

/** how many times finer than the screen words are painted that glide; 1: its px are so small that nobody sees the difference */
export const fineness = (dpr: number): number => (dpr < 1.25 ? 3 : dpr < 1.9 ? 2 : 1);

/**
 * Names and bubbles painted once each onto one sheet, and stamped from there every frame: words are
 * slow to draw, and drawn word by word they tremble when they glide.
 *
 * `fine` > 1: for words that glide. One that is painted for whole pixels is sharp on them and soft
 * between them, and shimmers on its way. These are painted so many times larger and then smoothed:
 * equally sharp wherever they are.
 */
export class Stamps {
  private readonly sheet: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** where a fine one is painted, and smoothed one way */
  private readonly desk: CanvasRenderingContext2D[] = [];
  private readonly at = new Map<string, Stamp>();
  private x = 0;
  private y = 0;
  private row = 0;
  /** goes up when the sheet was wiped: stamps taken before are gone */
  wiped = 0;
  /** `lost`: what was painted is gone with the graphics card, and it is empty again */
  constructor(
    readonly fine = 1,
    lost?: () => void
  ) {
    this.sheet = document.createElement('canvas');
    this.sheet.width = SHEET;
    this.sheet.height = SHEET / 2;
    this.ctx = this.sheet.getContext('2d')!;
    if (lost) this.sheet.addEventListener?.('contextrestored', lost);
  }
  /** `draw` paints the label into the box it is given; `room`: around it, in whole px, or it could never lie on whole ones */
  get(key: string, w: number, h: number, room: number, draw: (ctx: CanvasRenderingContext2D, b: LabelBox) => void): Stamp {
    const had = this.at.get(key);
    if (had) return had;
    const { fine } = this;
    const pad = Math.ceil(room);
    const [sw, sh] = [Math.ceil((w + 2 * pad) * fine), Math.ceil((h + 2 * pad) * fine)];
    if (this.x + sw > this.sheet.width) {
      this.x = 0;
      this.y += this.row;
      this.row = 0;
    }
    if (sw > this.sheet.width || this.y + sh > this.sheet.height) this.wipe(sw);
    const s: Stamp = { sx: this.x, sy: this.y, sw, sh, pad, w, h };
    if (fine > 1) this.smooth(s, draw);
    else draw(this.ctx, { x: s.sx + pad, y: s.sy + pad, w, h });
    this.x += sw + 1;
    this.row = Math.max(this.row, sh + 1);
    this.at.set(key, s);
    return s;
  }
  /** a point of a fine one is the middle of so many: a little more than one px of the screen, or thin strokes still shimmer */
  private get over(): number {
    return this.fine + 1;
  }
  /** painted larger, and then smoothed */
  private smooth(s: Stamp, draw: (ctx: CanvasRenderingContext2D, b: LabelBox) => void): void {
    const { fine, desk } = this;
    for (let i = 0; i < 2; i++) {
      const c = (desk[i] ??= document.createElement('canvas').getContext('2d')!);
      const { canvas } = c;
      if (canvas.width < s.sw || canvas.height < s.sh) {
        canvas.width = Math.max(canvas.width, s.sw);
        canvas.height = Math.max(canvas.height, s.sh);
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);
    }
    const [a, b] = [desk[0]!, desk[1]!];
    a.save();
    a.scale(fine, fine);
    draw(a, { x: s.pad, y: s.pad, w: s.w, h: s.h });
    a.restore();
    const { ctx, over } = this;
    for (const c of [b, ctx]) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 1 / over;
    }
    const first = -((over - 1) >> 1);
    for (let i = first; i < first + over; i++) b.drawImage(a.canvas, 0, 0, s.sw, s.sh, i, 0, s.sw, s.sh);
    ctx.beginPath();
    ctx.rect(s.sx, s.sy, s.sw, s.sh);
    ctx.clip();
    for (let i = first; i < first + over; i++) ctx.drawImage(b.canvas, 0, 0, s.sw, s.sh, s.sx, s.sy + i, s.sw, s.sh);
    b.restore();
    ctx.restore();
  }
  /** full: a fresh sheet, twice as large as long as it may grow */
  private wipe(wide: number): void {
    const { sheet } = this;
    const most = this.fine > 1 ? FINE_MAX : SHEET_MAX;
    if (sheet.width < most) sheet.width *= 2;
    while (sheet.width < wide) sheet.width *= 2;
    sheet.height = Math.min(most, sheet.width);
    this.clear();
  }
  clear(): void {
    this.ctx.clearRect(0, 0, this.sheet.width, this.sheet.height);
    this.at.clear();
    this.x = this.y = this.row = 0;
    this.wiped++;
  }
  /** with the corner of its box at (x, y) */
  put(to: CanvasRenderingContext2D, s: Stamp, x: number, y: number): void {
    const { fine, off } = this;
    to.drawImage(this.sheet, s.sx, s.sy, s.sw, s.sh, x - s.pad - off, y - s.pad - off, s.sw / fine, s.sh / fine);
  }
  /** smoothed over an even number of points it lies half a point further on */
  private get off(): number {
    return this.fine === 1 || this.over % 2 ? 0 : 0.5 / this.fine;
  }
  /** only a part of it: from (px, py) in its box, w × h large, on whole pixels of the sheet */
  part(to: CanvasRenderingContext2D, s: Stamp, x: number, y: number, px: number, py: number, w: number, h: number): void {
    const { fine: f, off } = this;
    const [l, t] = [Math.max(0, Math.floor((px + s.pad) * f)), Math.max(0, Math.floor((py + s.pad) * f))];
    const [r, b] = [Math.min(s.sw, Math.ceil((px + s.pad + w) * f)), Math.min(s.sh, Math.ceil((py + s.pad + h) * f))];
    if (r > l && b > t) to.drawImage(this.sheet, s.sx + l, s.sy + t, r - l, b - t, x - s.pad - off + l / f, y - s.pad - off + t / f, (r - l) / f, (b - t) / f);
  }
}
