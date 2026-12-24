/**
 * The group photo is the one file this program writes outside its own folders: the bytes are
 * checked, the page gives no path, a file that is there is replaced only when the system asked
 * about exactly that one, and "cancelled" is not "failed".
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { PHOTO_MAX_BYTES, photoFileName, requirePng, savePhoto, type SavePhotoDeps } from '../../../src/main/shell/savePhoto';

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  if (type === 'IEND') out.writeUInt32BE(0xae426082, 8 + data.length); // the others are not looked at
  return out;
}
function png(): Uint8Array {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(1, 0);
  head.writeUInt32BE(1, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Uint8Array(Buffer.concat([sig, chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(5))), chunk('IEND', Buffer.alloc(0))]));
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** a real folder and a dialog that answers in turn: a path, or null = closed */
function setup(answers: (string | null)[]) {
  const dir = mkdtempSync(join(tmpdir(), 'ap-photo-'));
  dirs.push(dir);
  const asked: string[] = [];
  const deps: SavePhotoDeps = {
    folder: () => dir,
    ask: async (p) => {
      asked.push(basename(p));
      expect(dirname(p)).toBe(dir);
      const a = answers.shift();
      if (a === undefined) throw new Error('asked too often');
      return a === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: join(dir, a) };
    },
    exists: existsSync,
    create: (p, data) => writeFile(p, data, { flag: 'wx' }),
    replace: (from, to) => rename(from, to),
    remove: (p) => rm(p, { force: true })
  };
  return { dir, asked, deps };
}

describe('what may be saved', () => {
  it('a whole PNG passes, as it is', () => {
    const p = png();
    expect(requirePng(p)).toBe(p);
  });

  it('anything else is refused before the dialog opens', async () => {
    const good = png();
    const bad: [string, unknown][] = [
      ['nothing', undefined],
      ['a path', 'C:/somewhere/x.png'],
      ['a list of numbers', [...good]],
      ['an ArrayBuffer', good.buffer],
      ['empty', new Uint8Array()],
      ['only the signature', good.slice(0, 8)],
      ['another signature', Uint8Array.from(good, (b, i) => (i === 1 ? 0x51 : b))],
      ['cut off', good.slice(0, good.length - 1)],
      ['with something behind it', new Uint8Array([...good, 1])],
      ['too large', new Uint8Array(PHOTO_MAX_BYTES + 1)]
    ];
    for (const [what, v] of bad) {
      const { deps, asked, dir } = setup([]);
      await expect(savePhoto(v, 'x', deps), what).rejects.toThrow('INVALID_ARGS');
      expect(asked, what).toEqual([]);
      expect(readdirSync(dir), what).toEqual([]);
    }
  });
});

describe('the suggested name', () => {
  it('keeps letters of every language, digits, spaces and dashes', () => {
    expect(photoFileName('合影 2026-01-31')).toBe('合影 2026-01-31.png');
    expect(photoFileName('Group photo 2026-01-31.png')).toBe('Group photo 2026-01-31.png');
  });

  it('can never hold a folder, a drive, a device or a second extension', () => {
    expect(photoFileName('../../start/evil.exe')).toBe('start evil exe.png');
    expect(photoFileName('C:\\Users\\x\\a')).toBe('C Users x a.png');
    expect(photoFileName('a\u0000b\nc:stream')).toBe('a b c stream.png');
    for (const v of ['..', '', '   ', 'CON', 'lpt1.png', 42, null, undefined]) expect(photoFileName(v), String(v)).toBe('Agent Park.png');
    expect([...photoFileName('长'.repeat(500))].length).toBe(84);
  });
});

