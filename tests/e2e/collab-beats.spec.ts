/**
 * A task, asking and answering, end to end: a synthetic Claude Code session (hook requests only) is given
 * a task: one paper plane flies over from me, and none after a reload. It asks the user for a permission: the colleague walks over to me and waits there with "!"; the call runs:
 * back to work, nothing left of the question. A window reloaded while somebody asks shows them
 * where they stand, without walking in again. The collaboration record has each moment once.
 * Checked on the scene, not on pixels; pictures of the moments are kept as artifacts. Synthetic
 * hook requests and temp dirs only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { HTTP_HOOKS, collectPageErrors, expect, launchApp, personOf, postJson, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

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

/** what this session says, as hook requests */
function voice(url: string, session: string): (body: Record<string, unknown>) => Promise<void> {
  const base = { session_id: session, transcript_path: join(app!.claudeConfigDir, 'projects', '-work-demo-collab', `${session}.jsonl`), cwd: CWD };
  return async (body) => {
    expect((await postJson(url, { ...base, ...body })).status).toBe(200);
  };
}

/** a session that asks for a permission: prompt, the call, the dialog */
async function askForPermission(url: string, session: string): Promise<(body: Record<string, unknown>) => Promise<void>> {
  const send = voice(url, session);
  await send({ hook_event_name: 'SessionStart', source: 'startup', model: 'claude-sonnet-4-5' });
  await send({ hook_event_name: 'UserPromptSubmit', permission_mode: 'default', prompt: 'Placeholder task' });
  await send({ hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Bash', tool_input: { command: 'make placeholder' }, tool_use_id: 'toolu_collab_1' });
  await send({ hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' });
  return send;
}

const allowAndRun = (send: (body: Record<string, unknown>) => Promise<void>): Promise<void> =>
  send({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'toolu_collab_1', tool_input: { command: 'make placeholder' }, tool_response: { stdout: 'ok' } });

/** From now on: how many paper planes were in the air at once in any picture, where the first one began, and what the engine said to live moments of this session. */
function watchPlanes(page: Page, session: string): Promise<void> {
  return page.evaluate((id) => {
    interface Beat {
      kind: string;
      agentId: string;
      live: boolean;
    }
    interface Seen {
      most: number;
      from: number | null;
      played: string[];
      refused: string[];
    }
    const g = globalThis as unknown as {
      __planes: Seen;
      requestAnimationFrame(f: () => void): void;
      __aoEngine: { beat(b: Beat): boolean; sim: { props(out: object[]): void; actors: Map<string, { x: number; z: number }> } };
    };
    const seen: Seen = (g.__planes = { most: 0, from: null, played: [], refused: [] });
    const e = g.__aoEngine;
    const beat = e.beat.bind(e);
    e.beat = (b) => {
      const yes = beat(b);
      if (b.live && b.agentId === id) (yes ? seen.played : seen.refused).push(b.kind);
      return yes;
    };
    const look = (): void => {
      const all: object[] = [];
      e.sim.props(all);
      const planes = (all as { kind: string; x: number; z: number }[]).filter((p) => p.kind === 'plane');
      const me = e.sim.actors.get('@me');
      if (planes[0] && me) seen.from ??= Math.hypot(planes[0].x - me.x, planes[0].z - me.z);
      seen.most = Math.max(seen.most, planes.length);
      g.requestAnimationFrame(look);
    };
    look();
  }, session);
}
const planesSeen = (page: Page): Promise<{ most: number; from: number | null; played: string[]; refused: string[] }> =>
  page.evaluate(() => (globalThis as unknown as { __planes: { most: number; from: number | null; played: string[]; refused: string[] } }).__planes);

test('a task is given: one paper plane from me to them; after a reload it is history and none flies', async () => {
  test.setTimeout(120_000);
  const SESSION = '7a0e5e55-0000-4000-8000-0000000c0ab3';
  app = await launchApp({ settings: { hooks: HTTP_HOOKS } });
  const page = await app.mainWindow();
  await waitForUi(page);
  await meHere(page);
  const send = voice(await hookUrl(page), SESSION);
  await send({ hook_event_name: 'SessionStart', source: 'startup', model: 'claude-sonnet-4-5' });
  await expect.poll(async () => (await personOf(page, SESSION)) !== null, { timeout: 20_000 }).toBe(true);
  // the page knows the record by now: what comes next is news
  await watchPlanes(page, SESSION);

  await send({ hook_event_name: 'UserPromptSubmit', permission_mode: 'default', prompt: 'Placeholder task' });
  await expect.poll(async () => (await planesSeen(page)).most, { timeout: 15_000 }).toBe(1);
  await momentShot(page, '0-paper-plane.png');
  await page.waitForTimeout(3_500);
  const flown = await planesSeen(page);
  expect(flown.most).toBe(1);
  expect(flown.from!).toBeLessThan(1);
  expect(flown.played).toHaveLength(1);
  expect((await personOf(page, SESSION))?.level).toBe('working');
  expect(await moments(page, SESSION)).toContain(flown.played[0]);

  await page.reload();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  await watchPlanes(page, SESSION);
  await expect.poll(async () => (await personOf(page, SESSION))?.level ?? null, { timeout: 20_000 }).toBe('working');
  await page.waitForTimeout(3_000);
  expect(await planesSeen(page)).toMatchObject({ most: 0, played: [] });
  expect(pageErrors).toEqual([]);
});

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
