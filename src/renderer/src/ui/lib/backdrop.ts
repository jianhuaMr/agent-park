/**
 * A press on the backdrop closes a dialog, but not the second press of the double click that opened
 * it: that one lands where the backdrop has just appeared (a delivery on the table opens at the
 * first click). Pure.
 */

/** presses this soon after the dialog appeared belong to what opened it */
export const BACKDROP_GRACE_MS = 400;

/** both times on the page's clock (`performance.now()`, `event.timeStamp`) */
export function closesOnBackdrop(openedAt: number, pressedAt: number): boolean {
  return pressedAt - openedAt >= BACKDROP_GRACE_MS;
}
