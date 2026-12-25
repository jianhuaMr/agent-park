/**
 * The macOS application menu (menu bar), in the system's order: the app, File, Edit, View, Window, Help.
 * Without one, Electron installs its default menu: in a packaged build that exposes View > Reload (Cmd+R
 * drops the office's state) and Developer Tools, and Window > Close (Cmd+W) closes whichever window is key,
 * the desktop widget included.
 *
 * `buildMacMenuTemplate` is the pure template (unit-tested); `installAppMenu` sets it on darwin and rebuilds
 * it when something it shows has changed. Windows and Linux keep Electron's default menu (hidden behind
 * `autoHideMenuBar` on the main window).
 */
import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '@shared/ipc';
import type { Locale } from '@shared/types';
import type { SettingsStore } from '../contracts';
import { t } from './i18n';

/** what a menu item does that is not the system's own */
export type AppMenuAction =
  /** (v0.1.2) carried out by the main window's page, which comes forward for it */
  | { type: 'page'; command: MenuCommand }
  | { type: 'openPark' }
  | { type: 'toggleWidget' }
  | { type: 'toggleBoard' }
  | { type: 'openLogs' };

/** (v0.1.2) what of the app the menu shows */
export interface AppMenuState {
  fullScreen: boolean;
  widget: boolean;
  /** the board on a second display: on (or waiting for its display), and whether it could be turned on */
  board: { on: boolean; available: boolean };
}

export interface MacMenuInput {
  locale: Locale;
  /** packaged builds never offer Reload / Developer Tools */
  isPackaged: boolean;
  /** File > Close Window (Cmd+W): closes the main window, or leaves board mode when the board has the focus; never closes the widget (windowPolicy.closeWindowAction) */
  closeMain: () => void;
  state: AppMenuState;
  run: (action: AppMenuAction) => void;
}

export function buildMacMenuTemplate(input: MacMenuInput): MenuItemConstructorOptions[] {
  const { state, run } = input;
  const l = (key: Parameters<typeof t>[1]): string => t(input.locale, key);
  const sep: MenuItemConstructorOptions = { type: 'separator' };
  const page = (key: Parameters<typeof t>[1], command: MenuCommand, accelerator?: string): MenuItemConstructorOptions => ({
    label: l(key),
    ...(accelerator ? { accelerator } : {}),
    click: () => run({ type: 'page', command })
  });
  const view: MenuItemConstructorOptions[] = [
    page('appmenu.home', 'home', 'Command+0'),
    page('appmenu.zoomIn', 'zoomIn', 'Command+Plus'),
    // the same key without Shift, as in every other app
    { ...page('appmenu.zoomIn', 'zoomIn', 'Command+='), visible: false, acceleratorWorksWhenHidden: true },
    page('appmenu.zoomOut', 'zoomOut', 'Command+-'),
    sep,
    page('appmenu.people', 'people', 'Command+1'),
    page('appmenu.feed', 'feed', 'Command+2'),
    sep,
    { label: l('tray.widget'), type: 'checkbox', checked: state.widget, click: () => run({ type: 'toggleWidget' }) },
    { label: l('tray.board'), type: 'checkbox', checked: state.board.on, enabled: state.board.on || state.board.available, click: () => run({ type: 'toggleBoard' }) },
    sep,
    { role: 'togglefullscreen', label: l(state.fullScreen ? 'appmenu.exitFullScreen' : 'appmenu.enterFullScreen') }
  ];
  if (!input.isPackaged) {
    view.push(sep, { role: 'reload', label: l('appmenu.reload') }, { role: 'toggleDevTools', label: l('appmenu.devTools') });
  }
  return [
    {
      label: 'Agent Park',
      submenu: [
        { role: 'about', label: l('appmenu.about') },
        sep,
        page('appmenu.settings', 'settings', 'Command+,'),
        sep,
        { role: 'services', label: l('appmenu.services') },
        sep,
        { role: 'hide', label: l('appmenu.hide') },
        { role: 'hideOthers', label: l('appmenu.hideOthers') },
        { role: 'unhide', label: l('appmenu.showAll') },
        sep,
        { role: 'quit', label: l('appmenu.quit') }
      ]
    },
    {
      label: l('appmenu.file'),
      submenu: [
        page('appmenu.photo', 'photo'),
        sep,
        // not role 'close': that closes the key window, which may be the widget
        { label: l('appmenu.closeWindow'), accelerator: 'CommandOrControl+W', click: () => input.closeMain() }
      ]
    },
    {
      // the roles keep Cmd+Z / Shift+Cmd+Z / Cmd+X / Cmd+C / Cmd+V / Cmd+A working in text fields
      label: l('appmenu.edit'),
      submenu: [
        { role: 'undo', label: l('appmenu.undo') },
        { role: 'redo', label: l('appmenu.redo') },
        sep,
        { role: 'cut', label: l('appmenu.cut') },
        { role: 'copy', label: l('appmenu.copy') },
        { role: 'paste', label: l('appmenu.paste') },
        { role: 'delete', label: l('appmenu.delete') },
        { role: 'selectAll', label: l('appmenu.selectAll') },
        sep,
        page('appmenu.find', 'search', 'Command+F')
      ]
    },
    { label: l('appmenu.view'), submenu: view },
    {
      // the role: the system adds the open windows and its own commands for placing them
      role: 'window',
      label: l('appmenu.window'),
      submenu: [
        { role: 'minimize', label: l('appmenu.minimize') },
        { role: 'zoom', label: l('appmenu.zoom') },
        sep,
        // the way back to a window that was closed
        { label: l('appmenu.openPark'), click: () => run({ type: 'openPark' }) },
        sep,
        { role: 'front', label: l('appmenu.front') }
      ]
    },
    {
      // the role: the system puts its search field on top
      role: 'help',
      label: l('appmenu.help'),
      submenu: [
        page('appmenu.welcome', 'welcome'),
        page('appmenu.selfCheck', 'selfCheck'),
        sep,
        { label: l('appmenu.logs'), click: () => run({ type: 'openLogs' }) }
      ]
    }
  ];
}

export interface AppMenuDeps {
  platform: NodeJS.Platform;
  isPackaged: boolean;
  settings: SettingsStore;
  closeMain: () => void;
  state: () => AppMenuState;
  run: (action: AppMenuAction) => void;
}

export interface AppMenu {
  /** something the menu shows may have changed; the menu is made anew only if it has */
  refresh(): void;
  dispose(): void;
}

/** Sets the macOS menu (no-op elsewhere); follows the UI language and what it shows. */
export function installAppMenu(deps: AppMenuDeps): AppMenu {
  if (deps.platform !== 'darwin') return { refresh: () => {}, dispose: () => {} };
  let shown = '';
  const refresh = (): void => {
    const locale = deps.settings.locale();
    const state = deps.state();
    const next = JSON.stringify([locale, state]);
    if (next === shown) return;
    shown = next;
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMacMenuTemplate({ locale, isPackaged: deps.isPackaged, closeMain: deps.closeMain, state, run: deps.run })));
  };
  refresh();
  return { refresh, dispose: deps.settings.onChange(refresh) };
}
