/**
 * Parts of the park whose window tests were written before the window offered them. All of them are
 * there since v0.1.1, so nothing is skipped now. A test asks `test.info().skip(notWired('…') !== '',
 * notWired('…'))`: the sources themselves say whether the part is there
 * (tests/unit/scripts/wired.test.ts), and it waits with a reason if they do not.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RENDERER = resolve(import.meta.dirname, '../../src/renderer/src');

interface Part {
  /** file or folder below src/renderer/src */
  where: string;
  /** this in the code (comments do not count): the part is wired */
  sign: RegExp;
  waits: string;
}

export const PARTS = {
  walking: { where: 'engine/park/engine.ts', sign: /\bsim\.walkMe\(/, waits: 'a click on the ground does not send me there yet (V011 B1): engine.ts does not call sim.walkMe' },
  lifting: { where: 'engine/park/engine.ts', sign: /\bsim\.lift\(/, waits: 'a person cannot be lifted yet (V011 B3): engine.ts does not call sim.lift' },
  gathering: { where: 'engine/park/engine.ts', sign: /\bsim\.gather\(/, waits: 'nobody comes to the tree for the group photo yet (V011 C6): engine.ts does not call sim.gather' },
  handle: { where: 'ui/widget', sign: /data-testid="widget-turn"/, waits: 'the small island has no handle yet (V011 A7): nothing with the test id widget-turn' }
} satisfies Record<string, Part>;

/** the code without its comments */
export const code = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

export function sourceOf(where: string): string {
  const path = join(RENDERER, where);
  if (/\.tsx?$/.test(where)) return readFileSync(path, 'utf8');
  return readdirSync(path)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => readFileSync(join(path, f), 'utf8'))
    .join('\n');
}

/** '' when the part is there, else the reason to wait */
export function notWired(part: keyof typeof PARTS, source: string = sourceOf(PARTS[part].where)): string {
  return PARTS[part].sign.test(code(source)) ? '' : PARTS[part].waits;
}
