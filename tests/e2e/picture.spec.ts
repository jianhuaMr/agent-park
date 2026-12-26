/**
 * The picture of the park and its window (docs/tasks/V011.md A2, A8, D6, D9): it is there right after
 * the start, without anybody touching anything; it follows the window's size at once and stays sharp;
 * the same on a second display and with another scale factor, where there are such; and it comes back
 * after the graphics card dropped it, or gives way to the office when it does not come back.
 *
 * The whole run can be repeated as on a display with another scale factor: AGENT_PARK_E2E_SCALE=1.5
 * (helpers.ts). No milliseconds are judged here.
 */
import type { Page } from '@playwright/test';
import { atRest, backHome, CANVAS, expectNothingPainted, expectPicture, FRONT_PITCH, fromFront, openPark, PAINTED, paints, turnAway, viewOf, type EngineLike } from './hand';
import { collectPageErrors, expect, launchApp, requestedArgs, sceneState, setWindowSize, test, waitForUi, type LaunchedApp } from './helpers';

/** different colours in the middle of the window as the system would show it, not only in the canvas */
function coloursOnScreen(app: LaunchedApp): Promise<number> {
  return app.electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
    const picture = await win.webContents.capturePage();
    const { width, height } = picture.getSize();
    if (!width || !height) return 0;
    const small = picture.crop({ x: Math.round(width * 0.2), y: Math.round(height * 0.3), width: Math.round(width * 0.4), height: Math.round(height * 0.5) }).resize({ width: 160, height: 100 });
    const d = small.toBitmap();
    const seen = new Set<number>();
    for (let i = 0; i + 3 < d.length; i += 4) seen.add(((d[i]! >> 3) << 10) | ((d[i + 1]! >> 3) << 5) | (d[i + 2]! >> 3));
    return seen.size;
  });
}

/** the middle of every person is inside the picture */
function everybodyInPicture(page: Page): Promise<boolean> {
  return page.evaluate((sel) => {
    const g = globalThis as unknown as {
      __aoEngine: EngineLike & { sim: { actors: Map<string, { outside: boolean }> } };
      document: { querySelector(s: string): { clientWidth: number; clientHeight: number } };
    };
    const c = g.document.querySelector(sel);
    return [...g.__aoEngine.sim.actors].every(([id, a]) => {
      const r = g.__aoEngine.agentScreenRect(id);
      if (!r) return a.outside;
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      return x >= 0 && y >= 0 && x <= c.clientWidth && y <= c.clientHeight;
    });
  }, CANVAS.main);
}

const dpr = (page: Page): Promise<number> => page.evaluate(() => (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio);

test('the picture is there right after the start, untouched; also at the second start', async () => {
  test.setTimeout(120_000);
  const first = await launchApp({ keepTmp: true });
  let page = await first.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'park');
  await expectPicture(page, 'painted without a hand on it');
  await expect.poll(() => coloursOnScreen(first), { timeout: 10_000, message: 'and shown by the window' }).toBeGreaterThan(PAINTED);
  const v = await atRest(page);
  // the first look: from the front, closer than the whole island
  expect(v.home).toBe(false);
  expect(v.pitch).toBeCloseTo(FRONT_PITCH, 1);
  expect(Math.abs(fromFront(v.yaw))).toBeLessThan(0.1);
  const opening = (await sceneState(page))!.zoom;
  await page.getByRole('button', { name: '回到主视角' }).click();
  expect(await backHome(page)).toMatchObject({ home: true, scale: 'auto' });
  expect(opening / (await sceneState(page))!.zoom).toBeCloseTo(1.45, 1);
  expect(await everybodyInPicture(page)).toBe(true);
  expect(pageErrors).toEqual([]);
  await first.close();

  // the second start finds its window size and settings
  const second = await launchApp({ tmpDir: first.tmpDir });
  page = await second.mainWindow();
  await waitForUi(page);
  await expectPicture(page, 'painted at the second start');
  await expect.poll(() => coloursOnScreen(second), { timeout: 10_000 }).toBeGreaterThan(PAINTED);
});

test('the window changes its size: painted at once at the new size, the whole island fits, a turned one stays turned', async () => {
  test.setTimeout(150_000);
  const { app, page } = await openPark();
  const pageErrors = collectPageErrors(page);

  // the main view: the whole island again, whatever the shape of the window
  for (const [w, h] of [[1000, 760], [1360, 640], [1280, 800]] as const) {
    const p0 = await paints(page);
    await setWindowSize(app, page, w, h);
    await expectPicture(page, `${w} x ${h}`);
    expect(await paints(page), `${w} x ${h}`).toBeGreaterThan(p0);
    const v = await atRest(page);
    expect(v, `${w} x ${h}`).toMatchObject({ home: true, scale: 'auto' });
    expect(await everybodyInPicture(page), `${w} x ${h}`).toBe(true);
  }

  // closer and turned: the size of the window is no reason to turn or to go anywhere else
  await page.getByRole('button', { name: '放大' }).click();
  const away = await turnAway(page);
  const zoom = (await sceneState(page))!.zoom;
  await setWindowSize(app, page, 1120, 700);
  await expectPicture(page, 'turned, smaller');
  const v = await atRest(page);
  expect(v.yaw).toBeCloseTo(away.yaw, 3);
  expect(v.pitch).toBeCloseTo(away.pitch, 3);
  expect((await sceneState(page))!.zoom).toBeCloseTo(zoom, 3);

  // many sizes in a row, as when an edge is dragged: the last one counts, and then nothing is painted
  await app.electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('index.html'))!;
    for (let i = 0; i <= 20; i++) {
      win.setContentSize(1120 + i * 6, 700 + i * 3);
      await new Promise((r) => setTimeout(r, 16));
    }
  });
  await setWindowSize(app, page, 1240, 760);
  await expectPicture(page, 'after an edge was dragged');
  await expectNothingPainted(page, 'after the window changed its size');
  await page.keyboard.press('Home');
  await backHome(page);
  expect(await everybodyInPicture(page)).toBe(true);

  expect(pageErrors).toEqual([]);
});

