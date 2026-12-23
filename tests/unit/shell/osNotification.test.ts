/**
 * A notification handed to Windows leaves a start menu shortcut and a registry entry under the app's id,
 * outside every data folder: a build under test must not show one, the app itself must.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => [] as Array<{ options: Record<string, unknown>; on: Record<string, (...a: unknown[]) => void>; show: () => void; close: () => void }>);
const isSupported = vi.hoisted(() => vi.fn(() => true));
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = isSupported;
    handlers: Record<string, (...a: unknown[]) => void> = {};
    show = vi.fn();
    close = vi.fn();
    constructor(options: Record<string, unknown>) {
      made.push({ options, on: this.handlers, show: this.show, close: this.close });
    }
    on(name: string, fn: (...a: unknown[]) => void): void {
      this.handlers[name] = fn;
    }
  }
}));

const { osNotifications } = await import('../../../src/main/shell/osNotification');

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  made.length = 0;
  isSupported.mockClear();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('osNotifications', () => {
  it('a build under test gives the system nothing, and does not even ask it', () => {
    vi.stubEnv('AGENT_OFFICE_E2E', '1');
    const system = osNotifications('no-icon.png', () => {});
    system.show({ title: 'T', body: 'B', onClick: () => {} });
    system.closeAll();
    expect(isSupported).not.toHaveBeenCalled();
    expect(made).toEqual([]);
  });

  it('the app shows it, a click on it counts, and at the end the ones still there are closed', () => {
    vi.stubEnv('AGENT_OFFICE_E2E', undefined);
    const [onClick, log] = [vi.fn(), vi.fn()];
    const system = osNotifications('no-icon.png', log);
    for (const title of ['clicked', 'failed', 'left']) system.show({ title, body: 'B', onClick });
    expect(made.map((n) => n.options)).toEqual(['clicked', 'failed', 'left'].map((title) => ({ title, body: 'B', silent: false })));
    for (const n of made) expect(n.show).toHaveBeenCalledTimes(1);
    made[0]!.on.click!();
    expect(onClick).toHaveBeenCalledTimes(1);
    made[1]!.on.failed!({}, 'not allowed');
    expect(log).toHaveBeenCalledWith('notification not shown: not allowed');
    system.closeAll();
    expect(made.map((n) => vi.mocked(n.close).mock.calls.length)).toEqual([0, 0, 1]);
  });

  it('nothing on a system without notifications', () => {
    vi.stubEnv('AGENT_OFFICE_E2E', undefined);
    isSupported.mockReturnValueOnce(false);
    osNotifications('no-icon.png', () => {}).show({ title: 'T', body: 'B', onClick: () => {} });
    expect(made).toEqual([]);
  });

  it('is the only way to the system: nobody else in the main process makes notifications', () => {
    const main = resolve(import.meta.dirname, '../../../src/main');
    const files = readdirSync(main, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    const using = files.filter((f) => /\bNotification\b[^;]*from 'electron'|new Notification\(|electron\.Notification/.test(readFileSync(join(main, f), 'utf8')));
    expect(using.map((f) => f.replaceAll('\\', '/'))).toEqual(['shell/osNotification.ts']);
  });
});
