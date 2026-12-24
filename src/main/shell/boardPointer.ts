/**
 * (v0.1.2) macOS: the pointer over a board that does not have the focus (no Electron here: unit-tested).
 *
 * The board is shown without the focus, and stays that way until it is clicked. Chromium drops the moves of
 * the pointer over a window that is neither the main nor the key window of the system (`shouldIgnoreMouseEvent`
 * in its render_widget_host_view_cocoa.mm), so nobody would be named under it. Clicks and the wheel do arrive
 * (`acceptFirstMouse`), and so do the pointer's coming and going. The two ways to have the moves as well would
 * both disturb: a window level above the normal one puts the board over whatever lies on that display, and the
 * focus would be taken from what the user types in.
 *
 * So, from the moment the pointer comes in until it goes out or the board gets the focus, where it is is looked
 * up and handed to the page as a move. Nothing runs while the pointer is elsewhere; while it rests, this looks
 * less often. Not while a button is down: the system sends those moves itself, and one from here would say
 * that no button is down.
 */
import type { Point } from './windowPolicy';
import type { Rect } from './windowState';

/** ms between two looks while the pointer moves, and once it has rested for a while */
export const LOOK_MS = 33;
export const REST_LOOK_MS = 200;
export const RESTS_AFTER_MS = 1500;

export interface PointerWindow {
  /** shown, and without the focus */
  waits(): boolean;
  /** where the page is on the screen */
  area(): Rect;
  /** where the pointer is on the screen */
  cursor(): Point;
  /** the pointer has moved to there, px of the page */
  move(x: number, y: number): void;
}

export class BoardPointer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pressed = false;
  private last: Point | null = null;
  private stillFor = 0;

  constructor(private readonly win: PointerWindow) {}

  get running(): boolean {
    return this.timer !== null;
  }

  /** a mouse event on its way to the page (webContents 'before-mouse-event'), its own moves among them */
  heard(type: string): void {
    if (type === 'mouseDown') {
      this.pressed = true;
      this.stop();
      return;
    }
    if (type === 'mouseUp' || type === 'mouseEnter') this.pressed = false;
    if (this.pressed || this.timer || !this.here()) return;
    this.last = null;
    this.stillFor = 0;
    this.next(LOOK_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** the pointer's place on the page; null: it is not there, or the system tells the page itself */
  private here(): Point | null {
    if (!this.win.waits()) return null;
    const { x, y } = this.win.cursor();
    const a = this.win.area();
    return x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height ? { x: x - a.x, y: y - a.y } : null;
  }

  private next(ms: number): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      const at = this.here();
      if (!at) return;
      const same = this.last !== null && this.last.x === at.x && this.last.y === at.y;
      this.stillFor = same ? this.stillFor + ms : 0;
      this.last = at;
      // before the move is sent: it is heard here as well
      this.next(this.stillFor >= RESTS_AFTER_MS ? REST_LOOK_MS : LOOK_MS);
      if (!same) this.win.move(at.x, at.y);
    }, ms);
  }
}
