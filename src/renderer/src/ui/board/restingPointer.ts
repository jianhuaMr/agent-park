/**
 * (v0.1.2) The board's pointer is drawn while it is used: after a few seconds without a move it goes
 * (`.is-resting`, board.css), and the next move, press or turn of the wheel brings it back at once. It
 * stays while a button is down, and comes back when the window loses the focus: whoever comes later is
 * never without one.
 */
export const RESTS_MS = 4000;

type Host = Pick<HTMLElement, 'addEventListener' | 'removeEventListener' | 'classList'>;

export function hideRestingPointer(el: Host, win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const show = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    el.classList.remove('is-resting');
  };
  const used = (e: Event): void => {
    show();
    if (((e as PointerEvent).buttons ?? 0) === 0) timer = setTimeout(() => el.classList.add('is-resting'), RESTS_MS);
  };
  const on = ['pointermove', 'pointerdown', 'pointerup', 'wheel'] as const;
  for (const type of on) el.addEventListener(type, used, { passive: true });
  el.addEventListener('pointerleave', show);
  win.addEventListener('blur', show);
  return () => {
    for (const type of on) el.removeEventListener(type, used);
    el.removeEventListener('pointerleave', show);
    win.removeEventListener('blur', show);
    show();
  };
}
