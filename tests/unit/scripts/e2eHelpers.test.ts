/**
 * tests/e2e/helpers.ts, without a window: every start gets a sandbox whatever the spec says, and what a
 * test started is closed when it is over, also when the spec forgot it, failed, or the app does not answer.
 * Playwright is a stand-in here; the "app" is a plain program that never ends by itself.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTemp, isRunning, killTree, makeRoot, nearInstalled, removeRoot, RULE_MARK, RUN_SWITCH } from '../../../scripts/lib/app-sandbox.mjs';

interface Launch {
  args: string[];
  env: Record<string, string>;
  proc: ChildProcess;
  copied: string[];
}
type Fixture = [(o: object, use: () => Promise<void>) => Promise<void>, { auto: boolean; timeout: number }];

const fake = vi.hoisted(() => ({
  launches: [] as unknown[],
  fixtures: {} as Record<string, unknown>,
  /** where the app says its data is; undefined: where it was told */
  data: undefined as string | undefined,
  answersQuit: true,
  launch: undefined as unknown,
  /** a work copy that stands in for this one, which need not be built when this runs */
  copy: '',
  lookedAt: [] as string[]
}));
vi.mock('../../../scripts/lib/app-sandbox.mjs', async (original) => {
  const real = await original<typeof import('../../../scripts/lib/app-sandbox.mjs')>();
  return {
    ...real,
    needBuild: (dir: string) => {
      fake.lookedAt.push(dir);
      real.needBuild(fake.copy);
    }
  };
});
vi.mock('@playwright/test', () => ({
  _electron: { launch: (o: { args: string[]; env: Record<string, string> }) => (fake.launch as (o: unknown) => unknown)(o) },
  expect: {},
  test: { extend: (f: Record<string, unknown>) => Object.assign(fake.fixtures, f), info: () => { throw new Error('no test'); } }
}));

const { copiedText, launchApp, PROJECT_ROOT, requestedArgs, startProgram, tempRoot } = await import('../../e2e/helpers');
fake.copy = makeRoot('unit');
afterAll(() => void removeRoot(fake.copy));
writeFileSync(join(fake.copy, 'package.json'), JSON.stringify({ main: 'index.js' }));
/** what is in out/ */
const built = (code: string): void => writeFileSync(join(fake.copy, 'index.js'), code);
const launches = fake.launches as Launch[];
const [fixture, fixtureOptions] = fake.fixtures.closesWhatItStarted as Fixture;
/** a test, and what Playwright does when it is over */
const testRun = (body: () => Promise<void>): Promise<void> => fixture({}, body);

fake.launch = (o: { args: string[]; env: Record<string, string> }) => {
  const proc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' });
  const real: string[] = [];
  const clipboard = { writeText: (t: string) => Promise.resolve(void real.push(t)), readText: () => Promise.resolve(real.at(-1) ?? '') };
  launches.push({ args: o.args, env: o.env, proc, copied: real });
  return Promise.resolve({
    process: () => proc,
    windows: () => [],
    evaluate: (fn: (e: unknown) => unknown) => Promise.resolve(fn({ app: { getPath: () => fake.data ?? o.env.AGENT_OFFICE_USER_DATA }, clipboard, BrowserWindow: { getAllWindows: () => [] } })),
    close: () => {
      if (!fake.answersQuit) return new Promise(() => {});
      proc.kill();
      return Promise.resolve();
    }
  });
};

