/** The Dock and the menu bar icon on macOS: what they show of who waits, and the menu of the Dock icon. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '../../../src/shared/types';

const setMenu = vi.fn();
const setBadge = vi.fn();
const images: string[] = [];
const menus: unknown[] = [];
/** what the last menu of the menu bar icon listens to */
const menuHears: Record<string, () => void> = {};
vi.mock('electron', () => ({
  app: { dock: { setMenu: (m: unknown) => setMenu(m), setBadge: (t: string) => setBadge(t) } },
  Menu: { buildFromTemplate: (t: object) => Object.defineProperty(t, 'on', { value: (type: string, f: () => void) => void (menuHears[type] = f), configurable: true }) },
  nativeImage: { createFromPath: (p: string) => ({ path: p, setTemplateImage: () => undefined }) },
  Tray: class {
    constructor(img: { path: string }) {
      images.push(img.path);
    }
    setImage(img: { path: string }): void {
      images.push(img.path);
    }
    setToolTip(): void {}
    setContextMenu(m: unknown): void {
      menus.push(m);
    }
    isDestroyed(): boolean {
      return false;
    }
    destroy(): void {}
  }
}));
vi.mock('../../../src/main/paths', () => ({ resourcePath: (...p: string[]) => p.join('/') }));

const { buildDockMenu, Dock, waitingCount } = await import('../../../src/main/shell/dock');
const { TrayController } = await import('../../../src/main/shell/tray');

let n = 0;
const agent = (over: Partial<AgentSnapshot>): AgentSnapshot =>
  ({
    id: `a${++n}`,
    sessionId: `s${n}`,
    kind: 'main',
    origin: 'external',
    displayName: `Agent ${n}`,
    avatarSeed: n,
    project: { cwd: '/w', name: 'w' },
    status: 'idle',
    activity: 'none',
    statusSince: 0,
    counters: {},
    createdAt: 0,
    lastActivityAt: n,
    capabilities: {},
    ...over
  }) as AgentSnapshot;

const platform = process.platform;
beforeAll(() => void Object.defineProperty(process, 'platform', { value: 'darwin' }));
afterAll(() => void Object.defineProperty(process, 'platform', { value: platform }));
beforeEach(() => {
  setMenu.mockClear();
  setBadge.mockClear();
  images.length = 0;
});

describe('the number on the Dock icon', () => {
  it('counts who certainly waits: not errors, not guesses, not demo people', () => {
    const waiting = agent({ status: 'waiting', waiting: { reason: 'permission', since: 0, certain: true } } as Partial<AgentSnapshot>);
    const maybe = agent({ status: 'waiting', waiting: { reason: 'permission', since: 0, certain: false } } as Partial<AgentSnapshot>);
    const demo = { ...waiting, id: 'demo', origin: 'demo' } as AgentSnapshot;
    expect(waitingCount([])).toBe(0);
    expect(waitingCount([agent({ status: 'error' }), agent({ status: 'working' }), maybe, demo])).toBe(0);
    expect(waitingCount([waiting, { ...waiting, id: 'other' }, agent({ status: 'error' })])).toBe(2);
  });

  it('is gone at none, and set only when it changes', () => {
    const dock = new Dock(() => ({ locale: 'en', widget: false, openPark: () => {}, toggleWidget: () => {} }));
    dock.setWaiting(0);
    expect(setBadge).not.toHaveBeenCalled();
    for (const x of [2, 2, 1, 0, 0]) dock.setWaiting(x);
    expect(setBadge.mock.calls.map(([t]) => t)).toEqual(['2', '1', '']);
  });
});

describe('the menu of the Dock icon', () => {
  it('opens the park and turns the widget on and off', () => {
    const openPark = vi.fn();
    const toggleWidget = vi.fn();
    const menu = buildDockMenu({ locale: 'zh-CN', widget: true, openPark, toggleWidget });
    expect(menu.map((m) => m.label)).toEqual(['打开公园', '桌面挂件']);
    expect(menu[1]).toMatchObject({ type: 'checkbox', checked: true });
    for (const m of menu) (m.click as () => void)();
    expect(openPark).toHaveBeenCalledTimes(1);
    expect(toggleWidget).toHaveBeenCalledTimes(1);
  });

  it('is made anew when the language or the widget changes, and only then', () => {
    const input = { locale: 'en' as 'en' | 'zh-CN', widget: false, openPark: () => {}, toggleWidget: () => {} };
    const dock = new Dock(() => input);
    dock.refresh();
    expect(setMenu).toHaveBeenCalledTimes(1);
    input.widget = true;
    dock.refresh();
    input.locale = 'zh-CN';
    dock.refresh();
    dock.refresh();
    expect(setMenu).toHaveBeenCalledTimes(3);
  });
});

describe('the icon in the menu bar', () => {
  it('its menu is not changed while it is open, and up to date again after that', () => {
    vi.useFakeTimers();
    let doing = 'reading';
    const tray = new TrayController({ model: () => [{ kind: 'agent', agentId: 'a', label: doing }], tooltip: () => '', onAgent: () => undefined, onAction: () => undefined, onClick: () => undefined });
    const n = menus.length;
    const later = (what: string): void => {
      doing = what;
      tray.refresh();
      vi.advanceTimersByTime(1100);
    };
    later('writing');
    expect(menus).toHaveLength(n + 1);
    menuHears['menu-will-show']!();
    later('running');
    expect(menus).toHaveLength(n + 1);
    menuHears['menu-will-close']!();
    vi.advanceTimersByTime(1100);
    expect(menus).toHaveLength(n + 2);
    expect(menus.at(-1)).toMatchObject([{ label: 'running' }]);
    tray.dispose();
    vi.useRealTimers();
  });

  it('has another shape while somebody waits', () => {
    vi.useFakeTimers();
    let waits = false;
    const tray = new TrayController({ model: () => [], tooltip: () => 't', onAgent: () => {}, onAction: () => {}, onClick: () => {}, waiting: () => waits });
    const later = (): void => {
      tray.refresh();
      vi.advanceTimersByTime(1100);
    };
    later();
    waits = true;
    later();
    later();
    waits = false;
    later();
    expect(images).toEqual(['tray/trayTemplate.png', 'tray/trayWaitingTemplate.png', 'tray/trayTemplate.png']);
    tray.dispose();
    vi.useRealTimers();
  });
});
