/** Codex and Antigravity sessions (synthetic files in an isolated home) are people of the park, with a switch each. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { AGY_CONVERSATION, CODEX_THREAD, finishAgyTurn, finishCodexTurn, writeAgySession, writeCodexSession } from '../otherTools';
import { agentsOf, collectPageErrors, hideMainWindow, launchApp, showRoster, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

const CODEX = `codex:${CODEX_THREAD}`;
const AGY = `agy:${AGY_CONVERSATION}`;

let app: LaunchedApp | undefined;
let home: string | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  if (home) rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  home = undefined;
});

test('Codex and Antigravity sessions become people; the switch in Connections removes them', async () => {
  home = mkdtempSync(join(tmpdir(), 'agent-park-tools-'));
  const work = join(home, 'garden');
  mkdirSync(work);
  const codexHome = join(home, 'codex');
  const agyHome = join(home, 'agy');
  const codex = writeCodexSession(codexHome, work);
  const agy = writeAgySession(agyHome, work);
  app = await launchApp({ env: { CODEX_HOME: codexHome, AGENT_PARK_AGY_HOME: agyHome } });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);

  await expect.poll(async () => (await agentsOf(page)).map((a) => a.id), { timeout: 15_000 }).toEqual(expect.arrayContaining([CODEX, AGY]));
  const list = await showRoster(page);
  await expect(list.locator(`[data-agent-id="${CODEX}"] .ao-provider`)).toHaveText('Codex');
  await expect(list.locator(`[data-agent-id="${AGY}"] .ao-provider`)).toHaveText('Antigravity');

  finishCodexTurn(codex);
  finishAgyTurn(agy);
  await expect
    .poll(async () => (await agentsOf(page)).filter((a) => a.delivery).map((a) => a.id), { timeout: 15_000 })
    .toEqual(expect.arrayContaining([CODEX, AGY]));

  // the rest is about the readers, not the picture
  await hideMainWindow(app, page);
  const setCodex = (on: boolean) => page.evaluate((v) => (globalThis as unknown as OfficeWindow).office.updateSettings({ sources: { codex: v } }), on);
  await setCodex(false);
  await expect.poll(async () => (await agentsOf(page)).map((a) => a.id)).not.toContain(CODEX);
  expect((await agentsOf(page)).map((a) => a.id)).toContain(AGY);
  await setCodex(true);
  await expect.poll(async () => (await agentsOf(page)).map((a) => a.id), { timeout: 15_000 }).toContain(CODEX);
  expect(pageErrors).toEqual([]);
});
