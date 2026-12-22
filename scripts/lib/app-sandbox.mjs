/**
 * One rule for everything that starts the built app for a test or a measurement (tests/e2e/helpers.ts,
 * perf-check, soak, visual-baseline, smoke-packaged, lock-probe): an app installed on the same
 * computer, its data and the folders of the tools it watches are never touched.
 *
 *  - every start gets a folder of its own in the system's temp folder: `userData/`, `claude/`
 *    (CLAUDE_CONFIG_DIR) and `home/` (HOME, USERPROFILE, APPDATA, LOCALAPPDATA …);
 *  - every start gets a free port of its own, never one near the port an installed app listens on;
 *  - nothing of this app's, Claude Code's, Codex' or Electron's own variables is passed on from the shell;
 *  - what a test asks for beyond that is on a short list, and folders it names are temp folders;
 *  - only processes started here are ended, and only folders made here are deleted.
 *
 * The app's own part of the rule: AGENT_OFFICE_E2E=1 leaves the login item, the system-wide shortcut,
 * the single-instance lock, the system's notifications and the home folder alone, and starts no other
 * program. An older build does not know all of it, and no environment can make up for that: a build is
 * looked into before it is started, needBuild() for the one in out/, needTestable() for a program.
 *
 * No Playwright in here: tests/unit/scripts/appSandbox.test.ts proves the rule without starting anything.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** the port an installed app listens on (src/shared/settings.ts DEFAULT_HOOK_PORT) */
export const INSTALLED_PORT = 47831;
/** a port that is taken makes the app try the ten after it: none of these may be asked for */
export const NEAR_INSTALLED = { from: INSTALLED_PORT - 10, to: INSTALLED_PORT + 10 };
/** all folders made for a run begin like this, and only such folders are deleted */
export const TEMP_PREFIX = 'agent-park-';

/** @param {number} port */
export const nearInstalled = (port) => port >= NEAR_INSTALLED.from && port <= NEAR_INSTALLED.to;

/* ------------------------------------------ ports ------------------------------------------ */

/** @returns {Promise<number>} a port the system has just given out */
async function anyPort() {
  const probe = createServer();
  await new Promise((done, fail) => {
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => done(undefined));
  });
  const at = probe.address();
  await new Promise((done) => probe.close(done));
  if (!at || typeof at === 'string') throw new Error('no port');
  return at.port;
}

/**
 * A port nobody listens on, and not one of those near the installed app's.
 * @param {() => Promise<number>} [ask]
 */
export async function freePort(ask = anyPort) {
  for (let i = 0; i < 50; i++) {
    const port = await ask();
    if (!nearInstalled(port)) return port;
  }
  throw new Error('no free port away from the one an installed app uses');
}

/* ----------------------------------------- folders ----------------------------------------- */

/** the real path, also of something that is not there yet (its nearest folder that is) @param {string} p @returns {string} */
function real(p) {
  const full = resolve(p);
  try {
    return realpathSync.native(full);
  } catch {
    const up = dirname(full);
    return up === full ? full : join(real(up), basename(full));
  }
}

/** @param {string} path */
export function inTemp(path) {
  if (!path || !isAbsolute(path)) return false;
  const rel = relative(real(tmpdir()), real(path));
  return rel !== '' && !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..';
}

/** @param {string} path @param {string} what */
export function needTemp(path, what) {
  if (!inTemp(path)) throw new Error(`${what} has to be a folder of its own in the system's temp folder`);
}

/** @param {string} name what the folder is for, e.g. 'e2e' */
export function makeRoot(name) {
  return mkdtempSync(join(tmpdir(), `${TEMP_PREFIX}${name}-`));
}

/**
 * Deletes a folder of a run; false: something still holds it (Windows, for a moment).
 * @param {string} root
 */
export function removeRoot(root) {
  needTemp(root, 'a folder to delete');
  if (!basename(resolve(root)).startsWith(TEMP_PREFIX)) throw new Error(`not a folder of a test run: ${basename(root)}`);
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    return true;
  } catch {
    return false;
  }
}

/** @param {string} root */
export const sandboxDirs = (root) => ({ userData: join(root, 'userData'), claude: join(root, 'claude'), home: join(root, 'home') });

