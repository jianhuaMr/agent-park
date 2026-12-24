#!/usr/bin/env node
/**
 * Packaged-app smoke test: start a PACKAGED build (or any Electron executable), check that the
 * main window really comes up, keep it running for a while, then stop it.
 *
 *   node scripts/smoke-packaged.mjs <app> [--seconds <n>] [--demo] [--park]
 *        [--shot <page.png>] [--desktop-shot <screen.png>] [--user-data <dir>]
 *        [-- <extra args for the app>]
 *
 *   <app>  the executable, or a macOS `.app` bundle (its Contents/MacOS/<CFBundleExecutable>
 *          is started), e.g.
 *            release/mac-arm64/Agent Park.app
 *            release/linux-unpacked/agent-park
 *            release/win-unpacked/Agent Park.exe
 *          To try the script without packaging: `node_modules/.bin/electron -- .` after a build.
 *
 *   --demo          starts past the welcome page, in Chinese, with the demo people
 *   --park          the main window must really draw the park (exit code 3 when it does not)
 *   --shot          a picture of the main window's page
 *   --desktop-shot  a picture of the whole screen, window frame and all (Windows and macOS)
 *
 *   --user-data     use this data folder, as it is, and leave it there (the upgrade check: the
 *                   files one version wrote, opened by the next); not together with --demo
 *
 * Isolation (lib/app-sandbox.mjs, the same rule as for tests/e2e): the app runs in E2E mode
 * (AGENT_OFFICE_E2E=1) with a data folder, a CLAUDE_CONFIG_DIR and a home folder of its own and a
 * free port, so it reads and writes nothing outside one temp directory, watches no real ~/.claude
 * and starts no external program. The temp directory is removed at the end. Outside CI, on a computer
 * somebody uses, it refuses before anything starts:
 *   - an installed app, and a build from before the rule or a part of it (it would not keep to it);
 *   - with `--user-data`, a folder outside the temp folder, or settings with a port next to the one an
 *     installed app uses.
 *
 * Assertions, in order (the first failure ends the run with exit code 1):
 *  1. the main process logs its boot line (`[agent-park] booted`, printed in E2E mode);
 *  2. the main window exists and its React UI is mounted: the app is started with
 *     `--remote-debugging-port=0`, the script finds the DevTools port (stderr line or the
 *     DevToolsActivePort file in userData), looks for a page target whose URL is index.html,
 *     and evaluates `[data-testid="app"][data-ready="true"]` in it over the DevTools protocol
 *     (needs the global WebSocket of Node >= 22; without it only the target is checked);
 *  3. with `--park`: the scene is the park, not its stand-in without WebGL 2, I am in it, and its
 *     picture is not one flat colour;
 *  4. the process is still running after `--seconds` (default 15) since launch.
 * Then the app is stopped (SIGTERM, SIGKILL after 10 s if it does not exit).
 *
 * `--no-sandbox` is passed on Linux only (CI containers may run as root); on macOS and Windows
 * the packaged app runs with the Chromium sandbox as users get it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkSeeded, endProcess, makeRoot, needTemp, needTestable, openSandbox, removeRoot } from './lib/app-sandbox.mjs';

const BOOT_LINE = /\[agent-park\] booted/;
const DEVTOOLS_LINE = /DevTools listening on ws:\/\/[^:]+:(\d+)\//;

/** exit code: the app runs, but its main window does not draw the park */
export const NO_PARK = 3;

/**
 * Is the park painted? `colours`: how many different colours a coarse grid of the picture has (a
 * blank or half-made picture has a handful, the park hundreds).
 */
const PARK_PROBE = `(() => {
  const place = document.querySelector('[data-testid="office"]')?.getAttribute('data-place') ?? null;
  const canvas = document.querySelector('[data-testid="office-canvas"]');
  const me = !!window.__aoEngine?.agentScreenRect?.('@me');
  if (!canvas || !canvas.width || !canvas.height) return { place, me, colours: 0 };
  const small = document.createElement('canvas');
  small.width = 160;
  small.height = 100;
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const d = ctx.getImageData(0, 0, small.width, small.height).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3));
  return { place, me, colours: seen.size };
})()`;

/* ----------------------------------- arguments ----------------------------------- */

