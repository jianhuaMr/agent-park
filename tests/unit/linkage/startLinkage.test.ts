/**
 * startLinkage and the hook token: it is generated once when missing, but never for a
 * settings.json that could not be read (the real token is unknown, not missing). And the hook
 * server's port in test mode: a test beside an installed app must not meet it.
 */
import { createServer, type AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const userData = vi.hoisted(() => {
  process.env.AGENT_OFFICE_E2E = '1'; // no external program is run (read when the module loads)
  return { dir: '' };
});

vi.mock('electron', () => ({
  app: { getVersion: () => '9.9.9-test', getLocale: () => 'en-US', getPath: () => userData.dir, isPackaged: false },
  ipcMain: { handle: () => {}, removeHandler: () => {} },
  shell: {}
}));

import type { LinkageDeps } from '../../../src/main/contracts';
import { DEFAULT_HOOK_PORT } from '@shared/settings';
import { createSettingsStore } from '../../../src/main/core/settingsStore';
import { e2eHookPort } from '../../../src/main/e2e';
import { startLinkage } from '../../../src/main/linkage';

let dir = '';
const configDirBefore = process.env.CLAUDE_CONFIG_DIR;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ao-linkage-'));
  userData.dir = dir;
  process.env.CLAUDE_CONFIG_DIR = join(dir, 'claude'); // never the real ~/.claude
});

afterEach(() => {
  if (configDirBefore === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = configDirBefore;
  rmSync(dir, { recursive: true, force: true });
});

describe('startLinkage: settings.json that could not be read', () => {
  it('generates no hook token and leaves the file as it is', async () => {
    const file = join(dir, 'settings.json');
    const original = JSON.stringify({ hooks: { enabled: true, token: 'the-real-token-of-the-hooks' } });
    writeFileSync(file, original);
    const settings = await createSettingsStore({
      filePath: file,
      systemLocale: () => 'en',
      log: () => {},
      retryDelaysMs: [],
      readFile: async () => {
        throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      }
    });
    expect(settings.unreadable).toBe(true);

    const linkage = await startLinkage({
      settings,
      core: { sink: { emit: () => {}, emitMany: () => {} }, registry: { get: () => undefined }, configDirStats: () => [] },
      shell: { broadcast: () => {} }
    } as unknown as LinkageDeps);
    try {
      expect(settings.get().hooks.token).toBe('');
    } finally {
      await linkage.dispose();
      await settings.flush();
    }
    expect(readFileSync(file, 'utf8')).toBe(original);
  });
});

describe('the hook port in test mode', () => {
  const env = (port: string | undefined, e2e = '1'): NodeJS.ProcessEnv => ({ AGENT_OFFICE_E2E: e2e, AGENT_OFFICE_E2E_HOOK_PORT: port });

  it('takes the place of the default port, in test mode only; a port of the settings stays', () => {
    expect(e2eHookPort(DEFAULT_HOOK_PORT, env('50123'))).toBe(50123);
    expect(e2eHookPort(DEFAULT_HOOK_PORT, env('50123', ''))).toBe(DEFAULT_HOOK_PORT);
    expect(e2eHookPort(DEFAULT_HOOK_PORT, env('50123', '0'))).toBe(DEFAULT_HOOK_PORT);
    expect(e2eHookPort(50999, env('50123'))).toBe(50999);
    for (const bad of [undefined, '', 'x', '80', '70000', '5.5']) expect(e2eHookPort(DEFAULT_HOOK_PORT, env(bad))).toBe(DEFAULT_HOOK_PORT);
  });

  it('is where the server listens', async () => {
    const probe = createServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
    const { port } = probe.address() as AddressInfo;
    await new Promise((r) => probe.close(r));
    vi.stubEnv('AGENT_OFFICE_E2E_HOOK_PORT', String(port));
    const settings = await createSettingsStore({ inMemory: true, systemLocale: () => 'en', log: () => {} });
    settings.update({ hooks: { enabled: true, transport: 'http' } });
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((l: string) => void lines.push(l));
    const linkage = await startLinkage({
      settings,
      core: { sink: { emit: () => {}, emitMany: () => {} }, registry: { get: () => undefined }, configDirStats: () => [] },
      shell: { broadcast: () => {} }
    } as unknown as LinkageDeps);
    await linkage.dispose();
    log.mockRestore();
    vi.unstubAllEnvs();
    expect(lines.filter((l) => l.includes('listening on'))).toEqual([expect.stringContaining(`:${port}/`)]);
  });
});
