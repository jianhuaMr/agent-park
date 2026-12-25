/**
 * (v0.1.2) What the island remembers, on disk (docs/tasks/V012.md G1): `<userData>/park-memory.json` and
 * the kept group photos in `<userData>/park-photos/<id>.png`. Nothing is written anywhere else.
 *
 * - load: once; a file that is missing, cannot be read or is not understood counts as empty, and is left as
 *   it is until there is something new to write
 * - `note`: what the park tells is added up (src/shared/parkMemory.ts); written at most every 30 s
 *   (tmp file + rename), at once by `flush()` (the window was hidden) and `flushSync()` (quit)
 * - `addPhoto`: a whole PNG of a sensible size and its small picture; this module names it (time and
 *   chance); over the number kept, the oldest go, and their files once the memory without them is written.
 *   A file it does not list (the memory was damaged) is left alone: only `clear` removes it
 * - `photo`: by such a name only, and only one the memory holds: a page cannot read another file with it
 * - `clear`: an empty memory, and the files this module wrote are removed
 * - the log gets error codes, never what is remembered
 *
 * No Electron imports: the folder comes in from outside; without one the memory lives in this run only.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addPhoto, applyNotes, decay, emptyParkMemory, isPhotoId, isThumb, sanitizeParkMemory, type ParkMemory } from '@shared/parkMemory';

export const PARK_MEMORY_FILE = 'park-memory.json';
export const PARK_PHOTOS_DIR = 'park-photos';
/** a kept photo is no larger than this */
export const PARK_PHOTO_MAX_BYTES = 12 * 1024 * 1024;
const WRITE_EVERY_MS = 30_000;
const TELL_AFTER_MS = 1_000;

/** signature, then the IHDR chunk; and at the very end an IEND chunk (a cut picture has none) */
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

export function isWholePng(v: unknown): v is Uint8Array {
  if (!(v instanceof Uint8Array) || v.length > PARK_PHOTO_MAX_BYTES || v.length < PNG_HEAD.length + PNG_END.length) return false;
  const has = (bytes: readonly number[], from: number): boolean => bytes.every((b, i) => v[from + i] === b);
  return has(PNG_HEAD, 0) && has(PNG_END, v.length - PNG_END.length);
}

/** a kept photo's name: when, and eight random hex digits */
export function newPhotoId(now: number): string {
  return `${Math.max(0, Math.floor(now)).toString(36).padStart(8, '0')}-${randomBytes(4).toString('hex')}`;
}

/** the files of the photo folder that are this module's own: a kept photo, or one that was being written */
function ownPhotoFile(name: string): string | null {
  const m = /^(.+)\.png(\.tmp-[0-9a-f]{8})?$/.exec(name);
  return m && isPhotoId(m[1]) ? m[1]! : null;
}

export interface ParkMemoryStoreOptions {
  /** the app's data folder; absent: nothing is read or written (tests, a folder that cannot be had) */
  dir?: string;
  now?: () => number;
  /** IO problems: what failed and the error code */
  log?: (msg: string) => void;
  /** after a change the file is written within this long (default 30 s) */
  writeEveryMs?: number;
  /** listeners hear of added notes after this long, once for all of them (default 1 s) */
  tellAfterMs?: number;
  /** (tests) pauses between attempts to read a file that is there and cannot be read */
  readRetryMs?: readonly number[];
  /** (tests) names for photos */
  newId?: (now: number) => string;
}

export interface ParkMemoryStore {
  get(): ParkMemory;
  /** what the park tells: untrusted, added up as far as it is understood */
  note(notes: unknown): void;
  /** rejects with `INVALID_ARGS…` (not a PNG, too large, not a small picture) or `park-photo:save-failed (code)` */
  addPhoto(png: unknown, thumb: unknown): Promise<ParkMemory>;
  /** null: no such photo (any more), or not a name of this module's */
  photo(id: unknown): Promise<Uint8Array | null>;
  /** rejects with `park-memory:clear-failed` when something of it is still on disk */
  clear(): Promise<ParkMemory>;
  /** after a photo or `clear` at once; after notes a little later, once */
  onChange(cb: (memory: ParkMemory) => void): () => void;
  /** write now what is not written yet */
  flush(): Promise<void>;
  flushSync(): void;
  dispose(): Promise<void>;
}

const READ_RETRY_MS: readonly number[] = [100, 300, 600];
/** what the park tells is kept so many times while the file cannot be read */
const MISSED_MOST = 2000;
/** a copy that a crash left between writing and renaming (`tmpOf`) */
const COPY_RE = /^park-memory\.json\.tmp-[0-9a-f]{8}$/;

function code(err: unknown): string {
  return (err as NodeJS.ErrnoException | null)?.code ?? 'unknown';
}

