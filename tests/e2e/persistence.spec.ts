/**
 * Settings persistence: changes made in the settings dialog (UI language → English, demo
 * mode → on) survive quitting and relaunching with the same userData.
 */
import { expect, launchApp, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let first: LaunchedApp | undefined;
let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await first?.close();
  await app?.close();
  first = app = undefined;
});

test('settings survive a restart', async () => {
  test.setTimeout(90_000);
  first = await launchApp({ keepTmp: true });
  const page = await first.mainWindow();
  await waitForUi(page);
  const people = page.getByTestId('open-people');
  await expect(people).toHaveAttribute('aria-label', '同事');

  await page.getByTestId('open-settings').click();
  await page.getByRole('radiogroup', { name: '界面语言' }).getByRole('radio', { name: 'English' }).click();
  await expect(people).toHaveAttribute('aria-label', 'Colleagues'); // live switch
  await page.getByTestId('settings-tab-office').click();
  await page.getByRole('radiogroup', { name: 'Demo mode' }).getByRole('radio', { name: 'On', exact: true }).click();
  await expect
    .poll(async () => {
      const s = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.getSettings());
      return { locale: s.locale, demoMode: s.demoMode };
    })
    .toEqual({ locale: 'en', demoMode: 'on' });

  const tmpDir = first.tmpDir;
  await first.electronApp.close(); // quit (temp dir kept)
  first = undefined;

  app = await launchApp({ tmpDir });
  const page2 = await app.mainWindow();
  await waitForUi(page2);
  const state = await page2.evaluate(() => (globalThis as unknown as OfficeWindow).office.getInitialState());
  expect(state.settings.locale).toBe('en');
  expect(state.settings.demoMode).toBe('on');
  expect(state.locale).toBe('en');
  await expect(page2.getByTestId('open-people')).toHaveAttribute('aria-label', 'Colleagues');
  await expect(page2.getByTestId('open-settings')).toBeVisible();
});
