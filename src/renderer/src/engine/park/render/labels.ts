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

const clampTail = (v: number, max: number): number => Math.max(0, Math.min(max, v));

const GLYPH: Partial<Record<AttentionLevel, string>> = { waiting: '!', maybeWaiting: '?', error: '×', unconfirmed: '?' };

export function measureBubble(ctx: CanvasRenderingContext2D, name: string, text: string, level: AttentionLevel, d: number, small = false): { w: number; h: number } {
  const s = (small ? 11 : 12.5) * d;
  ctx.font = `700 ${s}px ${FONT}`;
  let w = name ? ctx.measureText(name).width + (text ? 6 * d : 0) : 0;
  ctx.font = `500 ${s}px ${FONT}`;
  w += text ? ctx.measureText(text).width : 0;
  const mark = GLYPH[level] || level === 'delivered' ? s * 1.35 + 5 * d : 0;
  return { w: w + mark + 18 * d, h: s + 13 * d };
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

/** a hand-drawn paper bubble with its tail at (tx, ty) */
export function drawBubble(ctx: CanvasRenderingContext2D, b: LabelBox, tx: number, ty: number, name: string, text: string, level: AttentionLevel, d: number, small = false): void {
  const s = (small ? 11 : 12.5) * d;
  const key = (level === 'offline' ? 'calm' : level) as LegendKey;
  const strong = level === 'waiting' || level === 'error';
  const fill = level === 'waiting' ? LEGEND_COLOR.waiting : level === 'error' ? '#fbe3e1' : level === 'maybeWaiting' ? '#faf1d3' : PAPER;
  const ink = level === 'waiting' ? LEGEND_INK.waiting : INK;
  const cx = Math.max(b.x + 12 * d, Math.min(b.x + b.w - 12 * d, tx));
  ctx.lineJoin = 'round';
  ctx.lineWidth = (strong ? 1.7 : 1.3) * d;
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
  if (ty > b.y + b.h + 2 * d) {
    const y = b.y + b.h;
    // a bubble that stepped aside reaches further towards its person
    const tip = Math.min(ty, y + 9 * d + (small ? 0 : clampTail((ty - y - 9 * d) * 0.5, 16 * d)));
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
  let x = b.x + 9 * d;
  const my = b.y + b.h / 2 + 0.5 * d;
  ctx.textBaseline = 'middle';
  const g = GLYPH[level];
  const r = (s * 1.35) / 2;
  if (g) {
    ctx.beginPath();
    ctx.arc(x + r, b.y + b.h / 2, r, 0, 7);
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
    ctx.rect(x + r * 0.35, b.y + b.h / 2 - r * 0.85, r * 1.3, r * 1.7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    for (const q of [-0.3, 0.25]) {
      ctx.moveTo(x + r * 0.65, b.y + b.h / 2 + r * q);
      ctx.lineTo(x + r * 1.35, b.y + b.h / 2 + r * q);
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
    ctx.fillText(text, x, my);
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
