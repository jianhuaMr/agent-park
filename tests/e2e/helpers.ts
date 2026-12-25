/**
 * Launch the BUILT app (out/) with Playwright's Electron driver in a sandbox of its own:
 *
 *   const app = await launchApp();
 *   const page = await app.mainWindow();
 *   ...
 *   await app.close();
 *
 * The rule of all window tests (scripts/lib/app-sandbox.mjs, proved by tests/unit/scripts/appSandbox.test.ts
 * and e2eHelpers.test.ts): an app installed on the same computer is never touched. `launchApp` is the only way
 * a spec starts the app: it refuses a build in out/ that does not keep to the rule, and gives every start
 * its own temp folder, home folder and free port. `test` comes from here too: after each test, passed or
 * failed, it closes whatever that test started.
 */
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test as base, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import {
  checkSettings,
  endProcess,
  inTemp,
  isRunId,
  killTree,
  makeRoot,
  needBuild,
  newRunId,
  openSandbox,
  removeRoot,
  RUN_SWITCH
} from '../../scripts/lib/app-sandbox.mjs';
import type { OfficeAPI } from '../../src/shared/ipc';
import { DEFAULT_HOOK_PORT } from '../../src/shared/settings';
import type { AgentSnapshot, Settings } from '../../src/shared/types';

export { expect };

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

export interface LaunchedApp {
  electronApp: ElectronApplication;
  /** temp root containing `userData/` and `claude/` */
  tmpDir: string;
  userDataDir: string;
  /** CLAUDE_CONFIG_DIR given to the app (create `projects/...` jsonl files here) */
  claudeConfigDir: string;
  /** HOME, USERPROFILE … of the app: a folder of this start, never the user's */
  homeDir: string;
  /** the port that takes the place of the default one */
  hookPort: number;
  /** main-process stdout+stderr lines captured after launch (early lines may be missing: use `mainLogs`) */
  logs: string[];
  mainWindow(): Promise<Page>;
  /** ends the app; an error when it does not end by itself (it is ended all the same) */
  close(): Promise<void>;
}

export interface LaunchOptions {
  /** only what scripts/lib/app-sandbox.mjs allows; folders have to be temp folders */
  env?: Record<string, string>;
  /** keep the temp dir after close (debugging, or to relaunch with `tmpDir`) */
  keepTmp?: boolean;
  /** reuse the temp root of an earlier launch (same userData + config dir) or a `tempRoot`; nothing is seeded */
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

/**
 * What the person running the tests asks for, for all of them:
 *   AGENT_PARK_E2E_SCALE=1.25        draw as on a display with this scale factor
 *   AGENT_PARK_E2E_NO_OCCLUSION=1    see scripts/lib/no-occlusion.cjs (verdict SWITCH of scripts/lock-probe.mjs)
 */
export function requestedArgs(env: NodeJS.ProcessEnv = process.env): { before: string[]; after: string[] } {
  const scale = Number(env.AGENT_PARK_E2E_SCALE || NaN);
  if (env.AGENT_PARK_E2E_SCALE && !(scale >= 1 && scale <= 3)) throw new Error('AGENT_PARK_E2E_SCALE is a scale factor from 1 to 3');
  return {
    before: env.AGENT_PARK_E2E_NO_OCCLUSION === '1' ? ['-r', join(PROJECT_ROOT, 'scripts', 'lib', 'no-occlusion.cjs')] : [],
    after: Number.isFinite(scale) ? [`--force-device-scale-factor=${scale}`] : []
  };
}

/** Access `window.office` inside `page.evaluate` callbacks (node-side typing). */
export type OfficeWindow = { office: OfficeAPI };

/* ---------------------------------- what a test has started ---------------------------------- */

/** the mark of this run on every app it starts: scripts/run-e2e.mjs ends what is left with it */
const RUN = isRunId(process.env.AGENT_PARK_E2E_RUN) ? process.env.AGENT_PARK_E2E_RUN : newRunId();
const apps = new Set<LaunchedApp>();
const programs = new Set<ChildProcess>();
/** temp folders made here, also those a test wanted to keep for its next start */
const roots = new Set<string>();

/** A temp folder for a test: to fill before the first start (`tmpDir`), or for other tools' data. Goes with the test. */
export function tempRoot(name = 'e2e'): string {
  const root = makeRoot(name);
  roots.add(root);
  return root;
}

/** Start a program for a test; it is ended with the test when it is still running then. */
export function startProgram(command: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  const child = spawn(command, args, { windowsHide: true, ...options });
  programs.add(child);
  child.once('exit', () => programs.delete(child));
  child.once('error', () => programs.delete(child));
  return child;
}

async function closeEverything(): Promise<void> {
  const problems: string[] = [];
  for (const app of [...apps]) await app.close().catch((err: unknown) => problems.push(err instanceof Error ? err.message : String(err)));
  for (const child of [...programs]) killTree(child);
  programs.clear();
  for (const root of [...roots]) {
    if (!removeRoot(root)) console.warn(`[e2e] could not remove ${root}`);
    roots.delete(root);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

/**
 * Playwright's `test`, with one thing added that no spec can leave out: when a test is over, however it
 * ended, the apps and programs it started are closed (after its own `afterEach`).
 */
export const test = base.extend<{ closesWhatItStarted: void }>({
  closesWhatItStarted: [
    async ({}, use) => {
      try {
        await use();
      } finally {
        await closeEverything();
      }
    },
    // time of its own: a test that ran out of time still gets its windows closed
    { auto: true, timeout: 90_000 }
  ]
});

export async function launchApp(opts: LaunchOptions = {}): Promise<LaunchedApp> {
  needBuild(PROJECT_ROOT);
  checkSettings(opts.settings);
  const tmpDir = opts.tmpDir ?? tempRoot();
  const { userData, claude, home, port, env } = await openSandbox(tmpDir, opts.env);
  if (!opts.tmpDir && opts.settings !== null) {
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ ...BASE_SETTINGS, ...opts.settings }, null, 2));
  }

