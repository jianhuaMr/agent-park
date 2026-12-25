/**
 * macOS: which hand a wheel event comes from, and what the island does with it. Two fingers take it along
 * like a mouse that pulls, with the same weight; what the system rolls on by itself is not heard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ParkEngine } from '../../../../../src/renderer/src/engine/park/engine';
import { STOPPED_MS, WheelReader, type WheelKind, type WheelLook } from '../../../../../src/renderer/src/engine/park/view/touchpad';
import { fakeCanvas, installFakeDom, type FakeLoop } from '../fakeDom';

vi.mock('../../../../../src/renderer/src/engine/park/render/gpu', () => ({
  Gpu: class {
    canvas = { width: 1, height: 1 };
    lost = false;
    mesh = (): unknown => ({});
    free(): void {}
    mark(): () => boolean {
      return () => true;
    }
    setStill(): void {}
    destroy(): void {}
    render(w: number, h: number): { w: number; h: number } {
      return { w, h };
    }
  }
}));

/** as Chromium makes them on macOS: a touchpad's 120ths are three times its px, a pinch is a wheel with Ctrl */
const pad = (deltaX: number, deltaY: number, more: Partial<WheelLook> = {}): WheelLook => ({ deltaX, deltaY, wheelDeltaX: -deltaX * 3, wheelDeltaY: -deltaY * 3, ctrlKey: false, momentum: false, timeStamp: 0, ...more });
/** `lines`: how far the system lets one notch go, by how fast they come */
const notch = (lines: number, more: Partial<WheelLook> = {}): WheelLook => ({ deltaX: 0, deltaY: lines * 40, wheelDeltaX: 0, wheelDeltaY: -120 * Math.max(1, Math.round(Math.abs(lines))) * Math.sign(lines), ctrlKey: false, momentum: false, timeStamp: 0, ...more });

describe('which hand it is', () => {
  const read = (...events: WheelLook[]): WheelKind[] => {
    const r = new WheelReader();
    return events.map((e) => r.read(e));
  };

  it('a wheel: notches, slow and fast ones, and one that is exactly a notch', () => {
    expect(read(notch(0.1000061), notch(-0.1000061), notch(3.7), notch(1), notch(-2))).toEqual(['wheel', 'wheel', 'wheel', 'wheel', 'wheel']);
    expect(read(notch(1))).toEqual(['wheel']);
  });

  it('two fingers, from the first px on, in any direction', () => {
    expect(read(pad(0, 1), pad(-3, 2), pad(17, 0), pad(-120, 5))).toEqual(['swipe', 'swipe', 'swipe', 'swipe']);
  });

  it('in the middle of a swipe a step may be as long as a notch; long after it, it is a wheel', () => {
    expect(read(pad(0, 22, { timeStamp: 1000 }), pad(0, 40, { timeStamp: 1016 }), pad(0, 80, { timeStamp: 1032 }))).toEqual(['swipe', 'swipe', 'swipe']);
    expect(read(pad(0, 22, { timeStamp: 1000 }), notch(1, { timeStamp: 1500 }), notch(1, { timeStamp: 1550 }))).toEqual(['swipe', 'wheel', 'wheel']);
  });

  it('the system’s roll, a pinch, and two fingers that tap twice', () => {
    expect(read(pad(0, 30), pad(0, 28, { momentum: true }))).toEqual(['swipe', 'roll']);
    const pinch = { deltaX: 0, deltaY: -4.1, wheelDeltaX: 0, wheelDeltaY: 120, ctrlKey: true, timeStamp: 0 };
    expect(read(pinch)).toEqual(['pinch']);
    // fingers that do not move for a moment in the middle of a pinch are no tap
    expect(read({ ...pinch, deltaY: 0, wheelDeltaY: -120 })).toEqual(['pinch']);
    expect(read({ ...pinch, deltaY: 0, wheelDeltaY: 0 })).toEqual(['tap']);
  });
});

let dom: FakeLoop;
let open: ParkEngine[] = [];
beforeEach(() => {
  dom = installFakeDom();
  Object.assign(window, { innerWidth: 1424 });
});
afterEach(() => {
  for (const e of open) e.destroy();
  open = [];
  dom.restore();
});

