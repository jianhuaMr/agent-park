/**
 * (v0.3.0) The two places, end to end: the switch on the office canvas goes to the park and back,
 * the choice is stored and survives a restart, my figure is there in both (its state is pushed
 * to the new engine too), and Settings → Office shows the same choice. Screenshots go to
 * artifacts/screenshots/park/.
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, launchApp, SCREENSHOT_DIR, waitForUi, type LaunchedApp } from './helpers';

let app: LaunchedApp | undefined;
let tmpDir: string | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  tmpDir = undefined;
});

type E2EWindow = { __aoEngine?: { agentScreenRect(id: string): unknown } };

const stored = (a: LaunchedApp): unknown => (JSON.parse(readFileSync(join(a.userDataDir, 'settings.json'), 'utf8')) as { place?: unknown }).place;
const meDrawn = (page: Page): Promise<boolean> => page.evaluate(() => !!(globalThis as unknown as E2EWindow).__aoEngine?.agentScreenRect('@me'));

test('the place switch: to the park, stored, kept after a restart, and back to the office', async () => {
  test.setTimeout(90_000);
  const shots = join(SCREENSHOT_DIR, 'park');
  mkdirSync(shots, { recursive: true });
  app = await launchApp({ keepTmp: true });
  tmpDir = app.tmpDir;
  let page = await app.mainWindow();
  let errors = collectPageErrors(page);
  await waitForUi(page);

  const office = page.getByTestId('office');
  const button = page.getByTestId('place-switch');
  await expect(office).toHaveAttribute('data-place', 'office');
  await expect(button).toHaveText('去公园');
  await expect.poll(() => meDrawn(page), { timeout: 20_000 }).toBe(true);
  await page.screenshot({ path: join(shots, 'office.png') });

  await button.click();
  await expect(office).toHaveAttribute('data-place', 'park');
  await expect(button).toHaveText('回办公室');
  await expect(page.getByTestId('office-canvas')).toHaveCount(1);
  await expect.poll(() => meDrawn(page), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => stored(app!), { timeout: 5_000 }).toBe('park');
  await page.screenshot({ path: join(shots, 'park.png') });
  expect(errors).toEqual([]);

  // a restart opens in the park
  await app.close();
  app = await launchApp({ tmpDir, keepTmp: true });
  page = await app.mainWindow();
  errors = collectPageErrors(page);
  await waitForUi(page);
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'park');

  // Settings → Office has the same choice
  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-tab-office').click();
  await expect(page.getByRole('radiogroup', { name: '场景' }).getByRole('radio', { name: '公园' })).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: join(shots, 'settings.png') });
  await page.keyboard.press('Escape');

  await page.getByTestId('place-switch').click();
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'office');
  await expect(page.getByTestId('place-switch')).toHaveText('去公园');
  await expect.poll(() => meDrawn(page), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => stored(app!), { timeout: 5_000 }).toBe('office');
  expect(errors).toEqual([]);
});
