/**
 * The window put away and taken out again, made larger and smaller, and the switch for less motion, while
 * the park is busy (docs/tasks/V011.md D9, E1, E11, E17).
 *
 * Here the page learns from its window whether it is on view, as without Playwright (`hearsItsWindow`):
 * the other tests tell it themselves (helpers.ts `setPageHidden`).
 */
import type { Page } from '@playwright/test';
import { atRest, backHome, CANVAS, drag, expectNothingPainted, expectPicture, groundPoint, openPark, turnAway, viewOf, type EngineLike, type Point } from './hand';
import { agentsOf, collectPageErrors, expect, personOf, personPoint, sceneState, setWindowSize, test, type LaunchedApp } from './helpers';

/**
 * Playwright tells Chromium that every page it is attached to has the focus, and such a page is on view
 * whatever its window does. Only the session that said so can take it back, and that one is Playwright's own:
 * there is no public way to it. Should it move in another version, the tests here stop at `outOfSight`.
 */
async function hearsItsWindow(page: Page): Promise<void> {
  interface Impl {
    delegate: { _mainFrameSession: { _client: { send(method: string, params: object): Promise<unknown> } } };
  }
  const { _connection } = page as unknown as { _connection: { toImpl(o: unknown): Impl } };
  await _connection.toImpl(page).delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled', { enabled: false });
}

type Way = 'hidden' | 'minimised';
/** it is the window manager that minimises, and the virtual screen of a Linux machine in the cloud has none */
const nobodyMinimises = (): void => test.info().skip(process.platform === 'linux' && !!process.env.CI, 'nothing minimises a window on a virtual screen');
/** as its own buttons do: closed into the tray, or down to the task bar */
function putAway(app: LaunchedApp, way: Way): Promise<void> {
  return app.electronApp.evaluate(({ BrowserWindow }, how) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
    if (how === 'hidden') win.hide();
    else win.minimize();
  }, way);
}
async function takeOut(app: LaunchedApp, page: Page, way: Way): Promise<void> {
  await app.electronApp.evaluate(({ BrowserWindow }, how) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))!;
    if (how === 'hidden') win.showInactive();
    else win.restore();
  }, way);
  await outOfSight(page, false);
}
const outOfSight = (page: Page, yes = true): Promise<void> =>
  expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { document: { hidden: boolean } }).document.hidden), { timeout: 10_000, message: yes ? 'the page hears that its window is away' : 'and that it is back' })
    .toBe(yes);

/**
 * From now on: when a picture was painted, and when the graphics card was told to draw something for the
 * park or for anything else of the page (a face for the list, on a canvas of its own).
 */
function noteWork(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      __work: Record<'pictures' | 'park' | 'other', number[]>;
      __aoEngine: { gpu: { canvas: unknown }; paint(...a: unknown[]): void };
      WebGL2RenderingContext: { prototype: Record<string, (...a: unknown[]) => unknown> };
    };
    const w: typeof g.__work = (g.__work = { pictures: [], park: [], other: [] });
    const e = g.__aoEngine;
    const paint = e.paint;
    e.paint = function (this: unknown, ...a: unknown[]) {
      w.pictures.push(Date.now());
      paint.apply(this, a);
    };
    const gl = g.WebGL2RenderingContext.prototype;
    for (const name of ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer']) {
      const own = gl[name]!;
      gl[name] = function (this: { canvas: unknown }, ...a: unknown[]) {
        (this.canvas === e.gpu.canvas ? w.park : w.other).push(Date.now());
        return own.apply(this, a);
      };
    }
  });
}
/** how much of it between two moments */
const workIn = (page: Page, from: number, to: number): Promise<{ pictures: number; park: number; other: number }> =>
  page.evaluate(
    ([t0, t1]) => {
      const w = (globalThis as unknown as { __work: Record<'pictures' | 'park' | 'other', number[]> }).__work;
      const n = (list: number[]): number => list.filter((t) => t > t0 && t < t1).length;
      return { pictures: n(w.pictures), park: n(w.park), other: n(w.other) };
    },
    [from, to] as const
  );

