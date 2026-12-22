/** The marks beside a figure, drawn like the park's bubbles: who waits, a mistake, sleep, a deliverable. */
import type { DeliveryKind } from '../../../../shared/delivery';
import { LEGEND_COLOR, LEGEND_INK, type LegendKey } from '../../../../shared/legend';
import type { FigurePose } from '../api';
import { FONT } from './render/labels';
import { INK } from './render/mesher';

export type Sign = { level: LegendKey; glyph: '!' | '?' | '×' | 'z' | 'doc' };

export function signOf(pose: FigurePose, uncertain: boolean): Sign | null {
  switch (pose) {
    case 'raiseHand':
      return uncertain ? { level: 'maybeWaiting', glyph: '?' } : { level: 'waiting', glyph: '!' };
    case 'error':
      return { level: 'error', glyph: '×' };
    case 'holdFile':
      return { level: 'delivered', glyph: 'doc' };
    case 'sleep':
      return { level: 'calm', glyph: 'z' };
    case 'idle':
      return uncertain ? { level: 'unconfirmed', glyph: '?' } : null;
    default:
      return null;
  }
}

type Ctx = CanvasRenderingContext2D;

/** `h` = height of the figure picture (device px), its top left at 0, 0; `up` lifts the mark a little (0..1) */
export function drawSign(c: Ctx, s: Sign, w: number, h: number, up: number): void {
  const r = h * 0.135;
  const lw = Math.max(1, h * 0.026);
  const x = w - r - lw / 2 - h * 0.01;
  const y = r + lw / 2 + h * 0.03 - up * h * 0.03;
  c.save();
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = INK;
  c.lineWidth = lw;
  if (s.glyph === 'z') {
    // two z's, rising
    c.strokeStyle = '#fffdf7';
    const z = (zx: number, zy: number, q: number): void => {
      const path = (): void => {
        c.beginPath();
        c.moveTo(zx - q, zy - q);
        c.lineTo(zx + q, zy - q);
        c.lineTo(zx - q, zy + q);
        c.lineTo(zx + q, zy + q);
        c.stroke();
      };
      c.strokeStyle = '#fffdf7';
      c.lineWidth = lw * 3.4;
      path();
      c.strokeStyle = '#6d5a9e';
      c.lineWidth = lw * 1.5;
      path();
    };
    z(x - r * 0.55, y + r * 0.95, r * 0.42);
    z(x + r * 0.25, y - r * 0.2, r * 0.56);
  } else if (s.glyph === 'doc') {
    sheet(c, x - r * 0.8, y - r, r * 1.6, r * 2, 'doc', lw);
  } else {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    // a certain wait is the strongest: amber on ink, so that it also stands out on an amber card
    const sure = s.level === 'waiting';
    c.strokeStyle = '#fffdf7';
    c.lineWidth = lw * 2.6;
    c.stroke();
    c.strokeStyle = INK;
    c.lineWidth = lw;
    c.fillStyle = sure ? INK : LEGEND_COLOR[s.level];
    c.fill();
    c.stroke();
    c.strokeStyle = c.fillStyle = sure ? LEGEND_COLOR.waiting : LEGEND_INK[s.level];
    if (s.glyph === '×') {
      const q = r * 0.38;
      c.lineWidth = lw * 1.5;
      c.beginPath();
      c.moveTo(x - q, y - q);
      c.lineTo(x + q, y + q);
      c.moveTo(x + q, y - q);
      c.lineTo(x - q, y + q);
      c.stroke();
    } else {
      c.font = `800 ${r * 1.7}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      c.fillText(s.glyph, x, y + r * 0.6);
    }
  }
  c.restore();
}

/** paper colours of the deliverables: main, dark; no amber, no orange */
const KIND: Record<DeliveryKind, readonly [string, string]> = {
  sheet: ['#6fae78', '#3f7a48'],
  doc: ['#6ea8ff', '#2f5f9e'],
  slides: ['#d98a78', '#9c4f42'],
  image: ['#7fb6c4', '#2f7488'],
  code: ['#9a8dbd', '#5d5086'],
  note: ['#cfc3a8', '#857a6a']
};

function sheet(c: Ctx, x: number, y: number, w: number, h: number, kind: DeliveryKind, lw: number): void {
  const [col, dark] = KIND[kind] ?? KIND.note;
  c.strokeStyle = INK;
  c.lineWidth = lw;
  c.fillStyle = '#fffdf7';
  c.beginPath();
  c.rect(x, y, w, h);
  c.fill();
  // a broad band in the kind's colour, then its mark
  c.fillStyle = col;
  c.fillRect(x, y, w, h * 0.3);
  c.beginPath();
  c.rect(x, y, w, h);
  c.stroke();
  const bx = x + w * 0.2;
  const bw = w * 0.6;
  const by = y + h * 0.43;
  const bh = h * 0.42;
  c.strokeStyle = dark;
  c.fillStyle = col;
  c.lineWidth = Math.max(0.8, lw * 0.85);
  c.beginPath();
  if (kind === 'sheet') {
    c.rect(bx, by, bw, bh);
    c.moveTo(bx + bw / 2, by);
    c.lineTo(bx + bw / 2, by + bh);
    c.moveTo(bx, by + bh / 2);
    c.lineTo(bx + bw, by + bh / 2);
  } else if (kind === 'code') {
    c.moveTo(bx + bw * 0.3, by);
    c.lineTo(bx, by + bh / 2);
    c.lineTo(bx + bw * 0.3, by + bh);
    c.moveTo(bx + bw * 0.7, by);
    c.lineTo(bx + bw, by + bh / 2);
    c.lineTo(bx + bw * 0.7, by + bh);
  } else if (kind === 'slides') {
    for (const [i, q] of [0.45, 0.75, 1].entries()) {
      const px = bx + (i + 0.5) * (bw / 3);
      c.moveTo(px, by + bh);
      c.lineTo(px, by + bh * (1 - q));
    }
  } else if (kind === 'image') {
    c.moveTo(bx, by + bh);
    c.lineTo(bx + bw * 0.38, by + bh * 0.25);
    c.lineTo(bx + bw * 0.62, by + bh * 0.7);
    c.lineTo(bx + bw * 0.78, by + bh * 0.45);
    c.lineTo(bx + bw, by + bh);
    c.closePath();
    c.fill();
  } else {
    c.moveTo(bx, by + bh * 0.15);
    c.lineTo(bx + bw, by + bh * 0.15);
    c.moveTo(bx, by + bh * 0.75);
    c.lineTo(bx + bw * (kind === 'note' ? 0.5 : 0.8), by + bh * 0.75);
  }
  c.stroke();
}

/** the deliverable on the table in front of the person, bottom right */
export function drawDeliverable(c: Ctx, kind: DeliveryKind, w: number, h: number): void {
  const lw = Math.max(1, h * 0.026);
  const sw = h * 0.27;
  const sh = h * 0.35;
  c.save();
  c.lineJoin = c.lineCap = 'round';
  c.translate(w - sw / 2 - lw - h * 0.02, h - sh / 2 - lw - h * 0.03);
  c.rotate(0.07);
  c.fillStyle = 'rgba(70,60,60,0.22)';
  c.fillRect(-sw / 2 + lw, -sh / 2 + lw * 1.6, sw, sh);
  sheet(c, -sw / 2, -sh / 2, sw, sh, kind, lw);
  c.restore();
}