test('the picture has the resolution of its display; moved to another display it takes that one\'s', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark();
  const displays = await app.electronApp.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
    const here = screen.getDisplayMatching(win.getBounds()).id;
    return screen.getAllDisplays().map((d) => ({ here: d.id === here, scale: d.scaleFactor, area: d.workArea }));
  });
  console.log(`[park] displays: ${JSON.stringify(displays.map((d) => ({ here: d.here, scale: d.scale, width: d.area.width, height: d.area.height })))}`);
  const home = displays.find((d) => d.here)!;
  // forced for the whole run: Electron tells it the page, not always the list of displays
  const forced = requestedArgs().after.length > 0;
  if (forced) expect(await dpr(page)).toBeCloseTo(Number(process.env.AGENT_PARK_E2E_SCALE), 2);
  else expect(await dpr(page)).toBeCloseTo(home.scale, 2);
  await expectPicture(page, 'on the first display');

  const other = displays.find((d) => !d.here);
  test.info().skip(!other, 'needs a second display');
  await turnAway(page);
  const before = await viewOf(page);
  const moveTo = (area: { x: number; y: number }): Promise<void> =>
    app.electronApp.evaluate(({ BrowserWindow }, a) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
      win.setPosition(a.x + 20, a.y + 20);
    }, area);
  for (const [name, d] of [['the other display', other!], ['back again', home]] as const) {
    await moveTo(d.area);
    if (!forced) await expect.poll(() => dpr(page), { timeout: 10_000, message: name }).toBeCloseTo(d.scale, 2);
    await expectPicture(page, name);
    const v = await atRest(page);
    expect(v.yaw, name).toBeCloseTo(before.yaw, 3);
    await expectNothingPainted(page, name);
  }
});

/* ------------------------------------ the graphics context ------------------------------------ */

/** The context of the park is taken away, as a driver does it. */
function loseContext(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as { __aoEngine: EngineLike; __gl?: { loseContext(): void; restoreContext(): void } };
    // the extension has to be fetched while there is a context
    g.__gl ??= g.__aoEngine.gpu.canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    g.__gl.loseContext();
  });
}
const restoreContext = (page: Page): Promise<void> => page.evaluate(() => (globalThis as unknown as { __gl: { restoreContext(): void } }).__gl.restoreContext());
const contextLost = (page: Page): Promise<boolean> => page.evaluate(() => (globalThis as unknown as { __aoEngine: EngineLike }).__aoEngine.gpu.lost);

test('the graphics card drops the picture and takes it up again: the same park, turned as before, without a word', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark();
  const pageErrors = collectPageErrors(page);
  const away = await turnAway(page);

  for (const round of ['once', 'twice']) {
    await loseContext(page);
    await expect.poll(() => contextLost(page), { message: round }).toBe(true);
    // the page tells the engine a moment after the loss: only then may it be asked back
    await page.waitForTimeout(500);
    const p0 = await paints(page);
    await restoreContext(page);
    await expect.poll(() => contextLost(page), { timeout: 5_000, message: round }).toBe(false);
    await expect.poll(() => paints(page), { timeout: 5_000, message: `${round}: painted without a hand on it` }).toBeGreaterThan(p0);
    await expectPicture(page, `${round}: the picture is back`);
    await expect.poll(() => coloursOnScreen(app), { timeout: 10_000, message: round }).toBeGreaterThan(PAINTED);
    expect((await atRest(page)).yaw, round).toBeCloseTo(away.yaw, 3);
  }
  // it was in time: the park stays, later too (the engine gives up after 6 s)
  await page.waitForTimeout(6_500);
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'park');
  await expect(page.getByTestId('toasts')).not.toContainText('显卡');
  await turnAway(page);
  await page.keyboard.press('Home');
  await backHome(page);
  await expectNothingPainted(page, 'after the context came back');
  expect(pageErrors).toEqual([]);
});

test('the graphics card does not come back: the pixel office takes over, and says so once', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark();
  await loseContext(page);
  await expect.poll(() => contextLost(page)).toBe(true);
  await expect(page.getByTestId('office')).toHaveAttribute('data-place', 'office', { timeout: 20_000 });
  await expect(page.getByTestId('toasts')).toContainText('这台电脑的显卡画不出公园');
  await expect.poll(() => coloursOnScreen(app), { timeout: 10_000, message: 'the office is on the screen' }).toBeGreaterThan(10);
  await expect(page.getByTestId('open-photo')).toHaveCount(0);
});
