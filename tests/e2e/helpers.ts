/**
 * Launch the BUILT app (out/) with Playwright's Electron driver in an isolated sandbox:
 * temp userData + temp CLAUDE_CONFIG_DIR, E2E mode, --no-sandbox (containers run as root).
 *
 *   const app = await launchApp();
 *   const page = await app.mainWindow();
 *   ...
 *   await app.close();
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import type { OfficeAPI } from '../../src/shared/ipc';
import { DEFAULT_HOOK_PORT } from '../../src/shared/settings';
import type { AgentSnapshot, Settings } from '../../src/shared/types';

export const PROJECT_ROOT = resolve(import.meta.dirname, '../..');
export const SCREENSHOT_DIR = join(PROJECT_ROOT, 'artifacts', 'screenshots');
export const FIXTURES = join(PROJECT_ROOT, 'fixtures', 'transcripts');

/**
 * Settings written to `<userData>/settings.json` before a fresh launch (merged with
 * `LaunchOptions.settings`): no onboarding overlay, no demo agents, Chinese UI.
 */
export const BASE_SETTINGS: Partial<Settings> = { onboardingDone: true, demoMode: 'off', locale: 'zh-CN' };

/** Precise mode over http, not installed yet. The default port stands for the free one `launchApp` finds. */
export const HTTP_HOOKS: Settings['hooks'] = { enabled: false, port: DEFAULT_HOOK_PORT, token: '', transport: 'http' };

/** A port nobody listens on. */
export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolvePromise);
  });
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolvePromise) => probe.close(() => resolvePromise()));
  return port;
}

export interface LaunchedApp {
  electronApp: ElectronApplication;
  /** temp root containing `userData/` and `claude/` */
  tmpDir: string;
  userDataDir: string;
  /** CLAUDE_CONFIG_DIR given to the app (create `projects/...` jsonl files here) */
  claudeConfigDir: string;
  /** main-process stdout+stderr lines captured after launch (early lines may be missing: use `mainLogs`) */
  logs: string[];
  mainWindow(): Promise<Page>;
  close(): Promise<void>;
}

export interface LaunchOptions {
  env?: Record<string, string>;
  /** keep the temp dir after close (debugging, or to relaunch with `tmpDir`) */
  keepTmp?: boolean;
  /** reuse the temp root of an earlier launch (same userData + config dir); nothing is seeded */
  tmpDir?: string;
  /** seed `<userData>/settings.json` with BASE_SETTINGS + these (fresh temp root only); null: no file */
  settings?: Partial<Settings> | null;
  /** extra command-line switches for Electron/Chromium */
  args?: string[];
}

/**
 * The park needs WebGL 2, and the cloud's Linux and Windows machines have no graphics card: there
 * (and only there) Chromium is told to paint in software. A local run uses the machine as it is.
 */
export function softwareGl(): string[] {
  return process.env.CI && process.platform !== 'darwin' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
}

/** Access `window.office` inside `page.evaluate` callbacks (node-side typing). */
export type OfficeWindow = { office: OfficeAPI };

