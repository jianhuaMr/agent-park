/** The whole core with synthetic files of Codex and Antigravity: people appear, finish, leave with the switch. */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getVersion: () => '0.0.0-test', getPath: () => '', on: () => {} },
  ipcMain: { handle: () => {}, removeHandler: () => {}, on: () => {}, removeListener: () => {} },
  BrowserWindow: { getAllWindows: () => [] },
  shell: {}
}));

type AnyFn = (...a: unknown[]) => Promise<unknown>;

/** a disk that does not answer: calls for a path below `dir` made while it is set wait until the test is over */
const disk = vi.hoisted(() => ({ dir: '', waiting: [] as (() => void)[] }));
vi.mock('node:fs/promises', async (original) => {
  const real = (await original()) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...real };
  for (const name of ['stat', 'readdir', 'readFile', 'open']) {
    const fn = real[name] as AnyFn;
    out[name] = (...a: unknown[]) => {
      if (!disk.dir || !String(a[0]).startsWith(disk.dir)) return fn(...a);
      return new Promise<void>((go) => disk.waiting.push(go)).then(() => fn(...a));
    };
  }
  return out;
});

import { startCore } from '../../../src/main/core';
import { createSettingsStore } from '../../../src/main/core/settingsStore';
import { AGY_CONVERSATION, CODEX_THREAD, finishAgyTurn, finishCodexTurn, writeAgySession, writeCodexSession } from '../../otherTools';
import { tempDir, waitFor } from './helpers';

const CODEX = `codex:${CODEX_THREAD}`;
const AGY = `agy:${AGY_CONVERSATION}`;
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  disk.dir = '';
  for (const go of disk.waiting.splice(0)) go();
  for (const c of cleanups.splice(0).reverse()) await c();
});

describe('Codex and Antigravity in the core', () => {
  it('one person each, from working to finished; the switch removes and brings back', async () => {
    const home = tempDir('ao-tools-');
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    const work = join(home, 'garden');
    mkdirSync(work);
    const codexHome = join(home, 'codex');
    const agyHome = join(home, 'agy');
    const codex = writeCodexSession(codexHome, work);
    const agy = writeAgySession(agyHome, work);
    const settings = await createSettingsStore({ inMemory: true, systemLocale: () => 'en-US', log: () => {} });
    settings.update({ demoMode: 'off' });
    const env = { AGENT_OFFICE_E2E: '1', CODEX_HOME: codexHome, AGENT_PARK_AGY_HOME: agyHome };
    const core = await startCore({ settings, homeDir: home, env });
    cleanups.push(() => core.dispose());

    expect(core.registry.get(CODEX)).toMatchObject({ entrypoint: 'codex-cli', status: 'working', project: { name: 'garden' } });
    expect(core.registry.get(AGY)).toMatchObject({ entrypoint: 'agy-cli', status: 'working', project: { name: 'garden' } });
    expect(core.sources?.()).toEqual([
      { provider: 'claude', enabled: true, exists: expect.any(Boolean) as boolean, sessionCount: 0 },
      { provider: 'codex', enabled: true, exists: true, sessionCount: 1 },
      { provider: 'antigravity', enabled: true, exists: true, sessionCount: 1 }
    ]);

    finishCodexTurn(codex);
    finishAgyTurn(agy);
    await waitFor(() => !!core.registry.get(CODEX)?.delivery && !!core.registry.get(AGY)?.delivery, 10_000);

    settings.update({ sources: { codex: false } });
    expect(core.registry.get(CODEX)).toBeUndefined();
    expect(core.registry.get(AGY)).toBeDefined();
    settings.update({ sources: { codex: true } });
    await waitFor(() => !!core.registry.get(CODEX), 10_000);

    // both to and fro in one go, while their readers are in the middle of a look
    for (let i = 0; i < 5; i++) {
      settings.update({ sources: { codex: false, antigravity: false } });
      expect([core.registry.get(CODEX), core.registry.get(AGY)]).toEqual([undefined, undefined]);
      settings.update({ sources: { codex: true, antigravity: true } });
    }
    await waitFor(() => !!core.registry.get(CODEX) && !!core.registry.get(AGY), 2000);
    // switched off for good: nobody comes back by what was still being read
    settings.update({ sources: { codex: false, antigravity: false } });
    await new Promise((r) => setTimeout(r, 300));
    expect(core.registry.list().filter((a) => a.id === CODEX || a.id === AGY)).toEqual([]);
  }, 30_000);

  it('the reader hangs on the disk: off and on brings the people back all the same', async () => {
    const home = tempDir('ao-tools-');
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    const work = join(home, 'garden');
    mkdirSync(work);
    const codexHome = join(home, 'codex');
    const codex = writeCodexSession(codexHome, work);
    const settings = await createSettingsStore({ inMemory: true, systemLocale: () => 'en-US', log: () => {} });
    settings.update({ demoMode: 'off' });
    const core = await startCore({ settings, homeDir: home, env: { AGENT_OFFICE_E2E: '1', CODEX_HOME: codexHome } });
    cleanups.push(() => core.dispose());
    expect(core.registry.get(CODEX)).toBeDefined();

    // its next look does not come back
    disk.dir = codexHome;
    finishCodexTurn(codex);
    await waitFor(() => disk.waiting.length > 0, 10_000);
    disk.dir = '';

    settings.update({ sources: { codex: false } });
    expect(core.registry.get(CODEX)).toBeUndefined();
    settings.update({ sources: { codex: true } });
    await waitFor(() => !!core.registry.get(CODEX)?.delivery, 5000);
    expect(disk.waiting.length).toBeGreaterThan(0);
  }, 30_000);
});
