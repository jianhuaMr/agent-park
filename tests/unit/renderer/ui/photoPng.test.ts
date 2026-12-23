/** The card becomes a PNG on another thread; without one the page still makes it, and nothing stays behind. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import page from '../../../../src/renderer/index.html?raw';
import { PACK_MS, START_MS, startPng } from '../../../../src/renderer/src/ui/lib/photoPng';
import source from '../../../../src/renderer/src/ui/lib/photoPng.ts?raw';
import { shoot } from '../../../../src/renderer/src/ui/lib/photoShot';

const fromWorker = new Blob(['worker']);
const fromPage = new Blob(['page']);
/** the real one, also while a test has its own clock: another thread never answers at once */
const soon = setTimeout;

/** what the worker does when it starts, and when it has the picture */
interface Plan {
  start?: (w: FakeWorker) => void;
  picture?: (w: FakeWorker) => void;
  refuse?: boolean;
}
let plan: Plan;
let workers: FakeWorker[];
let closed: number;

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  got: { picture: unknown; moved: unknown[] }[] = [];
  ended = 0;
  constructor(
    readonly url: URL,
    readonly options: { type?: string }
  ) {
    if (plan.refuse) throw new Error('no worker here');
    workers.push(this);
    queueMicrotask(() => (plan.start ?? ((w) => w.say(true)))(this));
  }
  say(data: unknown): void {
    this.onmessage?.({ data });
  }
  fail(): void {
    this.onerror?.({ preventDefault: () => undefined });
  }
  postMessage(picture: unknown, moved: unknown[]): void {
    this.got.push({ picture, moved });
    soon(() => (plan.picture ?? ((w) => w.say(fromWorker)))(this), 0);
  }
  terminate(): void {
    this.ended++;
  }
}

function canvas(): HTMLCanvasElement & { packed: number } {
  const c = { width: 30, height: 20, packed: 0, toBlob: (cb: (b: Blob | null) => void) => (c.packed++, expect(c.width).toBe(30), cb(fromPage)) };
  return c as unknown as HTMLCanvasElement & { packed: number };
}

beforeEach(() => {
  plan = {};
  workers = [];
  closed = 0;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('createImageBitmap', async (c: HTMLCanvasElement) => ({ width: c.width, height: c.height, close: () => closed++ }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the PNG', () => {
  it('is made by the worker: the picture is moved there, not copied, and the page packs nothing', async () => {
    const c = canvas();
    plan.picture = (w) => {
      // the pixels of the page are gone before the worker has begun
      expect([c.width, c.height]).toEqual([0, 0]);
      w.say(fromWorker);
    };
    const png = startPng();
    await expect(png.make(c)).resolves.toBe(fromWorker);
    const [w] = workers;
    expect(w!.got).toHaveLength(1);
    expect(w!.got[0]!.picture).toMatchObject({ width: 30, height: 20 });
    expect(w!.got[0]!.moved).toEqual([w!.got[0]!.picture]);
    expect(c.packed).toBe(0);
    png.stop();
    expect(w!.ended).toBe(1);
  });

  it.each<[string, Plan]>([
    ['there are no workers', { refuse: true }],
    ['its file does not load', { start: (w) => w.fail() }],
    ['it cannot draw', { start: (w) => w.say(false) }]
  ])('%s: the page makes it as before', async (_, p) => {
    plan = p;
    const c = canvas();
    await expect(startPng().make(c)).resolves.toBe(fromPage);
    expect([c.packed, c.width]).toEqual([1, 0]);
    expect(workers.flatMap((w) => w.got)).toEqual([]);
  });

  it('it never says that it is there: the page makes it after a while', async () => {
    vi.useFakeTimers();
    plan.start = () => undefined;
    const c = canvas();
    const made = startPng().make(c);
    await vi.advanceTimersByTimeAsync(START_MS - 1);
    expect(c.packed).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await expect(made).resolves.toBe(fromPage);
  });

  it('the picture cannot be taken or handed over: the page still has it', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('x')));
    await expect(startPng().make(canvas())).resolves.toBe(fromPage);
    vi.stubGlobal('createImageBitmap', async () => ({ close: () => closed++ }));
    vi.spyOn(FakeWorker.prototype, 'postMessage').mockImplementation(() => {
      throw new Error('x');
    });
    await expect(startPng().make(canvas())).resolves.toBe(fromPage);
    expect(closed).toBe(1);
  });

  it('it fails with the picture, or never answers: null', async () => {
    for (const picture of [(w: FakeWorker) => w.fail(), (w: FakeWorker) => w.say(null)]) {
      plan.picture = picture;
      const c = canvas();
      await expect(startPng().make(c)).resolves.toBeNull();
      expect([c.packed, c.width]).toEqual([0, 0]);
    }
    vi.useFakeTimers();
    plan.picture = () => undefined;
    const made = startPng().make(canvas());
    await vi.advanceTimersByTimeAsync(PACK_MS);
    await expect(made).resolves.toBeNull();
  });
});

