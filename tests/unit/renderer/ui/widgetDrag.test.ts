/** Moving the widget's window by the lawn, or by a form that is no drawing. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachDrag } from '../../../../src/renderer/src/ui/widget/drag';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('moving the window', () => {
  it('a click and then a press that moves it are no double click', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const el = Object.assign(new EventTarget(), {
      classList: { add: () => undefined, remove: () => undefined },
      setPointerCapture: () => undefined,
      hasPointerCapture: () => false
    });
    const fire = (type: string, screenX = 0): void => void el.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, screenX, screenY: 0 }));
    const drag = attachDrag(el as unknown as HTMLElement, { canStart: () => true, move: () => undefined, end: () => undefined });
    let doubles = 0;
    el.addEventListener('dblclick', () => doubles++);
    const press = (to: number): void => {
      fire('pointerdown');
      fire('pointermove', to);
      fire('pointerup', to);
    };
    press(0);
    press(40);
    fire('dblclick');
    expect(doubles).toBe(0);
    vi.advanceTimersByTime(1000);
    press(0);
    press(1);
    fire('dblclick');
    expect(doubles).toBe(1);
    drag.detach();
  });
});

it('ends when the button came up unseen, and does not follow the bare pointer', () => {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const el = Object.assign(new EventTarget(), { classList: { add: () => undefined, remove: () => undefined }, setPointerCapture: () => undefined, hasPointerCapture: () => false });
  const fire = (type: string, screenX: number, buttons: number): void => void el.dispatchEvent(Object.assign(new Event(type), { button: 0, buttons, pointerId: 1, screenX, screenY: 0 }));
  const log: string[] = [];
  const drag = attachDrag(el as unknown as HTMLElement, { canStart: () => true, onStart: () => log.push('start'), move: (dx) => log.push(`move ${dx}`), end: () => log.push('end'), onEnd: () => log.push('free') });
  fire('pointerdown', 0, 1);
  fire('pointermove', 40, 1);
  fire('pointermove', 300, 0);
  expect(log).toEqual(['start', 'move 40', 'end', 'free']);
  expect(drag.active).toBe(false);
  drag.detach();
});

it('taken away in the middle of a drag, it lets go', () => {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const el = Object.assign(new EventTarget(), { classList: { add: () => undefined, remove: () => undefined }, setPointerCapture: () => undefined, hasPointerCapture: () => false });
  const fire = (type: string, screenX: number, buttons: number): void => void el.dispatchEvent(Object.assign(new Event(type), { button: 0, buttons, pointerId: 1, screenX, screenY: 0 }));
  const log: string[] = [];
  const drag = attachDrag(el as unknown as HTMLElement, { canStart: () => true, onStart: () => log.push('start'), move: (dx) => log.push(`move ${dx}`), end: () => log.push('end'), onEnd: () => log.push('free') });
  fire('pointerdown', 0, 1);
  fire('pointermove', 40, 1);
  drag.detach();
  expect(log).toEqual(['start', 'move 40', 'end', 'free']);
  drag.detach();
  expect(log).toHaveLength(4);
});
