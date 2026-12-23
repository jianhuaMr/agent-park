/**
 * Me in the park, end to end: my figure is at my place at the long table; a fake idle source (E2E
 * mode: the real idle time of a test display that gets no input only grows) lets it walk out after
 * 5 minutes without input and the collaboration record hears it; the tray's "勿扰" puts headphones
 * on it, the tray and Settings → 我 say the same line, the end is stored; a name typed in Settings
 * is the one over my head. Checked on the scene, the tray model and settings.json; pictures go to
 * artifacts/screenshots/me/.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { SCREENSHOT_DIR, collectPageErrors, expect, launchApp, personOf, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

type MainGlobals = {
  __aoTrayAction?: (a: string) => void;
  __aoTrayModel?: () => { kind: string; label?: string; items?: { kind: string; label?: string; action?: string; enabled?: boolean }[] }[];
  __aoSetIdleSeconds?: (sec: number) => void;
  __aoMePower?: (event: string) => void;
  __aoMeState?: () => { present: boolean | null };
};

/** 'here': at my place; 'gone': not in the park; else on the way */
async function me(page: Page): Promise<'here' | 'gone' | 'walking'> {
  const p = await personOf(page, '@me');
  return !p ? 'gone' : p.spot ? 'here' : 'walking';
}
/** what the painter was told about me */
const told = (page: Page): Promise<{ name: string; present: boolean; dnd: boolean } | null> =>
  page.evaluate(() => {
    const m = (globalThis as unknown as { __aoEngine?: { me: { name: string; present: boolean; dnd?: boolean } | null } }).__aoEngine?.me;
    return m ? { name: m.name, present: m.present, dnd: m.dnd === true } : null;
  });

async function parkShot(page: Page, name: string): Promise<void> {
  const dir = join(SCREENSHOT_DIR, 'me');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name) });
}

test('my place: there, away after 5 minutes idle, back; do-not-disturb from the tray puts headphones on', async () => {
  test.setTimeout(180_000);
  app = await launchApp();
  const { electronApp } = app;
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);

  // at my place, "我", no headphones
  await expect.poll(() => me(page), { timeout: 20_000 }).toBe('here');
  expect(await told(page)).toEqual({ name: '我', present: true, dnd: false });
  await parkShot(page, 'present.png');

  // 5 minutes without input: my figure walks out through the gate; the collaboration record hears it
  await electronApp.evaluate((_e, sec) => (globalThis as unknown as MainGlobals).__aoSetIdleSeconds!(sec), 301);
  await expect.poll(() => me(page), { timeout: 40_000 }).toBe('gone');
  await expect
    .poll(() => page.evaluate(async () => (await (globalThis as unknown as OfficeWindow).office.getInitialState()).agents.collab?.me.presence))
    .toBe('away');
  await parkShot(page, 'away.png');

  // input again: back at my place
  await electronApp.evaluate((_e, sec) => (globalThis as unknown as MainGlobals).__aoSetIdleSeconds!(sec), 0);
  await expect.poll(() => me(page), { timeout: 40_000 }).toBe('here');
  // a locked screen is away at once, unlocked is back
  await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoMePower!('lock-screen'));
  await expect.poll(() => me(page), { timeout: 40_000 }).toBe('gone');
  await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoMePower!('unlock-screen'));
  await expect.poll(() => me(page), { timeout: 40_000 }).toBe('here');

  // do-not-disturb for an hour from the tray
  const before = Date.now();
  await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoTrayAction!('dnd:hour'));
  await expect.poll(() => told(page), { timeout: 10_000 }).toMatchObject({ present: true, dnd: true });
  expect(await me(page)).toBe('here');
  await parkShot(page, 'dnd.png');
  const state = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.getMeState!());
  expect(state.dnd.active).toBe(true);
  expect(state.dnd.source).toBe('manual');
  expect(state.dnd.until! - before).toBeGreaterThanOrEqual(3_600_000 - 5_000);
  // the tray says until when, in the same words as Settings → 我
  const model = await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoTrayModel!());
  const line = model[1]?.label ?? '';
  expect(line).toMatch(/^勿扰中（到(明天)? \d\d:\d\d）$/);
  const sub = model.find((i) => i.kind === 'submenu');
  expect(sub?.items?.find((i) => i.action === 'dnd:off')?.enabled).toBe(true);
  // stored (a timed one survives a restart)
  await expect
    .poll(() => (JSON.parse(readFileSync(join(app!.userDataDir, 'settings.json'), 'utf8')) as { dnd?: { until?: number } }).dnd?.until ?? 0, { timeout: 5_000 })
    .toBe(state.dnd.until);

  // Settings → 我: the same line; a name typed there is the one over my head
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-tab-me').click();
  await expect(page.getByTestId('me-dnd-line')).toHaveText(line);
  await page.getByTestId('me-name').fill('小测');
  await page.getByTestId('me-name').blur();
  await expect.poll(async () => (await told(page))?.name, { timeout: 10_000 }).toBe('小测');
  await page.screenshot({ path: join(SCREENSHOT_DIR, 'me', 'settings-me.png') });
  await page.getByTestId('me-dnd-end').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOT_DIR, 'me', 'settings-me-dnd.png') });

  // off from the tray: the headphones come off, Settings says so
  await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoTrayAction!('dnd:off'));
  await expect.poll(async () => (await told(page))?.dnd, { timeout: 10_000 }).toBe(false);
  await expect(page.getByTestId('me-dnd-line')).toContainText('现在没有勿扰');

  expect(pageErrors).toEqual([]);
});

test('presence off in Settings: my figure always stays, idle time is not read', async () => {
  test.setTimeout(60_000);
  app = await launchApp({ settings: { me: { name: '', presence: false } } });
  const { electronApp } = app;
  const page = await app.mainWindow();
  await waitForUi(page);
  await expect.poll(() => me(page), { timeout: 20_000 }).toBe('here');
  // the poll runs synchronously in main and returns without reading anything: decided when this returns
  await electronApp.evaluate((_e, sec) => (globalThis as unknown as MainGlobals).__aoSetIdleSeconds!(sec), 3600);
  expect((await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoMeState!())).present).toBe(null);
  const state = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.getMeState!());
  expect(state.present).toBe(null);
  expect(await me(page)).toBe('here');
});