/**
 * @typedef {{ app: string, seconds: number, demo: boolean, park: boolean, shot?: string, desktopShot?: string, userData?: string, extra: string[] }} SmokeOptions
 */

/**
 * @param {string[]} argv
 * @returns {SmokeOptions}
 */
export function parseArgs(argv) {
  const dash = argv.indexOf('--');
  const own = dash === -1 ? argv : argv.slice(0, dash);
  const extra = dash === -1 ? [] : argv.slice(dash + 1);
  let seconds = 15;
  let demo = false;
  let park = false;
  /** @type {string | undefined} */
  let shot;
  /** @type {string | undefined} */
  let desktopShot;
  /** @type {string | undefined} */
  let userData;
  /** @type {string | undefined} */
  let app;
  for (let i = 0; i < own.length; i++) {
    const a = /** @type {string} */ (own[i]);
    if (a === '--seconds') {
      seconds = Number(own[++i]);
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`--seconds needs a positive number`);
    } else if (a === '--demo') {
      demo = true;
    } else if (a === '--park') {
      park = true;
    } else if (a === '--shot' || a === '--desktop-shot') {
      const file = own[++i];
      if (!file || file.startsWith('--')) throw new Error(`${a} needs a file name`);
      if (a === '--shot') shot = file;
      else desktopShot = file;
    } else if (a === '--user-data') {
      userData = own[++i];
      if (!userData || userData.startsWith('--')) throw new Error(`${a} needs a folder`);
    } else if (a.startsWith('--')) {
      throw new Error(`unknown option ${a}`);
    } else if (app === undefined) {
      app = a;
    } else {
      throw new Error(`unexpected argument ${a}`);
    }
  }
  if (!app) throw new Error('usage: node scripts/smoke-packaged.mjs <app> [--seconds <n>] [--demo] [--park] [--shot <png>] [--desktop-shot <png>] [--user-data <dir>] [-- <extra args>]');
  // --demo writes its own settings: never into a folder that somebody else filled
  if (demo && userData) throw new Error('--demo and --user-data do not go together');
  return { app, seconds, demo, park, ...(shot ? { shot } : {}), ...(desktopShot ? { desktopShot } : {}), ...(userData ? { userData } : {}), extra };
}

/**
 * The executable to start: a `.app` bundle resolves to Contents/MacOS/<CFBundleExecutable>
 * (Info.plist), else to the only file in Contents/MacOS; anything else is used as given.
 * @param {string} app
 * @returns {string}
 */
export function resolveExecutable(app) {
  const p = resolve(app);
  if (!existsSync(p)) throw new Error(`not found: ${p}`);
  if (!(p.endsWith('.app') && statSync(p).isDirectory())) return p;
  const macos = join(p, 'Contents', 'MacOS');
  const plist = join(p, 'Contents', 'Info.plist');
  if (existsSync(plist)) {
    const m = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(plist, 'utf8'));
    if (m?.[1] && existsSync(join(macos, m[1]))) return join(macos, m[1]);
  }
  const files = existsSync(macos) ? readdirSync(macos) : [];
  if (files.length === 1) return join(macos, /** @type {string} */ (files[0]));
  throw new Error(`cannot find the executable of ${p} (Contents/MacOS: ${files.join(', ') || 'missing'})`);
}

/* ------------------------------------- helpers ------------------------------------- */

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GET http://127.0.0.1:<port><path> as JSON (plain node:http: never goes through a proxy).
 * @param {number} port
 * @param {string} path
 * @returns {Promise<unknown>}
 */