export async function launchApp(opts: LaunchOptions = {}): Promise<LaunchedApp> {
  const tmpDir = opts.tmpDir ?? mkdtempSync(join(tmpdir(), 'agent-park-e2e-'));
  const userDataDir = join(tmpDir, 'userData');
  const claudeConfigDir = join(tmpDir, 'claude');
  mkdirSync(join(claudeConfigDir, 'projects'), { recursive: true });
  if (!opts.tmpDir && opts.settings !== null) {
    mkdirSync(userDataDir, { recursive: true });
    writeFileSync(join(userDataDir, 'settings.json'), JSON.stringify({ ...BASE_SETTINGS, ...opts.settings }, null, 2));
  }

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  // never pick up a dev server or node-mode leftovers; NODE_OPTIONS flags often aren't supported by Electron
  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  // folders of other tools on the machine running the tests: only a spec may name some
  delete env.CODEX_HOME;
  delete env.AGENT_PARK_AGY_HOME;
  Object.assign(env, {
    AGENT_OFFICE_E2E: '1',
    AGENT_OFFICE_USER_DATA: userDataDir,
    CLAUDE_CONFIG_DIR: claudeConfigDir,
    // an installed app may be running on this computer: it listens on the default port
    AGENT_OFFICE_E2E_HOOK_PORT: String(await freePort()),
    ...opts.env
  });

  const electronApp = await electron.launch({
    // the project root: Electron reads package.json "main" (out/main/index.js), name and version
    args: [PROJECT_ROOT, '--no-sandbox', ...softwareGl(), ...(opts.args ?? [])],
    cwd: PROJECT_ROOT,
    env
  });

  const logs: string[] = [];
  const proc = electronApp.process();
  for (const stream of [proc.stdout, proc.stderr]) {
    stream?.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n')) if (line.trim()) logs.push(line);
    });
  }

  const launched: LaunchedApp = {
    electronApp,
    tmpDir,
    userDataDir,
    claudeConfigDir,
    logs,
    async mainWindow() {
      // the widget window can open first when it is enabled at startup: pick the main page by URL
      const isMain = (p: Page): boolean => !/widget\.html/.test(p.url());
      let page = electronApp.windows().find(isMain);
      while (!page) {
        const next = await electronApp.waitForEvent('window');
        await next.waitForLoadState('domcontentloaded').catch(() => {});
        page = electronApp.windows().find(isMain);
      }
      await page.waitForLoadState('domcontentloaded');
      return page;
    },
    async close() {
      try {
        // closed from afterEach after a failure: the main window's facts go to the log first
        let info: ReturnType<typeof test.info> | undefined;
        try {
          info = test.info();
        } catch {
          info = undefined;
        }
        if (info && info.status !== info.expectedStatus) {
          console.log(`[e2e] main window after "${info.title}" ${info.status}: ${JSON.stringify(await mainWindowFacts(launched))}`);
        }
        await electronApp.close();
      } finally {
        // Windows may hold files a moment longer; leftovers must not fail a passed test
        if (!opts.keepTmp) {
          try {
            rmSync(tmpDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
          } catch (err) {
            console.warn(`[e2e] could not remove ${tmpDir}: ${String(err)}`);
          }
        }
      }
    }
  };
  return launched;
}

/**
 * All main-process console lines since startup (E2E mode mirrors them into
 * `globalThis.__agentOfficeLogs`, see src/main/e2e.ts). Falls back to the captured
 * stdout/stderr lines when the app is no longer running.
 */
export async function mainLogs(app: LaunchedApp): Promise<string[]> {
  try {
    return await app.electronApp.evaluate(
      () => ((globalThis as unknown as Record<string, unknown>).__agentOfficeLogs as string[] | undefined) ?? []
    );
  } catch {
    return [...app.logs];
  }
}

/** Wait until a main-process log line matches. */
export async function waitForLog(app: LaunchedApp, pattern: RegExp, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lines: string[] = [];
  while (Date.now() < deadline) {
    lines = await mainLogs(app);
    const hit = lines.find((l) => pattern.test(l)) ?? app.logs.find((l) => pattern.test(l));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`log line ${pattern} not seen within ${timeoutMs}ms. Logs:\n${lines.join('\n')}`);
}

/* ----------------------------------- WP5 helpers ----------------------------------- */

/** Current agents as the main process reports them (getInitialState). */
export async function agentsOf(page: Page): Promise<AgentSnapshot[]> {
  return page.evaluate(async () => (await (globalThis as unknown as OfficeWindow).office.getInitialState()).agents.full ?? []);
}

/** Wait until the React UI is mounted and has its initial state. */
export async function waitForUi(page: Page): Promise<void> {
  await page.locator('[data-testid="app"][data-ready="true"]').waitFor({ timeout: 20_000 });
}

/**
 * The main window put away, as with its close button (the app goes on in the tray); its page still
 * answers. For what the picture has no part in: a machine without a graphics card paints the park
 * with its processor, and then even the timers and file calls of the main process come seconds late.
 */
export async function hideMainWindow(app: LaunchedApp, page: Page): Promise<void> {
  await app.electronApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'))
      ?.hide();
  });
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { document: { hidden: boolean } }).document.hidden)).toBe(true);
}

/** Renderer console errors + uncaught page errors from now on. */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

