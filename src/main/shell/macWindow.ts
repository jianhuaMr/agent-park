/**
 * (v0.1.2) What the windows are on macOS, and only there (no Electron at runtime: unit-tested).
 *
 * Main window: the title bar is hidden and the three traffic lights stand on the canvas, in the line of the
 * brand (its pill is 36 px high and begins 12 px from the top: ui/canvas.css, ui/mac/mac.css); what can be
 * scrolled bounces at its end. In full screen the system takes the lights away, so the page is told.
 *
 * Widget: a panel. It is on every Space, may lie over an app in full screen, and a click on it does not
 * bring the whole app forward.
 */
import type { BrowserWindow, BrowserWindowConstructorOptions, VisibleOnAllWorkspacesOptions } from 'electron';
import type { MainWindowState } from '@shared/ipc';

/** from the window's top left corner to the first light, px; a light is 14 px high, so its middle is at 30 */
export const TRAFFIC_LIGHTS = { x: 20, y: 23 } as const;

export function mainWindowLook(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform !== 'darwin') return {};
  return { titleBarStyle: 'hidden', trafficLightPosition: { ...TRAFFIC_LIGHTS } };
}

/** the part of `webPreferences` that is macOS's own */
export function mainPageLook(platform: NodeJS.Platform): { scrollBounce?: boolean } {
  return platform === 'darwin' ? { scrollBounce: true } : {};
}

export function widgetWindowLook(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform !== 'darwin') return {};
  // the page draws its own round corners and shadow; the window is the see-through rectangle around them
  return { type: 'panel', roundedCorners: false, hiddenInMissionControl: true };
}

/**
 * For `setVisibleOnAllWorkspaces`. Without `skipTransformProcessType` Electron makes the whole app one that
 * has no Dock icon as soon as a window may lie over full-screen apps.
 */
export const ON_EVERY_SPACE: VisibleOnAllWorkspacesOptions = { visibleOnFullScreen: true, skipTransformProcessType: true };
/** … and for a window that is on every Space, but not over apps in full screen */
export const ON_EVERY_DESKTOP: VisibleOnAllWorkspacesOptions = { skipTransformProcessType: true };

/** Tells the page whether the window is in full screen: when that changes, and once it has loaded (again). */
export function tellFullScreen(win: BrowserWindow, platform: NodeJS.Platform, tell: (s: MainWindowState) => void): void {
  if (platform !== 'darwin') return;
  const now = (): void => {
    if (!win.isDestroyed()) tell({ fullScreen: win.isFullScreen() });
  };
  win.on('enter-full-screen', now);
  win.on('leave-full-screen', now);
  win.webContents.on('did-finish-load', now);
}