describe('saving', () => {
  it('writes the bytes to the chosen place and nowhere else', async () => {
    const { deps, dir, asked } = setup(['mine.png']);
    const p = png();
    await expect(savePhoto(p, '合影 2026-01-31', deps)).resolves.toBe('saved');
    expect(asked).toEqual(['合影 2026-01-31.png']);
    expect(readdirSync(dir)).toEqual(['mine.png']);
    expect(new Uint8Array(readFileSync(join(dir, 'mine.png')))).toEqual(p);
  });

  it('a closed dialog is "cancelled" and writes nothing', async () => {
    const { deps, dir } = setup([null]);
    await expect(savePhoto(png(), 'x', deps)).resolves.toBe('cancelled');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('a second photo of the day is offered a free name', async () => {
    const { deps, dir, asked } = setup([null]);
    writeFileSync(join(dir, 'x.png'), 'first');
    writeFileSync(join(dir, 'x 2.png'), 'second');
    await savePhoto(png(), 'x', deps);
    expect(asked).toEqual(['x 3.png']);
  });

  it('a file the system asked about is replaced', async () => {
    const { deps, dir } = setup(['old.png']);
    writeFileSync(join(dir, 'old.png'), 'old');
    await expect(savePhoto(png(), 'x', deps)).resolves.toBe('saved');
    expect(new Uint8Array(readFileSync(join(dir, 'old.png')))).toEqual(png());
    expect(readdirSync(dir)).toEqual(['old.png']);
  });

  it('when replacing fails, at the writing or at the last step, the older file is untouched and nothing else is left', async () => {
    for (const step of ['create', 'replace'] as const) {
      const { deps, dir } = setup(['old.png']);
      writeFileSync(join(dir, 'old.png'), 'the older picture');
      deps[step] = async (p: string, data: unknown) => {
        if (data instanceof Uint8Array) await writeFile(p, data.slice(0, 10));
        throw Object.assign(new Error(`failed at '${p}'`), { code: 'ENOSPC' });
      };
      await expect(savePhoto(png(), 'x', deps), step).rejects.toThrow('photo:save-failed (ENOSPC)');
      expect(readdirSync(dir), step).toEqual(['old.png']);
      expect(readFileSync(join(dir, 'old.png'), 'utf8'), step).toBe('the older picture');
    }
  });

  it('the longest name a file may have can be replaced too', async () => {
    const name = `${'n'.repeat(200)}.png`;
    const { deps, dir } = setup([name]);
    writeFileSync(join(dir, name), 'old');
    await expect(savePhoto(png(), 'x', deps)).resolves.toBe('saved');
    expect(new Uint8Array(readFileSync(join(dir, name)))).toEqual(png());
  });

  it('a name without its extension gets it; when that file is there, the system is asked again', async () => {
    const a = setup(['holiday']);
    await expect(savePhoto(png(), 'x', a.deps)).resolves.toBe('saved');
    expect(readdirSync(a.dir)).toEqual(['holiday.png']);

    const b = setup(['holiday', null]);
    writeFileSync(join(b.dir, 'holiday.png'), 'old');
    await expect(savePhoto(png(), 'x', b.deps)).resolves.toBe('cancelled');
    expect(b.asked).toEqual(['x.png', 'holiday.png']);
    expect(readFileSync(join(b.dir, 'holiday.png'), 'utf8')).toBe('old');
  });

  it('a file that appears between the question and the writing stays', async () => {
    const { deps, dir, asked } = setup(['holiday', null]);
    const exists = deps.exists;
    let first = true;
    deps.exists = (p) => {
      const there = exists(p);
      if (basename(p) === 'holiday.png' && first) {
        first = false;
        writeFileSync(p, 'somebody else');
      }
      return there;
    };
    await expect(savePhoto(png(), 'x', deps)).resolves.toBe('cancelled');
    expect(asked).toEqual(['x.png', 'holiday.png']);
    expect(readFileSync(join(dir, 'holiday.png'), 'utf8')).toBe('somebody else');
  });

  it('a failure says so without the path, and leaves no half picture', async () => {
    const { deps, dir } = setup(['mine.png']);
    deps.create = async (p, data) => {
      await writeFile(p, data.slice(0, 10));
      throw Object.assign(new Error(`ENOSPC: no space left, write '${p}'`), { code: 'ENOSPC' });
    };
    const err = await savePhoto(png(), 'x', deps).catch((e: unknown) => e as Error);
    expect((err as Error).message).toBe('photo:save-failed (ENOSPC)');
    expect(readdirSync(dir)).toEqual([]);
  });
});
