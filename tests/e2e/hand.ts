/**
 * The hand on the island and the camera over it, for the window tests of the park: where a free piece of
 * ground is, how a drag goes, where the camera stands, what the picture shows.
 */
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, launchApp, personOf, sceneState, setWindowSize, waitForUi, type LaunchedApp, type LaunchOptions, type SceneWindow } from './helpers';

export interface Point {
  x: number;
  y: number;
}

type Which = SceneWindow;
export const ENGINE = { main: '__aoEngine', widget: '__aoWidgetEngine', board: '__aoBoardEngine' } as const;
export const CANVAS = { main: '[data-testid="office-canvas"]', widget: '[data-testid="widget-office"] canvas', board: '[data-testid="board"] > canvas' } as const;

/** the main view (docs/tasks/V011.md A1, A9): from the front, looking down by this many degrees */
export const FRONT_PITCH = 34;

/** the parts of the engine these tests read (it is on the page in E2E runs only, ui/lib/e2e.ts) */
export interface EngineLike {
  getPose(): { yaw: number; pitch: number; scale: number | 'auto'; x: number; z: number };
  /** `w`, `h`: the size it works with, device px */
  orbit: { home: boolean; busy: boolean; w: number; h: number; step(dt: number): boolean; __told?: (dt: number) => void };
  pick(x: number, y: number): { kind: string; id?: string; bubble?: boolean } | null;
  agentScreenRect(id: string): { x: number; y: number; width: number; height: number } | null;
  gpu: { lost: boolean; canvas: { getContext(kind: string): { getExtension(name: string): { loseContext(): void; restoreContext(): void } | null } | null } };
}

/* ----------------------------------------- the camera ----------------------------------------- */

/** what the engine says about its camera; angles in degrees */
export interface View {
  yaw: number;
  pitch: number;
  /** 'auto': the whole island */
  scale: number | 'auto';
  x: number;
  z: number;
  home: boolean;
  busy: boolean;
}

export function viewOf(page: Page, which: Which = 'main'): Promise<View> {
  return page.evaluate((name) => {
    const e = (globalThis as unknown as Record<string, EngineLike>)[name]!;
    const p = e.getPose();
    const deg = 180 / Math.PI;
    return { yaw: p.yaw * deg, pitch: p.pitch * deg, scale: p.scale, x: p.x, z: p.z, home: e.orbit.home, busy: e.orbit.busy };
  }, ENGINE[which]);
}

/** Nothing moves the camera any more; where it stands then. */
export async function atRest(page: Page, which: Which = 'main'): Promise<View> {
  await expect.poll(async () => (await viewOf(page, which)).busy, { timeout: 20_000, message: 'the island comes to rest' }).toBe(false);
  return viewOf(page, which);
}

/** It stands in the main view again. */
export async function backHome(page: Page, why = 'back to the main view'): Promise<View> {
  await expect.poll(async () => (await viewOf(page)).home, { timeout: 20_000, message: why }).toBe(true);
  return atRest(page);
}

/** how far it is from the front, degrees, whichever way around */
export const fromFront = (yaw: number): number => Math.abs(((((yaw + 180) % 360) + 360) % 360) - 180);

/** a known way off the front: two presses of an arrow key, 30 degrees each */
export async function turnAway(page: Page): Promise<View> {
  await page.locator(CANVAS.main).focus();
  const before = (await viewOf(page)).yaw;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const v = await atRest(page);
  expect(v.yaw - before).toBeCloseTo(-60, 1);
  return v;
}

/* ------------------------------------------ the hand ------------------------------------------ */

/**
 * A point of the page with nothing but ground under and around it (nobody, nothing that can be
 * touched, no button over the canvas), nearest to the wanted place of the canvas (shares of it).
 */