type On = Record<string, ((e: unknown) => void)[]>;
class Park {
  readonly e: ParkEngine;
  private readonly on: On = {};
  constructor(o: { widget?: boolean; touchpad?: boolean; reducedMotion?: boolean } = {}) {
    const hears = { addEventListener: (type: string, f: (e: unknown) => void) => void (this.on[type] ??= []).push(f), removeEventListener: () => {} };
    // two parks in one test: nothing here is sent to the window or the page
    const deaf = { addEventListener: () => {}, removeEventListener: () => {} };
    Object.assign(window, deaf);
    const canvas = Object.assign(fakeCanvas(new Map(), o.widget ? 260 : 1424, o.widget ? 200 : 861), hears, { focus: () => {}, setPointerCapture: () => {}, hasPointerCapture: () => false, releasePointerCapture: () => {} });
    Object.assign(document, { elementFromPoint: () => canvas, hidden: false, ...deaf });
    this.e = new ParkEngine({ canvas, scene: o.widget ? 'widget' : 'office', locale: 'en', touchpad: o.touchpad ?? true, reducedMotion: o.reducedMotion } as never);
    open.push(this.e);
  }
  async run(ms: number): Promise<void> {
    for (let t = 0; t < ms - 1; t += 1000 / 60) await dom.wakeAfter(1000 / 60);
  }
  send(type: string, more: object): void {
    const e = { clientX: 700, clientY: 400, pointerId: 1, button: 0, buttons: 0, shiftKey: false, deltaMode: 0, target: this.e, preventDefault: () => {}, ...more, timeStamp: dom.now };
    for (const f of this.on[type] ?? []) f(e);
  }
  /** `n` steps of so many px, one a picture */
  async swipe(dx: number, dy: number, n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      this.send('wheel', pad(-dx, -dy));
      await this.run(1000 / 60);
    }
  }
  async roll(dx: number, dy: number, n: number): Promise<void> {
    for (let i = 0; i < n; i++) {
      this.send('wheel', pad(-dx * 0.95 ** i, -dy * 0.95 ** i, { momentum: true }));
      await this.run(1000 / 60);
    }
  }
  /** the same way with a hand of the mouse */
  async drag(dx: number, dy: number, n: number): Promise<void> {
    this.hand = [700, 400];
    this.send('pointerdown', { buttons: 1 });
    await this.pullOn(dx, dy, n);
  }
  private hand: [number, number] = [700, 400];
  /** … and further in the same press */
  async pullOn(dx: number, dy: number, n: number): Promise<void> {
    const [x, y] = this.hand;
    for (let i = 1; i <= n; i++) {
      this.send('pointermove', { buttons: 1, clientX: x + dx * i, clientY: y + dy * i });
      await this.run(1000 / 60);
    }
    this.hand = [x + dx * n, y + dy * n];
  }
  get yaw(): number {
    return this.e.getYaw();
  }
  get scale(): number {
    return this.e.orbit.view.scale;
  }
}

