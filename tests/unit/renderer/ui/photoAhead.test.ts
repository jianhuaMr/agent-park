/**
 * The window of the finished photo is painted once before it is needed: there, but nothing to see, to
 * touch or to hear; and its picture never waits for the page to be shown (V011 D1).
 * What its box looks like: tests/unit/css/promises.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import source from '../../../../src/renderer/src/ui/components/photoAhead.tsx?raw';
import preview from '../../../../src/renderer/src/ui/components/PhotoPreview.tsx?raw';
import { lay } from '../../../../src/renderer/src/ui/components/photoAhead';

afterEach(() => void vi.unstubAllGlobals());

describe('the window of the photo, painted ahead', () => {
  it('lies over everything, for no eye, pointer, tab key or screen reader', () => {
    const attr: Record<string, string> = {};
    const inside: unknown[] = [];
    const box = { className: '', inert: false, setAttribute: (k: string, v: string) => (attr[k] = v), append: (x: unknown) => inside.push(x), remove: vi.fn() };
    const body = { append: vi.fn() };
    vi.stubGlobal('document', { createElement: () => box, body });
    const page = {} as HTMLElement;
    const off = lay(page);
    expect([box.className, box.inert, attr['aria-hidden'], inside]).toEqual(['ao-painted-ahead', true, 'true', [page]]);
    expect(body.append).toHaveBeenCalledWith(box);
    off();
    expect(box.remove).toHaveBeenCalledTimes(1);
  });

  it('is the window itself, in a free moment', () => {
    expect(source).toContain('<PhotoWindow ');
    expect(source).toContain('later.add(paint())');
  });

  it('the photo is unpacked beside the page: until it is, nothing waits for it', () => {
    expect(preview).toMatch(/<img [^>]*decoding="async"/);
  });
});
