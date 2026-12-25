/**
 * Desktop widget (docs/WIDGET.md, WP8c):
 *  - the top-bar toggle opens the widget window (windowKind 'widget') as the little queue;
 *    toggling off closes it again
 *  - switching forms (Settings and the right-click menu) resizes the window to the form
 *    plus the room kept for cards, while the anchored corner stays where it was
 *  - the right-click menu has the forms, focus and the agent items
 *  - clicking a person with a delivery acknowledges it (demo agents)
 *  - coming back after being away shows the away digest
 */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import type { MeState } from '../../src/shared/me';
import { agentsOf, collectPageErrors, expect, hideMainWindow, launchApp, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

type MainGlobals = {
  __aoSetMeState: (state: MeState) => void;
  __aoLastWidgetMenu?: string[];
  __aoWidgetMenuAction?: (a: unknown) => void;
  __aoSimulateReturn?: (awayMs: number) => void;
};

const QUEUE_WIDGET = {
  enabled: true,
  alwaysOnTop: true,
  clickThrough: true,
  scale: 2,
  form: 'queue',
  placed: true,
  placement: { anchor: 'bottom-right', offsetX: 16, offsetY: 16 },
  awayDigest: true
} as const;

function widgetBounds(electronApp: ElectronApplication): Promise<Bounds | null> {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('widget'));
    return w ? w.getBounds() : null;
  });
}

async function widgetPage(electronApp: ElectronApplication): Promise<Page> {
  await expect
    .poll(() => electronApp.windows().some((p) => p.url().includes('widget')), { timeout: 15_000 })
    .toBe(true);
  const page = electronApp.windows().find((p) => p.url().includes('widget'))!;
  await page.waitForLoadState('domcontentloaded');
  await expect(page.getByTestId('widget')).toBeVisible();
  return page;
}

/** somebody who stands in the queue (in `level`), and where on the page */
async function personOf(widget: Page, level?: string): Promise<{ id: string; x: number; y: number }> {
  type Engine = { sim: { people: Map<string, { id: string; level: string; to: number | null }> }; agentScreenRect(id: string): { x: number; y: number; width: number; height: number } | null };
  const handle = await widget.waitForFunction(
    (wanted) => {
      const engine = (globalThis as unknown as { __aoWidgetEngine?: Engine }).__aoWidgetEngine;
      const p = [...(engine?.sim.people.values() ?? [])].find((q) => q.to === null && (!wanted || q.level === wanted));
      const r = p && engine!.agentScreenRect(p.id);
      const page = (globalThis as unknown as { document: { querySelector(s: string): { getBoundingClientRect(): { x: number; y: number } } | null } }).document;
      const box = page.querySelector('[data-testid="widget-queue"]')?.getBoundingClientRect();
      return p && r && box ? { id: p.id, x: box.x + r.x + r.width / 2, y: box.y + r.y + r.height / 2 } : false;
    },
    level,
    { timeout: 20_000 }
  );
  return (await handle.jsonValue()) as { id: string; x: number; y: number };
}

function menuAction(electronApp: ElectronApplication, action: unknown): Promise<void> {
  return electronApp.evaluate((_e, a) => {
    const g = globalThis as unknown as MainGlobals;
    if (!g.__aoWidgetMenuAction) throw new Error('no widget menu has been built yet');
    g.__aoWidgetMenuAction(a);
  }, action);
}

test('widget window toggles from the top bar; the first enable shows the little queue', async () => {
  app = await launchApp();
  const electronApp = app.electronApp;
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  const windowCount = (): Promise<number> =>
    electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length);
  expect(await windowCount()).toBe(1);

  const toggle = page.getByTestId('toggle-widget');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const opened = electronApp.waitForEvent('window');
  await toggle.click();
  const widget = await opened;
  await widget.waitForLoadState('domcontentloaded');
  const widgetErrors = collectPageErrors(widget);

  expect(await widget.evaluate(() => (globalThis as unknown as OfficeWindow).office.windowKind)).toBe('widget');
  await expect(widget.getByTestId('widget')).toBeVisible();
  await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', 'queue');
  await expect(widget.getByTestId('widget')).toHaveAttribute('data-anchor', 'bottom-right');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(await windowCount()).toBe(2);
  const settings = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.getSettings());
  expect(settings.widget.enabled).toBe(true);
  expect(settings.widget.placed).toBe(true);
  expect(settings.widget.form).toBe('queue');
  expect(settings.widget.placement?.anchor).toBe('bottom-right');

  // toggle off → the widget window is closed
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(windowCount).toBe(1);
  await expect.poll(() => widget.isClosed()).toBe(true);

  expect(pageErrors).toEqual([]);
  expect(widgetErrors).toEqual([]);
});

