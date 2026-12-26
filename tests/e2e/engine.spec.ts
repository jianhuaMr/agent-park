/**
 * The real park inside the real app (demo people): the picture is not blank and all of the park
 * is in the window, selection works both ways (list and picture), hover, double-click → follow,
 * zoom in / out (buttons and wheel) and back to the main view, reduced motion; nothing is painted
 * while nothing moves or while the window is hidden; the widget draws an island over transparent corners and
 * toggles click-through as the pointer crosses it. The scene is read with `sceneState`
 * (helpers.ts), which works in E2E runs only.
 */
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import {
  agentsOf,
  closePanel,
  collectPageErrors,
  expect,
  FIXTURES,
  launchApp,
  personOf,
  personPoint,
  replay,
  sceneState,
  setPageHidden,
  setWindowSize,
  shot,
  showRoster,
  test,
  waitForLog,
  waitForUi,
  type LaunchedApp,
  type OfficeWindow
} from './helpers';
import { atRest, backHome, notch, paints, sizeArrived, viewOf, waitForStillness } from './hand';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Pixel statistics of a canvas (computed in the page): luminance variance + alpha at the corners / centre. */
function canvasStats(page: Page, selector: string): Promise<{ variance: number; corners: number[]; centerAlpha: number; opaqueShare: number }> {
  return page.evaluate((sel) => {
    type Canvas2D = { width: number; height: number; getContext(k: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } };
    const doc = (globalThis as unknown as { document: { querySelector(s: string): Canvas2D } }).document;
    const c = doc.querySelector(sel);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    let sq = 0;
    let n = 0;
    let opaque = 0;
    for (let i = 0; i < d.length; i += 16) {
      const l = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
      sum += l;
      sq += l * l;
      n++;
      if (d[i + 3]! > 0) opaque++;
    }
    const mean = sum / n;
    const alphaAt = (x: number, y: number): number => d[(y * c.width + x) * 4 + 3]!;
    return {
      variance: sq / n - mean * mean,
      corners: [alphaAt(0, 0), alphaAt(c.width - 1, 0), alphaAt(0, c.height - 1), alphaAt(c.width - 1, c.height - 1)],
      centerAlpha: alphaAt(Math.floor(c.width / 2), Math.floor(c.height / 2)),
      opaqueShare: opaque / n
    };
  }, selector);
}

/** demo-sleepy has nothing to do and has arrived where they rest. */
async function waitForRestingFigure(page: Page): Promise<void> {
  await expect
    .poll(async () => (await agentsOf(page)).find((a) => a.id === 'demo-sleepy')?.status, { timeout: 15_000 })
    .toBe('resting');
  await expect.poll(async () => (await personOf(page, 'demo-sleepy'))?.spot ?? null, { timeout: 30_000 }).not.toBeNull();
}

/** where a click meets demo-sleepy, read again each time: the panel changes the picture's size, and until the island rests they go on under the pointer */
async function sleepyPoint(page: Page): Promise<{ x: number; y: number }> {
  await atRest(page);
  let at: { x: number; y: number } | null = null;
  await expect.poll(async () => (at = await personPoint(page, 'demo-sleepy')), { timeout: 15_000 }).not.toBeNull();
  return at!;
}

/**
 * The hand goes to them and clicks. Who has nothing to do may walk off between the look and the click:
 * then once more, where they are now.
 */
