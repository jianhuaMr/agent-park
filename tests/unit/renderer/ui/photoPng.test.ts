/** The card and its PNG are made on another thread; without one the page still makes them, and nothing stays behind. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import page from '../../../../src/renderer/index.html?raw';
import type { PhotoStripe } from '../../../../src/renderer/src/engine/api';
import { later } from '../../../../src/renderer/src/engine/park/later';
import { Card, painted, PHOTO_H, PHOTO_W, type CardText } from '../../../../src/renderer/src/ui/lib/photoCard';
import { PACK_MS, START_MS, startCard, type CardPlan } from '../../../../src/renderer/src/ui/lib/photoPng';
import source from '../../../../src/renderer/src/ui/lib/photoPng.ts?raw';
import { shoot } from '../../../../src/renderer/src/ui/lib/photoShot';

const fromWorker = new Blob(['worker']);
const fromPage = new Blob(['page']);
/** the real one, also while a test has its own clock: another thread never answers at once */
const soon = setTimeout;
const text: CardText = { date: 'd', count: { before: 'b ', n: '7', after: ' a' } };
const plan: CardPlan = { w: 30, h: 20, text };
/** ten rows of it, every point painted, or none */
const part = (y: number, ink = 255): PhotoStripe => ({ y, h: 10, pixels: new Uint8ClampedArray(30 * 10 * 4).fill(ink) });

/** what the worker does when it starts, and when it is asked for the PNG */
interface Plan {
  start?: (w: FakeWorker) => void;
  done?: (w: FakeWorker) => void;
  refuse?: boolean;
}
let does: Plan;
let workers: FakeWorker[];

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  got: { what: unknown; moved: unknown[] | undefined }[] = [];
  ended = 0;
  constructor(
    readonly url: URL,
    readonly options: { type?: string }
  ) {
    if (does.refuse) throw new Error('no worker here');
    workers.push(this);
    queueMicrotask(() => (does.start ?? ((w) => w.say(true)))(this));
  }
  say(data: unknown): void {
    this.onmessage?.({ data });
  }
  fail(): void {
    this.onerror?.({ preventDefault: () => undefined });
  }
  postMessage(what: unknown, moved?: unknown[]): void {
    this.got.push({ what, moved });
    if (what === null) soon(() => (does.done ?? ((w) => w.say(fromWorker)))(this), 0);
  }
  terminate(): void {
    this.ended++;
  }
}

/** time for what waits for a free moment */
const gone = (): Promise<unknown> => new Promise((r) => soon(r, 20));

/** what a canvas was asked to do: which pixels were put where, and what was written on it */
class Sheet {
  put: [unknown, number, number][] = [];
  said: string[] = [];
  how: unknown;
  packed: unknown[] = [];
  constructor(
    public width = 1,
    public height = 1
  ) {
    sheets.push(this);
  }
  getContext(_: string, how: unknown): unknown {
    this.how = how;
    const does: Record<string, unknown> = {
      measureText: (t: string) => ({ width: t.length }),
      putImageData: (d: { data: unknown }, x: number, y: number) => this.put.push([d.data, x, y]),
      fillText: (t: string) => this.said.push(t)
    };
    return new Proxy({}, { get: (_t, k) => does[String(k)] ?? (() => undefined), set: () => true });
  }
  toBlob(cb: (b: Blob | null) => void, type: string): void {
    this.packed.push([type, this.width, this.height]);
    cb(fromPage);
  }
  async convertToBlob(o: unknown): Promise<Blob> {
    this.packed.push([o, this.width, this.height]);
    return fromWorker;
  }
}
let sheets: Sheet[];