/* ----------------------------------------- program ----------------------------------------- */

/** where programs are installed @returns {string[]} */
function programFolders() {
  const { LOCALAPPDATA, ProgramFiles, 'ProgramFiles(x86)': x86, ProgramW6432 } = process.env;
  if (process.platform === 'win32') return [LOCALAPPDATA ? join(LOCALAPPDATA, 'Programs') : join(homedir(), 'AppData', 'Local', 'Programs'), ProgramFiles, x86, ProgramW6432].filter((p) => p !== undefined);
  return process.platform === 'darwin' ? ['/Applications', join(homedir(), 'Applications')] : ['/opt', '/usr'];
}

/**
 * Whether a program is an installed one: it lies where programs are installed, or its uninstaller lies
 * next to it.
 * @param {string} exe @param {string[]} [folders]
 */
export function isInstalled(exe, folders = programFolders()) {
  const file = real(exe);
  const dir = dirname(file);
  if (existsSync(dir) && readdirSync(dir).some((f) => /^uninstall\b.*\.exe$/i.test(f))) return true;
  return folders.some((folder) => {
    const rel = relative(real(folder), file);
    return rel !== '' && !isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..';
  });
}

/** in every build that has all of the app's own part of the rule (src/main/e2e.ts E2E_RULE) */
export const RULE_MARK = 'agent-park-e2e-rule-1';

/** the app inside a packaged program @param {string} exe */
function packedApp(exe) {
  const dir = dirname(real(exe));
  return [join(dir, 'resources', 'app.asar'), join(dir, '..', 'Resources', 'app.asar')].find((p) => existsSync(p));
}

/**
 * Whether a packaged program has the app's own part of the rule, all of it. One that cannot be looked into
 * (an installer: it would install at once) counts as one that has not.
 * @param {string} exe
 */
export function knowsTheRule(exe) {
  const packed = packedApp(exe);
  return packed !== undefined && readFileSync(packed).includes(RULE_MARK);
}

/**
 * The build that Electron starts when it is given this folder: it has to be there and to keep to the rule.
 * @param {string} dir a work copy
 */
export function needBuild(dir) {
  const about = join(dir, 'package.json');
  /** @type {{ main?: unknown }} */
  const { main } = existsSync(about) ? JSON.parse(readFileSync(about, 'utf8')) : {};
  if (typeof main !== 'string') throw new Error('no app in the folder that Electron is to start');
  const file = join(dir, main);
  if (!existsSync(file)) throw new Error(`there is no ${main}: build the app first (npm run build)`);
  if (!readFileSync(file).includes(RULE_MARK)) throw new Error(`${main} is an older build that does not keep away from an installed app: build it again (npm run build)`);
}

/**
 * Only a build of our own that keeps to the rule may be started beside an installed app.
 * @param {string} exe @param {string[]} [args] what it is started with: Electron itself is told there which app
 */
export function needTestable(exe, args = []) {
  if (isInstalled(exe)) throw new Error('this is an installed app, and somebody may be using it: give the build in release/');
  if (!packedApp(exe) && /[\\/]node_modules[\\/]/.test(real(exe))) {
    const app = args.find((a) => !a.startsWith('-'));
    if (app === undefined) throw new Error('Electron itself has to be told which app to start: -- <folder>');
    return needBuild(resolve(app));
  }
  if (!knowsTheRule(exe)) throw new Error('not a build that is known to keep away from an installed app (an older one, or an installer): only CI may start it');
}

/* --------------------------------------- environment --------------------------------------- */

/** never passed on from the shell: they point at real folders, a dev server or a run of something else */
const DROPPED = /^(AGENT_OFFICE_|AGENT_PARK_|CLAUDE|ANTHROPIC_|CODEX|ELECTRON_|NODE_OPTIONS$|PORTABLE_EXECUTABLE)/i;
/** where Git for Windows is, a program and no data: the app looks for it as Claude Code does */
const KEPT = new Set(['CLAUDE_CODE_GIT_BASH_PATH']);