async function onSleepy(page: Page, what: 'click' | 'dblclick', worked: () => Promise<unknown>): Promise<void> {
  await expect(async () => {
    const at = await sleepyPoint(page);
    await page.mouse.move(at.x, at.y);
    await expect.poll(async () => (await sceneState(page))?.hovered, { timeout: 2000 }).toBe('demo-sleepy');
    await page.mouse[what](at.x, at.y);
    await expect.poll(worked, { timeout: 2000 }).toBe('demo-sleepy');
  }).toPass({ timeout: 40_000 });
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** The card of this person is up, beside them and not over them, wherever the camera stands (docs/tasks/V012.md C1). */
async function expectCardBeside(page: Page, id: string): Promise<void> {
  const card = page.getByTestId('name-card');
  await expect(card).toHaveAttribute('data-agent-id', id);
  await expect(card).toHaveClass(/is-placed/);
  await atRest(page);
  await expect
    .poll(async () => {
      const them = await page.evaluate((who) => (globalThis as unknown as { __aoEngine: { agentScreenRect(id: string): Box | null } }).__aoEngine.agentScreenRect(who), id);
      const [at, over] = [await page.getByTestId('office-canvas').boundingBox(), await card.boundingBox()];
      if (!them || !at || !over) return 'no place';
      const x = at.x + them.x;
      return over.x >= x + them.width ? 'right' : over.x + over.width <= x ? 'left' : `over them: ${JSON.stringify({ x, them, over })}`;
    })
    .toMatch(/^(right|left)$/);
}

/** Who is not wholly inside the picture (as the app opens all of the park is fitted to the window: nobody). */
function outOfPicture(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    type Box = { x: number; y: number; width: number; height: number };
    const g = globalThis as unknown as {
      __aoEngine: { sim: { actors: Map<string, { leaving: boolean; outside: boolean; x: number; z: number }> }; agentScreenRect(id: string): Box | null };
      document: { querySelector(s: string): { clientWidth: number; clientHeight: number } };
    };
    const c = g.document.querySelector('[data-testid="office-canvas"]');
    return [...g.__aoEngine.sim.actors].flatMap(([id, a]) => {
      const r = g.__aoEngine.agentScreenRect(id);
      if (r && r.x >= 0 && r.y >= 0 && r.x + r.width <= c.clientWidth && r.y + r.height <= c.clientHeight) return [];
      return [`${id} at ${a.x.toFixed(1)}, ${a.z.toFixed(1)}${a.leaving ? ' leaving' : ''}${a.outside ? ' outside' : ''}: ${JSON.stringify(r)}`];
    });
  });
}

