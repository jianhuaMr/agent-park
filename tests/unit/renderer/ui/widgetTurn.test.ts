/** The handle that turns the island: the hand on it, when it is there, and where. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeEngine } from '../../../../src/renderer/src/engine/api';
import { Engine } from '../../../../src/renderer/src/engine/engine';
import { ParkEngine } from '../../../../src/renderer/src/engine/park/engine';
import { QueueEngine } from '../../../../src/renderer/src/engine/park/queue/engine';
import type { BodyHandlers } from '../../../../src/renderer/src/ui/widget/body';
import { attachTurn, handlePlace, LINGER_MS, Shown, turnable } from '../../../../src/renderer/src/ui/widget/turn';
import { TurnHandle } from '../../../../src/renderer/src/ui/widget/TurnHandle';

/** a button that knows pointer capture, and what the engine is told */
function setup(engineOff = false) {
  const log: string[] = [];
  const el = Object.assign(new EventTarget(), {
    dataset: {} as Record<string, string>,
    caught: null as number | null,
    setPointerCapture(id: number) {
      this.caught = id;
    },
    hasPointerCapture(id: number) {
      return this.caught === id;
    },
    // the browser says so afterwards
    releasePointerCapture(id: number) {
      this.caught = null;
      fire('lostpointercapture', { pointerId: id });
    }
  });
  const fire = (type: string, more: Record<string, unknown> = {}): void => {
    const e = new Event(type);
    for (const [k, v] of Object.entries({ button: 0, buttons: 1, pointerId: 1, clientX: 0, clientY: 0, timeStamp: 77, ...more })) Object.defineProperty(e, k, { value: v });
    el.dispatchEvent(e);
  };
  const engine = {
    grab: () => log.push('grab'),
    pull: (dx: number) => log.push(`pull ${dx}`),
    release: (at: number) => log.push(`release ${at}`),
    resetView: () => log.push('front')
  } as unknown as OfficeEngine;
  const end = attachTurn(el as unknown as HTMLElement, {
    engine: () => (engineOff ? null : engine),
    held: (on, x, y) => log.push(on ? 'held' : `free ${x} ${y}`)
  });
  return { el, fire, log, end };
}

describe('the hand on the handle', () => {
  const page = new EventTarget();
  beforeEach(() => void vi.stubGlobal('window', page));
  afterEach(() => void vi.unstubAllGlobals());

  it('pulls the island by what the pointer moved, also far outside, and lets go once', () => {
    const { el, fire, log } = setup();
    fire('pointerdown', { clientX: 100, clientY: 5 });
    expect(el.caught).toBe(1);
    expect(el.dataset.held).toBe('');
    fire('pointermove', { clientX: 130, clientY: 5 });
    fire('pointermove', { clientX: 130, clientY: 60 });
    fire('pointermove', { clientX: -900, clientY: 700 });
    fire('pointerup', { clientX: -900, clientY: 700, buttons: 0 });
    // the window is told first: from then on it keeps the pointer
    expect(log).toEqual(['held', 'grab', 'pull 30', 'pull -1030', 'release 77', 'free -900 700']);
    expect('held' in el.dataset).toBe(false);
    fire('pointermove', { clientX: 0 });
    expect(log).toHaveLength(6);
  });

  it('lets go when the button came up unseen, the window lost the focus, or the handle goes away', () => {
    const a = setup();
    a.fire('pointerdown');
    a.fire('pointermove', { clientX: 50, buttons: 0 });
    expect(a.log).toEqual(['held', 'grab', 'release 77', 'free 0 0']);

    const b = setup();
    b.fire('pointerdown');
    page.dispatchEvent(new Event('blur'));
    expect(b.log.filter((l) => l.startsWith('release'))).toHaveLength(1);

    const c = setup();
    c.fire('pointerdown');
    c.end();
    expect(c.log.filter((l) => /^(release|free)/.test(l))).toHaveLength(2);
    c.fire('pointerdown');
    expect(c.log).toHaveLength(4);
  });

  it('the right button, a second finger and a missing engine do nothing', () => {
    const { fire, log } = setup();
    fire('pointerdown', { button: 2 });
    expect(log).toEqual([]);
    fire('pointerdown');
    fire('pointerdown', { pointerId: 2 });
    fire('pointermove', { pointerId: 2, clientX: 40 });
    fire('pointerup', { pointerId: 2 });
    expect(log).toEqual(['held', 'grab']);
    const off = setup(true);
    off.fire('pointerdown');
    off.fire('dblclick');
    expect(off.log).toEqual([]);
  });

  it('a double click brings the front back', () => {
    const { fire, log } = setup();
    fire('dblclick');
    expect(log).toEqual(['front']);
  });

  it('a press that pulled is no part of a double click', () => {
    const { fire, log } = setup();
    const press = (to: number): void => {
      fire('pointerdown', { clientX: 100 });
      fire('pointermove', { clientX: 100 + to });
      fire('pointermove', { clientX: 100 + to / 2 });
      fire('pointerup', { clientX: 100 + to / 2, buttons: 0 });
    };
    const fronts = (): number => log.filter((l) => l === 'front').length;
    press(0);
    press(80);
    fire('dblclick');
    expect(fronts()).toBe(0);
    press(0);
    fire('dblclick');
    expect(fronts()).toBe(0);
    // a hand that trembles still clicks
    press(1);
    press(2);
    fire('dblclick');
    expect(fronts()).toBe(1);
  });

  it('only for a scene that turns', () => {
    const f = (): void => undefined;
    expect(turnable(null)).toBe(false);
    expect(turnable({ resetView: f } as unknown as OfficeEngine)).toBe(false);
    expect(turnable({ grab: f, pull: f, release: f } as unknown as OfficeEngine)).toBe(true);
  });
});

