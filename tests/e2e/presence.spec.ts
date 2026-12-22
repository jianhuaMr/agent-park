/**
 * A person of the team is in the park with or without a session, end to end. A synthetic session
 * is bound to a person, who sits down to work; it ends (SessionEnd hook) and the person stays in
 * the park, off for a rest; a new prompt in that session brings the same person back to work.
 * Checked on the scene (who is where), not on pixels. Synthetic transcript and hook requests,
 * temp dirs only.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { agentsOf, atDaytime, collectPageErrors, launchApp, personOf, postJson, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

const HTTP_HOOKS = { enabled: false, port: 47823, token: '', transport: 'http' as const };
const SESSION = '7a0e5e55-0000-4000-8000-00000000e2e8';
const CWD = '/work/demo-presence';

test('bind → work → unbind: the colleague stays in the park and comes back to work', async () => {
  test.setTimeout(180_000);
  app = await launchApp({ settings: { hooks: HTTP_HOOKS } });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  await atDaytime(page);

  // a terminal session starts in a project folder (synthetic path: a temp folder would be the
  // temporary group, whose people have no place in the team)
  const cwd = CWD;
  const dir = join(app.claudeConfigDir, 'projects', '-work-demo-presence');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${SESSION}.jsonl`);
  const line = (rec: Record<string, unknown>): void =>
    appendFileSync(file, `${JSON.stringify({ sessionId: SESSION, cwd, version: '2.1.0', entrypoint: 'cli', uuid: `u-${Math.random()}`, timestamp: new Date().toISOString(), ...rec })}\n`);
  line({ type: 'user', message: { role: 'user', content: 'Placeholder task' } });
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === SESSION)?.status, { timeout: 20_000 }).toBe('working');

  // bind: the session is a person of the team, who sits down at a place of their own
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === SESSION)?.staffId ?? null, { timeout: 20_000 }).not.toBe(null);
  const staffId = (await agentsOf(page)).find((a) => a.id === SESSION)!.staffId!;
  const resident = `staff:${staffId}`;
  await expect
    .poll(
      async () => {
        const p = await personOf(page, SESSION);
        return !!p && p.level === 'working' && p.spot !== null && p.spot === p.home;
      },
      { timeout: 40_000 }
    )
    .toBe(true);
  // nobody else is that person while the session is attached
  await expect.poll(() => personOf(page, resident), { timeout: 20_000 }).toBe(null);

  // unbind: the user ends the session in Claude Code
  const status = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.hooksInstall());
  expect(status).toMatchObject({ installed: true, serverRunning: true, transport: 'http' });
  const installed = JSON.parse(readFileSync(join(app.claudeConfigDir, 'settings.json'), 'utf8')) as {
    hooks: Record<string, Array<{ hooks: Array<{ url?: string }> }>>;
  };
  const url = installed.hooks.SessionStart?.[0]?.hooks[0]?.url ?? '';
  expect(url).toMatch(/\/park-hooks\//);
  const base = { session_id: SESSION, transcript_path: file, cwd };
  const endedAt = Date.now();
  expect((await postJson(url, { ...base, hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' })).status).toBe(200);
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === SESSION)?.status ?? 'offline').toBe('offline');

  // the person stays in the park (no walk to the gate), without a session, and settles somewhere
  await expect.poll(async () => (await personOf(page, resident))?.kind ?? null, { timeout: 15_000 }).toBe('resident');
  expect((await personOf(page, resident))!.leaving).toBe(false);
  expect(await personOf(page, SESSION)).toBe(null);
  await expect.poll(async () => (await personOf(page, resident))?.spot ?? null, { timeout: 40_000 }).not.toBe(null);

  // a new prompt in that session: the same person, back at work. (A prompt within the
  // registry's 2 s reorder window of the end may have been typed before it and does not revive the
  // session: write it after that window.)
  const left = endedAt + 3000 - Date.now();
  if (left > 0) await page.waitForTimeout(left);
  line({ type: 'user', message: { role: 'user', content: 'Placeholder follow-up' } });
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === SESSION)?.status, { timeout: 20_000 }).toBe('working');
  await expect
    .poll(
      async () => {
        const p = await personOf(page, SESSION);
        return p ? { level: p.level, atWork: p.spot !== null && p.spot === p.home } : null;
      },
      { timeout: 40_000 }
    )
    .toEqual({ level: 'working', atWork: true });
  expect((await agentsOf(page)).find((a) => a.id === SESSION)?.staffId).toBe(staffId);
  await expect.poll(() => personOf(page, resident), { timeout: 20_000 }).toBe(null);

  expect(pageErrors).toEqual([]);
});
