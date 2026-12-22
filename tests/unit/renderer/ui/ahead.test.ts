/** A page laid out before it is opened: piece by piece, unseen, in free moments only, and gone afterwards. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Later } from '../../../../src/renderer/src/engine/park/later';
import { show } from '../../../../src/renderer/src/ui/components/panelAhead';
import { layAhead, pieces, type Part } from '../../../../src/renderer/src/ui/lib/ahead';

const measured: string[] = [];
class Fake implements Part {
  style = { display: '' };
  constructor(
    readonly name: string,
    readonly children: Fake[] = [],
    private readonly text = ''
  ) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  getBoundingClientRect(): void {
    measured.push(this.name);
  }
}
const long = 'x'.repeat(100);
const page = (): Fake => new Fake('page', [new Fake('head', [new Fake('a', [], 'short'), new Fake('b', [], 'too')]), new Fake('box', [new Fake('c', [], long), new Fake('d', [], long)])]);

beforeEach(() => {
  measured.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', (f: (d: IdleDeadline) => void) => setTimeout(() => f({ didTimeout: false, timeRemaining: () => 10 }), 1));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('laid out ahead', () => {
  it('in parts of a few words each', () => {
    expect(pieces(page()).map((p) => (p as Fake).name)).toEqual(['head', 'c', 'd']);
  });

  it('one part a step; the others take no room until it is their turn', () => {
    const p = page();
    const away = vi.fn();
    const shown: string[][] = [];
    const g = layAhead(
      () => p,
      (x) => {
        shown.push(pieces(x).map((q) => q.style.display));
        return away;
      },
      () => true
    );
    g.next();
    expect(shown).toEqual([]);
    g.next();
    expect(shown).toEqual([['none', 'none', 'none']]);
    expect(measured).toEqual(['head']);
    g.next();
    expect(measured).toEqual(['head', 'c']);
    expect(away).not.toHaveBeenCalled();
    g.next();
    expect(g.next().done).toBe(true);
    expect(measured).toEqual(['head', 'c', 'd']);
    expect(away).toHaveBeenCalledTimes(1);
  });

  it('ends as soon as the page is opened for real, and leaves nothing behind', () => {
    let wanted = true;
    const away = vi.fn();
    const g = layAhead(page, () => away, () => wanted);
    g.next();
    g.next();
    wanted = false;
    expect(g.next().done).toBe(true);
    expect(measured).toEqual(['head']);
    expect(away).toHaveBeenCalledTimes(1);
    const make = vi.fn(page);
    expect(layAhead(make, () => away, () => false).next().done).toBe(true);
    expect(make).not.toHaveBeenCalled();
  });

  it('is gone also when it fails', () => {
    const away = vi.fn();
    const g = layAhead(
      () => {
        const p = page();
        p.children[0]!.getBoundingClientRect = () => {
          throw new Error('no');
        };
        return p;
      },
      () => away,
      () => true
    );
    g.next();
    expect(() => g.next()).toThrow('no');
    expect(away).toHaveBeenCalledTimes(1);
  });

  it('in a box that is not for the eye, the tab key or a screen reader', () => {
    const attr: Record<string, string> = {};
    const inside: unknown[] = [];
    const box = { className: '', inert: false, style: {} as Record<string, string>, setAttribute: (k: string, v: string) => (attr[k] = v), append: (x: unknown) => inside.push(x), remove: vi.fn() };
    const main = { append: vi.fn() };
    vi.stubGlobal('document', { createElement: () => box, querySelector: () => main });
    const p = {} as HTMLElement;
    const away = show(p);
    expect(box.inert).toBe(true);
    expect(attr['aria-hidden']).toBe('true');
    expect(inside).toEqual([p]);
    expect(main.append).toHaveBeenCalledWith(box);
    expect(box.className).toBe('ao-ahead');
    away();
    expect(box.remove).toHaveBeenCalledTimes(1);
  });

  it('never while the island is dragged', () => {
    const q = new Later();
    const hand = {};
    q.moves(hand, true);
    q.add(layAhead(page, () => () => undefined, () => true));
    vi.advanceTimersByTime(5000);
    expect(measured).toEqual([]);
    q.moves(hand, false);
    vi.advanceTimersByTime(5000);
    expect(measured).toEqual(['head', 'c', 'd']);
  });
});
