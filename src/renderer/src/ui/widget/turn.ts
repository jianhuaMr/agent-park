/**
 * The small handle under the island (docs/WIDGET.md §5): pulled to the left or right it turns the
 * island, a double click brings the front back. The hand pulls, the engine gives the weight. The
 * window stays where it is: moving it is the lawn's part (drag.ts).
 */
import type { OfficeEngine } from '../../engine/api';
import { DRAG_THRESHOLD } from './drag';

/** what the handle needs of the engine; without it there is no handle */
export type Turnable = Required<Pick<OfficeEngine, 'grab' | 'pull' | 'release'>> & Pick<OfficeEngine, 'resetView'>;

export function turnable(e: OfficeEngine | null): e is OfficeEngine & Turnable {
  return !!e?.grab && !!e.pull && !!e.release;
}

export interface TurnOptions {
  engine(): OfficeEngine | null;
  /** a hand took hold of it, or let go (where, CSS px of the page: maybe far outside) */
  held(on: boolean, x: number, y: number): void;
}

/** listens on `el`; the result ends it, and lets go of what is still held */
export function attachTurn(el: HTMLElement, o: TurnOptions): () => void {
  let hand: { id: number; x: number; y: number; x0: number; y0: number; far: boolean; engine: Turnable } | null = null;
  /** the last two presses: was it a pull? */
  let pulls: [boolean, boolean] = [false, false];

  const letGo = (at: number): void => {
    if (!hand) return;
    const { id, x, y, far, engine } = hand;
    hand = null;
    pulls = [far, pulls[0]];
    delete el.dataset.held;
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    engine.release(at);
    o.held(false, x, y);
  };
  const onDown = (e: PointerEvent): void => {
    const engine = o.engine();
    if (e.button !== 0 || hand || !turnable(engine)) return;
    hand = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: false, engine };
    el.dataset.held = '';
    // first of all: from here on the pointer may be anywhere on the screen
    o.held(true, e.clientX, e.clientY);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone */
    }
    engine.grab();
  };
  const onMove = (e: PointerEvent): void => {
    if (!hand || e.pointerId !== hand.id) return;
    // the button went up where nobody told us
    if (e.buttons === 0) return letGo(e.timeStamp);
    const dx = e.clientX - hand.x;
    [hand.x, hand.y] = [e.clientX, e.clientY];
    if (Math.hypot(hand.x - hand.x0, hand.y - hand.y0) >= DRAG_THRESHOLD) hand.far = true;
    if (dx !== 0) hand.engine.pull(dx);
  };
  const onUp = (e: PointerEvent): void => {
    if (!hand || e.pointerId !== hand.id) return;
    if (e.type !== 'lostpointercapture') [hand.x, hand.y] = [e.clientX, e.clientY];
    letGo(e.timeStamp);
  };
  const onBlur = (e: Event): void => letGo(e.timeStamp);
  // the browser calls it a double click however long and far one of the two presses pulled
  const onDouble = (): void => {
    if (!pulls[0] && !pulls[1]) o.engine()?.resetView();
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('lostpointercapture', onUp);
  el.addEventListener('dblclick', onDouble);
  window.addEventListener('blur', onBlur);
  return () => {
    letGo(performance.now());
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
    el.removeEventListener('lostpointercapture', onUp);
    el.removeEventListener('dblclick', onDouble);
    window.removeEventListener('blur', onBlur);
  };
}

/** ms the handle stays after the pointer left the island: there is a gap on the way to it */
export const LINGER_MS = 300;

/** Whether the handle is there: while the pointer is on the island or on it, or a hand holds it. */
export class Shown {
  private readonly why = new Set<string>();
  private on = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly tell: (on: boolean) => void) {}

  set(why: 'island' | 'handle' | 'held', on: boolean): void {
    if (on) this.why.add(why);
    else this.why.delete(why);
    this.stop();
    if (this.why.size) this.say(true);
    else if (this.on) this.timer = setTimeout(() => this.say(false), LINGER_MS);
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private say(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.tell(on);
  }
}

/** the "+N" chip under the island: its edge, its height, and the air between it and the handle (CSS px) */
const CHIP = { edge: 3, height: 24, air: 5 };

/**
 * Where the handle sits in a box `box` wide: in the middle; beside a "+N" chip `chip` wide (0: none)
 * as near to the middle as there is room; above it when there is none.
 */
export function handlePlace(box: number, chip: number, handle: number, zoom = 1): { left: number; bottom: number } {
  const middle = (box - handle) / 2;
  if (!chip) return { left: middle, bottom: 1 };
  const free = box - CHIP.edge - chip - CHIP.air - handle;
  if (free >= CHIP.edge) return { left: Math.min(middle, free), bottom: 1 };
  return { left: middle, bottom: (CHIP.edge + CHIP.height) * zoom + CHIP.air };
}
