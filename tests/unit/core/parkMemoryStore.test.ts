/** What the island remembers, on disk: one file and one folder in the app's data folder, and nothing else. */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyParkMemory, isPhotoId, localDay, PHOTOS_KEPT, THUMB_H, THUMB_W, type ParkMemory } from '@shared/parkMemory';
import {
  createParkMemoryStore as create,
  isWholePng,
  newPhotoId,
  PARK_MEMORY_FILE,
  PARK_PHOTO_MAX_BYTES,
  PARK_PHOTOS_DIR,
  type ParkMemoryStore,
  type ParkMemoryStoreOptions
} from '../../../src/main/core/parkMemory';
import { tempDir } from './helpers';

const NOW = new Date(2031, 2, 10, 12).getTime();
const THUMB = 'A'.repeat(THUMB_W * THUMB_H * 4);
const HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
const END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
/** something with the beginning and the end of a PNG, `fill` in between */
const png = (fill = 1, middle = 40): Uint8Array => Uint8Array.from([...HEAD, ...new Array<number>(middle).fill(fill), ...END]);
const came = (staffId: string): unknown => ({ kind: 'came', staffId, at: NOW, with: [] });

const dirs: string[] = [];
const stores: ParkMemoryStore[] = [];
const logged: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(stores.splice(0).map((s) => s.dispose()));
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  logged.length = 0;
});
function dir(): string {
  const d = tempDir('ao-park-memory-');
  dirs.push(d);
  return d;
}
async function open(d: string | undefined, over: ParkMemoryStoreOptions = {}): Promise<ParkMemoryStore> {
  let n = 0;
  const s = await create({ ...(d ? { dir: d } : {}), now: () => NOW, log: (m) => logged.push(m), newId: (at) => `${at.toString(36)}-${(++n).toString(16).padStart(8, '0')}`, ...over });
  stores.push(s);
  return s;
}
const onDisk = (d: string): ParkMemory => JSON.parse(readFileSync(join(d, PARK_MEMORY_FILE), 'utf8')) as ParkMemory;
const photoFiles = (d: string): string[] => (existsSync(join(d, PARK_PHOTOS_DIR)) ? readdirSync(join(d, PARK_PHOTOS_DIR)).sort() : []);

describe('reading', () => {
  it('no file: empty, and nothing is written for it', async () => {
    const d = dir();
    const s = await open(d);
    expect(s.get()).toEqual({ ...emptyParkMemory(), faded: localDay(NOW) });
    await s.flush();
    s.flushSync();
    expect(readdirSync(d)).toEqual([]);
    expect(logged).toEqual([]);
  });

  it.each([
    ['not JSON', '{"v":1,"days":['],
    ['another version', JSON.stringify({ v: 2, days: ['2031-03-01'], later: true })],
    ['not a memory', '[1,2,3]']
  ])('%s: empty, and the file stays as it is until there is something new to write', async (_what, text) => {
    const d = dir();
    writeFileSync(join(d, PARK_MEMORY_FILE), text);
    const s = await open(d);
    expect(s.get().days).toEqual([]);
    await s.flush();
    s.flushSync();
    expect(readFileSync(join(d, PARK_MEMORY_FILE), 'utf8')).toBe(text);
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]);

    s.note([came('a')]);
    await s.flush();
    expect(onDisk(d).people).toHaveProperty('a');
  });

  it('a folder in the place of the file: empty, one line in the log without its content', async () => {
    const d = dir();
    mkdirSync(join(d, PARK_MEMORY_FILE));
    const s = await open(d);
    expect(s.get().people).toEqual({});
    expect(logged).toEqual(['cannot read the memory (EISDIR): it starts empty']);
  });

  it('what was written is read again, checked', async () => {
    const d = dir();
    const a = await open(d);
    a.note([came('a'), { kind: 'sat', cell: '1,2', seconds: 30 }]);
    await a.dispose();
    const b = await open(d);
    expect(b.get()).toEqual(a.get());
    expect(b.get().sat).toEqual({ '1,2': 30 });
  });
});