  const asked = requestedArgs();
  const electronApp = await electron.launch({
    // the project root: Electron reads package.json "main" (out/main/index.js), name and version
    args: [...asked.before, PROJECT_ROOT, '--no-sandbox', `${RUN_SWITCH}${RUN}`, ...softwareGl(), ...asked.after, ...(opts.args ?? [])],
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

  let closing: Promise<void> | undefined;
  const close = async (): Promise<void> => {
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
    const answered = electronApp.close().catch(() => undefined);
    const how = await endProcess(proc, () => answered);
    await Promise.race([answered, new Promise((r) => setTimeout(r, 3_000).unref())]);
    apps.delete(launched);
    // Windows may hold files a moment longer; leftovers must not fail a passed test
    if (!opts.keepTmp) {
      if (!removeRoot(tmpDir)) console.warn(`[e2e] could not remove ${tmpDir}`);
      roots.delete(tmpDir);
    }
    if (how === 'killed' || how === 'stuck') throw new Error(`the app did not quit by itself (${how})`);
  };
  const launched: LaunchedApp = {
    electronApp,
    tmpDir,
    userDataDir: userData,
    claudeConfigDir: claude,
    homeDir: home,
    hookPort: port,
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
    close: () => (closing ??= close())
  };
  apps.add(launched);

  try {
    await checkSandbox(launched);
    await keepClipboard(launched);
  } catch (err) {
    await launched.close().catch(() => undefined);
    throw err;
  }
  return launched;
}

/** the app really works in the folders it was given: anything else ends it at once */
async function checkSandbox(app: LaunchedApp): Promise<void> {
  let at = '';
  // the app's own code may still be loading when Playwright has its first answer
  for (let i = 0; i < 100; i++) {
    at = await app.electronApp.evaluate(({ app: a }) => a.getPath('userData'));
    if (inTemp(at) && resolve(at).toLowerCase() === resolve(app.userDataDir).toLowerCase()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the app does not use the data folder of the test: it was closed');
}

/* --------------------------------------- the clipboard --------------------------------------- */

/**
 * There is one clipboard for the whole computer. On a CI machine the app copies to it as it does for
 * people; on a computer somebody works on, what it copies is kept in the app instead.
 */
async function keepClipboard(app: LaunchedApp): Promise<void> {
  if (process.env.CI) return;
  const kept = await app.electronApp.evaluate(({ clipboard }) => {
    const g = globalThis as unknown as { __copied?: string[] };
    const copied = (g.__copied = [] as string[]);
    const keep = (text: string): Promise<void> => {
      copied.push(String(text));
      return Promise.resolve();
    };
    try {
      clipboard.writeText = keep;
    } catch {
      /* read-only: said below */
    }
    if (clipboard.writeText === keep) return true;
    delete g.__copied;
    return false;
  });
  if (!kept) console.warn('[e2e] what the app copies goes to the real clipboard of this computer');
}

/** The text the app copied last ('' when none). */
export function copiedText(app: LaunchedApp): Promise<string> {
  return app.electronApp.evaluate(({ clipboard }) => {
    const { __copied } = globalThis as unknown as { __copied?: string[] };
    return __copied ? (__copied.at(-1) ?? '') : clipboard.readText();
  });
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
 * The page is told what it hears when its window is hidden or shown. The window alone does not tell it:
 * Playwright keeps every page it is attached to focused (`Emulation.setFocusEmulationEnabled`), and for
 * Chromium such a page is on view, whatever its window does. Without Playwright the page hears it from
 * the window.
 */
export function setPageHidden(page: Page, hidden: boolean): Promise<void> {
  return page.evaluate((h) => {
    const doc = (globalThis as unknown as { document: { dispatchEvent(e: unknown): boolean } }).document;
    Object.defineProperty(doc, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    doc.dispatchEvent(new (globalThis as unknown as { Event: new (t: string) => unknown }).Event('visibilitychange'));
  }, hidden);
}

/**
 * Playwright tells Chromium that every page it is attached to has the focus, and such a page is on view
 * whatever its window does. Only the session that said so can take it back, and that one is Playwright's own:
 * there is no public way to it. Should it move in another version, the tests that ask for it say so.
 */
export async function hearsItsWindow(page: Page): Promise<void> {
  interface Impl {
    delegate: { _mainFrameSession: { _client: { send(method: string, params: object): Promise<unknown> } } };
  }
  const { _connection } = page as unknown as { _connection: { toImpl(o: unknown): Impl } };
  await _connection.toImpl(page).delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled', { enabled: false });
}

/** hides or shows the main window without giving it the keyboard; whether it is on the screen then */
function putMainWindow(app: LaunchedApp, shown: boolean): Promise<boolean | undefined> {
  return app.electronApp.evaluate(({ BrowserWindow }, show) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
    if (show) win?.showInactive();
    else win?.hide();
    return win?.isVisible();
  }, shown);
}

/**
 * The main window put away, as with its close button (the app goes on in the tray); its page still
 * answers, and its park paints no more. For what the picture has no part in: a machine without a graphics
 * card paints the park with its processor, and then even the timers and file calls of the main process
 * come seconds late.
 */
export async function hideMainWindow(app: LaunchedApp, page: Page): Promise<void> {
  expect(await putMainWindow(app, false)).toBe(false);
  await setPageHidden(page, true);
  await expect.poll(async () => (await sceneState(page))?.paused, { message: 'the park of a hidden window stops' }).toBe(true);
}

/** The main window back after `hideMainWindow`; it does not take the keyboard away from anybody. */
export async function showMainWindow(app: LaunchedApp, page: Page): Promise<void> {
  expect(await putMainWindow(app, true)).toBe(true);
  await setPageHidden(page, false);
  await expect.poll(async () => (await sceneState(page))?.paused, { message: 'the park goes on' }).toBe(false);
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
    const child = startProgram(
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
        `({ innerWidth, innerHeight, devicePixelRatio, visibilityState: document.visibilityState, hasFocus: document.hasFocus(), narrow: matchMedia('(max-width: 899px)').matches, sidePanel: !!document.querySelector('[data-testid="side-panel"]') })`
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
 * The panel is closed until it is asked for (docs/tasks/V012.md C3): the 同事 page, with everybody in
 * it, is behind the button at the top right.
 */
export async function showRoster(page: Page): Promise<Locator> {
  const list = page.getByTestId('agent-list');
  if (!(await list.isVisible())) await page.getByTestId('open-people').click();
  await expect(list).toBeVisible();
  return list;
}

/** The 动态 page of the panel, behind the button at the bottom left. */
export async function showFeed(page: Page): Promise<Locator> {
  const feed = page.getByTestId('today');
  if (!(await feed.isVisible())) await page.getByTestId('open-feed').click();
  await expect(feed).toBeVisible();
  return feed;
}

/** The panel put away with its own button; nothing to do when it is closed. */
export async function closePanel(page: Page): Promise<void> {
  const panel = page.getByTestId('side-panel');
  if ((await panel.count()) === 0) return;
  await panel.getByTestId('side-close').click();
  await expect(panel).toHaveCount(0);
}

/** Somebody's details as a person reaches them: their line of the 同事 page, their card in the park, 详情. */
export async function showDetail(page: Page, id: string): Promise<Locator> {
  await (await showRoster(page)).locator(`[data-agent-id="${id}"]`).click();
  await expect(page.getByTestId('name-card')).toHaveAttribute('data-agent-id', id);
  // it cannot take the keyboard before it has its place beside them, and then it goes where they walk
  await expect(page.getByTestId('name-card')).toHaveClass(/is-placed/, { timeout: 20_000 });
  // while they come in it can be without a place for a moment, and hidden it loses the keyboard: a key would go to the page
  await expect(async () => {
    await page.getByTestId('card-detail').focus();
    await expect(page.getByTestId('card-detail')).toBeFocused({ timeout: 250 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Enter');
  const detail = page.getByTestId('agent-detail');
  await expect(detail).toBeVisible();
  return detail;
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
      /** the park's engine; the people of the queue have no camera */
      getPose?(): { scale: number | 'auto' };
      paused: boolean;
      reduced: boolean;
      paintedAt: number;
      getScale(): number;
      paint(...args: unknown[]): void;
      __paints?: number;
    }
    const g = globalThis as unknown as Record<string, Engine | undefined>;
    const e = g[w === 'main' ? '__aoEngine' : w === 'widget' ? '__aoWidgetEngine' : '__aoBoardEngine'];
    if (!e?.sim?.actors) return null;
    if (e.__paints === undefined) {
      const paint = e.paint;
      e.__paints = 0;
      e.paint = function (this: Engine, ...args: unknown[]): void {
        this.__paints!++;
        paint.apply(this, args);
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
      auto: (e.getPose ? e.getPose().scale : e.scaleOpt) === 'auto',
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
 * A point of the page where a click meets this person (not their words, nor somebody or something in
 * front, nor a button over the canvas). Null: not on the picture, or covered.
 */
export function personPoint(page: Page, id: string, which: 'main' | 'board' = 'main'): Promise<{ x: number; y: number } | null> {
  return page.evaluate(([who, w]) => {
    interface Box {
      x: number;
      y: number;
      width: number;
      height: number;
    }
    interface El {
      getBoundingClientRect(): Box;
    }
    interface Engine {
      agentScreenRect(id: string): Box | null;
      pick(x: number, y: number): { kind: string; id?: string; bubble?: boolean } | null;
    }
    const g = globalThis as unknown as {
      __aoEngine?: Engine;
      __aoBoardEngine?: Engine;
      document: { querySelector(s: string): El | null; elementFromPoint(x: number, y: number): El | null };
    };
    const canvas = g.document.querySelector(w === 'board' ? '[data-testid="board"] > canvas' : '[data-testid="office-canvas"]');
    const engine = w === 'board' ? g.__aoBoardEngine : g.__aoEngine;
    const box = engine?.agentScreenRect(who);
    if (!engine || !box || !canvas) return null;
    const at = canvas.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.6], [0.5, 0.4], [0.5, 0.8], [0.3, 0.6], [0.7, 0.6], [0.3, 0.3], [0.7, 0.3], [0.5, 0.15]] as const) {
      const x = at.x + box.x + box.width * fx;
      const y = at.y + box.y + box.height * fy;
      if (g.document.elementFromPoint(x, y) !== canvas) continue;
      const hit = engine.pick(x, y);
      if (hit?.kind === 'person' && hit.id === who && !hit.bubble) return { x, y };
    }
    return null;
  }, [id, which] as const);
}

/** It is 11 in the morning for this page: people without a session are in the park by day only. */
export function atDaytime(page: Page): Promise<void> {
  return page.evaluate(() => {
    Date.prototype.getHours = () => 11;
  });
}