test('the park: fitted, selection both ways, hover, follow, zoom, reduced motion, asleep while hidden', async () => {
  test.setTimeout(150_000);
  app = await launchApp({ settings: { demoMode: 'on' } });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  // a small display can give less (macOS keeps a window inside the screen): the size it got counts
  const size = await setWindowSize(app, page, 1440, 900);
  // (the engine hears of it later than the page)
  await sizeArrived(page);

  await expect.poll(async () => (await sceneState(page))?.people.length ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(6);
  await waitForRestingFigure(page);

  // not blank, and all of the park is in the window
  const stats = await canvasStats(page, '[data-testid="office-canvas"]');
  expect(stats.variance).toBeGreaterThan(200);
  // the first look is closer to the middle; the main view is the whole island
  const first = (await sceneState(page))!;
  const looks = JSON.stringify(await viewOf(page));
  expect(first).toMatchObject({ auto: false, paused: false });
  await page.getByRole('button', { name: '回到主视角' }).click();
  await backHome(page);
  const st = (await sceneState(page))!;
  expect(st).toMatchObject({ auto: true, paused: false });
  expect(first.zoom / st.zoom, `${first.zoom} and ${st.zoom} in ${JSON.stringify(size)}, at first ${looks}`).toBeCloseTo(1.45, 1);
  expect(st.people.some((p) => p.id === '@me')).toBe(true);
  const canvas = (await page.getByTestId('office-canvas').boundingBox())!;
  // (a session whose person is not known yet waits outside the gate for a moment)
  await expect.poll(() => outOfPicture(page), { timeout: 10_000 }).toEqual([]);
  await shot(page, `engine-${size.width}x${size.height}.png`);

  // list → engine, and the card comes up in the park
  const list = await showRoster(page);
  const row = (id: string) => list.locator(`[data-agent-id="${id}"]`);
  await row('demo-coder').click();
  await expect.poll(async () => (await sceneState(page))?.selected).toBe('demo-coder');
  await expectCardBeside(page, 'demo-coder');
  await closePanel(page);

  // picture → card, and the list
  // demo-sleepy holds a finished sheet: a click on the person only selects, the bubble opens the sheet
  const deliveryOf = async () => (await agentsOf(page)).find((a) => a.id === 'demo-sleepy')?.delivery;
  const delivered = await deliveryOf();
  expect(delivered).toBeDefined();
  await onSleepy(page, 'click', async () => (await sceneState(page))?.selected);
  await expectCardBeside(page, 'demo-sleepy');
  await expect(page.getByTestId('delivery-card')).toHaveCount(0);
  await expect(page.getByTestId('side-panel'), 'the panel comes only when it is asked for').toHaveCount(0);
  await showRoster(page);
  await expect(row('demo-sleepy')).toHaveAttribute('aria-pressed', 'true');
  await closePanel(page);

  // double-click → activate → the camera follows the agent; the delivery is still unseen
  await onSleepy(page, 'dblclick', async () => (await sceneState(page))?.followId);
  await expect(page.getByTestId('delivery-card')).toHaveCount(0);
  expect((await deliveryOf())?.at).toBe(delivered!.at);
  await expect(page.locator('.ao-follow-chip')).toBeVisible();
  await page.locator('.ao-follow-chip button').click();
  await expect.poll(async () => (await sceneState(page))?.followId).toBeNull();
  // nobody is followed any more, but the picture stays where it was: back to the whole park
  await page.getByRole('button', { name: '回到主视角' }).click();
  await backHome(page);

  // empty space → deselect
  await page.mouse.click(canvas.x + 4, canvas.y + canvas.height - 4);
  await expect.poll(async () => (await sceneState(page))?.selected).toBeNull();
  await expect(page.getByTestId('name-card')).toHaveCount(0);

  // +/− change the zoom by a fifth, the wheel by an eighth for 100 px, a notch; then back to the main view
  const z0 = (await sceneState(page))!.zoom;
  const near = (z: number | undefined, want: number): boolean => z !== undefined && Math.abs(z - want) <= want * 0.02;
  const zoom = async (): Promise<number | undefined> => (await sceneState(page))?.zoom;
  await page.getByRole('button', { name: '放大' }).click();
  await expect.poll(async () => near(await zoom(), z0 * 1.2)).toBe(true);
  expect((await sceneState(page))!.auto).toBe(false);
  await page.getByRole('button', { name: '放大' }).click();
  await expect.poll(async () => near(await zoom(), z0 * 1.44)).toBe(true);
  await page.getByRole('button', { name: '缩小' }).click();
  await expect.poll(async () => near(await zoom(), z0 * 1.2)).toBe(true);
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  // the wheel takes the picture as it finds it: turned while a button's way is not over, it ends that way
  // where it is. A picture at rest becomes larger by exactly the notch
  await atRest(page);
  const from = (await zoom())!;
  expect(near(from, z0 * 1.2)).toBe(true);
  const px = await notch(page, -100);
  await atRest(page);
  expect((await zoom())! / from).toBeCloseTo(Math.exp(-px * 0.0012), 4);
  await page.getByRole('button', { name: '回到主视角' }).click();
  await expect.poll(async () => (await sceneState(page))?.auto).toBe(true);
  await backHome(page);
  expect(await zoom()).toBeCloseTo(z0, 6);

  // settings reach the engine
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ reducedMotion: true }));
  await expect.poll(async () => (await sceneState(page))?.reducedMotion).toBe(true);

  // hidden window: painting stops; shown again: it goes on
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ reducedMotion: false }));
  await setPageHidden(page, true);
  await expect.poll(async () => (await sceneState(page))?.paused).toBe(true);
  const f0 = await paints(page);
  await page.waitForTimeout(1500);
  expect(await paints(page)).toBe(f0);
  await setPageHidden(page, false);
  await expect.poll(async () => (await sceneState(page))?.paused).toBe(false);
  await expect.poll(() => paints(page)).toBeGreaterThan(f0 + 5);

  // a replayed transcript (a lead and a helper) joins the demo people in the park
  const LEAD = '22222222-2222-4222-8222-222222222222';
  const SUB = `${LEAD}/a1b2c3d4e5f6a7b8c`;
  const replayed = replay(app, join(FIXTURES, 'todo-and-subagent', `${LEAD}.jsonl`), ['--speed', '4', '--max-gap', '1.5']);
  const onScreen = async (id: string): Promise<boolean> => (await personOf(page, id)) !== null;
  await expect.poll(() => onScreen(LEAD), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => onScreen(SUB), { timeout: 20_000 }).toBe(true);
  await showRoster(page);
  await row(LEAD).click();
  await expect.poll(async () => (await sceneState(page))?.selected).toBe(LEAD);
  await replayed;

  expect(pageErrors).toEqual([]);
});

