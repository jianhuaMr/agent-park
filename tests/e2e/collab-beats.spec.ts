/**
 * Asking and answering, end to end: a synthetic Claude Code session (hook requests only) asks the
 * user for a permission: the colleague walks over to me and waits there with "!"; the call runs:
 * back to work, nothing left of the question. A window reloaded while somebody asks shows them
 * where they stand, without walking in again. The collaboration record has each moment once.
 * Checked on the scene, not on pixels; pictures of the moments are kept as artifacts. Synthetic
 * hook requests and temp dirs only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, launchApp, personOf, postJson, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

const HTTP_HOOKS = { enabled: false, port: 47825, token: '', transport: 'http' as const };
const CWD = '/work/demo-collab';

/** I am at the computer: somebody who asks can come to me */
async function meHere(page: Page): Promise<void> {
  await expect.poll(async () => (await personOf(page, '@me'))?.spot ?? null, { timeout: 20_000 }).not.toBe(null);
}

/** the moments of this session in the collaboration record */
function moments(page: Page, session: string): Promise<string[]> {
  return page.evaluate(async (id) => {
    const collab = (await (globalThis as unknown as OfficeWindow).office.getInitialState()).agents.collab;
    return (collab?.moments ?? []).filter((m) => m.agentId === id).map((m) => m.kind);
  }, session);
}

async function momentShot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(name) });
}

async function hookUrl(page: Page): Promise<string> {
  const status = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.hooksInstall());
  expect(status).toMatchObject({ installed: true, serverRunning: true, transport: 'http' });
  const installed = JSON.parse(readFileSync(join(app!.claudeConfigDir, 'settings.json'), 'utf8')) as {
    hooks: Record<string, Array<{ hooks: Array<{ url?: string }> }>>;
  };
  const url = installed.hooks.SessionStart?.[0]?.hooks[0]?.url ?? '';
  expect(url).toMatch(/\/park-hooks\//);
  return url;
}

/** a session that asks for a permission: prompt, the call, the dialog */
async function askForPermission(url: string, session: string): Promise<(body: Record<string, unknown>) => Promise<void>> {
  const base = { session_id: session, transcript_path: join(app!.claudeConfigDir, 'projects', '-work-demo-collab', `${session}.jsonl`), cwd: CWD };
  const send = async (body: Record<string, unknown>): Promise<void> => {
    expect((await postJson(url, { ...base, ...body })).status).toBe(200);
  };
  await send({ hook_event_name: 'SessionStart', source: 'startup', model: 'claude-sonnet-4-5' });
  await send({ hook_event_name: 'UserPromptSubmit', permission_mode: 'default', prompt: 'Placeholder task' });
  await send({ hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Bash', tool_input: { command: 'make placeholder' }, tool_use_id: 'toolu_collab_1' });
  await send({ hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' });
  return send;
}

const allowAndRun = (send: (body: Record<string, unknown>) => Promise<void>): Promise<void> =>
  send({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'toolu_collab_1', tool_input: { command: 'make placeholder' }, tool_response: { stdout: 'ok' } });

test('asks, is allowed: the colleague comes to me, waits, and goes back to work', async () => {
  test.setTimeout(120_000);
  const SESSION = '7a0e5e55-0000-4000-8000-0000000c0ab1';
  app = await launchApp({ settings: { hooks: HTTP_HOOKS } });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  await meHere(page);
  const url = await hookUrl(page);

  const send = await askForPermission(url, SESSION);
  await expect.poll(async () => (await personOf(page, SESSION))?.level ?? null, { timeout: 20_000 }).toBe('waiting');
  await momentShot(page, '1-coming-to-me.png');
  await expect.poll(async () => (await personOf(page, SESSION))?.spot ?? '', { timeout: 40_000 }).toMatch(/^ask\d$/);
  await momentShot(page, '2-asks-beside-me.png');
  expect((await moments(page, SESSION)).filter((k) => k === 'asksMe')).toHaveLength(1);

  await allowAndRun(send);
  await expect.poll(async () => (await personOf(page, SESSION))?.level ?? null, { timeout: 20_000 }).toBe('working');
  await momentShot(page, '3-going-back.png');
  await expect
    .poll(
      async () => {
        const p = await personOf(page, SESSION);
        return !!p && p.spot !== null && p.spot === p.home;
      },
      { timeout: 40_000 }
    )
    .toBe(true);

  // more news of the same session adds nothing to it
  await send({ hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Read', tool_input: { file_path: 'placeholder.txt' }, tool_use_id: 'toolu_collab_2' });
  await send({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_use_id: 'toolu_collab_2', tool_input: { file_path: 'placeholder.txt' }, tool_response: { ok: true } });
  const kinds = (await moments(page, SESSION)).filter((k) => k === 'asksMe' || k === 'approved');
  expect(kinds).toEqual(['asksMe', 'approved']);
  expect((await personOf(page, SESSION))?.level).toBe('working');

  expect(pageErrors).toEqual([]);
});

test('a window reloaded while somebody asks: they already stand beside me', async () => {
  test.setTimeout(120_000);
  const SESSION = '7a0e5e55-0000-4000-8000-0000000c0ab2';
  app = await launchApp({ settings: { hooks: HTTP_HOOKS } });
  const page = await app.mainWindow();
  await waitForUi(page);
  await meHere(page);
  const url = await hookUrl(page);
  const send = await askForPermission(url, SESSION);
  await expect.poll(async () => (await personOf(page, SESSION))?.level ?? null, { timeout: 20_000 }).toBe('waiting');

  await page.reload();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  // the whole walk from the gate takes longer than this
  await expect.poll(async () => (await personOf(page, SESSION))?.spot ?? '', { timeout: 5_000 }).toMatch(/^ask\d$/);
  await momentShot(page, '4-after-reload.png');

  await allowAndRun(send);
  await expect.poll(async () => (await personOf(page, SESSION))?.level ?? null, { timeout: 20_000 }).toBe('working');
  await expect.poll(async () => (await personOf(page, SESSION))?.spot ?? 'ask', { timeout: 40_000 }).not.toMatch(/^ask/);
  expect(pageErrors).toEqual([]);
});
