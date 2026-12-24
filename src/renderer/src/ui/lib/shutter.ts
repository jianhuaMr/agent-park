/**
 * When the shutter of the group photo may be pressed: when the engine says everybody is there, and
 * after a while in any case, because somebody may be held up on the way. The engine may also say
 * "not any more" (people are placed again); then the same holds from that moment on, so the
 * shutter never stays shut for good.
 */
export const READY_AFTER_MS = 8000;

export interface Shutter {
  /** the engine's `gathered` */
  gathered(ready: boolean): void;
  stop(): void;
}

/** shut from now on; `setOpen` hears every change */
export function startShutter(setOpen: (open: boolean) => void): Shutter {
  let open = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const set = (next: boolean): void => {
    clearTimeout(timer);
    timer = next ? undefined : setTimeout(() => set(true), READY_AFTER_MS);
    if (next === open) return;
    open = next;
    setOpen(next);
  };
  set(false);
  return {
    gathered(ready) {
      // "not yet" while it is shut must not put the moment off again and again
      if (ready !== open) set(ready);
    },
    stop: () => clearTimeout(timer)
  };
}