interface Place {
  x: number;
  y: number;
  z: number;
}
const placeOf = (page: Page, id: string): Promise<Place> =>
  page.evaluate((who) => {
    const a = (globalThis as unknown as { __aoEngine: { sim: { actors: Map<string, Place> } } }).__aoEngine.sim.actors.get(who)!;
    return { x: a.x, y: a.y, z: a.z };
  }, id);
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** everybody who poses, and whether all of them are inside the canvas */
const posing = (page: Page): Promise<{ gathered: boolean; who: string[]; outside: string[] }> =>
  page.evaluate((sel) => {
    const g = globalThis as unknown as {
      __aoEngine: EngineLike & { sim: { gathered: boolean; actors: Map<string, { id: string; play: { kind: string } | null }> } };
      document: { querySelector(s: string): { clientWidth: number; clientHeight: number } };
    };
    const { sim } = g.__aoEngine;
    const c = g.document.querySelector(sel);
    const who = [...sim.actors.values()].filter((a) => a.play?.kind === 'photo').map((a) => a.id);
    const outside = who.filter((id) => {
      const r = g.__aoEngine.agentScreenRect(id);
      return !r || r.x < 0 || r.y < 0 || r.x + r.width > c.clientWidth || r.y + r.height > c.clientHeight;
    });
    return { gathered: sim.gathered, who, outside };
  }, CANVAS.main);

const RESTS = 'demo-sleepy'; // does not walk around by themselves

async function busyPark(): Promise<{ app: LaunchedApp; page: Page; errors: string[] }> {
  const { app, page } = await openPark({ demo: true });
  const errors = collectPageErrors(page);
  await hearsItsWindow(page);
  await expect.poll(async () => (await personOf(page, RESTS))?.spot ?? null, { timeout: 40_000 }).not.toBeNull();
  return { app, page, errors };
}

/** the park as ever: painted, it turns, and somebody can be chosen */
async function goesOn(page: Page): Promise<void> {
  await expect.poll(async () => (await sceneState(page))?.paused).toBe(false);
  await expectPicture(page, 'the picture is there again');
  const before = await atRest(page);
  await drag(page, await groundPoint(page), 120, 0, { ms: 300 });
  expect(Math.abs((await atRest(page)).yaw - before.yaw)).toBeGreaterThan(5);
  await page.locator(CANVAS.main).focus();
  await page.keyboard.press('Home');
  await backHome(page);
  let at: Point | null = null;
  await expect.poll(async () => (at = await personPoint(page, RESTS)), { timeout: 15_000 }).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  await expect.poll(async () => (await sceneState(page))?.selected).toBe(RESTS);
}

for (const way of ['hidden', 'minimised'] as const) {
  test(`${way} for a minute in the middle of a turn: not one picture meanwhile, and then it goes on`, async () => {
    if (way === 'minimised') nobodyMinimises();
    test.setTimeout(200_000);
    const { app, page, errors } = await busyPark();
    await noteWork(page);
    const began = Date.now();
    await turnAway(page);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await viewOf(page)).busy).toBe(true);
    await putAway(app, way);
    // the picture that was already on its way
    await page.waitForTimeout(300);
    const away = Date.now();
    // the page is not asked meanwhile: a hidden one may take its time to answer. It keeps its own notes
    await page.waitForTimeout(60_000);
    const back = Date.now();
    await takeOut(app, page, way);

    const before = await workIn(page, began, away);
    const meanwhile = await workIn(page, away, back);
    console.log(`[park] ${way} for 60 s with ${(await agentsOf(page)).length} people: ${meanwhile.pictures} pictures, ${meanwhile.park} calls to the graphics card for the park, ${meanwhile.other} for faces`);
    expect(Math.min(before.pictures, before.park), 'the notes themselves work').toBeGreaterThan(20);
    expect(meanwhile).toMatchObject({ pictures: 0, park: 0 });
    await expect.poll(async () => (await workIn(page, back, Infinity)).pictures, { timeout: 3_000, message: 'painted at once' }).toBeGreaterThan(0);
    // whoever was on the way has arrived, and nobody is anywhere but on the lawn
    for (const p of (await sceneState(page))!.people) expect((await placeOf(page, p.id)).y, p.id).toBe(0);
    await goesOn(page);
    expect(errors).toEqual([]);
  });
}