/** what a run may set itself; `folder`: has to lie in the temp folder */
const ALLOWED = /** @type {Record<string, 'value' | 'folder'>} */ ({
  AGENT_OFFICE_E2E_CLOCK_OFFSET_MS: 'value',
  AGENT_OFFICE_E2E_HEARTBEAT_MS: 'value',
  AGENT_OFFICE_E2E_RECOVERY_DELAYS_MS: 'value',
  AGENT_OFFICE_E2E_PICK_DIR: 'folder',
  AGENT_OFFICE_E2E_SAVE_DIR: 'folder',
  CODEX_HOME: 'folder',
  AGENT_PARK_AGY_HOME: 'folder'
});

/**
 * The environment the app is started with. Throws on anything that would open the sandbox.
 * @param {{
 *   root: string,
 *   port: number,
 *   extra?: Record<string, string>,
 *   base?: NodeJS.ProcessEnv,
 *   platform?: NodeJS.Platform
 * }} o `extra`: what this run wants on top (see ALLOWED)
 * @returns {Record<string, string>}
 */
export function sandboxEnv({ root, port, extra = {}, base = process.env, platform = process.platform }) {
  needTemp(root, 'the folder of a test run');
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || nearInstalled(port)) {
    throw new Error(`port ${port}: an installed app may be listening there or next to it (use freePort())`);
  }
  for (const [name, value] of Object.entries(extra)) {
    const kind = Object.hasOwn(ALLOWED, name) ? ALLOWED[name] : undefined;
    if (!kind) throw new Error(`${name} cannot be set for a test run: it could reach the user's own app or data`);
    if (kind === 'folder') needTemp(value, name);
  }

  const { userData, claude, home } = sandboxDirs(root);
  /** @type {Record<string, string>} */
  const own = { HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state') };
  if (platform === 'win32') {
    const drive = /^[a-z]:/i.exec(home)?.[0] ?? '';
    Object.assign(own, {
      USERPROFILE: home,
      HOMEDRIVE: drive,
      HOMEPATH: home.slice(drive.length),
      APPDATA: join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(home, 'AppData', 'Local')
    });
  }
  if (platform === 'linux' && !base.XAUTHORITY) {
    // the key to the X display is looked for in the home folder, and that is another one now
    const key = join(base.HOME || homedir(), '.Xauthority');
    if (existsSync(key)) own.XAUTHORITY = key;
  }
  Object.assign(own, extra, {
    AGENT_OFFICE_E2E: '1',
    AGENT_OFFICE_USER_DATA: userData,
    CLAUDE_CONFIG_DIR: claude,
    AGENT_OFFICE_E2E_HOOK_PORT: String(port)
  });

  // Windows does not tell `Path` from `PATH`: a name of ours takes the place of every spelling of it
  const taken = new Set(Object.keys(own).map((k) => k.toUpperCase()));
  /** @type {Record<string, string>} */
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined || taken.has(k.toUpperCase())) continue;
    if (DROPPED.test(k) && !KEPT.has(k.toUpperCase())) continue;
    env[k] = v;
  }
  return { ...env, ...own };
}

/**
 * The folders of a start, made (the home with those Windows and Chromium look for in one).
 * @param {string} root
 */
export function makeDirs(root) {
  needTemp(root, 'the folder of a test run');
  const d = sandboxDirs(root);
  for (const p of [
    d.userData,
    join(d.claude, 'projects'),
    ...['Desktop', 'Documents', 'Downloads', 'Pictures', '.config', join('AppData', 'Roaming'), join('AppData', 'Local')].map((n) => join(d.home, n))
  ]) {
    mkdirSync(p, { recursive: true });
  }
  return d;
}

/**
 * Settings a run starts with. The default port is fine, the app takes the free one instead of it
 * (src/main/e2e.ts); a port next to it is not, because the app would go on from there.
 * @param {unknown} settings
 */
export function checkSettings(settings) {
  const port = /** @type {{ hooks?: { port?: unknown } } | null | undefined} */ (settings)?.hooks?.port;
  if (typeof port === 'number' && port !== INSTALLED_PORT && nearInstalled(port)) {
    throw new Error(`settings.hooks.port ${port} is next to the one an installed app uses`);
  }
}