test('all widget forms show the tray DND line on launch and follow changes without covering the body', async () => {
  const now = Date.now();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  app = await launchApp({
    settings: {
      widget: QUEUE_WIDGET,
      dnd: { until: tomorrow.getTime(), schedule: { enabled: false, start: '12:00', end: '13:30' } }
    }
  });
  const main = await app.mainWindow();
  await waitForUi(main);
  const widget = await widgetPage(app.electronApp);
  // Keep "tomorrow" on the same side of midnight across form and language changes.
  await widget.clock.setFixedTime(now);
  const line = widget.getByTestId('widget-dnd');
  for (const form of ['queue', 'office', 'pill'] as const) {
    await main.evaluate((form) => (globalThis as unknown as OfficeWindow).office.updateSettings({ widget: { form } }), form);
    await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', form);
    await expect(line).toHaveText('勿扰中（到明天 08:00）');
    await expect(line).toBeInViewport({ ratio: 1 });
    await expect(line).toHaveCSS('pointer-events', 'none');
    // The native window resizes asynchronously. Measure both edges in the same frame.
    const gap = await widget.locator('.ao-wbody, .ao-wdnd').evaluateAll(([body, label]) =>
      body!.getBoundingClientRect().top - label!.getBoundingClientRect().bottom
    );
    expect(gap).toBeGreaterThanOrEqual(0);
    if (process.env.AO_P2_SHOTS) await widget.screenshot({ path: join(process.env.AO_P2_SHOTS, `dnd-${form}.png`), omitBackground: true });
  }
  await main.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ locale: 'en' }));
  await expect(line).toHaveText('Do not disturb (until tomorrow 08:00)');
  const mainApp = app.electronApp;
  const setQuiet = (active: boolean): Promise<void> =>
    mainApp.evaluate((_e, on) => {
      (globalThis as unknown as MainGlobals).__aoSetMeState({ present: false, dnd: { active: on, until: null, source: on ? 'manual' : null } });
    }, active);
  await setQuiet(true);
  await expect(line).toHaveText('Do not disturb (until you turn it off)');
  await setQuiet(false);
  await expect(line).toHaveCount(0);
});

test('form switch in Settings: form + card room, anchored corner unchanged; the menu offers the form switch too', async () => {
  app = await launchApp({
    settings: {
      demoMode: 'on',
      widget: {
        enabled: true,
        alwaysOnTop: true,
        clickThrough: true,
        scale: 2,
        form: 'queue',
        placed: true,
        placement: { anchor: 'bottom-right', offsetX: 16, offsetY: 16 },
              awayDigest: true
      }
    }
  });
  const electronApp = app.electronApp;
  const main = await app.mainWindow();
  await waitForUi(main);
  const widget = await widgetPage(electronApp);
  const widgetErrors = collectPageErrors(widget);
  await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', 'queue');
  const somebody = await personOf(widget);
  // (v0.3.0) the demo people are marked as a demo on the widget too
  await expect(widget.getByTestId('widget-demo-tag')).toHaveText('演示');

  // the right-click menu (outline recorded in E2E mode; the native popup is skipped)
  await widget.evaluate(() => (globalThis as unknown as OfficeWindow).office.showWidgetMenu());
  await expect
    .poll(() => electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoLastWidgetMenu ?? []))
    .toContain('专注 >');
  const outline = await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoLastWidgetMenu ?? []);
  expect(outline).toEqual(expect.arrayContaining(['形态 >', '专注 >', '全部已阅', '打开公园']));

  // an agent's menu starts with its own items
  await widget.evaluate((id) => (globalThis as unknown as OfficeWindow).office.showWidgetMenu(id), somebody.id);
  await expect
    .poll(async () => (await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoLastWidgetMenu ?? [])).includes('打开详情'))
    .toBe(true);

  // the window is the queue + the card room (WidgetApp CARD_ROOM 300 × 340, 6 px gap):
  // wait until it settles, then remember the anchored corner
  const ROOM = 340 + 6;
  let queue: Bounds | null = null;
  await expect
    .poll(async () => {
      queue = await widgetBounds(electronApp);
      return queue ? queue.height - ROOM < 200 && queue.height > ROOM && queue.width >= 300 : false;
    })
    .toBe(true);
  const setForm = (form: string): Promise<unknown> =>
    main.evaluate((f) => (globalThis as unknown as OfficeWindow).office.updateSettings({ widget: { form: f } } as never), form);
  const corner = (b: Bounds): [number, number] => [b.x + b.width, b.y + b.height];
  // the queue stands on the work area's bottom edge; the other forms keep the usual margin to it
  const anchorCorner: [number, number] = [corner(queue!)[0], corner(queue!)[1] - 16];

  // → office: 210×124 × scale 2 (+ card room above), same bottom-right corner
  await setForm('office');
  await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', 'office');
  await expect.poll(async () => (await widgetBounds(electronApp))?.width).toBe(420);
  expect((await widgetBounds(electronApp))?.height).toBe(248 + ROOM);
  expect(corner((await widgetBounds(electronApp))!)).toEqual(anchorCorner);

  // → pill: 36 px tall capsule (+ card room), same corner
  await setForm('pill');
  await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', 'pill');
  await expect.poll(async () => (await widgetBounds(electronApp))?.height).toBe(36 + ROOM);
  expect(corner((await widgetBounds(electronApp))!)).toEqual(anchorCorner);
  const settings = await main.evaluate(() => (globalThis as unknown as OfficeWindow).office.getSettings());
  expect(settings.widget.form).toBe('pill');
  expect(settings.widget.placement?.anchor).toBe('bottom-right');

  expect(widgetErrors).toEqual([]);
});