beforeEach(() => {
  does = {};
  workers = [];
  sheets = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('document', { createElement: () => new Sheet() });
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number
      ) {
        expect(data.length).toBe(width * height * 4);
      }
    }
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the PNG', () => {
  it('is made by the worker, card and all: the parts of the picture are moved there, not copied, and the page draws and packs nothing', async () => {
    const card = startCard(plan);
    // the first one comes before the worker is there, the other one after
    const [a, b] = [part(0), part(10)];
    card.add(a);
    await new Promise((r) => soon(r, 5));
    card.add(b);
    await expect(card.make()).resolves.toBe(fromWorker);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.got).toEqual([
      { what: plan, moved: undefined },
      { what: a, moved: [a.pixels.buffer] },
      { what: b, moved: [b.pixels.buffer] },
      { what: null, moved: undefined }
    ]);
    // no word goes there that is not on the card
    const words: unknown[] = [];
    JSON.stringify(workers[0]!.got.map((g) => g.what), (_, v: unknown) => (typeof v === 'string' && words.push(v), ArrayBuffer.isView(v) ? 0 : v));
    expect(words).toEqual(['d', 'b ', '7', ' a']);
    expect(sheets).toEqual([]);
    card.stop();
    await gone();
    expect(workers[0]!.ended).toBe(1);
  });

  it.each<[string, Plan]>([
    ['there are no workers', { refuse: true }],
    ['its file does not load', { start: (w) => w.fail() }],
    ['it cannot draw', { start: (w) => w.say(false) }]
  ])('%s: the page makes it, with every part that came', async (_, p) => {
    does = p;
    const card = startCard(plan);
    const [a, b] = [part(0), part(10)];
    card.add(a);
    await new Promise((r) => soon(r, 5));
    card.add(b);
    await expect(card.make()).resolves.toBe(fromPage);
    expect(workers.flatMap((w) => w.got)).toEqual([]);
    const [sheet] = sheets;
    expect(sheet!.put.map((q) => q[0])).toEqual([a.pixels, b.pixels]);
    expect(sheet!.packed).toEqual([['image/png', 34, 25]]);
    // … and its pixels do not stay
    expect([sheet!.width, sheet!.height]).toEqual([0, 0]);
  });

  it('it never says that it is there: the page makes it after a while', async () => {
    vi.useFakeTimers();
    does.start = () => undefined;
    const card = startCard(plan);
    card.add(part(0));
    card.add(part(10));
    const made = card.make();
    await vi.advanceTimersByTimeAsync(START_MS - 1);
    expect(sheets).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(made).resolves.toBe(fromPage);
  });

  it('it fails with the picture, or never answers: null', async () => {
    for (const done of [(w: FakeWorker) => w.fail(), (w: FakeWorker) => w.say(null)]) {
      does.done = done;
      await expect(startCard(plan).make()).resolves.toBeNull();
    }
    vi.useFakeTimers();
    does.done = () => undefined;
    const made = startCard(plan).make();
    await vi.advanceTimersByTimeAsync(PACK_MS);
    await expect(made).resolves.toBeNull();
    expect(sheets).toEqual([]);
  });
});

describe('the card', () => {
  const card = (): { c: Card<HTMLCanvasElement>; sheet: Sheet } => {
    const sheet = new Sheet();
    return { c: new Card(sheet as unknown as HTMLCanvasElement, 30, 20, text), sheet };
  };

  it('puts every part in its place under the words, without the graphics card, which has the park to paint', () => {
    const { c, sheet } = card();
    c.put(part(10));
    c.put(part(0));
    expect(c.finish()).toBe(sheet);
    expect(sheet.put.map(([, x, y]) => [x, y])).toEqual([[2, 12], [2, 2]]);
    expect(sheet.said).toEqual(['d', 'b ', '7', ' a']);
    expect(sheet.how).toEqual({ willReadFrequently: true });
  });

  it('is none when a part of the picture never came, or came back empty', () => {
    const missing = card();
    missing.c.put(part(0));
    expect(missing.c.finish()).toBeNull();
    // the graphics card went away while it was read back: it answers with nothing at all
    const empty = card();
    empty.c.put(part(0));
    empty.c.put(part(10, 0));
    expect(empty.c.finish()).toBeNull();
    // … or in the middle of a part
    const half = part(10);
    half.pixels.fill(0, 600);
    expect([painted(part(0).pixels), painted(half.pixels), painted(part(0, 0).pixels)]).toEqual([true, false, false]);
  });
});