/** the same for a data folder that has settings already @param {string} userData */
export function checkSeeded(userData) {
  const file = join(userData, 'settings.json');
  if (!existsSync(file)) return;
  /** @type {unknown} */
  let settings;
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return; // broken on purpose: the app falls back to its defaults
  }
  checkSettings(settings);
}

/**
 * Everything a start needs, in one go: folders, port, environment.
 * @param {string} root @param {Record<string, string>} [extra]
 */
export async function openSandbox(root, extra) {
  const dirs = makeDirs(root);
  checkSeeded(dirs.userData);
  const port = await freePort();
  return { ...dirs, port, env: sandboxEnv({ root, port, ...(extra ? { extra } : {}) }) };
}

/* ------------------------------------- ending processes ------------------------------------- */

/** @typedef {import('node:child_process').ChildProcess} ChildProcess */

/** @param {ChildProcess} child */
export const isRunning = (child) => child.pid !== undefined && child.exitCode === null && child.signalCode === null;

/**
 * Ends a process started here and what it started. Only while it runs: afterwards its number may
 * belong to somebody else's program.
 * @param {ChildProcess} child
 */
export function killTree(child) {
  if (!isRunning(child) || child.pid === undefined) return;
  if (process.platform === 'win32') {
    // Playwright starts Electron through a shell on Windows: the window belongs to a child of it
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000, windowsHide: true });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL'); // it leads a group of its own when Playwright started it
  } catch {
    child.kill('SIGKILL');
  }
}

/** @param {ChildProcess} child @param {number} ms @returns {Promise<boolean>} it has ended */
export function ended(child, ms) {
  if (!isRunning(child)) return Promise.resolve(true);
  return new Promise((done) => {
    const over = () => {
      clearTimeout(timer);
      done(true);
    };
    const timer = setTimeout(() => {
      child.off('exit', over);
      done(!isRunning(child));
    }, ms);
    child.once('exit', over);
  });
}

/**
 * Asks a process to end and, when it does not in time, ends it.
 * @param {ChildProcess} child
 * @param {() => unknown} ask
 * @param {number} [patience]
 * @returns {Promise<'gone' | 'closed' | 'killed' | 'stuck'>}
 */
export async function endProcess(child, ask, patience = 20_000) {
  if (!isRunning(child)) return 'gone';
  // what asking answers does not matter, only whether the process ends
  void Promise.resolve()
    .then(ask)
    .catch(() => undefined);
  if (await ended(child, patience)) return 'closed';
  killTree(child);
  return (await ended(child, 5_000)) ? 'killed' : 'stuck';
}

/* -------------------------------- what a broken-off run left -------------------------------- */

/** on the command line of every app a run starts: `--agent-park-test-run=<id>`; Chromium ignores it */
export const RUN_SWITCH = '--agent-park-test-run=';
const RUN_ID = /^[0-9a-f]{16}$/;
export const newRunId = () => randomBytes(8).toString('hex');
/** @param {string | undefined} id @returns {id is string} */
export const isRunId = (id) => id !== undefined && RUN_ID.test(id);

/**
 * The processes of one run: those whose command line carries exactly its mark.
 * @param {string} list lines `<pid> <command line>`
 * @param {string} id
 * @returns {number[]}
 */
export function processesOf(list, id) {
  if (!isRunId(id)) throw new Error('not the id of a test run');
  const mark = new RegExp(`(^|[\\s"'])${RUN_SWITCH}${id}(?=$|[\\s"'])`);
  /** @type {number[]} */
  const out = [];
  for (const line of list.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m?.[1] && m[2] && mark.test(m[2]) && Number(m[1]) !== process.pid) out.push(Number(m[1]));
  }
  return out;
}

/** every process with its command line, `<pid> <command line>` a line; '' when the system does not tell */
function processList() {
  const r =
    process.platform === 'win32'
      ? spawnSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }'],
          { encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }
        )
      : spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
}

/**
 * Ends what a run has left open (it was broken off, or a test could not close its app).
 * @param {string} id
 * @returns {number} how many were ended
 */
export function closeRun(id) {
  let n = 0;
  for (const pid of processesOf(processList(), id)) {
    try {
      process.kill(pid, 'SIGKILL');
      n++;
    } catch {
      /* gone with the one before */
    }
  }
  return n;
}
