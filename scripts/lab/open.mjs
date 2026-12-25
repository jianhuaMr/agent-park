#!/usr/bin/env node
/**
 * The built app, open for as long as this runs, with made-up sessions in a folder of its own: `node scripts/lab/open.mjs`
 * Snippets are run in it by `node scripts/lab/do.mjs`. One window; an installed app and real sessions are not touched.
 * AGENT_PARK_LAB: the folder for snippets and pictures (default: agent-park-lab in the temporary folder).
 */
import { createRequire } from 'node:module';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAB } from './lib.mjs';
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { _electron } = createRequire(REPO + '/package.json')('@playwright/test');
const { makeRoot, needBuild, openSandbox, removeRoot, endProcess } = await import('../lib/app-sandbox.mjs');
for (const d of ['cmd', 'out']) mkdirSync(join(LAB, d), { recursive: true });
for (const f of readdirSync(join(LAB, 'cmd'))) if (f.endsWith('.js')) renameSync(join(LAB, 'cmd', f), join(LAB, 'cmd', f + '.old'));
needBuild(REPO);
const root = makeRoot('lab');
const { userData, claude, env } = await openSandbox(root, {});
writeFileSync(join(userData, 'settings.json'), JSON.stringify({ onboardingDone: true, widgetEnabled: false, locale: 'zh-CN' }));
const sid = (/** @type {number} */ n) => `7a0e5e55-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`;
/**
 * @param {number} n
 * @param {string} cwd
 */
function session(n, cwd) {
  const id = sid(n), dir = join(claude, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  mkdirSync(dir, { recursive: true });
  let k = 0;
  const line = (/** @type {object} */ r, at = Date.now()) => appendFileSync(join(dir, id + '.jsonl'), JSON.stringify({ sessionId: id, cwd, version: '2.1.347', entrypoint: 'cli', uuid: 'u-' + n + '-' + ++k + '-' + at, timestamp: new Date(at).toISOString(), ...r }) + '\n');
  return {
    id,
    ask: (/** @type {string} */ t, /** @type {number=} */ at) => line({ type: 'user', message: { role: 'user', content: t } }, at),
    call(/** @type {string} */ name, /** @type {object} */ input, /** @type {string=} */ result, /** @type {number=} */ at) {
      const c = `toolu_${n}_${k}`;
      line({ type: 'assistant', message: { id: 'msg_' + c, role: 'assistant', model: 'claude-sonnet-4-5', content: [{ type: 'tool_use', id: c, name, input }] } }, at);
      if (result !== undefined) line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: c, content: result }] } }, at);
    },
    fail: (/** @type {string} */ t, /** @type {number=} */ at) => line({ type: 'assistant', isApiErrorMessage: true, message: { id: `msg_err_${k}`, role: 'assistant', model: '<synthetic>', stop_reason: 'stop_sequence', content: [{ type: 'text', text: t }] } }, at),
    finish(/** @type {string} */ t, /** @type {number=} */ at) {
      line({ type: 'assistant', message: { id: `msg_end_${k}`, role: 'assistant', model: 'claude-sonnet-4-5', stop_reason: 'end_turn', content: [{ type: 'text', text: t }] } }, at);
      line({ type: 'system', subtype: 'stop_hook_summary', hookCount: 0, hookInfos: [], hookErrors: [], preventedContinuation: false, stopReason: '', hasOutput: false, level: 'suggestion' }, at);
    }
  };
}
const app = await _electron.launch({ args: [REPO, '--no-sandbox'], cwd: REPO, env });
/** @type {string[]} */
const logs = [];
for (const s of [app.process().stdout, app.process().stderr]) s?.on('data', (/** @type {Buffer} */ c) => logs.push(String(c)));
await app.evaluate((/** @type {any} */ { clipboard }) => { try { clipboard.writeText = () => Promise.resolve(); } catch {} });
let page;
while (!(page = app.windows().find((/** @type {any} */ p) => /index\.html/.test(p.url())))) await new Promise((r) => setTimeout(r, 200));
/** @type {string[]} */
const errors = [];
page.on('pageerror', (/** @type {Error} */ e) => errors.push(String(e)));
page.on('console', (/** @type {any} */ m) => m.type() === 'error' && errors.push(m.text()));
/** @type {Record<string, any>} */
const S = {}; // kept between snippets; S.s: the sessions, `session(n, cwd)` makes one more; each can ask, call, fail and finish
const names = ['shop', 'shop', 'shop', 'lab', 'notes', 'notes', 'site', 'site'];
S.s = names.map((n, i) => session(i + 1, '/work/' + n));
S.s.forEach((/** @type {any} */ q, /** @type {number} */ i) => (q.ask('Made-up task ' + i), i % 2 ? q.call('Read', { file_path: '/work/a.md' }, 'ok') : q.call('Bash', { command: 'npm test' })));
console.log('ready; snippets and pictures:', LAB);
let stop = false;
app.process().on('exit', () => { console.log('app exited'); stop = true; });
while (!stop) {
  for (const f of readdirSync(join(LAB, 'cmd')).filter((x) => x.endsWith('.js')).sort()) {
    const p = join(LAB, 'cmd', f);
    const src = readFileSync(p, 'utf8');
    renameSync(p, p + '.done');
    let out;
    try {
      const fn = new (Object.getPrototypeOf(async function () {}).constructor)('app', 'page', 'session', 'S', 'logs', 'errors', 'OUT', 'fs', src);
      out = await fn(app, page, session, S, logs, errors, join(LAB, 'out'), { writeFileSync });
    } catch (e) { out = 'ERR ' + (e instanceof Error ? e.stack : e); }
    if (out === 'QUIT') { stop = true; out = 'bye'; }
    writeFileSync(join(LAB, 'out', f + '.tmp'), typeof out === 'string' ? out : JSON.stringify(out ?? null, null, 1));
    renameSync(join(LAB, 'out', f + '.tmp'), join(LAB, 'out', f + '.txt'));
  }
  await new Promise((r) => setTimeout(r, 100));
}
await endProcess(app.process(), () => app.close().catch(() => {}));
removeRoot(root);
