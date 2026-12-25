#!/usr/bin/env node
/**
 * Window tests in a container, so that no window opens on this computer:
 *   node scripts/lab/e2e-docker.mjs [--unit] [playwright arguments, e.g. tests/e2e/watching.spec.ts]
 * It takes the files as they are now, committed or not. There is no graphics card in it: numbers of how fast or
 * smooth something is say nothing there (scripts/turn-check does that), whether it is right does.
 * DOCKER_HOST says which Docker. What the failed ones left is in artifacts/e2e-docker.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const unit = args.includes('--unit');
const rest = args.filter((a) => a !== '--unit');
const quote = (/** @type {string} */ a) => `'${a.replaceAll("'", `'\\''`)}'`;

const parts = ['package.json', 'package-lock.json', 'scripts/lab/Dockerfile'];
const hash = createHash('sha256');
for (const f of parts) hash.update(readFileSync(join(REPO, f)));
const image = `agent-park-e2e:${hash.digest('hex').slice(0, 12)}`;

/**
 * `files` as a tar to the input of a program; its exit code
 * @param {string[]} files
 * @param {string} cmd
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
const pipe = (files, cmd, argv) =>
  new Promise((done) => {
    const tar = spawn('tar', ['--no-xattrs', '-cf', '-', '-C', REPO, '--null', '-T', '-'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, COPYFILE_DISABLE: '1' } });
    const to = spawn(cmd, argv, { stdio: ['pipe', 'inherit', 'inherit'] });
    tar.stdout.pipe(to.stdin);
    to.stdin.on('error', () => {});
    tar.stdin.end(files.join('\0') + '\0');
    to.on('error', (e) => (console.error(String(e)), done(1)));
    to.on('close', (code) => done(code ?? 1));
  });

if (spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status !== 0) {
  console.log(`[lab] ${image} is made; that is needed once for these packages`);
  if (await pipe(parts, 'docker', ['build', '-t', image, '-f', 'scripts/lab/Dockerfile', '-'])) process.exit(1);
}

const listed = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 });
const files = listed.stdout.split('\0').filter((f) => f && existsSync(join(REPO, f)));
const name = `agent-park-e2e-${process.pid}`;
const steps = [
  'tar xf -',
  ...(unit ? ['npm test'] : []),
  'npm run build',
  `xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:e2e -- --no-build --trace off ${rest.map(quote).join(' ')}`
];
// CI: WebGL is drawn by the processor, and what failed is tried once more
const code = await pipe(files, 'docker', ['run', '-i', '--name', name, '--init', '--shm-size', '1g', '-e', 'CI=1', image, 'bash', '-c', steps.join(' && ')]);
if (code) {
  const out = join(REPO, 'artifacts', 'e2e-docker');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  spawnSync('docker', ['cp', `${name}:/home/node/park/test-results/.`, out], { stdio: 'ignore' });
}
spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
process.exit(code);
