/**
 * Window tests of parts that are not wired yet are skipped with a reason, and only as long as that is
 * true (tests/e2e/wired.ts): the call in the engine switches them on, a comment about it does not.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { code, notWired, PARTS, sourceOf } from '../../e2e/wired';

type PartName = keyof typeof PARTS;

/** the line that wires the part */
const WIRED: Record<PartName, string> = {
  walking: '      if (this.sim.walkMe(x, z)) this.wake();',
  lifting: '    if (g.on && this.sim.lift(id)) return true;',
  gathering: '  gather(on: boolean): void {\n    this.sim.gather(on, this.orbit.yaw);\n  }',
  handle: '      <button\n        data-testid="widget-turn"\n      />'
};

describe('notWired', () => {
  for (const part of Object.keys(PARTS) as PartName[]) {
    it(`${part}: waits with a reason until the call is there`, () => {
      expect(notWired(part, 'export const nothing = 1;')).toBe(PARTS[part].waits);
      expect(notWired(part, `// BEHAVIOUR: ${WIRED[part].replaceAll('\n', ' ')}`)).toBe(PARTS[part].waits);
      expect(notWired(part, `/**\n * ${WIRED[part].replaceAll('\n', ' ')}\n */`)).toBe(PARTS[part].waits);
      expect(notWired(part, WIRED[part])).toBe('');
    });
  }

  it('reads the real sources: the places it looks at exist and are code', () => {
    for (const { where } of Object.values(PARTS)) expect(code(sourceOf(where)).length, where).toBeGreaterThan(2_000);
    expect(sourceOf('engine/park/engine.ts')).toContain('class ParkEngine');
  });

  it('the parts come one by one: lifting does not switch on what needs the group photo', () => {
    expect(notWired('lifting', WIRED.lifting)).toBe('');
    expect(notWired('gathering', WIRED.lifting)).toBe(PARTS.gathering.waits);
    // and the one test of lifting that ends with the photo waits for both
    const tests = readFileSync(resolve(import.meta.dirname, '../../e2e/lifting.spec.ts'), 'utf8').split(/^(?=test\()/m).slice(1);
    const withPhoto = tests.filter((t) => t.includes("'open-photo'"));
    expect(withPhoto).toHaveLength(1);
    expect(tests.filter((t) => t.includes("notWired('gathering')"))).toEqual(withPhoto);
  });

  it('a comment goes, an address with two strokes stays', () => {
    expect(code("a(); // b()\nconst u = 'http://c'; /* d() */")).toBe("a(); \nconst u = 'http://c'; ");
  });
});
