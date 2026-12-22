/**
 * The rule every start of the app by a test follows (scripts/lib/app-sandbox.mjs): an app installed on
 * the same computer, its port, its data and the folders of the tools it watches are out of reach, and
 * only what was started here is ended.
 */
import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkSettings,
  endProcess,
  freePort,
  inTemp,
  INSTALLED_PORT,
  isInstalled,
  isRunning,
  killTree,
  knowsTheRule,
  makeRoot,
  needBuild,
  needTemp,
  needTestable,
  newRunId,
  openSandbox,
  processesOf,
  removeRoot,
  RULE_MARK,
  RUN_SWITCH,
  sandboxEnv
} from '../../../scripts/lib/app-sandbox.mjs';
import { watchesHomeDir } from '../../../src/main/core/configDirs';
import { E2E_RULE, e2eHookPort, installE2EHooks } from '../../../src/main/e2e';
import { claudeEnvFor, primaryConfigDir } from '../../../src/main/linkage/claudeEnv';
import { DEFAULT_HOOK_PORT } from '../../../src/shared/settings';

const roots: string[] = [];
const children: ChildProcess[] = [];
const root = (): string => {
  const r = makeRoot('unit');
  roots.push(r);
  return r;
};
afterEach(() => {
  for (const c of children.splice(0)) killTree(c);
  for (const r of roots.splice(0)) removeRoot(r);
});

/** the shell of somebody who uses all of these tools, with an app of their own open */
const SHELL = {
  Path: '/bin',
  CI: '1',
  UserProfile: '/real/home',
  home: '/real/home',
  AppData: '/real/home/roaming',
  LOCALAPPDATA: '/real/home/local',
  HOMEDRIVE: 'R:',
  HOMEPATH: '\\real\\home',
  XDG_CONFIG_HOME: '/real/home/.config',
  CLAUDE_CONFIG_DIR: '/real/home/.claude',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDE_CODE_GIT_BASH_PATH: '/tools/git/bash.exe',
  CODEX_HOME: '/real/home/.codex',
  AGENT_PARK_AGY_HOME: '/real/home/.agy',
  AGENT_OFFICE_USER_DATA: '/real/data',
  AGENT_OFFICE_E2E_HOOK_PORT: String(DEFAULT_HOOK_PORT),
  AGENT_OFFICE_E2E_REAL_HOME: '1',
  AGENT_OFFICE_E2E_REAL_SHELL: '1',
  ELECTRON_RUN_AS_NODE: '1',
  ELECTRON_RENDERER_URL: 'http://localhost:5173',
  NODE_OPTIONS: '--inspect'
};

describe('the port', () => {
  it('is the one the installed app listens on that is kept clear, with the ten next to it on both sides', async () => {
    expect(INSTALLED_PORT).toBe(DEFAULT_HOOK_PORT);
    const offered = [DEFAULT_HOOK_PORT, DEFAULT_HOOK_PORT - 10, DEFAULT_HOOK_PORT + 10, DEFAULT_HOOK_PORT - 11];
    expect(await freePort(() => Promise.resolve(offered.shift()!))).toBe(DEFAULT_HOOK_PORT - 11);
    await expect(freePort(() => Promise.resolve(DEFAULT_HOOK_PORT))).rejects.toThrow(/no free port/);
  });

  it('is another one for every start, and the app takes it instead of its default', async () => {
    const [a, b] = [await openSandbox(root()), await openSandbox(root())];
    expect(a.port).not.toBe(b.port);
    expect(e2eHookPort(DEFAULT_HOOK_PORT, a.env)).toBe(a.port);
  });

  it('cannot be asked for near the installed app, neither for the start nor in the settings', () => {
    const r = root();
    for (const port of [DEFAULT_HOOK_PORT, DEFAULT_HOOK_PORT - 1, DEFAULT_HOOK_PORT + 1, 0, 80, NaN]) {
      expect(() => sandboxEnv({ root: r, port, base: {} }), String(port)).toThrow(/port/);
    }
    // the app would go on from a taken port to the next ones
    expect(() => checkSettings({ hooks: { port: DEFAULT_HOOK_PORT - 1 } })).toThrow(/next to/);
    expect(() => checkSettings({ hooks: { port: DEFAULT_HOOK_PORT } })).not.toThrow(); // replaced, see above
    expect(() => checkSettings({ hooks: { port: 40001 } })).not.toThrow();
    for (const none of [undefined, null, {}, { hooks: {} }]) expect(() => checkSettings(none)).not.toThrow();
  });

  it('is looked at again in a data folder that is used a second time', async () => {
    const r = root();
    const { userData } = await openSandbox(r);
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ hooks: { port: DEFAULT_HOOK_PORT - 3 } }));
    await expect(openSandbox(r)).rejects.toThrow(/next to/);
    writeFileSync(join(userData, 'settings.json'), '{ broken');
    await expect(openSandbox(r)).resolves.toBeDefined();
  });
});