export interface AgentLogEntry {
  at: number;
  id: string;
  status: string;
  parentId?: string;
  kind: string;
  todos: number;
  turns: number;
  waitingCertain?: boolean;
  lastText?: string;
}

/**
 * Record every agent snapshot the renderer receives (initial state + `onAgents` pushes), so a
 * test can assert transitions that are over by the time it polls (e.g. working → done).
 */
export async function recordAgents(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const w = globalThis as unknown as OfficeWindow & { __agentLog?: AgentLogEntry[] };
    if (w.__agentLog) return;
    const log: AgentLogEntry[] = (w.__agentLog = []);
    const push = (list: AgentSnapshot[] | undefined): void => {
      for (const a of list ?? []) {
        log.push({
          at: Date.now(),
          id: a.id,
          status: a.status,
          kind: a.kind,
          todos: a.todos?.length ?? 0,
          turns: a.counters.turns,
          ...(a.parentId ? { parentId: a.parentId } : {}),
          ...(a.waiting ? { waitingCertain: !!a.waiting.certain } : {}),
          ...(a.lastText ? { lastText: a.lastText } : {})
        });
      }
    };
    w.office.onAgents((u) => {
      push(u.full);
      push(u.upserts);
    });
    push((await w.office.getInitialState()).agents.full);
  });
}

export async function agentLog(page: Page): Promise<AgentLogEntry[]> {
  return page.evaluate(() => (globalThis as unknown as { __agentLog?: AgentLogEntry[] }).__agentLog ?? []);
}

/** Distinct consecutive statuses an agent went through (from `recordAgents`). */
export function statusHistory(log: AgentLogEntry[], id: string): string[] {
  const out: string[] = [];
  for (const e of log) if (e.id === id && out[out.length - 1] !== e.status) out.push(e.status);
  return out;
}

/**
 * Replay a fixture transcript into the app's config dir with fresh timestamps
 * (scripts/replay.mjs). Resolves when the whole transcript has been written.
 */
export function replay(app: LaunchedApp, src: string, extraArgs: string[] = []): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [join(PROJECT_ROOT, 'scripts', 'replay.mjs'), '--src', src, '--config', app.claudeConfigDir, '--quiet', ...extraArgs],
      { cwd: PROJECT_ROOT, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    child.stderr?.on('data', (c: Buffer) => (stderr += c.toString()));
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolvePromise() : reject(new Error(`replay exited with ${code}: ${stderr}`))));
  });
}

