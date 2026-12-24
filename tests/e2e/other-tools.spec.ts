/** Codex and Antigravity sessions (synthetic files in an isolated home) are people of the park, with a switch each. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { AGY_CONVERSATION, CODEX_THREAD, finishAgyTurn, finishCodexTurn, writeAgySession, writeCodexSession } from '../otherTools';
import { agentsOf, collectPageErrors, expect, hideMainWindow, launchApp, personOf, showMainWindow, showRoster, tempRoot, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

const CODEX = `codex:${CODEX_THREAD}`;
const AGY = `agy:${AGY_CONVERSATION}`;

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('Codex and Antigravity sessions become people; the switch in Connections removes them and brings them back', async () => {
  test.setTimeout(120_000);
  const home = tempRoot('tools');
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
  const set = (sources: { codex?: boolean; antigravity?: boolean }) =>
    page.evaluate((v) => (globalThis as unknown as OfficeWindow).office.updateSettings({ sources: v }), sources);
  const ids = async (): Promise<string[]> => (await agentsOf(page)).map((a) => a.id);
  await set({ codex: false });
  await expect.poll(ids).not.toContain(CODEX);
  expect(await ids()).toContain(AGY);
  await set({ codex: true });
  await expect.poll(ids, { timeout: 15_000 }).toContain(CODEX);

  // to and fro without waiting for the readers in between: the last word counts, for both tools
  for (let i = 0; i < 4; i++) {
    await set({ codex: false, antigravity: false });
    expect(await ids()).toEqual([]);
    await set({ codex: true, antigravity: true });
  }
  await expect.poll(ids, { timeout: 15_000 }).toEqual(expect.arrayContaining([CODEX, AGY]));

  // and they are people of the park again, not only lines of the list
  await showMainWindow(app, page);
  for (const id of [CODEX, AGY]) await expect.poll(() => personOf(page, id), { timeout: 30_000, message: id }).not.toBeNull();
  expect(pageErrors).toEqual([]);
});