describe('writing', () => {
  it('after a change at most every so often, by tmp file and rename; at once when asked', async () => {
    vi.useFakeTimers();
    const d = dir();
    const s = await open(d, { writeEveryMs: 30_000 });
    s.note([came('a')]);
    s.note([came('b')]);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(existsSync(join(d, PARK_MEMORY_FILE))).toBe(false);
    vi.useRealTimers();
    await s.flush(); // the window was hidden
    expect(Object.keys(onDisk(d).people)).toEqual(['a', 'b']);
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]); // no tmp file left

    s.note([came('c')]);
    s.flushSync(); // quit
    expect(Object.keys(onDisk(d).people)).toEqual(['a', 'b', 'c']);
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]);
  });

  it('the timer writes by itself', async () => {
    const d = dir();
    const s = await open(d, { writeEveryMs: 20 });
    s.note([came('a')]);
    await vi.waitFor(() => expect(existsSync(join(d, PARK_MEMORY_FILE))).toBe(true));
    expect(onDisk(d).people).toHaveProperty('a');
  });

  it('notes that say nothing change nothing and write nothing', async () => {
    const d = dir();
    const s = await open(d);
    const told = vi.fn();
    s.onChange(told);
    const before = s.get();
    for (const v of [undefined, 'x', [], [{ kind: 'came', staffId: 'a b' }], [{ kind: 'zone', project: '/a/path', zone: 'table' }]]) s.note(v);
    expect(s.get()).toBe(before);
    await s.flush();
    expect(readdirSync(d)).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it('listeners hear of notes once, a little later', async () => {
    vi.useFakeTimers();
    const s = await open(undefined, { tellAfterMs: 1000 });
    const told = vi.fn();
    const off = s.onChange(told);
    s.note([came('a')]);
    s.note([came('b')]);
    expect(told).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(told).toHaveBeenCalledTimes(1);
    expect(Object.keys((told.mock.calls[0]![0] as ParkMemory).people)).toEqual(['a', 'b']);
    off();
    s.note([came('c')]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('the log never holds what is remembered', async () => {
    const d = dir();
    const s = await open(d);
    s.note([came('somebody-in-particular')]);
    mkdirSync(join(d, PARK_MEMORY_FILE)); // the file cannot be put there
    await s.flush();
    s.flushSync();
    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).toMatch(/^cannot write the memory \([A-Z]+\)$/);
      expect(line).not.toContain('somebody');
    }
  });
});

describe('photos', () => {
  it('only a whole PNG of a size to keep, with a small picture of exactly 48×32×3 bytes', async () => {
    const d = dir();
    const s = await open(d);
    const cut = png().slice(0, -1);
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, ...png().slice(3)]);
    const large = new Uint8Array(PARK_PHOTO_MAX_BYTES + 1);
    large.set(HEAD, 0);
    large.set(END, large.length - END.length);
    for (const v of [undefined, 'png', [...png()], png().buffer, cut, jpeg, large, new Uint8Array(0)]) await expect(s.addPhoto(v, THUMB)).rejects.toThrow(/^INVALID_ARGS/);
    for (const t of [undefined, '', THUMB.slice(4), THUMB + 'AAAA', THUMB.replace('A', '!'), 5]) await expect(s.addPhoto(png(), t)).rejects.toThrow(/^INVALID_ARGS/);
    expect(isWholePng(png())).toBe(true);
    expect(s.get().photos).toEqual([]);
    expect(readdirSync(d)).toEqual([]);
  });

  it('kept under a name of its own making, in the photo folder, and given back by that name only', async () => {
    const d = dir();
    const s = await open(d);
    const told = vi.fn();
    s.onChange(told);
    const m = await s.addPhoto(png(7), THUMB);
    expect(m.photos).toHaveLength(1);
    const { id, at, thumb } = m.photos[0]!;
    expect(isPhotoId(id)).toBe(true);
    expect([at, thumb]).toEqual([NOW, THUMB]);
    expect(photoFiles(d)).toEqual([`${id}.png`]);
    expect(readdirSync(d).sort()).toEqual([PARK_MEMORY_FILE, PARK_PHOTOS_DIR].sort());
    expect(onDisk(d).photos).toEqual(m.photos); // written at once
    expect(told).toHaveBeenCalledTimes(1);
    expect(await s.photo(id)).toEqual(png(7));

    // a file beside the folder, and one in it that the memory does not hold
    writeFileSync(join(d, 'secret.png'), png(9));
    const other = newPhotoId(NOW + 5);
    writeFileSync(join(d, PARK_PHOTOS_DIR, `${other}.png`), png(9));
    for (const v of [undefined, 5, '', '../secret', '../secret.png', `../${PARK_PHOTOS_DIR}/${id}`, `${id}.png`, `${id}/../${id}`, join(d, 'secret.png'), other, id.toUpperCase(), [id]]) {
      expect(await s.photo(v)).toBeNull();
    }
  });

  it('a photo whose file is gone or is no picture any more: null', async () => {
    const d = dir();
    const s = await open(d);
    const a = (await s.addPhoto(png(1), THUMB)).photos[0]!.id;
    const b = (await s.addPhoto(png(2), THUMB)).photos[1]!.id;
    rmSync(join(d, PARK_PHOTOS_DIR, `${a}.png`));
    writeFileSync(join(d, PARK_PHOTOS_DIR, `${b}.png`), 'not a picture');
    expect(await s.photo(a)).toBeNull();
    expect(await s.photo(b)).toBeNull();
  });

  it('over the number kept the oldest go, files and all; files of others in the folder stay', async () => {
    const d = dir();
    const s = await open(d);
    mkdirSync(join(d, PARK_PHOTOS_DIR));
    writeFileSync(join(d, PARK_PHOTOS_DIR, 'holiday.png'), png(3));
    const ids: string[] = [];
    for (let i = 0; i < PHOTOS_KEPT + 2; i++) ids.push((await s.addPhoto(png(i), THUMB)).photos.at(-1)!.id);
    expect(s.get().photos.map((p) => p.id)).toEqual(ids.slice(2));
    expect(photoFiles(d)).toEqual(['holiday.png', ...ids.slice(2).map((id) => `${id}.png`)].sort());
    expect(await s.photo(ids[0])).toBeNull();
    expect(await s.photo(ids[2])).toEqual(png(2));
  });

  it('a damaged memory takes no photo with it: only emptying removes those it no longer lists', async () => {
    const d = dir();
    const first = await open(d);
    const old = (await first.addPhoto(png(1), THUMB)).photos[0]!.id;
    await first.dispose();
    writeFileSync(join(d, PARK_MEMORY_FILE), 'broken');
    const s = await open(d, { newId: () => newPhotoId(NOW + 1) });
    const id = (await s.addPhoto(png(2), THUMB)).photos[0]!.id;
    expect(photoFiles(d)).toEqual([`${old}.png`, `${id}.png`].sort());
    await s.clear();
    expect(photoFiles(d)).toEqual([]);
  });

  it('the oldest photo stays on disk until the memory without it is written', async () => {
    const d = dir();
    const s = await open(d);
    const ids: string[] = [];
    for (let i = 0; i < PHOTOS_KEPT; i++) ids.push((await s.addPhoto(png(i), THUMB)).photos.at(-1)!.id);
    const file = join(d, PARK_MEMORY_FILE);
    const before = readFileSync(file);
    rmSync(file);
    mkdirSync(join(file, 'in the way'), { recursive: true }); // nothing can be put in its place
    await s.addPhoto(png(99), THUMB);
    expect(photoFiles(d)).toContain(`${ids[0]}.png`);
    rmSync(file, { recursive: true });
    writeFileSync(file, before);
    await s.flush();
    expect(photoFiles(d)).toHaveLength(PHOTOS_KEPT);
    expect(photoFiles(d)).not.toContain(`${ids[0]}.png`);
  });

  it('a write still under way when the app quits does not go over the last one', async () => {
    const d = dir();
    const s = await open(d);
    for (let i = 0; i < 25; i++) {
      s.note([came(`early-${i}`)]);
      const under = s.flush();
      for (let k = 0; k < i % 5; k++) await new Promise((r) => setImmediate(r));
      s.note([came(`late-${i}`)]);
      s.flushSync();
      expect(Object.keys(onDisk(d).people)).toContain(`late-${i}`);
      await under;
      expect(Object.keys(onDisk(d).people)).toContain(`late-${i}`);
    }
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]);
  });

  it('a photo that cannot be written is not remembered', async () => {
    const d = dir();
    writeFileSync(join(d, PARK_PHOTOS_DIR), 'a file where the folder should be');
    const s = await open(d);
    await expect(s.addPhoto(png(), THUMB)).rejects.toThrow(/^park-photo:save-failed \([A-Z]+\)$/);
    expect(s.get().photos).toEqual([]);
    expect(existsSync(join(d, PARK_MEMORY_FILE))).toBe(false);
  });

  it('names: when, and chance; nothing else', () => {
    const a = newPhotoId(NOW);
    expect(a).toMatch(/^[0-9a-z]{8,9}-[0-9a-f]{8}$/);
    expect(isPhotoId(a)).toBe(true);
    expect(newPhotoId(NOW)).not.toBe(a);
  });
});

