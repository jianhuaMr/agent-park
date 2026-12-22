/**
 * Window tests of parts that are not wired yet are skipped with a reason, and only as long as that is
 * true (tests/e2e/wired.ts): the call in the engine switches them on, a comment about it does not.
 */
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

  it('a comment goes, an address with two strokes stays', () => {
    expect(code("a(); // b()\nconst u = 'http://c'; /* d() */")).toBe("a(); \nconst u = 'http://c'; ");
  });
});