export async function groundPoint(page: Page, which: Which = 'main', wanted: Point = { x: 0.5, y: 0.6 }): Promise<Point> {
  let at: Point | null = null;
  await expect
    .poll(
      async () =>
        (at = await page.evaluate(
          ([name, sel, want, margin]) => {
            interface El {
              getBoundingClientRect(): { x: number; y: number; width: number; height: number };
            }
            const g = globalThis as unknown as Record<string, EngineLike> & { document: { querySelector(s: string): El | null; elementFromPoint(x: number, y: number): El | null } };
            const canvas = g.document.querySelector(sel);
            const e = g[name];
            if (!canvas || !e) return null;
            const r = canvas.getBoundingClientRect();
            const free = (x: number, y: number): boolean => g.document.elementFromPoint(x, y) === canvas && e.pick(x, y)?.kind === 'ground';
            const goal = { x: r.x + r.width * want.x, y: r.y + r.height * want.y };
            let best: { x: number; y: number } | null = null;
            let least = Infinity;
            const step = Math.max(6, Math.round(r.width / 60));
            for (let y = r.y + step; y < r.y + r.height; y += step)
              for (let x = r.x + step; x < r.x + r.width; x += step) {
                const far = Math.hypot(x - goal.x, y - goal.y);
                if (far >= least) continue;
                if (![[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([dx, dy]) => free(x + dx!, y + dy!))) continue;
                least = far;
                best = { x, y };
              }
            return best;
          },
          [ENGINE[which], CANVAS[which], wanted, which === 'widget' ? 5 : 12] as const
        )),
      { timeout: 15_000, message: 'a free place on the ground' }
    )
    .not.toBeNull();
  return at!;
}

/** Press at `from`, go (dx, dy) in about `ms`, let go (`hold`: do not). */
export async function drag(page: Page, from: Point, dx: number, dy: number, o: { ms?: number; button?: 'left' | 'right'; hold?: boolean } = {}): Promise<void> {
  const button = o.button ?? 'left';
  const steps = Math.max(4, Math.round((o.ms ?? 600) / 16));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y + (dy * i) / steps);
    await page.waitForTimeout(16);
  }
  if (!o.hold) await page.mouse.up({ button });
}

/**
 * One notch of the wheel where the pointer is, and how many px of it reach the page: 100 of them on a
 * display at 100 %, 67 at 150 %, because Chromium counts a notch in px of the display.
 */
export async function notch(page: Page, dy: 100 | -100): Promise<number> {
  await page.evaluate(() => {
    const g = globalThis as unknown as { __wheel: number | null; addEventListener(t: string, f: (e: { deltaY: number }) => void, o: object): void };
    g.__wheel = null;
    g.addEventListener('wheel', (e) => (g.__wheel = e.deltaY), { once: true, capture: true, passive: true });
  });
  await page.mouse.wheel(0, dy);
  const got = (): Promise<number | null> => page.evaluate(() => (globalThis as unknown as { __wheel: number | null }).__wheel);
  await expect.poll(got, { message: 'the wheel reaches the page' }).not.toBeNull();
  return (await got())!;
}

/* ------------------------------------- the way of the camera ------------------------------------- */

export interface Sample {
  t: number;
  /** ms the island went on by since the notes began */
  island: number;
  yaw: number;
  pitch: number;
}

/** Note the camera at every picture of the display, until `noted`. */
export function note(page: Page): Promise<void> {
  return page.evaluate(() => {
    const g = globalThis as unknown as { __notes: { on: boolean; list: Sample[] }; __aoEngine: EngineLike; requestAnimationFrame(f: (t: number) => void): number };
    const notes = (g.__notes = { on: true, list: [] as Sample[] });
    const deg = 180 / Math.PI;
    // the time the island itself went on by: every step of its camera, whatever the pictures cost
    const orbit = g.__aoEngine.orbit;
    let gone = 0;
    if (!orbit.__told) {
      const step = orbit.step.bind(orbit);
      orbit.step = (dt: number) => {
        orbit.__told!(dt);
        return step(dt);
      };
    }
    orbit.__told = (dt) => void (gone += dt * 1000);
    const look = (t: number): void => {
      if (!notes.on) return;
      const p = g.__aoEngine.getPose();
      notes.list.push({ t, island: gone, yaw: p.yaw * deg, pitch: p.pitch * deg });
      g.requestAnimationFrame(look);
    };
    g.requestAnimationFrame(look);
  });
}

/** Milliseconds are not judged by these tests (that is scripts/turn-check): what the display did is printed. */
export async function noted(page: Page, what: string): Promise<Sample[]> {
  const list = await page.evaluate(() => {
    const n = (globalThis as unknown as { __notes: { on: boolean; list: Sample[] } }).__notes;
    n.on = false;
    return n.list;
  });
  const gaps = list.slice(1).map((s, i) => s.t - list[i]!.t).sort((a, b) => a - b);
  const at = (q: number): string => (gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))] ?? 0).toFixed(1);
  console.log(`[park] ${what}: ${list.length} pictures, ms between two: middle ${at(0.5)}, 95% ${at(0.95)}, longest ${at(1)}`);
  return list;
}

