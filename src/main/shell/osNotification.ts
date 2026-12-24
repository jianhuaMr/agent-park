/**
 * Hands a notification to the operating system (what is worth one: ./notifications.ts).
 *
 * On Windows this leaves something behind for good: Electron ties the app's id to the running program with
 * a start menu shortcut and a registry entry, and neither is in a data folder. A build under test
 * (AGENT_OFFICE_E2E=1) shares its id with the app installed there, so it does not so much as ask Electron
 * whether there are notifications; tests read what would have been shown (`__aoNotified`, ./index.ts).
 *
 * (v0.1.2) On macOS a notification stays in Notification Center until it is clicked or cleared, hours later
 * as well, and the click has to find its person: it is kept as long, up to KEPT of them.
 */
import { existsSync } from 'node:fs';
import { Notification } from 'electron';
import { notificationFailureLine } from './notifications';

export interface OsNotifications {
  show(n: { title: string; body: string; silent?: boolean; onClick: () => void }): void;
  closeAll(): void;
}

/** the most notifications that are remembered on macOS; for an older one a click only brings the app forward */
const KEPT = 50;

export function osNotifications(icon: string, log: (line: string) => void): OsNotifications {
  const live = new Set<Notification>(); // keeps them from being collected, their click handlers with them
  return {
    show({ title, body, silent, onClick }) {
      if (process.env.AGENT_OFFICE_E2E === '1' || !Notification.isSupported()) return;
      try {
        const n = new Notification({ title, body, silent: silent ?? false, ...(process.platform !== 'darwin' && existsSync(icon) ? { icon } : {}) });
        live.add(n);
        const drop = (): void => void live.delete(n);
        n.on('click', () => {
          drop();
          onClick();
        });
        n.on('close', drop);
        n.on('failed', (_e, error) => {
          log(notificationFailureLine(error));
          drop();
        });
        if (process.platform !== 'darwin') setTimeout(drop, 120_000).unref();
        else if (live.size > KEPT) live.delete(live.values().next().value!);
        n.show();
      } catch (err) {
        log(`notification failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    closeAll() {
      for (const n of live) n.close();
      live.clear();
    }
  };
}
