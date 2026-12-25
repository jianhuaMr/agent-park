/**
 * (v0.1.2) macOS: the menu of a right click on text. Electron shows none by itself, and the page says what
 * can be done there. Only the roles of the system, and nothing where there is nothing to do.
 */
import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import type { Locale } from '@shared/types';
import { t } from './i18n';

export interface TextUnderPointer {
  isEditable: boolean;
  selectionText: string;
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
}

export function textMenuTemplate(locale: Locale, at: TextUnderPointer): MenuItemConstructorOptions[] {
  const { editFlags: can } = at;
  const copy: MenuItemConstructorOptions = { role: 'copy', label: t(locale, 'appmenu.copy'), enabled: can.canCopy };
  if (!at.isEditable) return at.selectionText.trim() ? [copy] : [];
  return [
    { role: 'cut', label: t(locale, 'appmenu.cut'), enabled: can.canCut },
    copy,
    { role: 'paste', label: t(locale, 'appmenu.paste'), enabled: can.canPaste },
    { type: 'separator' },
    { role: 'selectAll', label: t(locale, 'appmenu.selectAll'), enabled: can.canSelectAll }
  ];
}

export function installTextMenu(win: BrowserWindow, platform: NodeJS.Platform, locale: () => Locale): void {
  if (platform !== 'darwin') return;
  win.webContents.on('context-menu', (_event, at) => {
    const template = textMenuTemplate(locale(), at);
    // a native menu left open under test would swallow the next synthetic input
    if (!template.length || process.env.AGENT_OFFICE_E2E === '1') return;
    Menu.buildFromTemplate(template).popup({ window: win });
  });
}