test('a quiet park paints nothing, a change is painted at once, walking keeps to the display, hidden sleeps', async () => {
  test.setTimeout(120_000);
  // nobody connected: only I am in the park (no demo)
  app = await launchApp();
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  const size = await setWindowSize(app, page, 1280, 800);

  // the window reaches its size before the canvas behind it does
  const canvas = page.getByTestId('office-canvas');
  const canvasSized = () => canvas.evaluate((el) => {
    const c = el as unknown as { width: number; height: number; clientWidth: number; clientHeight: number };
    const d = Math.max(1, (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio);
    return c.width === Math.round(c.clientWidth * d) && c.height === Math.round(c.clientHeight * d);
  });
  await expect.poll(canvasSized, { timeout: 10_000 }).toBe(true);
  await expect.poll(async () => (await personOf(page, '@me'))?.spot ?? null, { timeout: 20_000 }).not.toBeNull();
  await waitForStillness(page);
  const s1 = await paints(page);
  await page.waitForTimeout(4000);
  // (one may fall on a new minute)
  expect((await paints(page)) - s1).toBeLessThanOrEqual(2);

  // a change from outside is painted on the next frame: zoom in, the main view again, a new size
  const p0 = await paints(page);
  await page.getByRole('button', { name: '放大' }).click();
  await expect.poll(() => paints(page), { timeout: 2000 }).toBeGreaterThan(p0);
  await expect.poll(async () => (await sceneState(page))?.auto, { timeout: 2000 }).toBe(false);
  await page.getByRole('button', { name: '回到主视角' }).click();
  await expect.poll(async () => (await sceneState(page))?.auto).toBe(true);
  await backHome(page);
  const p1 = await paints(page);
  // on a small display two large requests can be cut to the same size
  await setWindowSize(app, page, Math.max(960, size.width - 80), Math.max(600, size.height - 40));
  await expect.poll(() => paints(page), { timeout: 2000 }).toBeGreaterThan(p1);
  await expect.poll(canvasSized, { timeout: 2000 }).toBe(true);
  await waitForStillness(page);

  // somebody arrives through the gate: the walk is painted, never more often than the display shows
  // (docs/tasks/V011.md D1, E9: a step in every picture, or a fast display shows them jerk)
  const hz = await app.electronApp.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
    // 0: the system does not say
    return (win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()).displayFrequency || 60;
  });
  const before = await paints(page);
  const t0 = Date.now();
  const replayed = replay(app, join(FIXTURES, 'basic-cli.jsonl'), ['--speed', '4', '--max-gap', '1.5']);
  await expect.poll(async () => (await sceneState(page))?.people.some((p) => p.kind === 'agent') ?? false, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => paints(page), { timeout: 20_000 }).toBeGreaterThan(before + 5);
  await replayed;
  const seconds = (Date.now() - t0) / 1000;
  // a few more for changes from outside, which are painted at once
  expect((await paints(page)) - before).toBeLessThanOrEqual(Math.ceil(seconds * (hz + 1)) + 30);

  // hidden: no picture at all; shown again: painted at once
  await setPageHidden(page, true);
  await expect.poll(async () => (await sceneState(page))?.paused).toBe(true);
  const h0 = await paints(page);
  await page.waitForTimeout(1500);
  expect(await paints(page)).toBe(h0);
  await setPageHidden(page, false);
  await expect.poll(() => paints(page), { timeout: 2000 }).toBeGreaterThan(h0);

  expect(pageErrors).toEqual([]);
});

test('a small window: the panel stands beside the park, below 900 px over it; a click on a person brings their card, a double-click follows them', async () => {
  test.setTimeout(120_000);
  app = await launchApp({ settings: { demoMode: 'on' } });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  const panel = page.getByTestId('side-panel');
  const canvas = async (): Promise<Box> => (await page.getByTestId('office-canvas').boundingBox())!;

  // the smallest window a person can make: closed until asked for, then the canvas makes room for it
  const small = await setWindowSize(app, page, 960, 600);
  await expect(page.getByTestId('app')).not.toHaveClass(/is-narrow/);
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('open-people')).toHaveAttribute('aria-pressed', 'false');
  expect(await canvas()).toEqual({ x: 0, y: 0, ...small });
  await showRoster(page);
  await expect(page.getByTestId('open-people')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await canvas()).width).toBeLessThan(small.width);
  const [at, beside] = [await canvas(), (await panel.boundingBox())!];
  expect(at.x + at.width).toBeLessThanOrEqual(beside.x + 1);
  await closePanel(page);
  await expect.poll(async () => (await canvas()).width).toBe(small.width);

  // smaller still (the window itself does not go there: docs/tasks/V012.md A7 keeps its least size)
  await app.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html'))?.setMinimumSize(400, 400));
  const narrow = await setWindowSize(app, page, 860, 600);
  await expect(page.getByTestId('app')).toHaveClass(/is-narrow/);
  await expect(panel).toHaveCount(0);

  await expect.poll(async () => (await sceneState(page))?.people.length ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(6);
  await waitForRestingFigure(page);

  // a click on a person selects them: their card, and their details from there, over the park
  await onSleepy(page, 'click', async () => (await sceneState(page))?.selected);
  await expectCardBeside(page, 'demo-sleepy');
  await expect(panel).toHaveCount(0);
  await page.getByTestId('card-detail').click();
  await expect(page.getByTestId('agent-detail')).toBeVisible();
  expect((await canvas()).width, 'the park keeps its width').toBe(narrow.width);
  await shot(page, 'engine-860x600-detail.png');

  // a double-click on a person follows them: no panel opens over the canvas in between
  await closePanel(page);
  await onSleepy(page, 'dblclick', async () => (await sceneState(page))?.followId);
  await expect(page.locator('.ao-follow-chip')).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(panel).toHaveCount(0);

  // the button at the top right opens the whole roster; who is chosen there is not left under it
  const list = await showRoster(page);
  await expect.poll(() => list.locator('.ao-person').count()).toBeGreaterThanOrEqual(5);
  expect((await canvas()).width).toBe(narrow.width);
  await list.locator('[data-agent-id="demo-coder"]').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('name-card')).toHaveAttribute('data-agent-id', 'demo-coder');

  expect(pageErrors).toEqual([]);
});