test('minimised while they come together for the photo: called off, everybody goes back; a photo can be taken afterwards', async () => {
  nobodyMinimises();
  test.setTimeout(200_000);
  const { app, page, errors } = await busyPark();
  const seat = (await personOf(page, RESTS))!.spot;
  await page.getByTestId('open-photo').click();
  await expect.poll(async () => (await personOf(page, RESTS))!.walking, { timeout: 15_000, message: 'on the way to the tree' }).toBe(true);
  expect((await posing(page)).gathered).toBe(false);
  await putAway(app, 'minimised');
  await outOfSight(page);
  await expect(page.getByTestId('photo-bar')).toHaveCount(0);
  await page.waitForTimeout(300);
  const before = (await sceneState(page))!.paints;
  await page.waitForTimeout(5_000);
  expect((await sceneState(page))!.paints - before, 'pictures while it is away').toBe(0);

  await takeOut(app, page, 'minimised');
  await expect.poll(async () => (await personOf(page, RESTS))?.spot, { timeout: 60_000, message: 'back where they belong' }).toBe(seat);
  expect(await posing(page)).toEqual({ gathered: false, who: [], outside: [] });
  await atRest(page);
  await goesOn(page);

  await page.getByTestId('open-photo').click();
  await expect.poll(async () => (await posing(page)).gathered, { timeout: 40_000 }).toBe(true);
  const take = page.getByTestId('photo-take');
  await expect(take).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
  await take.click();
  await expect(page.getByTestId('photo-preview')).toBeVisible({ timeout: 15_000 });
  // a finished picture stays, whatever the window does
  await putAway(app, 'minimised');
  await outOfSight(page);
  await takeOut(app, page, 'minimised');
  await expect(page.getByTestId('photo-preview')).toBeVisible();
  await page.getByTestId('photo-done').click();
  await expect(page.getByTestId('photo-preview')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('minimised before my walk begins: I stay; in the middle of it: I am there when the window comes back', async () => {
  nobodyMinimises();
  test.setTimeout(200_000);
  const { app, page } = await openPark();
  const errors = collectPageErrors(page);
  await hearsItsWindow(page);
  const home = await placeOf(page, '@me');
  const at = await groundPoint(page, 'main', { x: 0.62, y: 0.6 });

  // the first step comes 240 ms after the click (E1): the window has to be away before that
  await page.evaluate(() => {
    const g = globalThis as unknown as { __up: number; __away: number; performance: { now(): number }; document: { hidden: boolean; addEventListener(t: string, f: () => void, o?: boolean): void } };
    g.document.addEventListener('pointerup', () => (g.__up = g.performance.now()), true);
    g.document.addEventListener('visibilitychange', () => g.document.hidden && (g.__away = g.performance.now()), true);
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await Promise.all([page.mouse.up(), putAway(app, 'minimised')]);
  await outOfSight(page);
  const late = await page.evaluate(() => {
    const g = globalThis as unknown as { __up: number; __away: number };
    return g.__away - g.__up;
  });
  console.log(`[park] the window was away ${late.toFixed(0)} ms after the click`);
  expect(late, 'away before the first step').toBeLessThan(240);
  await page.waitForTimeout(4_000);
  await takeOut(app, page, 'minimised');
  await page.waitForTimeout(2_000);
  expect(apart(await placeOf(page, '@me'), home), 'I stayed').toBeLessThan(0.1);

  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => apart(await placeOf(page, '@me'), home), { timeout: 10_000, message: 'on my way' }).toBeGreaterThan(0.3);
  expect((await personOf(page, '@me'))!.walking).toBe(true);
  await putAway(app, 'minimised');
  await outOfSight(page);
  // longer than it takes to be "away": then they are put where they were going
  await page.waitForTimeout(5_000);
  await takeOut(app, page, 'minimised');
  await expect.poll(async () => (await personOf(page, '@me'))!.walking, { timeout: 2_000, message: 'I am there' }).toBe(false);
  expect(apart(await placeOf(page, '@me'), home)).toBeGreaterThan(0.9);
  await expectNothingPainted(page, 'I stand where I was sent');
  expect(errors).toEqual([]);
});

test('the window changes its size while they come and while they stand: all of them in the picture, and the photo has its size', async () => {
  test.setTimeout(200_000);
  const { app, page, errors } = await busyPark();
  await page.getByTestId('open-photo').click();
  await expect.poll(async () => (await personOf(page, RESTS))!.walking, { timeout: 15_000, message: 'on the way to the tree' }).toBe(true);
  await setWindowSize(app, page, 1000, 700);
  await expect.poll(async () => (await posing(page)).gathered, { timeout: 40_000 }).toBe(true);
  const take = page.getByTestId('photo-take');
  for (const [w, h] of [[1000, 700], [1600, 800], [1120, 900]] as const) {
    const got = await setWindowSize(app, page, w, h);
    await expectPicture(page, `painted at ${w} x ${h}`);
    await atRest(page);
    await expect(take).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
    const now = await posing(page);
    console.log(`[park] photo at ${got.width} x ${got.height}: ${now.who.length} pose, outside: ${now.outside.join(' ') || 'nobody'}`);
    expect(now, `at ${w} x ${h}`).toMatchObject({ gathered: true, outside: [] });
    expect(now.who.length).toBeGreaterThan(3);
  }
  await take.click();
  const picture = page.getByTestId('photo-preview').locator('img');
  await expect.poll(() => picture.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(2160);
  await setWindowSize(app, page, 1000, 700);
  await expect(page.getByTestId('photo-preview')).toBeVisible();
  await page.getByTestId('photo-done').click();
  await expect(page.getByTestId('photo-preview')).toHaveCount(0);
  await goesOn(page);
  expect(errors).toEqual([]);
});

test('less motion, as the system says it: they stand for the photo at once, I am where I click, nobody floats down', async () => {
  test.setTimeout(200_000);
  const { page, errors } = await busyPark();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await sceneState(page))?.reducedMotion).toBe(true);
  /** the places somebody is seen at, picture by picture, until `seen` */
  const watch = (id: string): Promise<void> =>
    page.evaluate((who) => {
      const g = globalThis as unknown as { __seen: { on: boolean; at: Set<string> }; __aoEngine: { sim: { actors: Map<string, Place> } }; requestAnimationFrame(f: () => void): void };
      const mine = (g.__seen = { on: true, at: new Set<string>() });
      const look = (): void => {
        if (!mine.on) return;
        const a = g.__aoEngine.sim.actors.get(who);
        if (a) mine.at.add(`${a.x.toFixed(1)} ${a.y.toFixed(1)} ${a.z.toFixed(1)}`);
        g.requestAnimationFrame(look);
      };
      look();
    }, id);
  const seen = (): Promise<string[]> =>
    page.evaluate(() => {
      const s = (globalThis as unknown as { __seen: { on: boolean; at: Set<string> } }).__seen;
      s.on = false;
      return [...s.at];
    });

  // the photo: there, not on the way there; and back in the same manner
  const seat = (await personOf(page, RESTS))!.spot;
  await watch(RESTS);
  await page.getByTestId('open-photo').click();
  await expect.poll(async () => (await posing(page)).gathered, { timeout: 3_000 }).toBe(true);
  await expect(page.getByTestId('photo-take')).toHaveAttribute('aria-disabled', 'false', { timeout: 3_000 });
  const there = await seen();
  console.log(`[park] less motion: places on the way to the photo ${there.length}`);
  expect(there.length, 'where they sat and where they stand').toBeLessThanOrEqual(3);
  expect((await posing(page)).outside).toEqual([]);
  await page.getByTestId('photo-cancel').click();
  await expect.poll(async () => (await personOf(page, RESTS))?.spot, { timeout: 3_000 }).toBe(seat);
  expect((await atRest(page)).home).toBe(true);

  // I am where I click
  await watch('@me');
  const at = await groundPoint(page, 'main', { x: 0.62, y: 0.6 });
  const from = await placeOf(page, '@me');
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => apart(await placeOf(page, '@me'), from), { timeout: 3_000 }).toBeGreaterThan(0.9);
  await page.waitForTimeout(500);
  expect(await seen(), 'here and there, nothing in between').toHaveLength(2);

  // somebody lifted follows the hand, and is down as soon as it opens
  let on: Point | null = null;
  await expect.poll(async () => (on = await personPoint(page, RESTS)), { timeout: 15_000 }).not.toBeNull();
  await page.mouse.move(on!.x, on!.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(on!.x + i * 4, on!.y + i);
  await expect.poll(async () => (await placeOf(page, RESTS)).y).toBeGreaterThan(0.3);
  await watch(RESTS);
  await page.mouse.up();
  await expect.poll(async () => (await personOf(page, RESTS))?.spot, { timeout: 3_000 }).toBe(seat);
  await page.waitForTimeout(300);
  const down = await seen();
  console.log(`[park] less motion: places on the way down ${down.length}`);
  expect(down.length).toBeLessThanOrEqual(3);
  expect((await placeOf(page, RESTS)).y).toBe(0);
  expect(errors).toEqual([]);
});
