import { describe, expect, it, vi } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';

const setApplicationMenu = vi.fn();
vi.mock('electron', () => ({
  Menu: { setApplicationMenu: (m: unknown) => setApplicationMenu(m), buildFromTemplate: (t: unknown) => ({ template: t }) }
}));

const { buildMacMenuTemplate, installAppMenu } = await import('../../../src/main/shell/appMenu');
const { TOGGLE_SHORTCUT } = await import('../../../src/main/shell/shortcuts');
type Input = Parameters<typeof buildMacMenuTemplate>[0];
type State = Input['state'];

const STATE: State = { fullScreen: false, widget: false, board: { on: false, available: false } };
const build = (over: Partial<Input> = {}): MenuItemConstructorOptions[] =>
  buildMacMenuTemplate({ locale: 'en', isPackaged: true, closeMain: () => {}, state: STATE, run: () => {}, ...over });

function items(menu: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return menu.flatMap((m) => [m, ...(Array.isArray(m.submenu) ? items(m.submenu) : [])]);
}
const roles = (menu: MenuItemConstructorOptions[]): string[] => items(menu).flatMap((m) => (m.role ? [m.role] : []));
const click = (m: MenuItemConstructorOptions | undefined): void => (m?.click as () => void)();

describe('macOS application menu', () => {
  it('has the app menu roles, the edit roles (copy/paste in text fields), full screen and the window roles', () => {
    const r = roles(build());
    for (const role of ['about', 'services', 'hide', 'hideOthers', 'unhide', 'quit', 'undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll', 'togglefullscreen', 'minimize', 'zoom', 'front', 'window', 'help']) {
      expect(r).toContain(role);
    }
  });

  it('stands in the system’s order, in the system’s words', () => {
    expect(build().map((m) => m.label)).toEqual(['Agent Park', 'File', 'Edit', 'View', 'Window', 'Help']);
    const zh = build({ locale: 'zh-CN' });
    expect(zh.map((m) => m.label)).toEqual(['Agent Park', '文件', '编辑', '显示', '窗口', '帮助']);
    const app = (zh[0]!.submenu as MenuItemConstructorOptions[]).map((m) => m.label ?? '—');
    expect(app).toEqual(['关于 Agent Park', '—', '设置…', '—', '服务', '—', '隐藏 Agent Park', '隐藏其他', '全部显示', '—', '退出 Agent Park']);
    expect(items(zh).map((m) => m.label).join(' ')).toMatch(/拷贝.*进入全屏幕.*最小化.*前置全部窗口.*访达/);
  });

  it('gives every key once, and none that is the whole computer’s', () => {
    const keys = items(build()).flatMap((m) => (m.accelerator ? [m.accelerator] : []));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(['Command+,', 'Command+0', 'Command+Plus', 'Command+-', 'Command+F']));
    expect(keys).not.toContain(TOGGLE_SHORTCUT);
    // the roles bring their own: what they take is not given away again
    for (const taken of ['Q', 'H', 'M', 'Z', 'X', 'C', 'V', 'A']) expect(keys).not.toContain(`Command+${taken}`);
  });

  it('hands what is the page’s to the page, and the rest to the app', () => {
    const run = vi.fn();
    const menu = items(build({ run }));
    for (const m of menu) if (m.click && m.accelerator !== 'CommandOrControl+W') click(m);
    const asked = run.mock.calls.map(([a]) => (a.type === 'page' ? a.command : a.type));
    expect(new Set(asked)).toEqual(new Set(['settings', 'photo', 'search', 'home', 'zoomIn', 'zoomOut', 'people', 'feed', 'toggleWidget', 'toggleBoard', 'openPark', 'welcome', 'selfCheck', 'openLogs']));
    // ⌘= is the same as ⌘+ and stays out of sight
    expect(menu.filter((m) => m.label === 'Zoom In').map((m) => m.visible !== false)).toEqual([true, false]);
  });

  it('shows how things are: full screen, the widget, the board', () => {
    const by = (state: State, label: string): MenuItemConstructorOptions | undefined => items(build({ state })).find((m) => m.label === label);
    expect(by(STATE, 'Enter Full Screen')?.role).toBe('togglefullscreen');
    expect(by({ ...STATE, fullScreen: true }, 'Exit Full Screen')?.role).toBe('togglefullscreen');
    expect(by({ ...STATE, widget: true }, 'Desktop Widget')?.checked).toBe(true);
    const board = 'Board on Second Display';
    expect(by(STATE, board)).toMatchObject({ checked: false, enabled: false });
    expect(by({ ...STATE, board: { on: false, available: true } }, board)).toMatchObject({ checked: false, enabled: true });
    // on, and its display is gone: it can still be turned off
    expect(by({ ...STATE, board: { on: true, available: false } }, board)).toMatchObject({ checked: true, enabled: true });
  });

  it('offers no Reload or Developer Tools in a packaged build, both in a development build', () => {
    const packaged = roles(build());
    expect(packaged).not.toContain('reload');
    expect(packaged).not.toContain('forceReload');
    expect(packaged).not.toContain('toggleDevTools');
    const dev = roles(build({ isPackaged: false }));
    expect(dev).toContain('reload');
    expect(dev).toContain('toggleDevTools');
  });

  it('never uses the close role (it would close the key window, possibly the widget): Cmd+W calls closeMain', () => {
    const closeMain = vi.fn();
    const menu = build({ closeMain });
    expect(roles(menu)).not.toContain('close');
    expect(roles(menu)).not.toContain('windowMenu');
    const close = items(menu).find((m) => m.accelerator === 'CommandOrControl+W');
    expect(close?.label).toBe('Close Window');
    click(close);
    expect(closeMain).toHaveBeenCalledTimes(1);
  });

  it('labels follow the UI language', () => {
    const zh = items(build({ locale: 'zh-CN' }));
    expect(zh.find((m) => m.role === 'copy')?.label).toBe('拷贝');
    expect(zh.find((m) => m.accelerator === 'CommandOrControl+W')?.label).toBe('关闭窗口');
  });

  it('is installed on darwin only, and rebuilt when the language or what it shows changes', () => {
    let locale: 'en' | 'zh-CN' = 'en';
    let state = STATE;
    let listener: (() => void) | undefined;
    const settings = {
      locale: () => locale,
      onChange: (cb: () => void) => {
        listener = cb;
        return () => (listener = undefined);
      }
    } as never;
    const deps = { isPackaged: true, settings, closeMain: () => {}, state: () => state, run: () => {} };
    setApplicationMenu.mockClear();
    for (const platform of ['win32', 'linux'] as const) {
      const none = installAppMenu({ platform, ...deps });
      none.refresh();
      none.dispose();
    }
    expect(setApplicationMenu).not.toHaveBeenCalled();

    const menu = installAppMenu({ platform: 'darwin', ...deps });
    expect(setApplicationMenu).toHaveBeenCalledTimes(1);
    listener?.();
    menu.refresh();
    expect(setApplicationMenu).toHaveBeenCalledTimes(1); // nothing new: not rebuilt under a hand that has it open
    locale = 'zh-CN';
    listener?.();
    expect(setApplicationMenu).toHaveBeenCalledTimes(2);
    state = { ...STATE, fullScreen: true };
    menu.refresh();
    expect(setApplicationMenu).toHaveBeenCalledTimes(3);
    menu.dispose();
    expect(listener).toBeUndefined();
  });
});