beforeEach(() => {
  vi.stubEnv('CI', undefined);
  built(`the app, ${RULE_MARK}`);
});
afterEach(async () => {
  for (const l of launches.splice(0)) killTree(l.proc);
  await testRun(() => Promise.resolve()).catch(() => undefined);
  fake.data = undefined;
  fake.answersQuit = true;
  delete (globalThis as { __copied?: unknown }).__copied;
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('launchApp', () => {
  it('a spec that says nothing gets its own data, home and port, and the mark of the run', async () => {
    vi.stubEnv('CODEX_HOME', join(homedir(), '.codex'));
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(homedir(), '.claude'));
    await testRun(async () => {
      const a = await launchApp();
      const b = await launchApp();
      expect(a.tmpDir).not.toBe(b.tmpDir);
      expect(a.hookPort).not.toBe(b.hookPort);
      for (const [app, { env, args }] of [[a, launches[0]!], [b, launches[1]!]] as const) {
        expect(env).toMatchObject({ AGENT_OFFICE_E2E: '1', AGENT_OFFICE_USER_DATA: app.userDataDir, CLAUDE_CONFIG_DIR: app.claudeConfigDir, HOME: app.homeDir, AGENT_OFFICE_E2E_HOOK_PORT: String(app.hookPort) });
        expect(nearInstalled(app.hookPort)).toBe(false);
        for (const p of [app.userDataDir, app.claudeConfigDir, app.homeDir]) expect(inTemp(p)).toBe(true);
        expect(env).not.toHaveProperty('CODEX_HOME');
        expect(args.filter((x) => x.startsWith(RUN_SWITCH))).toHaveLength(1);
        expect(JSON.parse(readFileSync(join(app.userDataDir, 'settings.json'), 'utf8'))).toMatchObject({ onboardingDone: true, demoMode: 'off' });
      }
    });
  });

  it('a spec that asks for the real thing is turned away before anything starts', async () => {
    await expect(launchApp({ env: { AGENT_OFFICE_E2E: '0' } })).rejects.toThrow(/cannot be set/);
    await expect(launchApp({ env: { CODEX_HOME: join(homedir(), '.codex') } })).rejects.toThrow(/temp folder/);
    await expect(launchApp({ tmpDir: homedir() })).rejects.toThrow(/temp folder/);
    await expect(launchApp({ settings: { hooks: { enabled: true, port: 47830, token: '', transport: 'http' } } })).rejects.toThrow(/next to/);
    expect(launches).toHaveLength(0);
  });

  it('an older build left in out/ is not started, whatever else is right', async () => {
    // it knows the port of a test, and still takes the shortcut of the whole computer
    built('env.AGENT_OFFICE_E2E_HOOK_PORT; globalShortcut.register(TOGGLE_SHORTCUT, toggle)');
    await expect(launchApp()).rejects.toThrow(/an older build .*npm run build/);
    expect(launches).toHaveLength(0);
    // looked at is what Electron is told to start
    built(`the app, ${RULE_MARK}`);
    await testRun(async () => void (await launchApp()));
    expect(fake.lookedAt.at(-1)).toBe(PROJECT_ROOT);
    expect(launches[0]!.args).toContain(PROJECT_ROOT);
  });

  it('an app that does not use the folder it was given is closed at once', async () => {
    fake.data = homedir();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const started = launchApp().then(
      () => 'started',
      (err: Error) => err.message
    );
    while (launches.length === 0) await new Promise((r) => setImmediate(r));
    for (let i = 0; i < 110; i++) await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    expect(await started).toMatch(/does not use the data folder/);
    expect(isRunning(launches[0]!.proc)).toBe(false);
  });

  it('what the app copies stays in the app; on a CI machine it goes to the clipboard', async () => {
    await testRun(async () => {
      const app = await launchApp();
      expect(await copiedText(app)).toBe('');
      await app.electronApp.evaluate(({ clipboard }) => clipboard.writeText('from the app'));
      expect(await copiedText(app)).toBe('from the app');
      expect(launches[0]!.copied).toEqual([]);
    });
    delete (globalThis as { __copied?: unknown }).__copied;
    vi.stubEnv('CI', '1');
    await testRun(async () => {
      const app = await launchApp();
      await app.electronApp.evaluate(({ clipboard }) => clipboard.writeText('from the app'));
      expect(await copiedText(app)).toBe('from the app');
      expect(launches[1]!.copied).toEqual(['from the app']);
    });
  });
});

describe('the end of a test', () => {
  it('closes apps and programs a spec forgot, also when it failed, and removes its folders', async () => {
    expect(fixtureOptions).toMatchObject({ auto: true });
    expect(fixtureOptions.timeout).toBeGreaterThanOrEqual(60_000);
    const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      let dirs: string[] = [];
      let helper: ChildProcess | undefined;
      await testRun(async () => {
        const kept = await launchApp({ keepTmp: true });
        const other = await launchApp({ tmpDir: tempRoot('unit') });
        helper = startProgram(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
        dirs = [kept.tmpDir, other.tmpDir];
        throw new Error('the test failed here');
      }).catch((err: Error) => expect(err.message).toBe('the test failed here'));
      expect(launches.map((l) => isRunning(l.proc))).toEqual([false, false]);
      await expect.poll(() => isRunning(helper!)).toBe(false);
      expect(dirs.map((d) => existsSync(d))).toEqual([false, false]);
      expect(isRunning(bystander)).toBe(true);
    } finally {
      bystander.kill();
    }
  });

  it('an app that does not answer is ended all the same, and the test hears of it', async () => {
    fake.answersQuit = false;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let heard: string | undefined;
    void testRun(async () => void (await launchApp())).then(
      () => (heard = 'fine'),
      (err: Error) => (heard = err.message)
    );
    while (launches.length === 0) await new Promise((r) => setImmediate(r));
    const proc = launches[0]!.proc;
    // it is given time to put its things away
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isRunning(proc)).toBe(true);
    for (const t0 = Date.now(); heard === undefined && Date.now() - t0 < 10_000; ) {
      await vi.advanceTimersByTimeAsync(1_000);
      await new Promise((r) => setImmediate(r));
    }
    expect(heard).toMatch(/did not quit by itself/);
    // the clock above runs ahead of the system, which needs a moment of its own to end it
    for (const t0 = Date.now(); isRunning(proc) && Date.now() - t0 < 5_000; ) await new Promise((r) => setImmediate(r));
    expect(isRunning(proc)).toBe(false);
  }, 20_000);
});

