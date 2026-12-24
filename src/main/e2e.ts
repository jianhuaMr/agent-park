/**
 * E2E test hooks (only active with AGENT_OFFICE_E2E=1).
 *
 * Playwright attaches to the app after it has started, so early stdout lines can be
 * missed. In E2E mode every main-process console line is mirrored into a bounded buffer
 * on `globalThis.__agentOfficeLogs`, which tests read with
 *   electronApp.evaluate(() => globalThis.__agentOfficeLogs)
 * (see tests/e2e/helpers.ts `mainLogs` / `waitForLog`).
 */
import { format } from 'node:util';
import { DEFAULT_HOOK_PORT } from '@shared/settings';

/**
 * `AGENT_OFFICE_E2E_CLOCK_OFFSET_MS=<ms>` shifts the data core's clock (reproducible screenshots
 * at a fixed time of day: the test shifts the renderer's Date by the same offset).
 */
export function e2eClock(env: NodeJS.ProcessEnv = process.env): (() => number) | undefined {
  const offset = Number(env.AGENT_OFFICE_E2E_CLOCK_OFFSET_MS);
  return env.AGENT_OFFICE_E2E === '1' && Number.isFinite(offset) && offset !== 0 ? () => Date.now() + offset : undefined;
}

/**
 * `AGENT_OFFICE_E2E_HOOK_PORT=<port>` takes the place of the hook server's default port, so that a
 * test runs beside an installed app, which listens there. Counts in E2E mode only, and a port the
 * settings name themselves stays.
 */
export function e2eHookPort(settingsPort: number, env: NodeJS.ProcessEnv = process.env): number {
  if (env.AGENT_OFFICE_E2E !== '1' || settingsPort !== DEFAULT_HOOK_PORT) return settingsPort;
  const port = Number(env.AGENT_OFFICE_E2E_HOOK_PORT);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : settingsPort;
}

/**
 * The mark of a build that, in E2E mode, keeps away from an app installed on the same computer: its port,
 * the system-wide shortcut, notifications, the login item, the home folder. scripts/lib/app-sandbox.mjs
 * looks for it in the built file and starts nothing without it. A new guard gets a new number, here and
 * there: the builds from before it are then turned away.
 */
export const E2E_RULE = 'agent-park-e2e-rule-1';

export const E2E_LOG_KEY = '__agentOfficeLogs';
const MAX_LINES = 2000;

export function installE2EHooks(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  if (Array.isArray(g[E2E_LOG_KEY])) return;
  const lines: string[] = [];
  g[E2E_LOG_KEY] = lines;
  g.__agentParkE2eRule = E2E_RULE; // (used, or the build would leave it out)
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      lines.push(`[${level}] ${format(...args)}`);
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      original(...args);
    };
  }
}