/**
 * The same way by the clock of the island: the steps its camera was given. Where pictures come fast that is
 * the clock on the wall; a machine without a graphics card needs 140 to 450 ms for one, the island goes on
 * by 50 ms at most, and there the wall says nothing about the hand.
 */
export function byIsland(list: Sample[]): Sample[] {
  return list.map((s) => ({ ...s, t: s.island }));
}

/** the fastest it went over any tenth of a second, degrees a second */
export function fastest(list: Sample[], of: 'yaw' | 'pitch'): number {
  let top = 0;
  for (let i = 0, j = 0; j < list.length; j++) {
    while (list[j]!.t - list[i]!.t > 160 && i < j - 1) i++;
    const dt = list[j]!.t - list[i]!.t;
    if (dt >= 100) top = Math.max(top, (Math.abs(list[j]![of] - list[i]![of]) / dt) * 1000);
  }
  return top;
}

/* ----------------------------------------- the picture ----------------------------------------- */

export interface Picture {
  /** so many different colours in a coarse grid: an empty or one-coloured picture has one or two, the park hundreds */
  colours: number;
  /** device px of the canvas */
  width: number;
  height: number;
  /** what they should be: CSS px times the scale factor */
  wantWidth: number;
  wantHeight: number;
}

/** What is in the canvas right now (read back, not a picture of the window). */
export function pictureOf(page: Page, which: Which = 'main'): Promise<Picture> {
  return page.evaluate((sel) => {
    interface Ctx {
      drawImage(c: unknown, x: number, y: number, w: number, h: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    }
    interface Canvas {
      width: number;
      height: number;
      clientWidth: number;
      clientHeight: number;
      getContext(k: string, o?: object): Ctx;
    }
    const g = globalThis as unknown as { document: { querySelector(s: string): Canvas; createElement(n: string): Canvas }; devicePixelRatio: number };
    const c = g.document.querySelector(sel);
    const small = g.document.createElement('canvas');
    [small.width, small.height] = [160, 100];
    const ctx = small.getContext('2d', { willReadFrequently: true });
    if (c.width > 0 && c.height > 0) ctx.drawImage(c, 0, 0, 160, 100);
    const d = ctx.getImageData(0, 0, 160, 100).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i]! >> 3) << 15) | ((d[i + 1]! >> 3) << 10) | ((d[i + 2]! >> 3) << 5) | (d[i + 3]! >> 3));
    const dpr = Math.max(1, g.devicePixelRatio);
    return { colours: seen.size, width: c.width, height: c.height, wantWidth: Math.round(c.clientWidth * dpr), wantHeight: Math.round(c.clientHeight * dpr) };
  }, CANVAS[which]);
}

/** more than this many colours: something is painted there (see PARK_PROBE in scripts/smoke-packaged.mjs) */
export const PAINTED = 60;

/** The park is in the canvas, and at the canvas' own resolution. */
export async function expectPicture(page: Page, why: string, which: Which = 'main'): Promise<void> {
  await expect
    .poll(
      async () => {
        const p = await pictureOf(page, which);
        return p.colours > PAINTED && p.width === p.wantWidth && p.height === p.wantHeight ? 'painted' : JSON.stringify(p);
      },
      { timeout: 10_000, message: why }
    )
    .toBe('painted');
}

export const paints = async (page: Page, which: Which = 'main'): Promise<number> => (await sceneState(page, which))!.paints;

/** Nothing has been painted for a second and a half (one may fall on a new minute). */
export async function waitForStillness(page: Page): Promise<void> {
  // (a gust passes in its own time: where a picture takes long, that is twenty seconds and more)
  await expect.poll(() => blows(page), { timeout: 60_000, message: 'the wind drops' }).toBe(false);
  await expect
    .poll(
      async () => {
        const before = await paints(page);
        await page.waitForTimeout(1500);
        return (await paints(page)) - before;
      },
      { timeout: 30_000, message: 'the park comes to rest' }
    )
    .toBeLessThanOrEqual(1);
}

/** a breath of wind crosses the island (sim/wind.ts): it comes by itself soon after the pointer was there, and is painted */
const blows = (page: Page): Promise<boolean> =>
  page.evaluate(() => (globalThis as unknown as { __aoEngine: { sim: { plays: { wind: { blows: boolean } } } } }).__aoEngine.sim.plays.wind.blows);

/**
 * Four seconds without a picture (one may fall on a new minute, one after the camera came to rest).
 * A breath of wind that falls into them is something that moves: then they are counted once more after it.
 */
