/** What the widget does about the pointer: taking clicks, hover cards, and the size of its window. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { look } from '../../../../src/renderer/src/ui/widget/look';
import { HoverCard, Taking, WindowSize, type Hover } from '../../../../src/renderer/src/ui/widget/pointer';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('taking the pointer', () => {
  it('keeps it while a hand holds the handle, though the pointer has left the window', () => {
    const said: boolean[] = [];
    const t = new Taking((on) => said.push(on));
    t.sync();
    t.set('dom', true);
    t.set('turn', true);
    t.set('dom', false);
    t.set('island', false);
    expect(said).toEqual([false, true]);
    t.set('turn', false);
    expect(said).toEqual([false, true, false]);
  });
});

describe('the hover card', () => {
  const setup = () => {
    const at = { yaw: 0 as number | undefined, busy: false, center: 50 as number | null, look: (): void => undefined };
    const seen: (Hover | null)[] = [];
    const h = new HoverCard({ delay: 300, show: (x) => seen.push(x), busy: () => at.busy, yaw: () => at.yaw, center: () => at.center, look: () => at.look() });
    return { at, seen, h };
  };

  it('comes after a moment, and goes at once', () => {
    const { h, seen, at } = setup();
    at.yaw = undefined;
    h.over('a', 10);
    vi.advanceTimersByTime(299);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    h.over(null, 0);
    expect(seen).toEqual([{ id: 'a', center: 10 }, null]);
  });

  it('stays away while the island is held, and goes when it begins to turn', () => {
    const { h, seen, at } = setup();
    h.over('a', 10);
    vi.advanceTimersByTime(300);
    h.away();
    expect(seen.at(-1)).toBeNull();
    at.busy = true;
    h.over('b', 10);
    vi.advanceTimersByTime(5000);
    expect(seen).toHaveLength(2);
  });

  it('waits until the island stands, and is then where the person is', () => {
    const { h, seen, at } = setup();
    h.over('a', 10);
    at.yaw = 0.4;
    vi.advanceTimersByTime(300);
    at.yaw = 0.5;
    vi.advanceTimersByTime(300);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(300);
    expect(seen).toEqual([{ id: 'a', center: 50 }]);
  });

  it('comes back after a turn for whoever is still under the pointer, once that moves', () => {
    const { h, seen } = setup();
    h.over('a', 10);
    vi.advanceTimersByTime(300);
    h.away();
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([{ id: 'a', center: 10 }, null]);
    h.moved();
    vi.advanceTimersByTime(299);
    // further moves do not put it off
    h.moved();
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([{ id: 'a', center: 10 }, null, { id: 'a', center: 50 }]);
  });

  it('is not for somebody who has turned away from under the pointer meanwhile', () => {
    const { h, seen, at } = setup();
    h.over('a', 10);
    h.away();
    h.moved();
    at.yaw = 0.4;
    at.look = () => h.over('b', 20);
    vi.advanceTimersByTime(600);
    expect(seen).toEqual([null]);
    vi.advanceTimersByTime(300);
    expect(seen).toEqual([null, { id: 'b', center: 20 }]);
  });

  it('none for somebody who is out of the picture by then', () => {
    const { h, seen, at } = setup();
    h.over('a', 10);
    at.yaw = 0.4;
    at.center = null;
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual([]);
  });
});

describe('telling the drawing where the pointer is', () => {
  /** an event as the page gets it from the browser */
  const from = (type: string, target?: unknown): Event => {
    const e = new Event(type);
    if (target) Object.defineProperty(e, 'target', { value: target });
    return e;
  };
  const setup = () => {
    class Canvas extends EventTarget {}
    const canvas = new Canvas();
    const root = new EventTarget();
    const under = { el: canvas as unknown };
    const doc = Object.assign(new EventTarget(), { documentElement: root, elementFromPoint: () => under.el });
    vi.stubGlobal('HTMLCanvasElement', Canvas);
    vi.stubGlobal('PointerEvent', class extends Event {});
    vi.stubGlobal('document', doc);
    const heard: string[] = [];
    for (const type of ['pointermove', 'pointerleave']) canvas.addEventListener(type, () => heard.push(type));
    return { canvas, root, under, doc, heard };
  };

  it('says that it is there, and that it left when it goes elsewhere or out of the window', () => {
    for (const out of [true, false]) {
      const { canvas, root, doc, heard } = setup();
      expect(look(5, 5)).toBe(canvas);
      expect(heard).toEqual(['pointermove']);
      if (out) root.dispatchEvent(from('pointerleave'));
      else doc.dispatchEvent(from('pointermove', root));
      expect(heard).toEqual(['pointermove', 'pointerleave']);
      doc.dispatchEvent(from('pointermove', root));
      expect(heard).toHaveLength(2);
    }
  });

  it('leaves the rest to the browser once that has seen it there', () => {
    const { canvas, root, doc, heard } = setup();
    look(5, 5);
    doc.dispatchEvent(from('pointermove', canvas));
    doc.dispatchEvent(from('pointermove', root));
    root.dispatchEvent(from('pointerleave'));
    expect(heard).toEqual(['pointermove']);
  });

  it('says nothing about anything else on the page', () => {
    const { under, heard } = setup();
    under.el = null;
    expect(look(-900, 5)).toBeNull();
    expect(heard).toEqual([]);
  });
});

describe('the size of the window', () => {
  const setup = () => {
    const sent: string[] = [];
    return { sent, s: new WindowSize((w, h) => sent.push(`${w}x${h}`), 350) };
  };

  it('grows at once and shrinks a moment later', () => {
    const { sent, s } = setup();
    s.fit(0, 10);
    s.fit(100, 100);
    s.fit(100, 100);
    s.fit(80, 120);
    expect(sent).toEqual(['100x100', '100x120']);
    vi.advanceTimersByTime(350);
    expect(sent).toEqual(['100x100', '100x120', '80x120']);
  });

  it('does not change while a hand turns the island, and catches up afterwards', () => {
    const { sent, s } = setup();
    s.fit(100, 100);
    s.fit(50, 100);
    s.hold(true);
    vi.advanceTimersByTime(1000);
    s.fit(300, 100);
    s.fit(200, 100);
    expect(sent).toEqual(['100x100']);
    s.hold(false);
    expect(sent).toEqual(['100x100', '200x100']);
  });
});