test('switching the form 20 times leaves no GPU context and no loop behind', async () => {
  // without a graphics card every switch takes seconds
  test.setTimeout(240_000);
  app = await launchApp({ settings: { demoMode: 'on', widget: QUEUE_WIDGET } });
  const main = await app.mainWindow();
  await waitForUi(main);
  const widget = await widgetPage(app.electronApp);
  await personOf(widget);
  type Gl = { isContextLost(): boolean };
  type Probe = { gls: Gl[]; frames: number };
  await widget.evaluate(() => {
    const g = globalThis as unknown as {
      __probe: Probe;
      HTMLCanvasElement: { prototype: { getContext(type: string, ...a: unknown[]): unknown } };
      requestAnimationFrame(cb: (t: number) => void): number;
    };
    const probe: Probe = (g.__probe = { gls: [], frames: 0 });
    const proto = g.HTMLCanvasElement.prototype;
    const get = proto.getContext;
    proto.getContext = function (type, ...a) {
      const c = get.call(this, type, ...a);
      if (c && type.includes('webgl') && !probe.gls.includes(c as Gl)) probe.gls.push(c as Gl);
      return c;
    };
    const raf = g.requestAnimationFrame.bind(globalThis);
    g.requestAnimationFrame = (cb) => raf((t) => (probe.frames++, cb(t)));
  });
  const live = (): Promise<number> => widget.evaluate(() => (globalThis as unknown as { __probe: Probe }).__probe.gls.filter((c) => !c.isContextLost()).length);
  // the widget alone, as on a working day: the park behind it would paint at the same time
  await hideMainWindow(app, main);
  const setForm = async (form: 'queue' | 'office' | 'pill'): Promise<void> => {
    // the main process has it (and has told the windows) …
    const next = await main.evaluate((f) => (globalThis as unknown as OfficeWindow).office.updateSettings({ widget: { form: f } }), form);
    expect(next.widget.form).toBe(form);
    // … and the widget shows it
    await expect(widget.getByTestId('widget')).toHaveAttribute('data-form', form);
  };
  for (let i = 0; i < 20; i++) await setForm((['office', 'pill', 'queue'] as const)[i % 3]!);
  await setForm('queue');
  // the queue's own context, and the one that paints the heads of the status bar and the cards
  await expect.poll(live).toBeLessThanOrEqual(2);
  await setForm('pill');
  await expect.poll(live).toBeLessThanOrEqual(1);
  await widget.waitForTimeout(500);
  const frames = (): Promise<number> => widget.evaluate(() => (globalThis as unknown as { __probe: Probe }).__probe.frames);
  const before = await frames();
  await widget.waitForTimeout(1500);
  expect((await frames()) - before).toBeLessThanOrEqual(2);
});

