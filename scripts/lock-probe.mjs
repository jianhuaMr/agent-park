#!/usr/bin/env node
/**
 * Can window tests run on this screen right now? It may be locked, or its display asleep.
 *
 *   node scripts/lock-probe.mjs --open-a-window
 *
 * Opens one small window of its own, through the same Playwright and Electron as tests/e2e, and finds out
 * in less than a minute whether it is painted, can be pictured, and hears mouse and keys. When the first
 * one falls short a second one follows with scripts/lib/no-occlusion.cjs, one after the other. Nothing of
 * Agent Park is started or touched: own temp folder, own home (scripts/lib/app-sandbox.mjs), and only the
 * process started here is ended, also after Ctrl+C or when something hangs.
 *
 * Last line: `VERDICT <word>`; the exit code says the same.
 *   0  ALL         run the window tests
 *   10 SWITCH      run them with AGENT_PARK_E2E_NO_OCCLUSION=1
 *   20 NO-PICTURE  windows live, but pictures of them do not come: tests that take some will fail
 *   30 STOP        no window tests now
 *   40 STOP        the probe did not end in time, was interrupted, or failed itself
 *   2              nothing was started
 * All it saw is in artifacts/lock-probe.result.json. It says whether the screen was locked: an ALL from an
 * open screen says nothing about a locked one.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeRun, endProcess, killTree, makeRoot, newRunId, openSandbox, removeRoot, RUN_SWITCH } from './lib/app-sandbox.mjs';
import { askAgain, listen, look, paints, verdictOf, within } from './lib/lock-probe/look.mjs';

/** @typedef {import('./lib/lock-probe/look.mjs').Round} Round */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RESULT = join(ROOT, 'artifacts', 'lock-probe.result.json');
/** ms for all of it, whatever the steps below wait for; what is left of the minute is for tidying up */
const LIMIT = 45_000;

if (!process.argv.includes('--open-a-window')) {
  console.error('This opens a small window for a few seconds. To let it: node scripts/lock-probe.mjs --open-a-window');
  process.exit(2);
}

const run = newRunId();
const root = makeRoot('probe');
/** @type {import('node:child_process').ChildProcess | undefined} */
let child;
/** Playwright is starting one whose process is not known yet */
let starting = false;
/** @type {Round[]} */
const rounds = [];
const began = Date.now();
let over = false;

/** @param {number} code @param {string} word @param {string} why @param {string} [needs] */
function finish(code, word, why, needs = '') {
  if (over) return;
  over = true;
  if (child) killTree(child);
  if (starting) closeRun(run);
  if (!removeRoot(root)) console.error(`left behind: ${root}`);
  const facts = rounds.map((r) => r.facts).find((f) => f && !('error' in f));
  const session = facts && 'session' in facts ? facts.session : 'unknown';
  const result = { at: new Date(began).toISOString(), seconds: Math.round((Date.now() - began) / 100) / 10, session, verdict: word, code, needs, why, rounds };
  const text = `${JSON.stringify(result, null, 2)}\n`;
  console.log(text);
  try {
    mkdirSync(dirname(RESULT), { recursive: true });
    writeFileSync(RESULT, text);
  } catch (err) {
    console.error(`the result could not be written: ${String(err)}`);
  }
  console.log(`screen: ${session === 'locked' ? 'locked' : `not locked (${session})`}`);
  console.log(`VERDICT ${word}: ${why}${needs ? ` (${needs})` : ''}`);
  process.exit(code);
}
setTimeout(() => finish(40, 'STOP', `the probe did not end within ${LIMIT / 1000} s`), LIMIT);
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) process.on(signal, () => finish(40, 'STOP', 'interrupted'));
process.on('unhandledRejection', (err) => finish(40, 'STOP', `the probe failed: ${String(err).split('\n')[0]}`));

/** different colours in a PNG, counted by the little app @param {import('@playwright/test').ElectronApplication} app @param {string} png base64 */
const coloursOf = (app, png) =>
  app.evaluate(({ nativeImage }, s) => {
    const d = nativeImage.createFromBuffer(Buffer.from(s, 'base64')).toBitmap();
    const all = new Set();
    for (let i = 0; i + 3 < d.length; i += 4 * 31) all.add(((Number(d[i]) >> 3) << 10) | ((Number(d[i + 1]) >> 3) << 5) | (Number(d[i + 2]) >> 3));
    return all.size;
  }, png);

/** @param {string} name @param {boolean} noOcclusion @returns {Promise<Round>} */
async function round(name, noOcclusion) {
  /** @type {Round} */
  const out = { name, noOcclusion };
  const { _electron: electron } = await import('@playwright/test');
  const home = join(root, noOcclusion ? 'second' : 'first');
  const { env } = await openSandbox(home);
  starting = true;
  const app = await electron.launch({
    args: [...(noOcclusion ? ['-r', join(ROOT, 'scripts', 'lib', 'no-occlusion.cjs')] : []), join(ROOT, 'scripts', 'lib', 'lock-probe', 'main.cjs'), '--no-sandbox', `${RUN_SWITCH}${run}`],
    cwd: ROOT,
    env,
    timeout: 10_000
  });
  const own = (child = app.process());
  starting = false;
  try {
    const page = await app.firstWindow({ timeout: 6_000 });
    await page.waitForLoadState('load', { timeout: 3_000 });
    await new Promise((r) => setTimeout(r, 700));
    out.facts = await within(2_000, () => app.evaluate(() => /** @type {any} */ (globalThis).__probe.facts()));
    out.painted = await within(4_000, () => look(page, 1_500));
    // nothing is painted: every picture and click below would only be waited for in vain
    if (!paints(out)) return out;
    out.screenshot = await within(4_000, async () => coloursOf(app, (await page.screenshot({ timeout: 3_500 })).toString('base64')));
    out.capture = await within(4_000, async () =>
      coloursOf(app, await app.evaluate(async () => /** @type {string} */ ((await /** @type {any} */ (globalThis).__probe.window.webContents.capturePage()).toPNG().toString('base64'))))
    );
    out.heard = await within(4_000, () => listen(page));
    // unlike the mouse above it waits until the thing stands still for two pictures, as most tests do
    out.clicked = await within(3_000, async () => {
      await page.locator('#c').click({ timeout: 2_500 });
      return /** @type {const} */ (true);
    });
    return out;
  } catch (err) {
    out.error = String(err instanceof Error ? err.message : err).split('\n')[0] ?? 'failed';
    return out;
  } finally {
    const how = await endProcess(own, () => app.close(), 3_000);
    if (how !== 'stuck') child = undefined;
  }
}

try {
  const first = await round('as the tests are', false);
  rounds.push(first);
  if (askAgain(first)) rounds.push(await round('without occlusion', true));
  const v = verdictOf(rounds);
  finish(v.code, v.word, v.why, v.needs);
} catch (err) {
  finish(40, 'STOP', `the probe failed: ${String(err instanceof Error ? err.message : err).split('\n')[0]}`);
}
