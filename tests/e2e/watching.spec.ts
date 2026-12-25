/**
 * The park is alive while somebody watches (docs/tasks/V012.md, "什么时候岛是活的"): the window can be
 * seen and is in front. Three seconds after it lost the focus nobody moves and nothing is painted, though
 * the window is still in sight; what changes meanwhile is simply so; with the focus back it goes on.
 *
 * Here the page learns from its window whether it has the focus, as without Playwright: every other test
 * runs with the focus Playwright gives to its pages, so there somebody always watches.
 */
import type { Page } from '@playwright/test';
import { groundPoint, openPark, paints } from './hand';
import { collectPageErrors, expect, hearsItsWindow, personOf, sceneState, test, type LaunchedApp } from './helpers';
import { session, sessionId } from './sessions';

/** another window of the app takes the keyboard (`true`), or gives it back; it lies beside the park, not over it */
async function lookElsewhere(app: LaunchedApp, page: Page, away: boolean): Promise<void> {
  await app.electronApp.evaluate(({ BrowserWindow }, go) => {
    const g = globalThis as unknown as { __other?: InstanceType<typeof BrowserWindow> };
    const main = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
    if (go) {
      g.__other ??= new BrowserWindow({ x: 0, y: 0, width: 160, height: 80, frame: false });
      g.__other.show();
      g.__other.focus();
    } else main.focus();
  }, away);
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { document: { hasFocus(): boolean } }).document.hasFocus()), { timeout: 10_000, message: away ? 'the page hears that it lost the focus' : 'and that it has it again' })
    .toBe(!away);
}

interface Place {
  x: number;
  z: number;
}
const me = (page: Page): Promise<Place> =>
  page.evaluate(() => {
    const a = (globalThis as unknown as { __aoEngine: { sim: { actors: Map<string, Place> } } }).__aoEngine.sim.actors.get('@me')!;
    return { x: a.x, z: a.z };
  });
const apart = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.z - b.z);

test('without the focus I stand still where I am and nothing is painted; with it I walk on', async () => {
  test.setTimeout(150_000);
  const { app, page } = await openPark();
  const pageErrors = collectPageErrors(page);
  await hearsItsWindow(page);
  await lookElsewhere(app, page, false);
  const home = await me(page);
  // far away, so that there is a way left to go
  const at = await groundPoint(page, 'main', { x: 0.25, y: 0.7 });
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => apart(await me(page), home), { timeout: 10_000, message: 'on my way' }).toBeGreaterThan(0.3);
  await lookElsewhere(app, page, true);
  const t0 = Date.now();
  expect((await sceneState(page))!.paused, 'the window is still in sight').toBe(false);
  await page.waitForTimeout(Math.max(0, 3_000 - (Date.now() - t0)));

  const [stopped, before] = [await me(page), await paints(page)];
  expect((await personOf(page, '@me'))!.walking, 'there is still a way to go').toBe(true);
  await page.waitForTimeout(5_000);
  expect(await paints(page), 'pictures painted while nobody watches').toBe(before);
  expect(await me(page)).toEqual(stopped);

  await lookElsewhere(app, page, false);
  await expect.poll(() => paints(page), { timeout: 3_000, message: 'painted again' }).toBeGreaterThan(before);
  await expect.poll(async () => (await personOf(page, '@me'))!.walking, { timeout: 40_000, message: 'I arrive' }).toBe(false);
  expect(apart(await me(page), stopped)).toBeGreaterThan(0.3);
  expect(pageErrors).toEqual([]);
});

test('what happens while nobody watches is simply so: somebody who came sits at their place, without the way there', async () => {
  test.setTimeout(150_000);
  const { app, page } = await openPark();
  const pageErrors = collectPageErrors(page);
  await hearsItsWindow(page);
  await lookElsewhere(app, page, true);
  await page.waitForTimeout(3_500);

  const s = session(app.claudeConfigDir, sessionId(31), '/work/demo-ledger');
  s.ask('Placeholder task');
  await expect.poll(() => personOf(page, s.id), { timeout: 20_000 }).not.toBeNull();
  const p = (await personOf(page, s.id))!;
  expect(p).toMatchObject({ level: 'working', walking: false, spot: p.home });
  expect(p.home).not.toBeNull();
  // shown once, with the word about it: that stands for three seconds and goes softly (V012 B3); and then nothing
  await page.waitForTimeout(4_500);
  const before = await paints(page);
  await page.waitForTimeout(4_000);
  expect(await paints(page)).toBe(before);

  await lookElsewhere(app, page, false);
  await expect.poll(() => paints(page), { timeout: 3_000, message: 'they work, and somebody sees it' }).toBeGreaterThan(before + 5);
  expect(pageErrors).toEqual([]);
});
