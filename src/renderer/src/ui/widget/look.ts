/**
 * Tells the drawing under the pointer that the pointer is there. The browser says so only with the
 * next move: until then nobody knows, after a hand let go of the handle or the island turned under
 * a pointer that rests. The result is what is under the pointer.
 */
export function look(x: number, y: number): Element | null {
  const el = document.elementFromPoint(x, y);
  if (!(el instanceof HTMLCanvasElement)) return el;
  const say = (type: 'pointermove' | 'pointerleave'): void => void el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerType: 'mouse', isPrimary: true }));
  say('pointermove');
  // the browser never saw it arrive there, so it does not tell when it leaves from there either
  const root = document.documentElement;
  const next = (e: Event): void => {
    document.removeEventListener('pointermove', next, { capture: true });
    root.removeEventListener('pointerleave', next);
    if (e.type === 'pointerleave' || e.target !== el) say('pointerleave');
  };
  document.addEventListener('pointermove', next, { capture: true });
  root.addEventListener('pointerleave', next);
  return el;
}
