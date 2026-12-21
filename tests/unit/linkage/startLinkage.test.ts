/**
 * startLinkage and the hook token: it is generated once when missing, but never for a
 * settings.json that could not be read (the real token is unknown, not missing).
 */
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
import { createSettingsStore } from '../../../src/main/core/settingsStore';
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