export async function createParkMemoryStore(opts: ParkMemoryStoreOptions = {}): Promise<ParkMemoryStore> {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? ((m: string) => console.warn(`[park-memory] ${m}`));
  const writeEveryMs = opts.writeEveryMs ?? WRITE_EVERY_MS;
  const tellAfterMs = opts.tellAfterMs ?? TELL_AFTER_MS;
  const newId = opts.newId ?? newPhotoId;
  const file = opts.dir ? join(opts.dir, PARK_MEMORY_FILE) : '';
  const photos = opts.dir ? join(opts.dir, PARK_PHOTOS_DIR) : '';
  const dir = opts.dir ?? '';
  /** without a folder the photos of this run are kept here */
  const held = new Map<string, Uint8Array>();

  /* ------------------------------------ load ------------------------------------ */

  let memory = emptyParkMemory();
  /**
   * The file is there and cannot be read now (a virus scanner, a sync client): that is not an empty memory, so
   * nothing is written over it. What the park tells meanwhile, to be added once it can be read; null: it was read
   */
  let missed: { notes: unknown; at: number }[] | null = null;

  /** null: it cannot be read now */
  async function load(): Promise<ParkMemory | null> {
    try {
      return sanitizeParkMemory(JSON.parse(await readFile(file, 'utf8')));
    } catch (err) {
      const what = code(err);
      const damaged = err instanceof SyntaxError || what === 'EISDIR';
      if (what !== 'ENOENT' && !damaged) return null;
      // missing is the usual first run; one that is damaged is left on disk until there is something to write
      if (damaged) log(`cannot read the memory (${err instanceof SyntaxError ? 'not JSON' : what}): it starts empty`);
      return emptyParkMemory();
    }
  }
  if (file) {
    let read = await load();
    for (const ms of opts.readRetryMs ?? READ_RETRY_MS) {
      if (read) break;
      await new Promise((r) => setTimeout(r, ms));
      read = await load();
    }
    if (read) memory = read;
    else {
      missed = [];
      log('cannot read the memory now: it is not written over, and read again later');
    }
    await sweepCopies();
  }
  memory = decay(memory, now());

  /** what a crash in the middle of writing left; false: something is still there */
  async function sweepCopies(): Promise<boolean> {
    let all = true;
    const names = await readdir(dir).catch((err: unknown) => {
      if (code(err) !== 'ENOENT') all = false;
      return [];
    });
    for (const name of names) if (COPY_RE.test(name)) all = (await remove(join(dir, name))) && all;
    return all;
  }
  async function remove(path: string): Promise<boolean> {
    try {
      await unlink(path);
    } catch (err) {
      if (code(err) === 'ENOENT') return true;
      log(`cannot remove a file (${code(err)})`);
      return false;
    }
    return true;
  }
  /** it can be read by now: the memory is that one, and what was told since */
  async function recover(): Promise<boolean> {
    if (!missed) return true;
    const read = await load();
    // cleared, or read by somebody else, while this one was reading
    if (!missed) return true;
    if (!read) return false;
    const told = missed;
    missed = null;
    memory = read;
    for (const m of told) memory = applyNotes(memory, m.notes, m.at);
    memory = decay(memory, now());
    log('the memory can be read again');
    tellSoon();
    return true;
  }

  /* ------------------------------------ write ------------------------------------ */

  let dirty = false;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> = Promise.resolve();
  /** a write is under way with what was not written yet */
  let under = false;
  /** how often `flushSync` wrote: a write that began before is an older memory */
  let syncs = 0;
  /** photos that went for newer ones: the memory on disk may still list them */
  let gone: string[] = [];
  let disposed = false;
  /** said once, not every time it is tried again */
  let failing = false;

  const tmpOf = (path: string): string => `${path}.tmp-${randomBytes(4).toString('hex')}`;

  async function writeNow(): Promise<void> {
    if (!file || !dirty) return;
    if (!(await recover())) return changed(); // later once more
    dirty = false;
    under = true;
    const began = syncs;
    const tmp = tmpOf(file);
    const without = gone;
    gone = [];
    try {
      const text = JSON.stringify(memory);
      await mkdir(dir, { recursive: true });
      await writeFile(tmp, text, 'utf8');
      // at once with the look at `syncs`: `flushSync` cannot come in between
      if (syncs === began) renameSync(tmp, file);
      else await unlink(tmp).catch(() => undefined);
      failing = false;
      for (const id of without) await remove(join(photos, `${id}.png`));
    } catch (err) {
      gone = [...without, ...gone];
      changed(); // tried again
      if (!failing) log(`cannot write the memory (${code(err)})`);
      failing = true;
      await unlink(tmp).catch(() => undefined);
    } finally {
      under = false;
    }
  }

  function stopWriteTimer(): void {
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = undefined;
  }

  function flush(): Promise<void> {
    stopWriteTimer();
    // one write after the other; each writes the memory as it is then
    writing = writing.then(writeNow);
    return writing;
  }

  function flushSync(): void {
    stopWriteTimer();
    if (!file || (!dirty && !under) || missed) return;
    dirty = false;
    const tmp = tmpOf(file);
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(tmp, JSON.stringify(memory), 'utf8');
      renameSync(tmp, file);
      syncs++;
    } catch (err) {
      dirty = true;
      log(`cannot write the memory (${code(err)})`);
      try {
        unlinkSync(tmp);
      } catch {
        /* ignore */
      }
    }
  }

  function changed(): void {
    dirty = true;
    if (!file || writeTimer || disposed) return;
    writeTimer = setTimeout(() => {
      writeTimer = undefined;
      void flush();
    }, writeEveryMs);
    writeTimer.unref?.();
  }

  // to be read again also when the park tells nothing
  if (missed) changed();

  /* ------------------------------------ telling ------------------------------------ */

  const listeners = new Set<(m: ParkMemory) => void>();
  let tellTimer: ReturnType<typeof setTimeout> | undefined;

  function tell(): void {
    if (tellTimer) clearTimeout(tellTimer);
    tellTimer = undefined;
    for (const cb of [...listeners]) {
      try {
        cb(memory);
      } catch (err) {
        log(`a listener failed (${err instanceof Error ? err.name : 'error'})`);
      }
    }
  }

  function tellSoon(): void {
    if (tellTimer || disposed) return;
    tellTimer = setTimeout(tell, tellAfterMs);
    tellTimer.unref?.();
  }

  /* ------------------------------------ photos ------------------------------------ */

  /** photos and `clear` one after the other: a photo that is still being written is not cleared around */
  let queue: Promise<unknown> = Promise.resolve();
  function inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  }

  /** remove this module's files of the photo folder; false: not all of them went */
  async function sweepPhotos(): Promise<boolean> {
    if (!photos) {
      held.clear();
      return true;
    }
    let names: string[];
    try {
      names = await readdir(photos);
    } catch (err) {
      return code(err) === 'ENOENT'; // no folder: nothing of ours
    }
    let all = true;
    for (const name of names) {
      if (ownPhotoFile(name) === null) continue;
      all = (await remove(join(photos, name))) && all;
    }
    return all;
  }

  const store: ParkMemoryStore = {
    get: () => memory,
    note(notes) {
      if (missed && missed.length < MISSED_MOST) missed.push({ notes, at: now() });
      const next = applyNotes(memory, notes, now());
      if (next === memory) return;
      memory = next;
      changed();
      tellSoon();
    },
    addPhoto(png, thumb) {
      if (!isWholePng(png)) return Promise.reject(new Error('INVALID_ARGS: not a PNG picture of a size to keep'));
      if (!isThumb(thumb)) return Promise.reject(new Error('INVALID_ARGS: not a small picture'));
      const data = Uint8Array.from(png); // the page's buffer is not held on to
      return inTurn(async () => {
        // the others would be taken for forgotten ones
        if (!(await recover())) throw new Error('park-photo:save-failed (memory)');
        const at = now();
        const id = newId(at);
        if (!isPhotoId(id) || memory.photos.some((p) => p.id === id)) throw new Error('park-photo:save-failed (name)');
        if (photos) {
          const path = join(photos, `${id}.png`);
          const tmp = tmpOf(path);
          try {
            await mkdir(photos, { recursive: true });
            await writeFile(tmp, data, { flush: true });
            await rename(tmp, path);
          } catch (err) {
            await unlink(tmp).catch(() => undefined); // half a picture is no picture
            throw new Error(`park-photo:save-failed (${code(err)})`);
          }
        } else {
          held.set(id, data);
        }
        const next = addPhoto(decay(memory, at), { id, at, thumb });
        memory = next.memory;
        if (file) gone.push(...next.dropped);
        else for (const old of next.dropped) held.delete(old);
        dirty = true;
        await flush();
        tell();
        return memory;
      });
    },
    async photo(id) {
      if (!isPhotoId(id) || !memory.photos.some((p) => p.id === id)) return null;
      if (!photos) return held.get(id) ?? null;
      try {
        const data = await readFile(join(photos, `${id}.png`));
        return isWholePng(data) ? new Uint8Array(data) : null;
      } catch {
        return null;
      }
    },
    clear() {
      return inTurn(async () => {
        memory = decay(emptyParkMemory(), now());
        missed = null;
        gone = [];
        dirty = true;
        await flush();
        const written = !failing;
        const swept = await sweepPhotos();
        const copies = !file || (await sweepCopies());
        if (photos) await rmdir(photos).catch(() => undefined); // only when nothing else is in it
        tell();
        if (!written || !swept || !copies) throw new Error('park-memory:clear-failed');
        return memory;
      });
    },
    onChange(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    flush,
    flushSync,
    async dispose() {
      disposed = true;
      if (tellTimer) clearTimeout(tellTimer);
      tellTimer = undefined;
      listeners.clear();
      await queue;
      await flush();
    }
  };
  return store;
}
