#!/usr/bin/env node
/**
 * Where the memory of the app goes (not part of CI): starts the BUILT app (out/) in E2E mode with folders of
 * its own, fills the park with made-up sessions, waits until it is quiet, and takes it apart:
 *
 *   - every process: working set, and what is its own (Linux: RssAnon; Windows: privateBytes)
 *   - what Chromium's own accounting (memory-infra) says each of them holds, by kind: v8, blink_gc,
 *     malloc, canvas, gpu, cc … The kinds overlap where one stands in another, so they do not add up
 *   - what the park has on the card, counted from its own WebGL calls: buffers of the picture, models
 *     (points and indices), and the canvases of each page with their size
 *
 * Usage (after `npm run build`):
 *   node scripts/memory-check.mjs [--people 15] [--size 1424x861] [--scale 1] [--wait 20] [--widget] [--software] [--hidden] [--dir <work copy>] [--json <file>]
 *   xvfb-run -a -s "-screen 0 2600x1500x24" node scripts/memory-check.mjs --software   # Linux without a display and a card
 *
 * --software: painted by the processor (where there is no graphics card). What a real card holds then lies in
 * the memory of the GPU process instead: compare numbers of the same machine and the same switches only.
 * --hidden: the main window is put away first, and 40 s pass.
 * Limits: none. It prints; docs/SOAK.md says what has been found with it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { _electron as electron } from '@playwright/test';
import { endProcess, makeRoot, needBuild, openSandbox, removeRoot } from './lib/app-sandbox.mjs';
import { dumpKinds, glMegabytes, graphicsBytes, WATCH_GL } from './lib/memory-parts.mjs';
import { privateKB } from './lib/soak-stats.mjs';

const { values: v } = parseArgs({
  options: {
    people: { type: 'string', default: '15' },
    size: { type: 'string', default: '1424x861' },
    scale: { type: 'string', default: '1' },
    wait: { type: 'string', default: '20' },
    widget: { type: 'boolean', default: false },
    software: { type: 'boolean', default: false },
    hidden: { type: 'boolean', default: false },
    dir: { type: 'string', default: resolve(fileURLToPath(import.meta.url), '../..') },
    json: { type: 'string' }
  }
});
const ROOT = resolve(v.dir);
const PEOPLE = Math.max(0, Math.min(40, Number(v.people) || 0));
const [W = 1424, H = 861] = v.size.split('x').map(Number);
/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** @param {number} n */
const mb = (n) => Math.round(n * 10) / 10;