describe('the environment of the app', () => {
  it('has nothing of the real home, of the tools in it or of another run', () => {
    const r = root();
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const env = sandboxEnv({ root: r, port: 40001, base: { ...SHELL, XAUTHORITY: '/x' }, platform });
      const real = Object.entries(env).filter(([k, v]) => k !== 'XAUTHORITY' && (v.includes('real') || v.startsWith('R:')));
      expect(real.map(([k]) => k).filter((k) => platform === 'win32' || !/^(UserProfile|AppData|LOCALAPPDATA|HOMEDRIVE|HOMEPATH)$/.test(k)), platform).toEqual([]);
      expect(env).toMatchObject({ Path: '/bin', CI: '1', AGENT_OFFICE_E2E: '1', AGENT_OFFICE_E2E_HOOK_PORT: '40001', CLAUDE_CODE_GIT_BASH_PATH: '/tools/git/bash.exe' });
      for (const name of ['CODEX_HOME', 'AGENT_PARK_AGY_HOME', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'AGENT_OFFICE_E2E_REAL_HOME', 'AGENT_OFFICE_E2E_REAL_SHELL', 'CLAUDE_CODE_ENTRYPOINT']) {
        expect(env, name).not.toHaveProperty(name);
      }
      expect(watchesHomeDir(env)).toBe(false);
    }
    // two spellings of one name would leave it to Windows which of them counts
    const names = Object.keys(sandboxEnv({ root: r, port: 40001, base: SHELL, platform: 'win32' })).map((k) => k.toUpperCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('is what a program really sees: its home, its data and Claude Code’s folder are in the temp folder', async () => {
    const r = root();
    const { env, home, userData, claude } = await openSandbox(r);
    const child = spawn(process.execPath, ['-p', 'JSON.stringify({ home: require("os").homedir(), temp: require("os").tmpdir() })'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString()));
    await new Promise((done) => child.once('close', done));
    const seen = JSON.parse(out) as { home: string; temp: string };
    expect(seen.home).toBe(home);
    expect(seen.home).not.toBe(homedir());
    for (const p of [seen.home, userData, claude, primaryConfigDir(env, seen.home), primaryConfigDir(claudeEnvFor(env, undefined, seen.home), seen.home)]) expect(inTemp(p), p).toBe(true);
    expect(statSync(join(home, 'Pictures')).isDirectory()).toBe(true);
    if (process.platform === 'win32') for (const name of ['APPDATA', 'LOCALAPPDATA', 'USERPROFILE']) expect(inTemp(env[name]!), name).toBe(true);
  });

  it('cannot be opened by a test: only a short list of names, and folders only in the temp folder', () => {
    const r = root();
    const set = (extra: Record<string, string>) => (): unknown => sandboxEnv({ root: r, port: 40001, extra, base: {} });
    for (const name of [
      'AGENT_OFFICE_E2E',
      'AGENT_OFFICE_USER_DATA',
      'AGENT_OFFICE_E2E_HOOK_PORT',
      'AGENT_OFFICE_E2E_REAL_HOME',
      'AGENT_OFFICE_E2E_REAL_SHELL',
      'CLAUDE_CONFIG_DIR',
      'HOME',
      'USERPROFILE',
      'APPDATA',
      'constructor'
    ]) {
      expect(set({ [name]: r }), name).toThrow(/cannot be set/);
    }
    for (const name of ['CODEX_HOME', 'AGENT_PARK_AGY_HOME', 'AGENT_OFFICE_E2E_SAVE_DIR', 'AGENT_OFFICE_E2E_PICK_DIR']) {
      for (const bad of [homedir(), join(homedir(), '.codex'), tmpdir(), '', 'codex', join(r, '..', '..', 'elsewhere')]) expect(set({ [name]: bad }), `${name} ${bad}`).toThrow(/temp folder/);
      expect(set({ [name]: join(r, 'x') })()).toMatchObject({ [name]: join(r, 'x') });
    }
    expect(set({ AGENT_OFFICE_E2E_HEARTBEAT_MS: '300' })()).toMatchObject({ AGENT_OFFICE_E2E_HEARTBEAT_MS: '300' });
  });

  it('is only made for a folder in the temp folder', async () => {
    const bad = join(homedir(), 'agent-park-not-made-by-this-test');
    expect(() => sandboxEnv({ root: bad, port: 40001, base: {} })).toThrow(/temp folder/);
    await expect(openSandbox(bad)).rejects.toThrow(/temp folder/);
    expect(existsSync(bad)).toBe(false);
  });
});

describe('folders', () => {
  it('counts as temp what is really inside, however it is written', () => {
    const r = root();
    expect(inTemp(r)).toBe(true);
    expect(inTemp(join(r, 'not', 'there', 'yet'))).toBe(true);
    expect(inTemp(realpathSync.native(r))).toBe(true);
    expect(inTemp(tmpdir())).toBe(false);
    expect(inTemp(`${tmpdir()}-beside`)).toBe(false);
    expect(() => needTemp(homedir(), 'x')).toThrow();
  });

  it('deletes only folders of a run', () => {
    const r = root();
    const inside = join(r, 'something');
    mkdirSync(inside);
    expect(() => removeRoot(inside)).toThrow(/not a folder of a test run/);
    expect(() => removeRoot(homedir())).toThrow(/temp folder/);
    expect(existsSync(inside)).toBe(true);
    expect(removeRoot(r)).toBe(true);
    expect(existsSync(r)).toBe(false);
  });
});

describe('the program', () => {
  /** a packaged build that does nothing: no program in its files */
  const build = (main: string, beside: string[] = []): string => {
    const dir = join(root(), 'win-unpacked');
    mkdirSync(join(dir, 'resources'), { recursive: true });
    writeFileSync(join(dir, 'resources', 'app.asar'), main);
    for (const f of ['Agent Park.exe', ...beside]) writeFileSync(join(dir, f), '');
    return join(dir, 'Agent Park.exe');
  };
  /** has the port, the first part of the rule, but neither the shortcut's nor the notifications' */
  const PART = 'x env.AGENT_OFFICE_E2E_HOOK_PORT x';
  const RULE = `${PART} const E2E_RULE = "${RULE_MARK}"; x`;
  /** a work copy with this in out/; undefined: not built */
  const copy = (main?: string): string => {
    const dir = root();
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ main: 'out/main/index.js' }));
    mkdirSync(join(dir, 'out', 'main'), { recursive: true });
    if (main !== undefined) writeFileSync(join(dir, 'out', 'main', 'index.js'), main);
    return dir;
  };
  /** Electron itself, as npm puts it there */
  const electron = (): string => {
    const dir = join(root(), 'node_modules', 'electron', 'dist');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'electron.exe'), '');
    return join(dir, 'electron.exe');
  };

  it('is installed when it lies among the installed ones or next to its uninstaller', () => {
    const exe = build(RULE);
    expect(isInstalled(exe)).toBe(false);
    expect(isInstalled(exe, [join(exe, '..', '..')])).toBe(true);
    expect(isInstalled(exe, [`${join(exe, '..')}-beside`])).toBe(false);
    expect(isInstalled(build(RULE, ['Uninstall Agent Park.exe']))).toBe(true);
    const programs = process.platform === 'win32' ? process.env.ProgramFiles! : process.platform === 'darwin' ? '/Applications' : '/opt';
    expect(isInstalled(join(programs, 'Agent Park', 'agent-park'))).toBe(true);
  });

  it('knows the rule when its code has all of it; what cannot be looked into does not', () => {
    expect(knowsTheRule(build(RULE))).toBe(true);
    expect(knowsTheRule(build('AGENT_OFFICE_E2E and nothing about a port'))).toBe(false);
    // a build from between two guards would take the shortcut and leave things in the start menu
    expect(knowsTheRule(build(PART))).toBe(false);
    const setup = join(root(), 'Agent-Park-setup.exe');
    writeFileSync(setup, RULE);
    expect(knowsTheRule(setup)).toBe(false);
  });

  it('says so with the mark that is looked for: the app has the same one, and uses it, so that it is in every build', () => {
    expect(E2E_RULE).toBe(RULE_MARK);
    const g = globalThis as Record<string, unknown>;
    const { log, info, warn, error, debug } = console;
    try {
      installE2EHooks();
      expect(g.__agentParkE2eRule).toBe(RULE_MARK);
    } finally {
      Object.assign(console, { log, info, warn, error, debug });
      delete g.__agentParkE2eRule;
      delete g.__agentOfficeLogs;
    }
  });

  it('is only started from out/ when the build there keeps to the rule', () => {
    expect(() => needBuild(copy(RULE))).not.toThrow();
    for (const old of [PART, 'globalShortcut.register(x)', '']) expect(() => needBuild(copy(old)), old).toThrow(/an older build .*npm run build/);
    expect(() => needBuild(copy())).toThrow(/there is no out\/main\/index\.js: build/);
    expect(() => needBuild(root())).toThrow(/no app/);
  });

  it('that is Electron itself counts as the app it is told to start', () => {
    const exe = electron();
    expect(() => needTestable(exe, ['--lang=en', copy(RULE)])).not.toThrow();
    expect(() => needTestable(exe, [copy(PART)])).toThrow(/an older build/);
    expect(() => needTestable(exe, [copy()])).toThrow(/there is no/);
    expect(() => needTestable(exe)).toThrow(/which app/);
  });

  it('smoke-packaged refuses before it starts anything or makes a folder', () => {
    const smoke = (exe: string, ...args: string[]): { status: number | null; stderr: string } => {
      const { CI: _, ...env } = process.env;
      return spawnSync(process.execPath, [resolve(import.meta.dirname, '../../../scripts/smoke-packaged.mjs'), exe, ...args], { env, encoding: 'utf8', timeout: 20_000 });
    };
    const folders = (): string[] => readdirSync(tmpdir()).filter((f) => f.startsWith('agent-park-smoke-'));
    const before = folders();
    const data = root();
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ hooks: { enabled: true, port: DEFAULT_HOOK_PORT + 1 } }));
    const cases: Array<[[string, ...string[]], RegExp]> = [
      [[build(RULE, ['Uninstall Agent Park.exe'])], /an installed app/],
      [[build('older')], /not a build that is known/],
      [[build(PART)], /not a build that is known/],
      [[electron(), '--', copy(PART)], /an older build/],
      [[build(RULE), '--user-data', homedir()], /temp folder/],
      [[build(RULE), '--user-data', data], /next to/]
    ];
    for (const [args, why] of cases) {
      const r = smoke(...args);
      expect(r.stderr).toMatch(why);
      expect(r.status, r.stderr).toBe(2);
    }
    expect(folders()).toEqual(before);
  });
});

