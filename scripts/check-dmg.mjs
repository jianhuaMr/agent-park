#!/usr/bin/env node
/**
 * Checks disk images for macOS the way somebody uses them (macOS only): the image is whole and opens,
 * holds the app beside a link to the Applications folder, the app is copied out and the image closed;
 * the copy has this version, the architecture its file name says and an ad-hoc signature that holds
 * (verify-mac-app.mjs). A copy this machine can run by itself is started once with the demo people and
 * closed again, isolated as always (smoke-packaged.mjs).
 *
 *   node scripts/check-dmg.mjs <image.dmg>... [--seconds <n>] [--shots <folder>]
 *
 * Exit code 0: all of them are fine; 1: one is not; 2: wrong use.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NO_PARK, resolveExecutable } from './smoke-packaged.mjs';
import { hasNativeSlice } from './verify-mac-app.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** as scripts/check-installer.ps1: a machine without a graphics card draws in software */
const SOFT = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/**
 * @param {string[]} argv
 * @returns {{ images: string[], seconds: number, shots?: string }}
 */
export function parseArgs(argv) {
  /** @type {string[]} */
  const images = [];
  let seconds = 25;
  /** @type {string | undefined} */
  let shots;
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i]);
    if (a === '--seconds') {
      seconds = Number(argv[++i]);
      if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('--seconds needs a positive number');
    } else if (a === '--shots') {
      shots = argv[++i];
      if (!shots || shots.startsWith('--')) throw new Error('--shots needs a folder');
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else images.push(a);
  }
  if (!images.length) throw new Error('usage: node scripts/check-dmg.mjs <image.dmg>... [--seconds <n>] [--shots <folder>]');
  return { images, seconds, ...(shots ? { shots } : {}) };
}

/**
 * What the file name promises: `Agent-Park-<version>-mac-<arch>.dmg` (electron-builder.yml).
 * @param {string} file
 * @returns {{ version: string, arch: 'arm64' | 'x64' } | null}
 */
export function promised(file) {
  const m = /^Agent-Park-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)-mac-(arm64|x64)\.dmg$/.exec(basename(file));
  return m ? { version: /** @type {string} */ (m[1]), arch: /** @type {'arm64' | 'x64'} */ (m[2]) } : null;
}

/**
 * What is wrong with an open image: one app, and beside it the link it is dragged to.
 * @param {{ name: string, link?: string }[]} entries
 * @returns {string[]}
 */
export function contentProblems(entries) {
  /** @type {string[]} */
  const problems = [];
  const apps = entries.filter((e) => e.name.endsWith('.app')).map((e) => e.name);
  if (apps.length !== 1 || apps[0] !== 'Agent Park.app') problems.push(`apps in the image: ${apps.join(', ') || 'none'}, expected Agent Park.app`);
  if (!entries.some((e) => e.link === '/Applications')) problems.push('no link to /Applications in the image');
  // `.background`, `.VolumeIcon.icns` and what the system puts there are hidden
  const other = entries.filter((e) => !e.name.startsWith('.') && !e.name.endsWith('.app') && e.link !== '/Applications').map((e) => e.name);
  if (other.length) problems.push(`something else in the image: ${other.join(', ')}`);
  return problems;
}

/** @param {string} s */
const log = (s) => console.log(`[check-dmg] ${s}`);

/**
 * @param {string} cmd
 * @param {string[]} args
 * @returns {string} what it wrote
 */
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Error(`${cmd} ${args[0]}: ${r.error?.message ?? (r.stderr.trim() || `code ${r.status}`)}`);
  return r.stdout;
}

/**
 * One of this folder's scripts, its output in this log.
 * @param {string} script
 * @param {string[]} args
 * @returns {number | null}
 */
const own = (script, args) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { stdio: 'inherit' }).status;

/**
 * @param {string} image
 * @param {{ seconds: number, shots?: string }} opts
 */
function check(image, { seconds, shots }) {
  const name = promised(image);
  if (!name) throw new Error('not named Agent-Park-<version>-mac-<arm64|x64>.dmg');
  const version = /** @type {{ version: string }} */ (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))).version;
  if (name.version !== version) throw new Error(`the name says ${name.version}, package.json says ${version}`);
  run('hdiutil', ['verify', '-quiet', image]);

  const temp = mkdtempSync(join(tmpdir(), 'agent-park-dmg-'));
  const volume = join(temp, 'volume');
  const app = join(temp, 'Agent Park.app');
  try {
    mkdirSync(volume);
    run('hdiutil', ['attach', image, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', volume]);
    try {
      const entries = readdirSync(volume).map((n) => (lstatSync(join(volume, n)).isSymbolicLink() ? { name: n, link: readlinkSync(join(volume, n)) } : { name: n }));
      log(`in the image: ${entries.map((e) => e.name).join(', ')}`);
      const problems = contentProblems(entries);
      if (problems.length) throw new Error(problems.join('; '));
      run('ditto', [join(volume, 'Agent Park.app'), app]);
    } finally {
      // busy for a moment after the copy now and then
      if (spawnSync('hdiutil', ['detach', volume, '-quiet']).status !== 0) run('hdiutil', ['detach', volume, '-force']);
    }
    const inside = run('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents', 'Info.plist')]).trim();
    if (inside !== version) throw new Error(`the app says version ${inside}, expected ${version}`);
    const slices = run('lipo', ['-archs', resolveExecutable(app)]).trim().split(/\s+/);
    if (slices.length !== 1 || !hasNativeSlice(slices, name.arch)) throw new Error(`the app is for ${slices.join(', ')}, its name says ${name.arch}`);
    if (own('verify-mac-app.mjs', [app]) !== 0) throw new Error('its signature or Info.plist is not as it must be');

    if (!hasNativeSlice(slices, process.arch)) {
      log(`${basename(image)}: not started, this machine is ${process.arch}`);
      return;
    }
    const start = (/** @type {string[]} */ extra) => {
      const pictures = shots ? ['--shot', join(shots, 'app.png'), '--desktop-shot', join(shots, 'screen.png')] : [];
      return own('smoke-packaged.mjs', [app, '--demo', '--park', '--seconds', String(seconds), ...pictures, ...(extra.length ? ['--', ...extra] : [])]);
    };
    let code = start([]);
    if (code === NO_PARK) {
      log('this machine has no usable WebGL 2 of its own: again with software WebGL');
      code = start(SOFT);
    }
    if (code !== 0) throw new Error('the app does not start and draw the park');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
    if (process.platform !== 'darwin') throw new Error('disk images can only be opened on macOS');
    for (const image of opts.images) if (!existsSync(image)) throw new Error(`not found: ${image}`);
  } catch (err) {
    console.error(`[check-dmg] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  let bad = 0;
  for (const image of opts.images) {
    try {
      check(resolve(image), opts);
      log(`OK: ${basename(image)}`);
    } catch (err) {
      bad++;
      console.error(`[check-dmg] FAILED: ${basename(image)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  process.exit(bad ? 1 : 0);
}