/** made-up sessions as Claude Code writes them: one prompt, and a command that goes on @param {string} dir @param {number} i */
function session(dir, i) {
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  const cwd = join(dir, `project-${i % 4}`);
  const base = { sessionId: id, cwd, version: '2.1.80', gitBranch: 'main', isSidechain: false, userType: 'external' };
  const t = (/** @type {number} */ ago) => new Date(Date.now() - ago).toISOString();
  const lines = [
    { ...base, type: 'user', uuid: `u${i}`, parentUuid: null, timestamp: t(4000), message: { role: 'user', content: `Task ${i}` } },
    { ...base, type: 'assistant', uuid: `a${i}`, parentUuid: `u${i}`, timestamp: t(2000), message: { id: `m${i}`, role: 'assistant', model: 'claude-sonnet', content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: 'npm test' } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } } }
  ];
  const folder = join(dir, 'projects', `project-${i % 4}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${id}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
}

/** Chromium's own accounting, of every process at one moment @param {import('@playwright/test').Page} page */
async function accounting(page) {
  const cdp = await app.context().newCDPSession(page);
  /** @type {any[]} */
  const events = [];
  cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: {} } });
  await cdp.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' });
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();
  return { traceEvents: events };
}

needBuild(ROOT);
const tmp = makeRoot('memory');
const { userData, claude, env } = await openSandbox(tmp);
writeFileSync(
  join(userData, 'settings.json'),
  JSON.stringify({ onboardingDone: true, demoMode: 'off', locale: 'zh-CN', ...(v.widget ? { widget: { enabled: true, alwaysOnTop: true, clickThrough: true, scale: 2, form: 'office', placed: true, placement: { anchor: 'bottom-right', offsetX: 16, offsetY: 16 }, awayDigest: true } } : {}) })
);
const app = await electron.launch({
  args: [ROOT, '--no-sandbox', '--enable-precise-memory-info', `--force-device-scale-factor=${v.scale}`, ...(v.software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])],
  cwd: ROOT,
  env
});

try {
  await app.context().addInitScript(WATCH_GL);
  const isWidget = (/** @type {import('@playwright/test').Page} */ p) => /widget\.html/.test(p.url());
  let main = app.windows().find((p) => !isWidget(p));
  while (!main) {
    await app.waitForEvent('window');
    main = app.windows().find((p) => !isWidget(p));
  }
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    const win = BrowserWindow.getAllWindows().find((b) => /index\.html/.test(b.webContents.getURL()));
    win?.setContentSize(/** @type {number} */ (w), /** @type {number} */ (h));
  }, [W, H]);
  await main.locator('[data-ready="true"]').waitFor({ timeout: 60_000 });
  // the pages again, with every call to the card watched from the first one on
  for (const p of app.windows()) await p.reload();
  await main.locator('[data-ready="true"]').waitFor({ timeout: 60_000 });
  await sleep(2000);
  for (let i = 0; i < PEOPLE; i++) session(claude, i);
  await sleep(Math.max(1, Number(v.wait) || 20) * 1000);

  if (v.hidden) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((b) => /index\.html/.test(b.webContents.getURL()))?.hide());
    // Playwright keeps every page "visible"; this one is told what it would hear without it
    await main.evaluate(() => {
      const { document: d } = /** @type {any} */ (globalThis);
      Object.defineProperty(d, 'hidden', { configurable: true, get: () => true });
      d.dispatchEvent(new Event('visibilitychange'));
    });
    await sleep(40_000);
  }

  const metrics = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ type: m.type, name: m.name ?? '', pid: m.pid, ws: m.memory.workingSetSize, privateBytes: m.memory.privateBytes })));
  const names = new Map(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((b) => /** @type {[number, string]} */ ([b.webContents.getOSProcessId(), /widget/.test(b.webContents.getURL()) ? 'widget page' : 'main page']))));
  const kinds = dumpKinds(await accounting(main));

  /** @type {Record<string, unknown>[]} */
  const processes = metrics.map((m) => {
    let status = null;
    try {
      status = process.platform === 'linux' ? readFileSync(`/proc/${m.pid}/status`, 'utf8') : null;
    } catch {
      /* gone meanwhile */
    }
    const own = privateKB(process.platform, m, status);
    return { what: names.get(m.pid) ?? (m.name || m.type), workingSetMB: mb(m.ws / 1024), ownMB: own === null ? null : mb(own / 1024), kinds: kinds[m.pid] ?? {} };
  });
  const pages = [];
  for (const p of app.windows()) {
    const seen = await p.evaluate(() => {
      const g = /** @type {any} */ (globalThis);
      return {
        gl: g.__gl ? g.__gl() : null,
        heap: /** @type {any} */ (performance).memory?.usedJSHeapSize ?? 0,
        canvases: (g.__canvases ? g.__canvases() : []),
        engine: (g.__aoEngine ?? g.__aoWidgetEngine)?.debugState?.() ?? null
      };
    });
    pages.push({ page: isWidget(p) ? 'widget page' : 'main page', heapMB: mb(seen.heap / 1048576), canvases: seen.canvases, card: seen.gl && glMegabytes(seen.gl), cardMB: seen.gl && mb(graphicsBytes(seen.gl) / 1048576), engine: seen.engine });
  }

  const total = metrics.reduce((n, m) => n + m.ws / 1024, 0);
  const own = processes.reduce((n, p) => n + Number(p.ownMB ?? 0), 0);
  console.log(`${PEOPLE} people, ${W}x${H} at ${v.scale}${v.widget ? ', with the widget' : ''}${v.hidden ? ', the main window put away' : ''}${v.software ? ', painted in software' : ''} (${process.platform})`);
  console.log(`all processes: working set ${mb(total)} MB, their own ${processes.some((p) => p.ownMB === null) ? '-' : `${mb(own)} MB`}\n`);
  for (const p of processes) {
    console.log(`${String(p.what).padEnd(28)} working set ${String(p.workingSetMB).padStart(6)} MB   own ${String(p.ownMB ?? '-').padStart(6)} MB`);
    const parts = Object.entries(/** @type {Record<string, number>} */ (p.kinds)).filter(([, n]) => n >= 1);
    if (parts.length) console.log(`    ${parts.sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${mb(n)}`).join(', ')}`);
  }
  for (const p of pages) {
    console.log(`\n${p.page}: JS heap ${p.heapMB} MB, on the card ${p.cardMB ?? '-'} MB`);
    for (const [k, n] of Object.entries(p.card ?? {})) if (n >= 0.1) console.log(`    ${k.padEnd(58)} ${String(mb(n)).padStart(7)} MB`);
    const all = p.canvases.reduce((/** @type {number} */ n, /** @type {{ w: number, h: number }} */ c) => n + c.w * c.h * 4, 0) / 1048576;
    console.log(`    canvases: ${p.canvases.length}, ${mb(all)} MB of pixels: ${p.canvases.sort((/** @type {any} */ a, /** @type {any} */ b) => b.w * b.h - a.w * a.h).slice(0, 8).map((/** @type {any} */ c) => `${c.w}x${c.h}${c.kind ? ` ${c.kind}` : ''}`).join(', ')}`);
  }
  if (v.json) writeFileSync(v.json, JSON.stringify({ people: PEOPLE, size: [W, H], scale: Number(v.scale), platform: process.platform, software: v.software, hidden: v.hidden, workingSetMB: mb(total), ownMB: mb(own), processes, pages }, null, 2));
} finally {
  await endProcess(app.process(), () => app.close());
  if (!removeRoot(tmp)) console.error(`left behind: ${tmp}`);
}
