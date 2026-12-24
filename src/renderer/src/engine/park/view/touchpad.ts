/**
 * (v0.1.2) What a wheel event on macOS is (pure). The page gets the same event for a mouse wheel, for two
 * fingers that move over a touchpad (or one over a Magic Mouse), for a pinch and for a double tap with two
 * fingers; and after a swipe the system goes on sending events, fainter and fainter, as if the page rolled.
 * The island has a weight of its own, so it is told where the hand ends.
 */

/** the part of a `WheelEvent` that is looked at */
export interface WheelLook {
  deltaX: number;
  deltaY: number;
  /** what old pages read, in 120ths of a notch: that is where a wheel and a touchpad differ */
  wheelDeltaX: number;
  wheelDeltaY: number;
  ctrlKey: boolean;
  /** sent by the system after the fingers have left */
  momentum?: boolean;
  timeStamp: number;
}

export type WheelKind =
  /** a wheel with notches */
  | 'wheel'
  /** two fingers on their way, still on the pad */
  | 'swipe'
  /** they have left it: the system's own roll */
  | 'roll'
  | 'pinch'
  /** two fingers tapped twice (smart zoom) */
  | 'tap';

/** px of one notch without acceleration (Chromium: kScrollbarPixelsPerCocoaTick) */
const NOTCH = 40;
/** an event this soon after another one is from the same hand, ms */
const SAME = 200;

/**
 * A touchpad's deltas are px, and its 120ths are made from them: always three times as much. A wheel's
 * deltas are accelerated and its 120ths are whole notches, so they agree only where a delta is a whole
 * number of notches: then it is what the last event was, and if there was none lately, a wheel, for no
 * swipe begins with a leap.
 */
export class WheelReader {
  private last: 'wheel' | 'swipe' = 'wheel';
  private at = -Infinity;

  read(e: WheelLook): WheelKind {
    if (e.ctrlKey) return e.deltaX === 0 && e.deltaY === 0 && e.wheelDeltaY === 0 ? 'tap' : 'pinch';
    if (e.momentum) return 'roll';
    const kind = this.byWheel(e) ? 'wheel' : 'swipe';
    this.last = kind;
    this.at = e.timeStamp;
    return kind;
  }

  private byWheel(e: WheelLook): boolean {
    const matches = (px: number, old: number): boolean => Math.abs(px * 3 + old) <= 1;
    if (!matches(e.deltaX, e.wheelDeltaX) || !matches(e.deltaY, e.wheelDeltaY)) return true;
    const leaps = [e.deltaX, e.deltaY].every((d) => d % NOTCH === 0) && (e.deltaX !== 0 || e.deltaY !== 0);
    return leaps && (e.timeStamp - this.at > SAME || this.last === 'wheel');
  }
}

/** no event for so long: the fingers rest, or they have left without a push (with one the roll begins at once); ms */
export const STOPPED_MS = 60;
/** the small island in the widget: px of a swipe for half a turn. It is much smaller than the way of the fingers */
export const SMALL_ACROSS = 640;