describe('on the page', () => {
  it('has a name for a screen reader and no words on it; hidden, a click goes past it', () => {
    const draw = (shown: boolean): string =>
      renderToStaticMarkup(
        createElement(TurnHandle, { engineRef: { current: null }, handlers: {} as BodyHandlers, shown, near: new Shown(() => undefined), place: { left: 1, bottom: 1 }, zoom: 1 })
      );
    expect(draw(true)).toMatch(/aria-label="(转动小岛|Turn the island)"/);
    expect(draw(true)).toContain('tabindex="-1"');
    expect(draw(true)).not.toMatch(/title=|<text/);
    expect(draw(true)).toContain('data-hit');
    expect(draw(false)).not.toContain('data-hit');
  });

  it('the park turns by hand; the queue and the pixel office do not', () => {
    expect(turnable(ParkEngine.prototype as unknown as OfficeEngine)).toBe(true);
    for (const e of [Engine, QueueEngine]) expect(turnable(e.prototype as unknown as OfficeEngine)).toBe(false);
  });
});

describe('when it is there', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('while the pointer is on the island or on it, and a moment longer: the way between them is open', () => {
    const said: boolean[] = [];
    const s = new Shown((on) => said.push(on));
    s.set('handle', false);
    vi.advanceTimersByTime(1000);
    expect(said).toEqual([]);
    s.set('island', true);
    s.set('island', false);
    vi.advanceTimersByTime(LINGER_MS - 1);
    s.set('handle', true);
    vi.advanceTimersByTime(1000);
    expect(said).toEqual([true]);
    // held, wherever the pointer is
    s.set('held', true);
    s.set('handle', false);
    vi.advanceTimersByTime(5000);
    expect(said).toEqual([true]);
    s.set('held', false);
    vi.advanceTimersByTime(LINGER_MS);
    expect(said).toEqual([true, false]);
  });
});

describe('where it is', () => {
  const free = (box: number, chip: number, w: number, zoom = 1): boolean => {
    const at = handlePlace(box, chip, w, zoom);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.left + w).toBeLessThanOrEqual(box);
    return at.left + w < box - 3 - chip || at.bottom >= (3 + 24) * zoom;
  };
  it('in the middle, and never on the chip, however wide that is', () => {
    expect(handlePlace(420, 0, 46)).toEqual({ left: 187, bottom: 1 });
    expect(handlePlace(420, 78, 46)).toEqual({ left: 187, bottom: 1 });
    expect(handlePlace(210, 78, 46).left).toBeLessThan(82);
    expect(handlePlace(210, 187, 46).bottom).toBeGreaterThan(27);
    for (let chip = 40; chip <= 204; chip++) expect(free(210, chip, 46)).toBe(true);
    for (let chip = 40; chip <= 300; chip++) expect(free(630, chip, 55.2, 1.2)).toBe(true);
  });
});