describe('requestedArgs', () => {
  it('a scale factor and the switch for a locked screen, for all tests of a run', () => {
    expect(requestedArgs({})).toEqual({ before: [], after: [] });
    expect(requestedArgs({ AGENT_PARK_E2E_SCALE: '1.25' }).after).toEqual(['--force-device-scale-factor=1.25']);
    for (const bad of ['0', '9', 'x']) expect(() => requestedArgs({ AGENT_PARK_E2E_SCALE: bad }), bad).toThrow(/scale factor/);
    const [flag, file] = requestedArgs({ AGENT_PARK_E2E_NO_OCCLUSION: '1' }).before;
    expect(flag).toBe('-r');
    expect(existsSync(file!)).toBe(true);
  });
});

describe('no way around it', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const text = (path: string): string => readFileSync(join(root, path), 'utf8');
  // the specs, and what they share; helpers.ts itself is what is proved above
  const files = readdirSync(join(root, 'tests/e2e')).filter((f) => f.endsWith('.ts') && f !== 'helpers.ts');
  const specs = files.filter((f) => f.endsWith('.spec.ts'));

  it('specs take `test` from the helpers and start nothing themselves', () => {
    expect(specs.length).toBeGreaterThan(18);
    for (const f of files) {
      const s = text(`tests/e2e/${f}`);
      expect(/import (?!type )[^;]*from '@playwright\/test'/.test(s), `${f}: test, expect come from ./helpers`).toBe(false);
      if (specs.includes(f)) expect(/import \{[^}]*\btest\b[^}]*\} from '\.\/helpers'/.test(s), `${f}: test comes from ./helpers`).toBe(true);
      expect(s, `${f}: launchApp, startProgram, tempRoot`).not.toMatch(/child_process|_electron|\.launch\(|mkdtemp/);
      expect(s, `${f}: the port and home of an installed app`).not.toMatch(/47831|DEFAULT_HOOK_PORT|homedir|REAL_HOME|REAL_SHELL/);
    }
  });

  it('every script that starts the app looks at the build and opens a sandbox for it', () => {
    const scripts = readdirSync(join(root, 'scripts')).filter((f) => f.endsWith('.mjs') && /electron\.launch\(|AGENT_OFFICE_E2E=1/.test(text(`scripts/${f}`)));
    expect(scripts).toEqual(expect.arrayContaining(['perf-check.mjs', 'smoke-packaged.mjs', 'soak.mjs', 'visual-baseline.mjs']));
    for (const f of scripts) {
      const s = text(`scripts/${f}`);
      // the lock-screen probe opens a window of its own, not the app
      const own = f === 'lock-probe.mjs' && /'lib', 'lock-probe', 'main\.cjs'\), '--no-sandbox'/.test(s) && !/args: \[ROOT/.test(s);
      const looks = own ? 0 : s.search(/^\s*(needBuild\(ROOT\)|needBuild\(root\)|needTestable\(exe, extra\));/m);
      expect(looks, `${f}: looks at the build`).toBeGreaterThan(-1);
      expect(s.search(/await openSandbox\(/), `${f}: before it makes anything`).toBeGreaterThan(looks);
      expect(s, f).not.toMatch(/Object\.entries\(process\.env\)|mkdtemp/);
    }
  });
});