test('widget engine: island over transparent corners, click-through follows the pointer', async () => {
  // the island form (a first enable would show the queue)
  app = await launchApp({
    settings: {
      demoMode: 'on',
      widget: {
        enabled: false,
        alwaysOnTop: true,
        clickThrough: true,
        scale: 2,
        form: 'office',
        placed: true,
        placement: { anchor: 'bottom-right', offsetX: 16, offsetY: 16 },
        awayDigest: true
      }
    }
  });
  const page = await app.mainWindow();
  await waitForUi(page);
  const opened = app.electronApp.waitForEvent('window');
  await page.getByTestId('toggle-widget').click();
  const widget = await opened;
  await widget.waitForLoadState('domcontentloaded');
  const widgetErrors = collectPageErrors(widget);
  await expect.poll(async () => (await sceneState(widget, 'widget'))?.people.length ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
  await widget.waitForTimeout(1500);

  const st = (await sceneState(widget, 'widget'))!;
  expect(st).toMatchObject({ paused: false, painted: true });
  // at most its 15 pictures a second, never one per display refresh
  const w0 = Date.now();
  await widget.waitForTimeout(2000);
  const st2 = (await sceneState(widget, 'widget'))!;
  expect(st2.paints - st.paints).toBeLessThanOrEqual(Math.ceil(((Date.now() - w0) / 1000) * 15) + 6);
  const stats = await canvasStats(widget, 'canvas');
  expect(stats.corners).toEqual([0, 0, 0, 0]);
  expect(stats.centerAlpha).toBe(255);
  expect(stats.opaqueShare).toBeGreaterThan(0.4);
  expect(stats.opaqueShare).toBeLessThan(0.97);
  expect(stats.variance).toBeGreaterThan(200);

  // pointer over the island → interactive; over a transparent corner → click-through again
  const box = (await widget.locator('canvas').boundingBox())!;
  await widget.mouse.move(box.x + box.width / 2, box.y + box.height * 0.55);
  await waitForLog(app, /widget interactive: true/);
  await widget.mouse.move(box.x + 2, box.y + 2);
  await waitForLog(app, /widget interactive: false/);

  // right click on the island → the widget's context menu
  await widget.mouse.click(box.x + box.width / 2, box.y + box.height * 0.55, { button: 'right' });
  await waitForLog(app, /widget menu/);

  // (v0.3.0) it runs without background throttling, which alone would keep its page "visible"
  // while the window is hidden: hidden, throttling is back on (the page then reports itself hidden
  // and the engine stops drawing — a page Playwright is attached to always reports 'visible', so
  // that part is not observable here); shown again, it is off
  const widgetWindow = (show: boolean | null): Promise<boolean> =>
    app!.electronApp.evaluate(({ BrowserWindow }, s) => {
      const w = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('widget'))!;
      if (s === true) w.showInactive();
      else if (s === false) w.hide();
      return w.webContents.getBackgroundThrottling();
    }, show);
  expect(await widgetWindow(null)).toBe(false);
  await widgetWindow(false);
  await expect.poll(() => widgetWindow(null)).toBe(true);
  await widgetWindow(true);
  await expect.poll(() => widgetWindow(null)).toBe(false);
  await expect.poll(async () => (await sceneState(widget, 'widget'))?.paused).toBe(false);

  expect(widgetErrors).toEqual([]);
});