describe('two fingers on the island', () => {
  /** the parks share one clock: one after the other */
  async function alone<T>(play: (p: Park) => Promise<T>): Promise<T> {
    const p = new Park();
    await p.run(500);
    const out = await play(p);
    p.e.destroy();
    return out;
  }

  it('turn it and lean it, just as far as a mouse that pulls the same way, and no closer', async () => {
    const [fingers, mouse] = [
      await alone(async (p) => {
        await p.swipe(12, 5, 20);
        return { ...p.e.getPose(), scale: p.scale };
      }),
      await alone(async (p) => {
        await p.drag(12, 5, 20);
        return { ...p.e.getPose(), scale: p.scale };
      })
    ];
    expect(Math.abs(fingers.yaw)).toBeGreaterThan(0.1);
    expect(fingers.yaw).toBeCloseTo(mouse.yaw, 6);
    expect(fingers.pitch).toBeCloseTo(mouse.pitch, 6);
    expect(fingers.scale).toBeCloseTo(mouse.scale, 6);
  });

  it('let go, it rolls on by its own weight; what the system rolls on adds nothing', async () => {
    const play = (rolls: boolean) => async (p: Park): Promise<[number, number]> => {
      await p.swipe(20, 0, 12);
      // the first event of the system's roll says that the fingers have left
      await p.roll(20, 0, 1);
      const left = p.yaw;
      if (rolls) await p.roll(19, 0, 60);
      else await p.run(1000);
      const on = p.yaw;
      await p.run(6000);
      const rest = p.yaw;
      await p.run(500);
      expect(p.yaw).toBe(rest);
      return [on - left, rest];
    };
    const [heard, unheard] = [await alone(play(true)), await alone(play(false))];
    expect(Math.abs(heard[0])).toBeGreaterThan(0.05);
    expect(heard[0]).toBeCloseTo(unheard[0], 3);
    expect(heard[1]).toBeCloseTo(unheard[1], 6);
  });

  it('resting fingers are let go of after a moment, without a push', async () => {
    const p = new Park();
    await p.run(500);
    await p.swipe(2, 0, 10);
    await p.run(STOPPED_MS + 40);
    const left = p.yaw;
    await p.run(5000);
    expect(Math.abs(p.yaw - left)).toBeLessThan(0.05);
  });

  it('stop, and it stops with them, just as under a mouse that is held: however fast they came', async () => {
    const stop = (move: 'swipe' | 'drag') => async (p: Park): Promise<{ yaw: number; pitch: number; ms: number }> => {
      await p[move](25, 10, 12);
      // still on the pad, still pressed: no event comes from either
      let ms = 0;
      for (let last = NaN; last !== p.yaw; ms += 1000 / 60) {
        last = p.yaw;
        await p.run(1000 / 60);
      }
      const { yaw, pitch } = p.e.getPose();
      await p.run(3000);
      expect(p.yaw).toBeCloseTo(yaw, 6);
      return { yaw, pitch, ms };
    };
    const [fingers, mouse] = [await alone(stop('swipe')), await alone(stop('drag'))];
    expect(Math.abs(mouse.yaw)).toBeGreaterThan(0.3);
    expect(fingers.yaw).toBeCloseTo(mouse.yaw, 4);
    expect(fingers.pitch).toBeCloseTo(mouse.pitch, 4);
    expect(Math.abs(fingers.ms - mouse.ms)).toBeLessThan(40);
  });

  it('go on after a stop, before the island stands and after: nothing of the way is lost', async () => {
    for (const pause of [STOPPED_MS + 40, 1500]) {
      const way = (move: 'swipe' | 'drag') => async (p: Park): Promise<number> => {
        await p[move](14, 0, 10);
        await p.run(pause);
        if (move === 'swipe') await p.swipe(14, 0, 10);
        else await p.pullOn(14, 0, 10);
        await p.run(3000);
        return p.yaw;
      };
      expect(await alone(way('swipe'))).toBeCloseTo(await alone(way('drag')), 4);
    }
  });

  it('take the island back from a button that was pressed while they rested', async () => {
    const p = new Park();
    await p.run(500);
    await p.swipe(25, 0, 12);
    await p.run(STOPPED_MS + 40);
    p.e.resetView();
    await p.run(100);
    const yaw = p.yaw;
    // further the way they came; the button's way goes back to the front
    await p.swipe(25, 0, 12);
    await p.run(3000);
    expect(yaw).toBeLessThan(0);
    expect(p.yaw).toBeLessThan(yaw - 0.2);
  });

  it('leave nothing running once the island stands, nor in a window that was hidden on the way', async () => {
    const p = new Park();
    await p.run(500);
    for (const hide of [false, true]) {
      await p.swipe(25, 0, 12);
      if (hide) p.e.setPaused(true);
      await p.run(5000);
      const set = vi.spyOn(globalThis, 'setTimeout');
      await p.run(2000);
      // the look at the clock once a second is all there is
      expect(set.mock.calls.filter(([, ms]) => ms === STOPPED_MS)).toHaveLength(0);
      set.mockRestore();
      if (hide) p.e.setPaused(false);
    }
  });

  it('stop where a press of the mouse takes over', async () => {
    const p = new Park();
    await p.run(500);
    await p.swipe(20, 0, 5);
    p.send('pointerdown', { buttons: 1 });
    // it comes to rest in the hand
    await p.run(1000);
    const held = p.yaw;
    // the timer of the swipe must not let go of what the hand holds, nor may the fingers move it
    await p.swipe(20, 0, 10);
    await p.run(500);
    expect(p.yaw).toBeCloseTo(held, 6);
  });

  it('go to the main view with a double tap', async () => {
    const p = new Park();
    await p.run(500);
    await p.swipe(20, 0, 10);
    await p.run(3000);
    expect(p.e.orbit.home).toBe(false);
    p.send('wheel', { deltaX: 0, deltaY: 0, wheelDeltaX: 0, wheelDeltaY: 0, ctrlKey: true });
    await p.run(6000);
    expect(p.e.orbit.home).toBe(true);
  });

  it('are at rest at once with less motion', async () => {
    const p = new Park({ reducedMotion: true });
    await p.run(500);
    await p.swipe(20, 0, 10);
    await p.run(STOPPED_MS + 60);
    const left = p.yaw;
    await p.run(1000);
    expect(p.yaw).toBeCloseTo(left, 6);
  });
});

