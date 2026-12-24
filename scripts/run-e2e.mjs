#!/usr/bin/env node
/**
 * E2E runner: `npm run test:e2e [-- <playwright test args>]`
 *
 *  1. builds the app (`electron-vite build`) unless `--no-build` or E2E_SKIP_BUILD=1, and refuses a build
 *     in out/ that does not keep away from an installed app (an older one that was left there)
 *  2. runs `playwright test` (config: playwright.config.ts, specs: tests/e2e)
 *  3. on Linux without $DISPLAY, wraps it in `xvfb-run -a` with a 1920x1080x24 screen
 *  4. ends what the tests have left open: only programs with the mark of this very run
 *
 * An app installed on this computer is not touched: scripts/lib/app-sandbox.mjs.
 * A run that was broken off from outside: `node scripts/run-e2e.mjs --close <id>` with the id it printed first.
 *
 * For all tests of a run: AGENT_PARK_E2E_SCALE=1.25 (scale factor of the display),
 * AGENT_PARK_E2E_NO_OCCLUSION=1 (when scripts/lock-probe.mjs says SWITCH).
 *
 * Examples:
 *   npm run test:e2e
 *   npm run test:e2e -- --no-build --grep boots
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeRun, isRunId, needBuild, newRunId } from './lib/app-sandbox.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const argv = process.argv.slice(2);
if (argv[0] === '--close') {
  const id = argv[1];
  if (!isRunId(id)) {
    console.error('[e2e] --close needs the id a run printed at its start');
    process.exit(2);
  }
  console.log(`[e2e] ${closeRun(id)} programs of run ${id} were still open and are ended`);
  process.exit(0);
}

const noBuild = argv.includes('--no-build') || process.env.E2E_SKIP_BUILD === '1';
const pwArgs = argv.filter((a) => a !== '--no-build');

/**
 * @param {string} cmd
 * @param {string[]} args
 * @returns {number}
 */
function run(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: process.env });
  if (res.error) {
    console.error(`[e2e] failed to start ${cmd}: ${res.error.message}`);
    return 1;
  }
  return res.status ?? 1;
}

if (!noBuild) {
  const evBin = join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js');
  const code = run(process.execPath, [evBin, 'build']);
  if (code !== 0) process.exit(code);
}

// (a list of the tests starts nothing)
if (!argv.includes('--list')) {
  try {
    needBuild(root);
  } catch (err) {
    console.error(`[e2e] ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  }
}

const pwCli = require.resolve('@playwright/test/cli');
const id = newRunId();
process.env.AGENT_PARK_E2E_RUN = id;
console.log(`[e2e] run ${id}`);
const testCmd = [process.execPath, pwCli, 'test', ...pwArgs];

const needsXvfb = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
let status;
if (needsXvfb) {
  const xvfb = ['/usr/bin/xvfb-run', '/usr/local/bin/xvfb-run'].find((p) => existsSync(p)) ?? 'xvfb-run';
  status = run(xvfb, ['-a', '-s', '-screen 0 1920x1080x24', ...testCmd]);
} else {
  const [cmd, ...args] = testCmd;
  status = run(/** @type {string} */ (cmd), args);
}
const left = argv.includes('--list') ? 0 : closeRun(id);
if (left > 0) console.error(`[e2e] ${left} programs of this run were still open and are ended`);
process.exit(status);