describe('emptying', () => {
  it('an empty memory on disk, its own photos removed, files of others left', async () => {
    const d = dir();
    const s = await open(d);
    s.note([came('a'), { kind: 'walked', cell: '0,0', times: 3 }]);
    await s.addPhoto(png(1), THUMB);
    await s.addPhoto(png(2), THUMB);
    writeFileSync(join(d, PARK_PHOTOS_DIR, 'holiday.png'), png(3));
    writeFileSync(join(d, 'settings.json'), '{}');
    const told = vi.fn();
    s.onChange(told);

    const m = await s.clear();
    expect(m).toEqual({ ...emptyParkMemory(), faded: localDay(NOW) });
    expect(s.get()).toBe(m);
    expect(onDisk(d)).toEqual(m);
    expect(photoFiles(d)).toEqual(['holiday.png']);
    expect(readdirSync(d).sort()).toEqual([PARK_MEMORY_FILE, PARK_PHOTOS_DIR, 'settings.json'].sort());
    expect(told).toHaveBeenCalledWith(m);
  });

  it('the photo folder goes when nothing else is in it; a photo taken meanwhile is cleared too', async () => {
    const d = dir();
    const s = await open(d);
    await s.addPhoto(png(1), THUMB);
    const [, cleared] = await Promise.all([s.addPhoto(png(2), THUMB), s.clear()]);
    expect(cleared.photos).toEqual([]);
    expect(existsSync(join(d, PARK_PHOTOS_DIR))).toBe(false);
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]);
  });
});

