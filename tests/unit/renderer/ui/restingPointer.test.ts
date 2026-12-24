import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideRestingPointer, RESTS_MS } from '../../../../src/renderer/src/ui/board/restingPointer';

class Host extends EventTarget {
  readonly classes = new Set<string>();
  classList = { add: (c: string) => void this.classes.add(c), remove: (c: string) => void this.classes.delete(c) } as unknown as DOMTokenList;
  say(type: string, buttons = 0): void {
    this.dispatchEvent(Object.assign(new Event(type), { buttons }));
  }
  get resting(): boolean {
    return this.classes.has('is-resting');
  }
}

let host: Host;
let win: EventTarget;
let end: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  host = new Host();
  win = new EventTarget();
  end = hideRestingPointer(host as unknown as HTMLElement, win as Window);
});
afterEach(() => {
  end();
  vi.useRealTimers();
});

describe('hideRestingPointer (the pointer on the board)', () => {
  it('goes after a while without a move; each move, press and turn of the wheel brings it back', () => {
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'wheel']) {
      host.say(type);
      expect(host.resting).toBe(false);
      vi.advanceTimersByTime(RESTS_MS - 1);
      expect(host.resting).toBe(false);
      vi.advanceTimersByTime(1);
      expect(host.resting).toBe(true);
    }
  });

  it('stays while a button is down', () => {
    host.say('pointerdown', 1);
    vi.advanceTimersByTime(RESTS_MS * 3);
    expect(host.resting).toBe(false);
    host.say('pointerup');
    vi.advanceTimersByTime(RESTS_MS);
    expect(host.resting).toBe(true);
  });

  it('is there for the next one: after leaving the page, and after the window lost the focus', () => {
    host.say('pointermove');
    vi.advanceTimersByTime(RESTS_MS);
    host.say('pointerleave');
    expect(host.resting).toBe(false);
    host.say('pointermove');
    vi.advanceTimersByTime(RESTS_MS);
    win.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(RESTS_MS * 2);
    expect(host.resting).toBe(false);
  });

  it('leaves nothing behind when it ends', () => {
    host.say('pointermove');
    end();
    vi.advanceTimersByTime(RESTS_MS * 2);
    host.say('pointermove');
    vi.advanceTimersByTime(RESTS_MS * 2);
    expect(host.resting).toBe(false);
  });
});
