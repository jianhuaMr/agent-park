/**
 * Loads the park's simulation from a source folder as it is, without a build: the types are taken
 * off in memory, nothing is written. `await loadPark(folder)`; the folder is only read.
 */
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('.') && context.parentURL?.endsWith('.ts')) {
      const at = fileURLToPath(new URL(spec, context.parentURL));
      for (const p of [`${at}.ts`, join(at, 'index.ts')]) if (existsSync(p)) return { url: pathToFileURL(p).href, format: 'module', shortCircuit: true };
    }
    // the short names of the project (tsconfig): only what the main process shares, in the nearest folder
    // upwards that has it. The work copy itself may lie below a folder called src
    if (spec.startsWith('@shared/') && context.parentURL?.startsWith('file:')) {
      for (let at = dirname(fileURLToPath(context.parentURL)); at !== dirname(at); at = dirname(at)) {
        const p = join(at, 'src', 'shared', `${spec.slice(8)}.ts`);
        if (existsSync(p)) return { url: pathToFileURL(p).href, format: 'module', shortCircuit: true };
      }
    }
    return next(spec, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url, context);
    return { format: 'module', shortCircuit: true, source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }) };
  }
});

/** @param {string} root a work copy of the repository */
export async function loadPark(root) {
  /** @param {string} f */
  const get = (f) => import(pathToFileURL(join(root, 'src', 'renderer', 'src', 'engine', f)).href);
  const [sim, map, person, math, presence, path, gait] = await Promise.all(['park/sim/sim.ts', 'park/world/map.ts', 'park/art/person.ts', 'park/render/math.ts', 'sim/presence.ts', 'park/world/path.ts', 'park/sim/gait.ts'].map(get));
  return { ...math, ...path, ...gait, ...person, ...map, ...presence, ...sim };
}