describe('one shot', () => {
  const now = async (): Promise<void> => undefined;
  const text = { date: 'd', count: null };

  it('has a worker of its own, which goes with it; without a picture there is none', async () => {
    const card = canvas();
    await expect(shoot({ photo: () => canvas() }, text, now, () => card)).resolves.toBe(fromWorker);
    expect(card.packed).toBe(0);
    await expect(shoot({ photo: () => canvas() }, text, now, () => null)).resolves.toBeNull();
    expect(workers.map((w) => w.ended)).toEqual([1, 1]);
    await expect(shoot({ photo: () => null }, text, now)).resolves.toBeNull();
    expect(workers).toHaveLength(2);
  });
});

describe('the worker itself', () => {
  const load = async (Offscreen: unknown): Promise<{ said: unknown[]; give: (picture: unknown) => Promise<void> }> => {
    const said: unknown[] = [];
    const self: { postMessage(m: unknown): void; onmessage?: (e: { data: unknown }) => Promise<void> } = { postMessage: (m) => said.push(m) };
    vi.stubGlobal('self', self);
    vi.stubGlobal('OffscreenCanvas', Offscreen);
    vi.resetModules();
    await import('../../../../src/renderer/src/ui/lib/photoPng.worker');
    return { said, give: (data) => self.onmessage!({ data }) };
  };

  it('says whether it can, then answers a picture with a PNG of the same size, and trouble with null', async () => {
    const asked: unknown[] = [];
    const picture = { width: 2376, height: 1778 };
    class Offscreen {
      held: unknown = null;
      constructor(
        readonly width: number,
        readonly height: number
      ) {}
      getContext(): { transferFromImageBitmap(p: unknown): void } {
        return { transferFromImageBitmap: (p) => (this.held = p) };
      }
      async convertToBlob(o: unknown): Promise<Blob> {
        asked.push([this.width, this.height, this.held, o]);
        if (asked.length > 1) throw new Error('x');
        return fromWorker;
      }
    }
    vi.useFakeTimers();
    const w = await load(Offscreen);
    expect(w.said).toEqual([true]);
    const first = w.give(picture);
    // the park paints its next pictures before this one is read back
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    await first;
    const second = w.give(picture);
    await vi.advanceTimersByTimeAsync(200);
    await second;
    expect(w.said).toEqual([true, fromWorker, null]);
    expect(asked[0]).toEqual([2376, 1778, picture, { type: 'image/png' }]);
    expect((await load(undefined)).said).toEqual([false]);
  });

  it('is a file next to the page, so that the policy of the page needs no exception', () => {
    // in this form it is built into a file of its own; `?inline` or a blob address would be refused
    expect(source).toContain("new Worker(new URL('./photoPng.worker.ts', import.meta.url), { type: 'module' })");
    expect(page).toContain("default-src 'self'; script-src 'self';");
    expect(page).not.toMatch(/worker-src|child-src/);
  });
});