describe('what stays as it was', () => {
  it('a mouse wheel and a pinch change the size and nothing else', async () => {
    for (const e of [notch(-3.7), { deltaX: 0, deltaY: -20, wheelDeltaX: 0, wheelDeltaY: 120, ctrlKey: true }]) {
      const p = new Park();
      await p.run(500);
      const [yaw, scale] = [p.yaw, p.scale];
      p.send('wheel', e);
      await p.run(2000);
      expect(p.scale).toBeGreaterThan(scale * 1.05);
      expect(p.yaw).toBe(yaw);
    }
  });

  it('a slow notch does as much as elsewhere, up and down, and a fast one what it did', async () => {
    const after = async (e: object, widget = false): Promise<{ size: number; turn: number }> => {
      const p = new Park({ widget });
      await p.run(500);
      const [scale, yaw] = [p.scale, p.yaw];
      p.send('wheel', e);
      await p.run(3000);
      const out = { size: Math.log(p.scale / scale), turn: ((p.yaw - yaw) * 180) / Math.PI };
      p.e.destroy();
      return out;
    };
    expect((await after(notch(-0.1000061))).size).toBeCloseTo(0.12, 3);
    expect((await after(notch(3.7))).size).toBeCloseTo(-0.0012 * 148, 3);
    expect(Math.abs((await after(notch(0.1000061), true)).turn)).toBeCloseTo(20, 1);
  });

  it('on another system every wheel event is a wheel’s', async () => {
    const p = new Park({ touchpad: false });
    await p.run(500);
    const [yaw, scale] = [p.yaw, p.scale];
    await p.swipe(0, 20, 5);
    await p.run(2000);
    expect(p.scale).toBeGreaterThan(scale * 1.05);
    expect(p.yaw).toBe(yaw);
  });
});

describe('the small island of the widget', () => {
  it('turns sideways with two fingers and comes to rest; a pinch does nothing', async () => {
    const p = new Park({ widget: true });
    await p.run(500);
    const yaw = p.yaw;
    p.send('wheel', { deltaX: 0, deltaY: -20, wheelDeltaX: 0, wheelDeltaY: 120, ctrlKey: true });
    await p.run(1000);
    expect(p.yaw).toBe(yaw);
    await p.swipe(16, 0, 20);
    // half a turn takes 640 px, not the width of the small window
    expect(Math.abs(p.yaw - yaw)).toBeGreaterThan(0.25);
    expect(Math.abs(p.yaw - yaw)).toBeLessThan(Math.PI);
    await p.run(6000);
    const rest = p.yaw;
    await p.run(500);
    expect(p.yaw).toBe(rest);
  });

  it('turns with two fingers up and down as with the wheel, never leans, and does not jump between the two', async () => {
    const play = async (touchpad: boolean, dx: number, dy: number): Promise<{ yaw: number; pitch: number }> => {
      const p = new Park({ widget: true, touchpad });
      await p.run(500);
      const from = p.e.getPose();
      await p.swipe(dx, dy, 20);
      await p.run(4000);
      const to = p.e.getPose();
      p.e.destroy();
      return { yaw: to.yaw - from.yaw, pitch: to.pitch - from.pitch };
    };
    for (const dy of [16, -16]) {
      const [fingers, wheel] = [await play(true, 0, dy), await play(false, 0, dy)];
      expect(Math.sign(fingers.yaw)).toBe(Math.sign(wheel.yaw));
      expect(Math.abs(fingers.yaw)).toBeGreaterThan(0.5);
      expect(fingers.pitch).toBe(0);
      // a hand that means sideways is never quite straight
      const [straight, crooked] = [await play(true, 16, 0), await play(true, 16, dy / 4)];
      expect(crooked.yaw).toBeCloseTo(straight.yaw, 6);
      expect(crooked.pitch).toBe(0);
    }
  });
});
