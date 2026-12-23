import { afterEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({
  isPackaged: true,
  getLoginItemSettings: vi.fn(() => ({ openAtLogin: true })),
  setLoginItemSettings: vi.fn()
}));
const globalShortcut = vi.hoisted(() => ({ register: vi.fn(() => true), unregister: vi.fn() }));
vi.mock('electron', () => ({ app, globalShortcut }));

const { applyLaunchAtLogin, loginItemArgs, loginItemPath, registerToggleShortcut, toggleShortcutTaken, TOGGLE_SHORTCUT } = await import('../../../src/main/shell/shortcuts');

describe('loginItemPath (launch at login)', () => {
  it('registers the portable exe the user started, not its temporary copy (Windows)', () => {
    const exe = 'D:\\Tools\\agent-park-0.1.0-portable-x64.exe';
    expect(loginItemPath('win32', { PORTABLE_EXECUTABLE_FILE: exe })).toBe(exe);
  });

  it('keeps Electron’s default (process.execPath) for installed builds and other platforms', () => {
    expect(loginItemPath('win32', {})).toBeUndefined();
    expect(loginItemPath('win32', { PORTABLE_EXECUTABLE_FILE: '  ' })).toBeUndefined();
    expect(loginItemPath('darwin', { PORTABLE_EXECUTABLE_FILE: '/x' })).toBeUndefined();
  });
});

describe('loginItemArgs (launch at login)', () => {
  it('Windows passes --hidden so a start at login stays quiet; macOS reports wasOpenedAtLogin itself', () => {
    expect(loginItemArgs('win32')).toEqual(['--hidden']);
    expect(loginItemArgs('darwin')).toBeUndefined();
    expect(loginItemArgs('linux')).toBeUndefined();
  });
});

describe('applyLaunchAtLogin', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  afterEach(() => {
    Object.defineProperty(process, 'platform', platform);
    vi.unstubAllEnvs();
    app.getLoginItemSettings.mockClear();
    app.setLoginItemSettings.mockClear();
  });
  const on = (name: NodeJS.Platform, e2e: string | undefined): void => {
    Object.defineProperty(process, 'platform', { ...platform, value: name });
    vi.stubEnv('AGENT_OFFICE_E2E', e2e);
  };

  it('a packaged build under test neither reads nor changes the entry of the installed app', () => {
    for (const name of ['win32', 'darwin'] as const) {
      on(name, '1');
      applyLaunchAtLogin(false, () => {});
      applyLaunchAtLogin(true, () => {});
    }
    expect(app.getLoginItemSettings).not.toHaveBeenCalled();
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it('the installed app follows the setting', () => {
    on('win32', undefined);
    applyLaunchAtLogin(true, () => {}); // already so
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
    applyLaunchAtLogin(false, () => {});
    expect(app.setLoginItemSettings).toHaveBeenCalledWith(expect.objectContaining({ openAtLogin: false, args: ['--hidden'] }));
  });
});

describe('registerToggleShortcut', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    globalShortcut.register.mockClear();
    globalShortcut.unregister.mockClear();
  });

  it('a build under test takes no shortcut away from the installed app and does not say that it is taken', () => {
    vi.stubEnv('AGENT_OFFICE_E2E', '1');
    const log = vi.fn();
    registerToggleShortcut(() => {}, log)();
    expect(globalShortcut.register).not.toHaveBeenCalled();
    expect(globalShortcut.unregister).not.toHaveBeenCalled();
    expect(toggleShortcutTaken()).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it('the app takes it and gives it back', () => {
    vi.stubEnv('AGENT_OFFICE_E2E', undefined);
    globalShortcut.register.mockReturnValue(true);
    const off = registerToggleShortcut(() => {}, () => {});
    expect(globalShortcut.register).toHaveBeenCalledWith(TOGGLE_SHORTCUT, expect.any(Function));
    expect(toggleShortcutTaken()).toBe(false);
    off();
    expect(globalShortcut.unregister).toHaveBeenCalledWith(TOGGLE_SHORTCUT);
    globalShortcut.register.mockReturnValue(false);
    registerToggleShortcut(() => {}, () => {});
    expect(toggleShortcutTaken()).toBe(true);
  });
});

describe('shortcutLabel', () => {
  it('uses Apple’s modifier order on macOS', async () => {
    const { shortcutLabel } = await import('../../../src/main/shell/shortcuts');
    expect(shortcutLabel('darwin')).toBe('⌥⇧⌘P');
    expect(shortcutLabel('win32')).toBe('Ctrl+Alt+Shift+P');
    expect(shortcutLabel('linux')).toBe('Ctrl+Alt+Shift+P');
  });
});