describe('without a folder', () => {
  it('everything works for this run, and nothing is written', async () => {
    const s = await open(undefined);
    s.note([came('a')]);
    const id = (await s.addPhoto(png(4), THUMB)).photos[0]!.id;
    expect(await s.photo(id)).toEqual(png(4));
    await s.flush();
    s.flushSync();
    expect((await s.clear()).photos).toEqual([]);
    expect(await s.photo(id)).toBeNull();
  });
});

/** (as root, and on Windows, a file cannot be made unreadable like this) */
const guarded = process.platform !== 'win32' && process.getuid?.() !== 0;

describe('files another program holds', () => {
  it.runIf(guarded)('a memory that cannot be read now is not an empty one: nothing is written over it, and what was told meanwhile is added later', async () => {
    const d = dir();
    const path = join(d, PARK_MEMORY_FILE);
    const first = await open(d);
    first.note([came('a')]);
    const old = (await first.addPhoto(png(1), THUMB)).photos[0]!.id;
    await first.dispose();
    const text = readFileSync(path, 'utf8');

    chmodSync(path, 0o000);
    const s = await open(d, { readRetryMs: [1] });
    s.note([came('b')]);
    await s.flush();
    s.flushSync();
    await expect(s.addPhoto(png(2), THUMB)).rejects.toThrow('park-photo:save-failed (memory)');
    expect(photoFiles(d)).toEqual([`${old}.png`]);
    chmodSync(path, 0o600);
    expect(readFileSync(path, 'utf8')).toBe(text);

    await s.flush();
    expect(Object.keys(s.get().people).sort()).toEqual(['a', 'b']);
    expect(Object.keys(onDisk(d).people).sort()).toEqual(['a', 'b']);
    expect(onDisk(d).photos.map((x) => x.id)).toEqual([old]);
  });
  it.runIf(guarded)('it is read again by itself, and the park hears of it', async () => {
    const d = dir();
    const path = join(d, PARK_MEMORY_FILE);
    const first = await open(d);
    first.note([came('a')]);
    await first.dispose();
    chmodSync(path, 0o000);
    const s = await open(d, { readRetryMs: [], writeEveryMs: 20, tellAfterMs: 5 });
    const told = vi.fn();
    s.onChange(told);
    chmodSync(path, 0o600);
    await vi.waitFor(() => expect(told).toHaveBeenCalled());
    expect(s.get().people).toHaveProperty('a');
  });
  it.runIf(guarded)('emptying says so when a photo stays on disk, and a second time it goes', async () => {
    const d = dir();
    const s = await open(d);
    await s.addPhoto(png(1), THUMB);
    chmodSync(join(d, PARK_PHOTOS_DIR), 0o500);
    await expect(s.clear()).rejects.toThrow('park-memory:clear-failed');
    expect(s.get().photos).toEqual([]);
    chmodSync(join(d, PARK_PHOTOS_DIR), 0o700);
    await s.clear();
    expect(readdirSync(d)).toEqual([PARK_MEMORY_FILE]);
  });
  it('emptying says so when the memory cannot be written', async () => {
    const d = dir();
    const s = await open(d);
    mkdirSync(join(d, PARK_MEMORY_FILE));
    await expect(s.clear()).rejects.toThrow('park-memory:clear-failed');
  });
  it('a copy that a crash left goes at the next start and with everything else; files of others stay', async () => {
    const d = dir();
    const copy = join(d, `${PARK_MEMORY_FILE}.tmp-0a1b2c3d`);
    writeFileSync(copy, '{}');
    writeFileSync(join(d, `${PARK_MEMORY_FILE}.tmp-mine`), '{}');
    const s = await open(d);
    expect(readdirSync(d)).toEqual([`${PARK_MEMORY_FILE}.tmp-mine`]);
    writeFileSync(copy, '{}');
    await s.clear();
    expect(existsSync(copy)).toBe(false);
  });
});
