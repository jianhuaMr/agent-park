/**
 * System tray icon + menu (rebuilt from the registry, throttled to once per second).
 * The menu content comes from the pure `buildTrayMenuModel` (trayMenu.ts).
 */
import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { resourcePath } from '../paths';
import type { TrayAction, TrayMenuItem } from './trayMenu';

export interface TrayDeps {
  model: () => TrayMenuItem[];
  tooltip: () => string;
  onAgent: (agentId: string) => void;
  onAction: (action: TrayAction) => void;
  /** left click on Windows/Linux */
  onClick: () => void;
  /** (v0.1.2) somebody certainly waits for the user: on macOS the icon has another shape then */
  waiting?: () => boolean;
  log?: (line: string) => void;
}

export function trayIconImage(waiting = false): Electron.NativeImage {
  if (process.platform === 'darwin') {
    // "Template" suffix + @2x sibling are picked up automatically; the menu bar colours it, so only the
    // shape can say that somebody waits
    const img = nativeImage.createFromPath(resourcePath('tray', waiting ? 'trayWaitingTemplate.png' : 'trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(resourcePath('tray', 'tray.png'));
}

export function toMenuTemplate(
  items: TrayMenuItem[],
  handlers: { onAgent: (id: string) => void; onAction: (a: TrayAction) => void }
): MenuItemConstructorOptions[] {
  return items.map((item): MenuItemConstructorOptions => {
    switch (item.kind) {
      case 'header':
        return { label: item.label, enabled: false };
      case 'agent':
        return { label: item.label, click: () => handlers.onAgent(item.agentId) };
      case 'more':
        return { label: item.label, click: () => handlers.onAction('showMain') };
      case 'separator':
        return { type: 'separator' };
      case 'toggle':
        return { label: item.label, type: 'checkbox', checked: item.checked, enabled: item.enabled !== false, click: () => handlers.onAction(item.action) };
      case 'action':
        return { label: item.label, enabled: item.enabled !== false, click: () => handlers.onAction(item.action) };
      case 'submenu':
        return { label: item.label, submenu: toMenuTemplate(item.items, handlers) };
    }
  });
}

/** ms */
const OPEN_AT_MOST = 120_000;

export class TrayController {
  private tray: Tray | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastBuild = 0;
  private lastSignature = '';
  private waits = false;
  private disposed = false;
  /** the menu is open since then (ms), 0: it is not. Another one put under it would leave its lines without effect */
  private openedAt = 0;

  constructor(private readonly deps: TrayDeps) {
    try {
      this.tray = new Tray(trayIconImage());
      this.tray.setToolTip('Agent Park');
      if (process.platform !== 'darwin') this.tray.on('click', () => deps.onClick());
      this.build();
    } catch (err) {
      this.tray = null;
      (deps.log ?? console.warn)(`[shell] tray unavailable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  get available(): boolean {
    return this.tray !== null && !this.tray.isDestroyed();
  }

  /** Rebuild soon (at most once per second). */
  refresh(): void {
    if (!this.available || this.disposed || this.timer) return;
    const wait = Math.max(0, this.lastBuild + 1000 - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.build();
    }, wait);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
    this.tray = null;
  }

  private build(): void {
    const tray = this.tray;
    if (!tray || tray.isDestroyed() || this.disposed) return;
    this.lastBuild = Date.now();
    const waits = process.platform === 'darwin' && this.deps.waiting?.() === true;
    if (waits !== this.waits) {
      this.waits = waits;
      tray.setImage(trayIconImage(waits));
    }
    const items = this.deps.model();
    const tooltip = this.deps.tooltip();
    const signature = JSON.stringify([items, tooltip]);
    if (signature === this.lastSignature) return;
    // (v0.1.2) not while somebody reads it; the end of it asks again. In case that is never said, not for ever
    if (this.openedAt && Date.now() - this.openedAt < OPEN_AT_MOST) return;
    this.lastSignature = signature;
    tray.setToolTip(tooltip);
    const menu = Menu.buildFromTemplate(toMenuTemplate(items, this.deps));
    if (process.platform === 'darwin') {
      menu.on('menu-will-show', () => (this.openedAt = Date.now()));
      menu.on('menu-will-close', () => {
        this.openedAt = 0;
        this.refresh();
      });
    }
    this.openedAt = 0;
    tray.setContextMenu(menu);
  }
}