export async function expectNothingPainted(page: Page, when: string): Promise<void> {
  for (let tries = 0; ; tries++) {
    await waitForStillness(page);
    const p0 = await paints(page);
    let wind = await blows(page);
    // a gust takes more than five seconds: a look at the start and at the end sees every one
    await page.waitForTimeout(4000);
    const n = (await paints(page)) - p0;
    wind ||= await blows(page);
    if (wind && tries < 3) continue;
    expect(n, `pictures painted while nothing moves: ${when}`).toBeLessThanOrEqual(2);
    return;
  }
}

/* -------------------------------------------- start -------------------------------------------- */

/**
 * The engine works with the size its canvas has now. It hears of a new one from a ResizeObserver, a
 * picture or more after the page has it (`setWindowSize`), and until then it tells the zoom and the places
 * of the old one. It has to be so twice: the page may lay itself out once more for the new width.
 */
export async function sizeArrived(page: Page): Promise<void> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(
          ([name, sel]) => {
            const g = globalThis as unknown as Record<string, EngineLike> & { document: { querySelector(s: string): { clientWidth: number; clientHeight: number } | null }; devicePixelRatio: number };
            const c = g.document.querySelector(sel);
            const o = g[name]?.orbit;
            const d = Math.max(1, g.devicePixelRatio);
            return { engine: `${o?.w} x ${o?.h}`, canvas: c && `${Math.round(c.clientWidth * d)} x ${Math.round(c.clientHeight * d)}` };
          },
          [ENGINE.main, CANVAS.main] as const
        );
        const before = last;
        last = now.engine === now.canvas ? now.engine : '';
        return last !== '' && last === before ? 'arrived' : JSON.stringify(now);
      },
      { timeout: 10_000, intervals: [50, 50, 100], message: 'the engine has the size of its canvas' }
    )
    .toBe('arrived');
}

/** The park with me at my place and nobody else, or with the demo people; 1280 x 800, motion on. */
export async function openPark(o: LaunchOptions & { demo?: boolean } = {}): Promise<{ app: LaunchedApp; page: Page }> {
  const { demo, ...rest } = o;
  const app = await launchApp({ ...rest, settings: { ...rest.settings, ...(demo ? { demoMode: 'on' } : {}) } });
  const page = await app.mainWindow();
  await waitForUi(page);
  // the switch of the computer the test runs on does not decide here
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await setWindowSize(app, page, 1280, 800);
  await sizeArrived(page);
  await expect.poll(async () => (await personOf(page, '@me'))?.spot ?? null, { timeout: 20_000 }).not.toBeNull();
  if (demo) await expect.poll(async () => (await sceneState(page))?.people.length ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(6);
  expect((await sceneState(page))!.reducedMotion).toBe(false);
  // the first look is closer (picture.spec.ts); here all begins with the main view, without the way
  // there (engine.spec.ts): without a graphics card that alone takes longer than many a test
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await sceneState(page))!.reducedMotion).toBe(true);
  await page.evaluate(() => (globalThis as unknown as { __aoEngine: { resetView(): void } }).__aoEngine.resetView());
  await backHome(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await sceneState(page))!.reducedMotion).toBe(false);
  return { app, page };
}

export function widgetBounds(electronApp: ElectronApplication): Promise<{ x: number; y: number; width: number; height: number }> {
  return electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((b) => !b.isDestroyed() && b.webContents.getURL().includes('widget'))!.getBounds());
}

/** The widget as the small island, away from the edges of the screen; demo people, motion on. */
export async function openIsland(): Promise<{ app: LaunchedApp; widget: Page }> {
  const app = await launchApp({
    settings: {
      demoMode: 'on',
      widget: {
        enabled: true,
        alwaysOnTop: true,
        clickThrough: true,
        scale: 3,
        form: 'office',
        placed: true,
        placement: { anchor: 'bottom-right', offsetX: 240, offsetY: 200 },
        awayDigest: true
      }
    }
  });
  await waitForUi(await app.mainWindow());
  const { electronApp } = app;
  await expect.poll(() => electronApp.windows().some((p) => p.url().includes('widget')), { timeout: 15_000 }).toBe(true);
  const widget = electronApp.windows().find((p) => p.url().includes('widget'))!;
  await widget.waitForLoadState('domcontentloaded');
  await widget.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await sceneState(widget, 'widget'))?.people.length ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
  return { app, widget };
}