describe('one shot', () => {
  /** gives both halves of the picture, and says that this was all of it */
  const develop = async (_w: number, h: number, got: (s: PhotoStripe) => void): Promise<boolean> => {
    for (let i = 0; i < 2; i++) got({ y: (i * h) / 2, h: h / 2, pixels: new Uint8ClampedArray(4) });
    return true;
  };

  it('asks once for the picture, and has a worker of its own, which goes with it', async () => {
    const asked = vi.fn(develop);
    await expect(shoot({ develop: asked }, text)).resolves.toBe(fromWorker);
    expect(asked.mock.calls.map((c) => c.slice(0, 2))).toEqual([[PHOTO_W, PHOTO_H]]);
    expect([PHOTO_W, PHOTO_H]).toEqual([2160, 1440]);
    expect(workers[0]!.got.map((g) => (g.what as PhotoStripe | null)?.y ?? g.what)).toEqual([{ w: 2160, h: 1440, text }, 0, 720, null]);
    await shoot({ develop }, text);
    await gone();
    expect(workers.map((w) => w.ended)).toEqual([1, 1]);
  });

  it('its worker starts with the first part, not with the shutter: until then the graphics card and the page belong to the island', async () => {
    let first = (): void => undefined;
    const begun = new Promise<void>((r) => (first = r));
    const photo = shoot({ develop: async (w, h, got) => (await begun, develop(w, h, got)) }, text);
    await new Promise((r) => soon(r, 5));
    expect(workers).toEqual([]);
    first();
    await expect(photo).resolves.toBe(fromWorker);
    expect(workers).toHaveLength(1);
  });

  it('no engine, one that takes none, no picture, half of one, a throw or no PNG: null, and no worker stays', async () => {
    await expect(shoot(null, text)).resolves.toBeNull();
    await expect(shoot({}, text)).resolves.toBeNull();
    await expect(shoot({ develop: async () => false }, text)).resolves.toBeNull();
    await expect(shoot({ develop: async () => true }, text)).resolves.toBeNull();
    await expect(shoot({ develop: () => Promise.reject(new Error('x')) }, text)).resolves.toBeNull();
    expect(workers).toEqual([]);
    await expect(shoot({ develop: async (w, h, got) => (await develop(w, h, got), false) }, text)).resolves.toBeNull();
    await expect(shoot({ develop: async (w, h, got) => (await develop(w, h, got), Promise.reject(new Error('x'))) }, text)).resolves.toBeNull();
    // nobody asks for the PNG of a picture there is not
    for (const w of workers) expect(w.got.map((g) => g.what)).not.toContain(null);
    does.done = (w) => w.say(null);
    await expect(shoot({ develop }, text)).resolves.toBeNull();
    await gone();
    expect(workers.map((w) => w.ended)).toEqual([1, 1, 1]);
  });

  it('the page waits for the end of a worker: that comes when the island rests, and the photo does not wait for it', async () => {
    const island = {};
    later.moves(island, true);
    await expect(shoot({ develop }, text)).resolves.toBe(fromWorker);
    await gone();
    expect(workers.map((w) => w.ended)).toEqual([0]);
    // one that has only just started, and hears that nobody wants its card
    does.start = (w) => soon(() => w.say(true), 5);
    await expect(shoot({ develop: async (w, h, got) => (await develop(w, h, got), false) }, text)).resolves.toBeNull();
    await gone();
    expect(workers[1]!.got).toEqual([]);
    expect(workers.map((w) => w.ended)).toEqual([0, 0]);
    later.moves(island, false);
    await gone();
    expect(workers.map((w) => w.ended)).toEqual([1, 1]);
  });

  it('the page has time to put the finished card up: the photo is handed over in a free moment', async () => {
    const asked: number[] = [];
    let free = (): void => undefined;
    vi.stubGlobal('requestIdleCallback', (fn: (d: { timeRemaining(): number }) => void) => {
      free = () => fn({ timeRemaining: () => asked.push(0) && 12 });
    });
    let there = false;
    const photo = shoot({ develop }, text).then((b) => ((there = true), b));
    await gone();
    expect(there).toBe(false);
    free();
    await expect(photo).resolves.toBe(fromWorker);
    expect(asked.length).toBeGreaterThan(0);
  });
});

describe('the worker itself', () => {
  const load = async (Offscreen: unknown): Promise<{ said: unknown[]; give: (data: unknown) => Promise<void> }> => {
    const said: unknown[] = [];
    const self: { postMessage(m: unknown): void; onmessage?: (e: { data: unknown }) => Promise<void> } = { postMessage: (m) => said.push(m) };
    vi.stubGlobal('self', self);
    vi.stubGlobal('OffscreenCanvas', Offscreen);
    vi.resetModules();
    await import('../../../../src/renderer/src/ui/lib/photoPng.worker');
    return { said, give: (data) => self.onmessage!({ data }) };
  };

  it('says whether it can, then answers with the PNG of the whole card', async () => {
    const w = await load(Sheet);
    expect(w.said).toEqual([true]);
    for (const m of [plan, part(0), part(10)]) await w.give(m);
    expect(w.said).toEqual([true]);
    await w.give(null);
    expect(w.said).toEqual([true, fromWorker]);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.packed).toEqual([[{ type: 'image/png' }, 34, 25]]);
    // it stays a little longer, but none of its 17 MB
    expect([sheets[0]!.width, sheets[0]!.height]).toEqual([0, 0]);
    expect(sheets[0]!.said).toEqual(['d', 'b ', '7', ' a']);
    expect((await load(undefined)).said).toEqual([false]);
  });

  it('an empty picture, half of one, a canvas that fails or a PNG that fails: null, never an empty photo', async () => {
    const never = async (parts: PhotoStripe[], Offscreen: unknown = Sheet): Promise<void> => {
      const w = await load(Offscreen);
      for (const m of [plan, ...parts, null]) await w.give(m);
      expect(w.said).toEqual([true, null]);
    };
    await never([part(0, 0), part(10, 0)]);
    await never([part(0), part(10, 0)]);
    await never([part(0)]);
    await never([]);
    await never(
      [part(0), part(10)],
      class extends Sheet {
        override convertToBlob(): Promise<Blob> {
          return Promise.reject(new Error('x'));
        }
      }
    );
    await never(
      [part(0), part(10)],
      class extends Sheet {
        override getContext(): unknown {
          return null;
        }
      }
    );
  });

  it('is a file next to the page, so that the policy of the page needs no exception', () => {
    // in this form it is built into a file of its own; `?inline` or a blob address would be refused
    expect(source).toContain("new Worker(new URL('./photoPng.worker.ts', import.meta.url), { type: 'module' })");
    expect(page).toContain("default-src 'self'; script-src 'self';");
    expect(page).not.toMatch(/worker-src|child-src/);
  });
});
