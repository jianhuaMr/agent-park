/**
 * The app opens in the park, end to end: the main window draws it (my figure too), there is no
 * switch to another place, and the settings have none either. Screenshots go to
 * artifacts/screenshots/park/.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, launchApp, SCREENSHOT_DIR, waitForUi, type LaunchedApp } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

type E2EWindow = { __aoEngine?: { agentScreenRect(id: string): unknown } };
const meDrawn = (page: Page): Promise<boolean> => page.evaluate(() => !!(globalThis as unknown as E2EWindow).__aoEngine?.agentScreenRect('@me'));

test('opens in the park, under its own name', async () => {
  const shots = join(SCREENSHOT_DIR, 'park');
  mkdirSync(shots, { recursive: true });
  app = await launchApp();
  const page = await app.mainWindow();
  const errors = collectPageErrors(page);
  await waitForUi(page);
  await expect(page).toHaveTitle('Agent Park');
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'park');
  await expect(page.getByTestId('office-canvas')).toHaveCount(1);
  await expect(page.getByTestId('place-switch')).toHaveCount(0);
  await expect.poll(() => meDrawn(page), { timeout: 20_000 }).toBe(true);
  await page.screenshot({ path: join(shots, 'park.png') });

  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-tab-office').click();
  await expect(page.getByRole('radiogroup', { name: '场景' })).toHaveCount(0);
  await page.screenshot({ path: join(shots, 'settings.png') });
  expect(errors).toEqual([]);
});