/** a program that never ends; `inShell`: through a shell, as Playwright starts Electron on Windows; `pid` is the program's own */
async function program(inShell = false): Promise<{ child: ChildProcess; pid: number }> {
  const code = 'console.log(process.pid); setInterval(() => {}, 1000)';
  const how: SpawnOptions = { stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32', windowsHide: true };
  // (a shell with one command would become the program itself: hence the second)
  const child = inShell ? spawn(`"${process.execPath}" -e "${code}" && exit 0`, { ...how, shell: true }) : spawn(process.execPath, ['-e', code], how);
  children.push(child);
  const pid = Number(await new Promise<string>((done) => child.stdout!.once('data', (c: Buffer) => done(c.toString()))));
  return { child, pid };
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('ending what was started', () => {
  it('waits for a program that ends when asked', async () => {
    const { child } = await program();
    expect(await endProcess(child, () => child.kill(), 5000)).toBe('closed');
    expect(await endProcess(child, () => child.kill())).toBe('gone');
  });

  it('ends one that does not answer, also behind the shell it was started through, and nothing else', async () => {
    const other = await program();
    const { child, pid } = await program(true);
    expect(pid).not.toBe(child.pid);
    expect(await endProcess(child, () => new Promise(() => {}), 100)).toBe('killed');
    await expect.poll(() => alive(pid)).toBe(false);
    expect(isRunning(other.child)).toBe(true);
  });

  it('also when asking fails', async () => {
    const { child } = await program();
    expect(await endProcess(child, () => Promise.reject(new Error('closed already')), 100)).toBe('killed');
  });

  it('finds what a broken-off run left by the mark of that run only', () => {
    const [id, other] = [newRunId(), newRunId()];
    const list = [
      `  101 /x/electron . --no-sandbox ${RUN_SWITCH}${id} --lang=en`,
      `102 "C:\\x\\electron.exe" "." "${RUN_SWITCH}${id}"`,
      `103 /x/electron . ${RUN_SWITCH}${other}`,
      '104 /apps/Agent Park.exe',
      `105 /x/electron . ${RUN_SWITCH}${id}0`,
      `106 node scripts/run-e2e.mjs --close ${id}`,
      `${process.pid} node ${RUN_SWITCH}${id}`,
      '107 '
    ].join('\r\n');
    expect(processesOf(list, id)).toEqual([101, 102]);
    for (const bad of ['', '.*', 'electron', id.slice(1)]) expect(() => processesOf(list, bad), bad).toThrow(/not the id/);
  });
});
