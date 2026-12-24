/** The park as v0.1.0 had it, for the rows that compare with it. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { buildRenderer, OUT, ROOT } from '../lib.mjs';

/** the commit v0.1.0 of the park was made from: the tag of that name belongs to the program it comes from */
const BEFORE = '78cec84';
/** its renderer, built once into the ignored folder @returns {Promise<string>} */
export async function before() {
  const [src, dir] = [join(OUT, 'v010-src'), join(OUT, 'v010')];
  if (existsSync(join(dir, 'index.html'))) return dir;
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const tar = join(OUT, 'v010.tar');
  execFileSync('git', ['archive', '--format=tar', '-o', tar, BEFORE, 'src', 'resources', 'package.json', 'electron.vite.config.ts', 'tsconfig.json', 'tsconfig.web.json', 'tsconfig.node.json'], { cwd: ROOT });
  execFileSync('tar', ['-xf', 'v010.tar', '-C', 'v010-src'], { cwd: OUT });
  rmSync(tar);
  await buildRenderer(src, dir);
  return dir;
}
