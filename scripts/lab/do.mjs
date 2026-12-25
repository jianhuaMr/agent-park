#!/usr/bin/env node
/**
 * Runs a snippet in the app that `open.mjs` holds open and prints what it returns:
 *   node scripts/lab/do.mjs scripts/lab/checks/quiet.js [seconds, 60]
 *   echo "return await page.title()" | node scripts/lab/do.mjs -
 * The snippet is the body of an async function (app, page, session, S, logs, errors, OUT, fs); 'QUIT' closes the app.
 * Leaves with 1 when it threw, when it says { ok: false }, and when no answer came.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAB } from './lib.mjs';

const [file = '-', seconds = '60'] = process.argv.slice(2);
const name = `${Date.now()}-${process.pid}.js`;
const cmd = join(LAB, 'cmd', name);
if (!existsSync(join(LAB, 'cmd'))) {
  console.error('nothing is open: node scripts/lab/open.mjs');
  process.exit(1);
}
writeFileSync(cmd + '.new', readFileSync(file === '-' ? 0 : file, 'utf8'));
renameSync(cmd + '.new', cmd);
const out = join(LAB, 'out', name + '.txt');
const end = Date.now() + Number(seconds) * 1000;
while (!existsSync(out)) {
  if (Date.now() > end) {
    console.error(`no answer within ${seconds} s`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 100));
}
const said = readFileSync(out, 'utf8');
console.log(said);
if (said.startsWith('ERR ') || /^\s*"ok": false/m.test(said)) process.exitCode = 1;