function getJson(port, path) {
  return new Promise((resolvePromise, reject) => {
    const req = get({ host: '127.0.0.1', port, path, timeout: 3000 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolvePromise(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/**
 * One DevTools protocol command to a page.
 * @param {string} wsUrl
 * @param {string} method
 * @param {Record<string, unknown>} params
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
function cdp(wsUrl, method, params, timeoutMs = 10_000) {
  return new Promise((resolvePromise, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`DevTools ${method} timed out`));
    }, timeoutMs);
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 1, method, params }));
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (msg.error) reject(new Error(msg.error.message));
      else resolvePromise(msg.result);
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('DevTools WebSocket error'));
    });
  });
}

/**
 * Evaluate an expression in a page.
 * @param {string} wsUrl
 * @param {string} expression
 * @returns {Promise<any>}
 */
async function cdpEvaluate(wsUrl, expression) {
  return (await cdp(wsUrl, 'Runtime.evaluate', { expression, returnByValue: true }))?.result?.value;
}

/**
 * The whole screen as a PNG, through the .NET that every Windows has, or macOS's own tool (without the
 * right to record the screen that one shows only the desktop and the menu bar).
 * @param {string} file
 */
function captureScreen(file) {
  if (process.platform === 'darwin') {
    const res = spawnSync('screencapture', ['-x', resolve(file)], { encoding: 'utf8', timeout: 60_000 });
    if (res.status !== 0) throw new Error(res.stderr || res.error?.message || `code ${res.status}`);
    return;
  }
  const out = resolve(file).replace(/'/g, "''");
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '$g = [System.Drawing.Graphics]::FromImage($i)',
    '$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $i.Size)',
    `$i.Save('${out}', [System.Drawing.Imaging.ImageFormat]::Png)`
  ].join('; ');
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000 });
  if (res.status !== 0) throw new Error(`the screen could not be captured: ${res.stderr || res.error?.message || `code ${res.status}`}`);
}

/* --------------------------------------- run --------------------------------------- */

/**
 * @param {SmokeOptions} opts
 * @returns {Promise<number>} exit code
 */
export async function smoke({ app, seconds, demo, park, shot, desktopShot, userData: givenData, extra }) {
  const exe = resolveExecutable(app);
  // CI is a throw-away machine: there the app is installed, an older one as well, and its real data folder used
  if (!process.env.CI) {
    needTestable(exe, extra);
    if (givenData) {
      needTemp(resolve(givenData), '--user-data');
      checkSeeded(resolve(givenData));
    }
  }
  const root = makeRoot('smoke');
  const own = await openSandbox(root);
  const userData = givenData ? resolve(givenData) : own.userData;
  const env = { ...own.env, AGENT_OFFICE_USER_DATA: userData };
  mkdirSync(userData, { recursive: true });
  // left by an earlier run on the same folder: it names a port that is gone
  rmSync(join(userData, 'DevToolsActivePort'), { force: true });

  if (demo) writeFileSync(join(userData, 'settings.json'), JSON.stringify({ onboardingDone: true, demoMode: 'on', locale: 'zh-CN' }));

  const args = [...extra, '--remote-debugging-port=0', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  const log = (/** @type {string} */ m) => console.log(`[smoke] ${m}`);
  log(`starting ${exe} ${args.join(' ')}`);
  log(`temp dir ${root}`);

  const started = Date.now();
  const child = spawn(exe, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  /** @type {string[]} */
  const output = [];
  /** @type {number | null | undefined} */
  let exitCode;
  /** @type {string | null} */
  let exitSignal = null;
  /** @type {Error | undefined} */
  let spawnError;
  child.on('error', (err) => (spawnError = err));
  child.on('exit', (code, signal) => {
    exitCode = code;
    exitSignal = signal;
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (/** @type {string} */ chunk) => {
      for (const line of chunk.split('\n')) if (line.trim()) output.push(line);
    });
  }
  const running = () => exitCode === undefined && !spawnError;
  const exited = () => (spawnError ? `failed to start: ${spawnError.message}` : `exited (code ${exitCode}, signal ${exitSignal})`);

  /** @param {string} what @param {() => Promise<unknown>} probe @param {number} timeoutMs */
  async function waitFor(what, probe, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!running()) throw new Error(`the app ${exited()} while waiting for ${what}`);
      const v = await probe().catch(() => undefined);
      if (v) return v;
      await sleep(250);
    }
    throw new Error(`${what}: not seen within ${timeoutMs / 1000} s`);
  }

  let failure = '';
  let code = 1;
  try {
    await waitFor('the boot line', async () => output.some((l) => BOOT_LINE.test(l)), 30_000);
    log('boot line seen');

    const port = /** @type {number} */ (
      await waitFor(
        'the DevTools port',
        async () => {
          for (const l of output) {
            const m = DEVTOOLS_LINE.exec(l);
            if (m) return Number(m[1]);
          }
          const f = join(userData, 'DevToolsActivePort');
          return existsSync(f) ? Number(readFileSync(f, 'utf8').split('\n')[0]) || undefined : undefined;
        },
        15_000
      )
    );
    const target = /** @type {{ url: string, webSocketDebuggerUrl?: string }} */ (
      await waitFor(
        'the main window (a page target at index.html)',
        async () => {
          const list = /** @type {{ type: string, url: string }[]} */ (await getJson(port, '/json/list'));
          return list.find((t) => t.type === 'page' && /\/index\.html(\?|#|$)/.test(t.url));
        },
        15_000
      )
    );
    log(`main window: ${target.url}`);

    if (typeof WebSocket === 'function' && target.webSocketDebuggerUrl) {
      const wsUrl = target.webSocketDebuggerUrl;
      await waitFor(
        'the UI to be mounted ([data-testid="app"][data-ready="true"])',
        async () => (await cdpEvaluate(wsUrl, `!!document.querySelector('[data-testid="app"][data-ready="true"]')`)) === true,
        20_000
      );
      log('UI mounted');
      if (park) {
        /** @type {{ place: string | null, me: boolean, colours: number } | undefined} */
        let seen;
        const drawn = await waitFor(
          'the park',
          async () => {
            seen = await cdpEvaluate(wsUrl, PARK_PROBE);
            return seen?.place === 'park' && seen.me && seen.colours > 60;
          },
          30_000
        ).catch((err) => {
          if (!running()) throw err;
          return false;
        });
        if (!drawn) {
          code = NO_PARK;
          throw new Error(`the main window does not draw the park: ${JSON.stringify(seen)}`);
        }
        log(`the park is drawn: ${JSON.stringify(seen)}`);
      }
    } else if (park || shot) {
      throw new Error('no global WebSocket (Node >= 22) or no debugger URL: the park cannot be checked');
    } else {
      log('no global WebSocket (or no debugger URL): the UI mount check is skipped, the window target is the assertion');
    }

    const left = started + seconds * 1000 - Date.now();
    if (left > 0) {
      log(`keeping it running for ${Math.ceil(left / 1000)} more s`);
      const until = Date.now() + left;
      while (Date.now() < until && running()) await sleep(250);
    }
    // at the end: everybody has arrived where they belong
    if (shot && target.webSocketDebuggerUrl && running()) {
      const png = await cdp(target.webSocketDebuggerUrl, 'Page.captureScreenshot', { format: 'png' }, 30_000);
      mkdirSync(dirname(resolve(shot)), { recursive: true });
      writeFileSync(shot, Buffer.from(String(png.data), 'base64'));
      log(`picture of the window's page: ${shot}`);
    }
    if (desktopShot && running()) {
      if (process.platform === 'win32' || process.platform === 'darwin') {
        mkdirSync(dirname(resolve(desktopShot)), { recursive: true });
        // only an extra picture: a locked desktop must not fail the check
        try {
          captureScreen(desktopShot);
          log(`picture of the screen: ${desktopShot}`);
        } catch (err) {
          log(`the screen could not be captured: ${err instanceof Error ? err.message : String(err)}`);
        }
      } else log('--desktop-shot is for Windows and macOS only: skipped');
    }
    if (!running()) throw new Error(`the app ${exited()} before ${seconds} s`);
    log(`still running after ${Math.round((Date.now() - started) / 1000)} s`);
  } catch (err) {
    failure = err instanceof Error ? err.message : String(err);
  }

  // stop it
  if (running()) {
    if ((await endProcess(child, () => child.kill('SIGTERM'), 10_000)) !== 'closed') log('did not exit within 10 s of SIGTERM: ended by force');
    log(`stopped (${exited()})`);
  }
  // Windows: the helper processes let go of the files a moment after the main one
  if (!removeRoot(root)) log(`left behind: ${root}`);

  if (failure) {
    console.error(`[smoke] FAILED: ${failure}`);
    console.error('[smoke] app output (last 200 lines):');
    for (const l of output.slice(-200)) console.error(`  ${l}`);
    return code;
  }
  log('PASSED');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
    resolveExecutable(opts.app);
  } catch (err) {
    console.error(`[smoke] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  try {
    process.exit(await smoke(opts));
  } catch (err) {
    // refused, before anything was started
    console.error(`[smoke] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}