/** POST a JSON body to the hook server (plain node:http: never goes through a proxy). */
export function postJson(url: string, body: unknown): Promise<{ status: number; text: string }> {
  const data = Buffer.from(JSON.stringify(body));
  return new Promise((resolvePromise, reject) => {
    const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length } }, (res) => {
      let text = '';
      res.on('data', (c: Buffer) => (text += c.toString()));
      res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

/** Screenshot into artifacts/screenshots/wp5/<name>. */
export async function shot(page: Page, name: string): Promise<string> {
  const dir = join(SCREENSHOT_DIR, 'wp5');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  await page.screenshot({ path });
  return path;
}

export interface WindowSize {
  width: number;
  height: number;
}

/**
 * Ask for a content size of the main window (BrowserWindow.setContentSize) and return the size
 * it actually got, once the page has followed. The window can get less than asked: macOS keeps
 * windows inside the screen (Electron's `enableLargerThanScreen` defaults to false), so on a
 * small display a large request is cut down. Tests assert against the returned size. When the
 * window does not settle, the error (and the log) carries the main window's facts.
 */
export async function setWindowSize(app: LaunchedApp, page: Page, width: number, height: number): Promise<WindowSize> {
  await app.electronApp.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
    win?.setContentSize(size.width, size.height);
  }, { width, height });
  const read = async (): Promise<{ content: number[]; inner: number[] }> => ({
    content: await app.electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
      return win?.getContentSize() ?? [];
    }),
    inner: await page.evaluate(() => {
      const w = globalThis as unknown as { innerWidth: number; innerHeight: number };
      return [w.innerWidth, w.innerHeight];
    })
  });
  // settled: the page has the window's content size, and that is the request or has not changed for 1 s
  const deadline = Date.now() + 15_000;
  let last = '';
  let since = Date.now();
  while (Date.now() < deadline) {
    const { content, inner } = await read();
    const key = JSON.stringify(content);
    if (key !== last) {
      last = key;
      since = Date.now();
    }
    const [w, h] = content;
    if (w !== undefined && h !== undefined && inner[0] === w && inner[1] === h) {
      if (w === width && h === height) return { width: w, height: h };
      if (Date.now() - since >= 1000) {
        console.log(`[e2e] asked for a ${width}x${height} main window, got ${w}x${h}: ${JSON.stringify(await mainWindowFacts(app))}`);
        return { width: w, height: h };
      }
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const facts = JSON.stringify(await mainWindowFacts(app));
  console.log(`[e2e] the main window did not settle after asking for ${width}x${height}: ${facts}`);
  throw new Error(`setWindowSize(${width}, ${height}): the main window did not settle. Main window: ${facts}`);
}

/**
 * The main window as the main process and its page see it (bounds, content size, the display
 * it is on, visibility / focus, the page's viewport and layout), for failure diagnostics:
 * CI logs are sometimes the only thing that comes back from a run.
 */
export async function mainWindowFacts(app: LaunchedApp): Promise<unknown> {
  const facts = app.electronApp.evaluate(async ({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
    if (!win) return { mainWindow: null };
    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const page: unknown = await win.webContents
      .executeJavaScript(
        `({ innerWidth, innerHeight, devicePixelRatio, visibilityState: document.visibilityState, hasFocus: document.hasFocus(), narrow: matchMedia('(max-width: 1099px)').matches, sidePanel: !!document.querySelector('[data-testid="side-panel"]') })`
      )
      .catch((err: unknown) => String(err));
    return {
      bounds,
      contentSize: win.getContentSize(),
      minimumSize: win.getMinimumSize(),
      visible: win.isVisible(),
      focused: win.isFocused(),
      minimized: win.isMinimized(),
      maximized: win.isMaximized(),
      display: { id: display.id, bounds: display.bounds, workArea: display.workArea, scaleFactor: display.scaleFactor },
      page
    };
  });
  const timeout = new Promise<string>((r) => setTimeout(() => r('(no answer from the main process within 5 s)'), 5_000));
  return Promise.race([facts, timeout]).catch((err: unknown) => `(unavailable: ${String(err)})`);
}

/**
 * The roster (agent list) as a person reaches it at the window's current size: below 1100px
 * wide (e.g. on a small display) the side panel is an overlay drawer, closed until the top bar's
 * side-panel toggle opens it; on wider windows the panel is shown unless it was collapsed.
 */
export async function showRoster(page: Page): Promise<Locator> {
  const list = page.getByTestId('agent-list');
  if (!(await list.isVisible())) {
    const toggle = page.getByTestId('toggle-panel');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
  }
  await expect(list).toBeVisible();
  return list;
}

/**
 * On a small display (the macOS CI runner's 1024×768) the side panel is a drawer, closed until
 * asked for; open it so what lives in the panel (the roster, 【今天】) can be looked at. No-op when
 * the panel is already showing.
 */
export async function openPanelIfDrawer(page: Page): Promise<void> {
  if ((await page.locator('.ao-panel').count()) > 0) return;
  await page.getByTestId('toggle-panel').click();
  await expect(page.locator('.ao-panel')).toHaveCount(1);
}

/** Close the narrow layout's roster drawer (it and its scrim cover the park); no-op otherwise. */
export async function closeRosterDrawer(page: Page): Promise<void> {
  const drawer = page.locator('.ao-panel.is-drawer');
  if ((await drawer.count()) === 0) return;
  await page.getByTestId('toggle-panel').click();
  await expect(drawer).toHaveCount(0);
}

/* ----------------------------------- the painted scene ----------------------------------- */

export type SceneWindow = 'main' | 'widget' | 'board';

/** one person of the scene, as the engine places them */
export interface ScenePerson {
  id: string;
  kind: 'agent' | 'resident' | 'me';
  /** what the figure says (shared/attention.ts) */
  level: string;
  /** the place they are at; null while they walk */
  spot: string | null;
  /** the seat that is theirs; null: none */
  home: string | null;
  walking: boolean;
  /** on the way out through the gate */
  leaving: boolean;
}

export interface SceneState {
  people: ScenePerson[];
  selected: string | null;
  hovered: string | null;
  followId: string | null;
  zoom: number;
  /** the whole park is fitted to the window */
  auto: boolean;
  paused: boolean;
  reducedMotion: boolean;
  /** pictures painted since this was first asked for */
  paints: number;
  /** a picture has been painted at all */
  painted: boolean;
}

/**
 * What the scene of a window shows, read off the engine object that the page exposes in E2E runs
 * (`?e2e=1`, src/renderer/src/ui/lib/e2e.ts). Null: no engine yet.
 */
export function sceneState(page: Page, which: SceneWindow = 'main'): Promise<SceneState | null> {
  return page.evaluate((w) => {
    interface Actor {
      id: string;
      kind: 'agent' | 'resident' | 'me';
      level: string;
      spot: { id: string } | null;
      home: { id: string } | null;
      way: unknown[];
      leaving: boolean;
    }
    interface Engine {
      sim: { actors: Map<string, Actor> };
      selected: string | null;
      hovered: string | null;
      followId: string | null;
      scaleOpt: number | 'auto';
      paused: boolean;
      reduced: boolean;
      paintedAt: number;
      getScale(): number;
      paint(): void;
      __paints?: number;
    }
    const g = globalThis as unknown as Record<string, Engine | undefined>;
    const e = g[w === 'main' ? '__aoEngine' : w === 'widget' ? '__aoWidgetEngine' : '__aoBoardEngine'];
    if (!e?.sim?.actors) return null;
    if (e.__paints === undefined) {
      const paint = e.paint;
      e.__paints = 0;
      e.paint = function (this: Engine): void {
        this.__paints!++;
        paint.call(this);
      };
    }
    return {
      people: [...e.sim.actors.values()].map((a) => ({
        id: a.id,
        kind: a.kind,
        level: a.level,
        spot: a.spot?.id ?? null,
        home: a.home?.id ?? null,
        walking: a.way.length > 0,
        leaving: a.leaving
      })),
      selected: e.selected,
      hovered: e.hovered,
      followId: e.followId,
      zoom: e.getScale(),
      auto: e.scaleOpt === 'auto',
      paused: e.paused,
      reducedMotion: e.reduced,
      paints: e.__paints,
      painted: e.paintedAt > 0
    };
  }, which);
}

export async function personOf(page: Page, id: string, which: SceneWindow = 'main'): Promise<ScenePerson | null> {
  return (await sceneState(page, which))?.people.find((p) => p.id === id) ?? null;
}

/**
 * A point of the page where a click meets this person (not a speech bubble or somebody in
 * front). Null: not on the picture, or covered.
 */
export function personPoint(page: Page, id: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((who) => {
    interface Hit {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      bubble: boolean;
      depth: number;
    }
    const g = globalThis as unknown as {
      devicePixelRatio: number;
      __aoEngine?: { hits: Hit[] };
      document: { querySelector(s: string): { getBoundingClientRect(): { x: number; y: number } } | null };
    };
    const hits = g.__aoEngine?.hits ?? [];
    const canvas = g.document.querySelector('[data-testid="office-canvas"]');
    const own = hits.find((h) => h.id === who && !h.bubble);
    if (!own || !canvas) return null;
    const at = canvas.getBoundingClientRect();
    const d = Math.max(1, g.devicePixelRatio);
    for (const [fx, fy] of [[0.5, 0.6], [0.5, 0.4], [0.5, 0.8], [0.3, 0.6], [0.7, 0.6], [0.3, 0.3], [0.7, 0.3], [0.5, 0.15]] as const) {
      const x = own.x + own.w * fx;
      const y = own.y + own.h * fy;
      let top: Hit | null = null;
      for (const h of hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h && (!top || h.depth >= top.depth)) top = h;
      if (top === own) return { x: at.x + x / d, y: at.y + y / d };
    }
    return null;
  }, id);
}

/** It is 11 in the morning for this page: people without a session are in the park by day only. */
export function atDaytime(page: Page): Promise<void> {
  return page.evaluate(() => {
    Date.prototype.getHours = () => 11;
  });
}
