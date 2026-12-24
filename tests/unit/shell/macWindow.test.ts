import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { mainPageLook, mainWindowLook, ON_EVERY_DESKTOP, ON_EVERY_SPACE, tellFullScreen, TRAFFIC_LIGHTS, widgetWindowLook } from '../../../src/main/shell/macWindow';

const css = (file: string): string => readFileSync(new URL(`../../../src/renderer/src/ui/${file}`, import.meta.url), 'utf8');

describe('the windows on macOS', () => {
  it('hides the title bar and puts the lights in the middle line of the brand', () => {
    expect(mainWindowLook('darwin')).toEqual({ titleBarStyle: 'hidden', trafficLightPosition: { x: 20, y: 23 } });
    // the pill of the brand: --sp-3 from the top, this high
    const pill = Number(/\.ao-brand \{[^}]*height: (\d+)px/.exec(css('canvas.css'))![1]);
    const top = Number(/--sp-3: (\d+)px/.exec(css('theme.css'))![1]);
    expect(TRAFFIC_LIGHTS.y + 14 / 2).toBe(top + pill / 2);
    // three lights, 20 px from one to the next, end before the brand begins
    const from = Number(/--mac-lights: (\d+)px/.exec(css('mac/mac.css'))![1]);
    expect(from).toBeGreaterThan(TRAFFIC_LIGHTS.x + 2 * 20 + 14);
  });

  it('changes nothing elsewhere', () => {
    for (const p of ['win32', 'linux'] as const) {
      expect(mainWindowLook(p)).toEqual({});
      expect(mainPageLook(p)).toEqual({});
      expect(widgetWindowLook(p)).toEqual({});
    }
  });

  it('makes the widget a panel that lies over full-screen apps, and never takes the app out of the Dock for it', () => {
    expect(widgetWindowLook('darwin')).toMatchObject({ type: 'panel', hiddenInMissionControl: true });
    expect(ON_EVERY_SPACE).toEqual({ visibleOnFullScreen: true, skipTransformProcessType: true });
    expect(ON_EVERY_DESKTOP).toEqual({ skipTransformProcessType: true });
  });

  it('tells the page about full screen: on the way in, on the way out, and after the page was loaded again', () => {
    const on = new Map<string, () => void>();
    let full = false;
    let gone = false;
    const win = {
      on: (e: string, cb: () => void) => on.set(e, cb),
      webContents: { on: (e: string, cb: () => void) => on.set(e, cb) },
      isDestroyed: () => gone,
      isFullScreen: () => full
    } as unknown as BrowserWindow;
    const tell = vi.fn();
    tellFullScreen(win, 'win32', tell);
    expect(on.size).toBe(0);
    tellFullScreen(win, 'darwin', tell);
    full = true;
    on.get('enter-full-screen')!();
    on.get('did-finish-load')!();
    full = false;
    on.get('leave-full-screen')!();
    expect(tell.mock.calls.map(([s]) => s.fullScreen)).toEqual([true, true, false]);
    gone = true;
    on.get('leave-full-screen')!();
    expect(tell).toHaveBeenCalledTimes(3);
  });
});