test('clicking an employee with a delivery acknowledges it; the away digest shows on return', async () => {
  app = await launchApp({
    settings: {
      demoMode: 'on',
      widget: {
        enabled: true,
        alwaysOnTop: true,
        clickThrough: true,
        scale: 2,
        form: 'queue',
        placed: true,
        placement: { anchor: 'bottom-right', offsetX: 16, offsetY: 16 },
              awayDigest: true
      }
    }
  });
  const electronApp = app.electronApp;
  const main = await app.mainWindow();
  await waitForUi(main);
  const widget = await widgetPage(electronApp);
  const widgetErrors = collectPageErrors(widget);

  const { id, x, y } = await personOf(widget, 'delivered');
  expect((await agentsOf(main)).find((a) => a.id === id)?.delivery).toBeTruthy();

  await widget.mouse.click(x, y);
  await expect(widget.getByTestId('widget-quick')).toHaveAttribute('data-agent', id);
  await expect.poll(async () => (await agentsOf(main)).find((a) => a.id === id)?.delivery ?? null).toBeNull();
  // Escape closes the quick card; the delivery is acknowledged
  await widget.keyboard.press('Escape');
  await expect(widget.getByTestId('widget-quick')).toHaveCount(0);

  // back after 32 minutes away → the away digest card
  await electronApp.evaluate(() => (globalThis as unknown as MainGlobals).__aoSimulateReturn?.(32 * 60_000));
  // one look: the card leaves by itself after 10 s
  await expect(widget.getByTestId('widget-away')).toContainText('32');
  // the pointer still rests where it clicked: whoever comes to stand under it does not cover the card
  await widget.waitForTimeout(5_000);
  await expect(widget.getByTestId('widget-away')).toBeVisible();
  await expect(widget.getByTestId('widget-hover')).toHaveCount(0);

  expect(widgetErrors).toEqual([]);
});

test('the widget cannot be zoomed (its size is computed unzoomed in main), nor by zooming the main window', async () => {
  app = await launchApp({ settings: { widget: QUEUE_WIDGET } });
  const electronApp = app.electronApp;
  const main = await app.mainWindow();
  await waitForUi(main);
  const widget = await widgetPage(electronApp);
  const dpr = (p: Page): Promise<number> => p.evaluate(() => (globalThis as unknown as { devicePixelRatio: number }).devicePixelRatio);
  const zoom = (which: 'main' | 'widget', level: number): Promise<void> =>
    electronApp.evaluate(
      ({ BrowserWindow }, [w, l]) => {
        const win = BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('widget') === (w === 'widget'));
        win?.webContents.setZoomLevel(l as number);
      },
      [which, level] as const
    );
  const mainBefore = await dpr(main);
  const widgetBefore = await dpr(widget);

  // Zoom In / Ctrl+= reaching the widget (e.g. the default menu while it is the focused window) is ignored
  await zoom('widget', 2);
  await main.waitForTimeout(300);
  expect(await dpr(widget)).toBe(widgetBefore);

  // zooming the main window zooms the main window only
  await zoom('main', 2);
  await expect.poll(() => dpr(main)).toBeGreaterThan(mainBefore);
  await main.waitForTimeout(300);
  expect(await dpr(widget)).toBe(widgetBefore);
});

test('a widget window closed outside the app turns the widget setting off (no stale "on")', async () => {
  app = await launchApp({ settings: { widget: QUEUE_WIDGET } });
  const electronApp = app.electronApp;
  const main = await app.mainWindow();
  await waitForUi(main);
  await widgetPage(electronApp);
  const enabled = (): Promise<boolean> => main.evaluate(async () => (await (globalThis as unknown as OfficeWindow).office.getSettings()).widget.enabled);
  expect(await enabled()).toBe(true);

  // what Cmd+W / Alt+F4 on the focused widget, or a script, does: a plain close()
  await electronApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('widget'))?.close();
  });
  await expect.poll(enabled).toBe(false);
  await expect(main.getByTestId('toggle-widget')).toHaveAttribute('aria-pressed', 'false');

  // turning it on again opens a new widget
  await main.getByTestId('toggle-widget').click();
  await widgetPage(electronApp);
  await expect.poll(enabled).toBe(true);
});

test('quitting with the widget open keeps it on for the next start', async () => {
  app = await launchApp({ settings: { widget: QUEUE_WIDGET }, keepTmp: true });
  const { userDataDir, tmpDir } = app;
  const main = await app.mainWindow();
  await waitForUi(main);
  await widgetPage(app.electronApp);
  await app.close();
  app = undefined;
  try {
    const saved = JSON.parse(readFileSync(join(userDataDir, 'settings.json'), 'utf8')) as { widget: { enabled: boolean } };
    expect(saved.widget.enabled).toBe(true);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
