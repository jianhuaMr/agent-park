#!/usr/bin/env node
/**
 * The turning island, judged from outside: docs/tasks/V011.md section D, number by number.
 *
 *   node scripts/turn-check/index.mjs                      build the renderer (into artifacts/) and judge it
 *   node scripts/turn-check/index.mjs --only pulls,flights one or more scenes: pulls flights direct
 *                                                          widget pictures life quiet weight guests
 *                                                          sweeps breaks homes still costs more large,
 *                                                          and what lives in the park (park/): alive flags
 *                                                          handle steps things me greets habits waits lifts
 *                                                          planes folders photo views look less; or single
 *                                                          rows of the park: --only lift.under,flag.size
 *   node scripts/turn-check/index.mjs --dir <folder>       a renderer that is built already
 *   node scripts/turn-check/index.mjs --source <folder>    another work copy: built from there (without
 *                                                          --dir), and its simulation is the one judged
 *   node scripts/turn-check/index.mjs --toy [bad]          the toy island (toy.js), or a spoilt one
 *
 * No window opens: a headless browser on the real graphics card, moved by real mouse and key events.
 * Movement is judged on a clock of the rig's own (the same on a busy machine), the cost of a frame in
 * real time. `selftest.mjs` proves that each kind of bad island is caught. Limits: limits.mjs, park/rows.mjs.
 * Ends with 1 on any miss, also on anything that could not be measured.
 * Leaves artifacts/v011/turn-check/run/: neighbouring frames of a turn, every frame of the first drag.
 */
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { browser, buildRenderer, HERE, OUT, ROOT, serve } from './lib.mjs';
import { ROWS as PARK } from './park/rows.mjs';
import { judge, ROWS, table } from './run.mjs';

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: { only: { type: 'string' }, dir: { type: 'string' }, source: { type: 'string', default: ROOT }, toy: { type: 'boolean', default: false }, out: { type: 'string', default: join(OUT, 'run') } }
});
const source = resolve(v.source);
const scenes = v.only ? v.only.split(',') : Object.keys(ROWS);
let dir = resolve(v.dir ?? join(OUT, 'build'));
if (v.toy) dir = HERE;
else if (!v.dir) await buildRenderer(source, dir);

const site = await serve(dir);
const b = await browser();
let missed = 1;
try {
  const page = await b.newPage();
  const card = await page.evaluate(`(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'none'; })()`);
  await page.close();
  console.log(`graphics card: ${card}`);
  if (/swiftshader|basic render|llvmpipe|none/i.test(String(card))) console.log('this is no real graphics card: the costs below say nothing');
  const at = v.toy
    ? { main: `${site.url}/toy.html?bad=${positionals[0] ?? ''}` }
    : { main: `${site.url}/index.html?e2e=1&freeze=1`, widget: `${site.url}/widget.html?e2e=1&mock=w5&form=office`, empty: `${site.url}/index.html?e2e=1&freeze=1&empty=1`, people: 15, site: site.url, root: source };
  const found = await judge(b, { ...at, scenes: v.toy ? scenes.filter((s) => s !== 'widget' && !(s in PARK)) : scenes, pictures: resolve(v.out), log: console.log });
  console.log(`\n${table(found)}`);
  missed = found.filter((f) => !f.ok).length;
  console.log(missed ? `\n${missed} of ${found.length} missed` : `\nall ${found.length} passed`);
} finally {
  await b.close();
  site.close();
}
process.exit(missed ? 1 : 0);
