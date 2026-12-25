/**
 * (v0.1.2, macOS) The Dock: the menu of its icon (the system adds the open windows, "Options" and "Quit"
 * itself) and the number on it, how many people certainly wait for the user. A number cannot say
 * "perhaps", "failed" or "demo", so nobody but them is in it (docs/TRUST.md §2.4).
 */
import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { buildRoster, countAttention } from '@shared/attention';
import type { AgentSnapshot, Locale } from '@shared/types';
import { t } from './i18n';

export interface DockMenuInput {
  locale: Locale;
  widget: boolean;
  openPark: () => void;
  toggleWidget: () => void;
}

export function buildDockMenu(input: DockMenuInput): MenuItemConstructorOptions[] {
  return [
    { label: t(input.locale, 'appmenu.openPark'), click: () => input.openPark() },
    { label: t(input.locale, 'tray.widget'), type: 'checkbox', checked: input.widget, click: () => input.toggleWidget() }
  ];
}

/** who certainly waits for the user; demo people are nobody's */
export function waitingCount(agents: readonly AgentSnapshot[]): number {
  return countAttention(buildRoster(agents.filter((a) => a.origin !== 'demo'))).waiting;
}

export class Dock {
  private menu = '';
  private badge = '';

  /** `input`: read whenever something may have changed */
  constructor(private readonly input: () => DockMenuInput) {
    this.refresh();
  }

  refresh(): void {
    if (process.platform !== 'darwin' || !app.dock) return;
    const input = this.input();
    const next = JSON.stringify([input.locale, input.widget]);
    if (next === this.menu) return;
    this.menu = next;
    app.dock.setMenu(Menu.buildFromTemplate(buildDockMenu(input)));
  }

  setWaiting(n: number): void {
    if (process.platform !== 'darwin' || !app.dock) return;
    const text = n > 0 ? String(n) : '';
    if (text === this.badge) return;
    this.badge = text;
    app.dock.setBadge(text);
  }
}
