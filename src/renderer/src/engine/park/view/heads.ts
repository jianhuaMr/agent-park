/**
 * Somebody waits for the user and cannot be seen: a painted head at the edge of the picture, on the
 * side where they are. Amber, because it says "someone waits for you".
 */
import { LEGEND_COLOR } from '../../../../../shared/legend';
import type { LabelBox } from '../render/labels';
import { INK } from '../render/mesher';

/** CSS px */
const R = 20;
const EDGE = 14;
const GAP = 6;
/** what the page has in its corners floats in a strip along the top and the bottom: a head under a button is neither seen nor clicked */
const STRIP = 56;
/** the zoom buttons of the page stand in the lower right corner, and reach higher */
const CORNER = { w: 64, h: 172 };

/** the box of a head for somebody at (x, y); all of them device px, `d` = device px per CSS px */
export function headBox(x: number, y: number, w: number, h: number, d: number, taken: readonly LabelBox[]): LabelBox {
  const r = R * d;
  const lo = r + EDGE * d;
  const top = r + STRIP * d;
  const [mx, my] = [Math.max(lo, w - lo), Math.max(top, h - top)];
  let cx = Math.min(mx, Math.max(lo, x));
  let cy = Math.min(my, Math.max(top, y));
  if (cx === x && cy === y) {
    // inside, but behind something: the nearest edge
    const d4 = [x - lo, mx - x, y - top, my - y];
    const k = d4.indexOf(Math.min(...d4));
    if (k < 2) cx = k ? mx : lo;
    else cy = k === 3 ? my : top;
  }
  const side = cx === lo || cx === mx;
  if (cx > w - CORNER.w * d - r && cy > h - CORNER.h * d - r) {
    if (side) cy = h - CORNER.h * d - r;
    else cx = w - CORNER.w * d - r;
  }
  // next to one another, away from the nearer end of the edge
  const step = (2 * R + GAP) * d * (side ? (cy > h / 2 ? -1 : 1) : cx > w / 2 ? -1 : 1);
  const box = { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r };
  for (let n = 0; n < 8 && taken.some((q) => Math.abs(q.x - box.x) < 2 * r && Math.abs(q.y - box.y) < 2 * r); n++) {
    if (side) box.y += step;
    else box.x += step;
  }
  return box;
}

/** `face`: the painted head, null while it is being painted; (tx, ty): where the person is */
export function drawHead(c: CanvasRenderingContext2D, b: LabelBox, face: CanvasImageSource | null, tx: number, ty: number, d: number, hot: boolean): void {
  const r = b.w / 2;
  const [x, y] = [b.x + r, b.y + r];
  const a = Math.atan2(ty - y, tx - x);
  c.save();
  c.lineJoin = 'round';
  c.fillStyle = 'rgba(70,72,100,0.2)';
  c.beginPath();
  c.arc(x + 1.5 * d, y + 3 * d, r, 0, 7);
  c.fill();
  // one drop: the round and its tip toward the person
  c.beginPath();
  c.arc(x, y, r, a + 0.42, a - 0.42 + Math.PI * 2);
  c.lineTo(x + Math.cos(a) * (r + 9 * d), y + Math.sin(a) * (r + 9 * d));
  c.closePath();
  c.fillStyle = LEGEND_COLOR.waiting;
  c.fill();
  c.lineWidth = (hot ? 2.2 : 1.5) * d;
  c.strokeStyle = INK;
  c.stroke();
  c.beginPath();
  c.arc(x, y, r - 4 * d, 0, 7);
  c.fillStyle = '#fbf3df';
  c.fill();
  if (face) {
    c.save();
    c.clip();
    const q = r - 4 * d;
    c.drawImage(face, x - q, y - q, 2 * q, 2 * q);
    c.restore();
  }
  c.lineWidth = 1.1 * d;
  c.stroke();
  c.restore();
}
