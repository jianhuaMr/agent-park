/**
 * `shell:savePhoto`: the group photo, saved through the system's "save as". The one place outside
 * the app's own folders this program writes to (docs/AGENTS.md, rule 7), so:
 * - only the user names the path, in the dialog, for this one picture; the page never does,
 * - only a whole PNG of a sensible size is written,
 * - an existing file is replaced only when the system has asked about exactly that file, and only
 *   by a picture that is written whole already: when that fails, the older file is as it was.
 * No Electron imports: the dialog and the disk come in from outside.
 */
import { randomBytes } from 'node:crypto';
import { dirname, extname, join } from 'node:path';

export const PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const NAME_MAX = 80;
const FALLBACK_NAME = 'Agent Park';

/** signature, then the IHDR chunk; and at the very end an IEND chunk (a cut picture has none) */
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
const PNG_END = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

/** the bytes, or an error: what a page sends is not trusted */
export function requirePng(v: unknown): Uint8Array {
  if (!(v instanceof Uint8Array)) throw new Error('INVALID_ARGS: the picture must be bytes');
  if (v.length > PHOTO_MAX_BYTES) throw new Error('INVALID_ARGS: the picture is too large');
  const has = (bytes: readonly number[], from: number): boolean => from >= 0 && bytes.every((b, i) => v[from + i] === b);
  if (v.length < PNG_HEAD.length + PNG_END.length || !has(PNG_HEAD, 0) || !has(PNG_END, v.length - PNG_END.length)) throw new Error('INVALID_ARGS: not a PNG picture');
  return v;
}

/** device names Windows keeps for itself, with any extension */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** letters, digits, spaces, "_" and "-" of the wanted name: no folder, no dot, no control character */
export function photoFileName(v: unknown): string {
  const raw = typeof v === 'string' ? v.slice(0, 1000).replace(/\.png$/i, '') : '';
  const clean = [...raw.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/ {2,}/g, ' ')].slice(0, NAME_MAX).join('').trim();
  return `${clean && !RESERVED.test(clean) ? clean : FALLBACK_NAME}.png`;
}

/** the first name in `dir` that is free: "x.png", "x 2.png", … (the dialog's suggestion only) */
function freePath(dir: string, name: string, exists: (p: string) => boolean): string {
  const stem = name.slice(0, -4);
  for (let i = 1; i < 100; i++) {
    const p = join(dir, i === 1 ? name : `${stem} ${i}.png`);
    if (!exists(p)) return p;
  }
  return join(dir, name);
}

export interface SavePhotoDeps {
  /** the folder the dialog opens in */
  folder(): string;
  /** the system's dialog; it asks before it returns a file that is there already */
  ask(defaultPath: string): Promise<{ canceled: boolean; filePath?: string }>;
  exists(path: string): boolean;
  /** a new file; fails with EEXIST when it is there */
  create(path: string, data: Uint8Array): Promise<void>;
  /** put a file in the place of another one, in the same folder */
  replace(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** 'cancelled': the dialog was closed; an error: not saved (its message never holds the path) */
export async function savePhoto(png: unknown, name: unknown, deps: SavePhotoDeps): Promise<'saved' | 'cancelled'> {
  const data = requirePng(png);
  let suggested = freePath(deps.folder(), photoFileName(name), deps.exists);
  for (;;) {
    const answer = await deps.ask(suggested);
    if (answer.canceled || !answer.filePath) return 'cancelled';
    const asked = extname(answer.filePath).toLowerCase() === '.png';
    // some systems return a name without its extension
    const path = asked ? answer.filePath : `${answer.filePath}.png`;
    const there = deps.exists(path);
    if (!asked && there) {
      suggested = path; // the system asked about another name: let it ask about this one
      continue;
    }
    // replacing: written beside the older file first (a short name: the chosen one may be as long as names get)
    const target = there ? join(dirname(path), `~agent-park-${randomBytes(6).toString('hex')}.tmp`) : path;
    try {
      await deps.create(target, data);
      if (there) await deps.replace(target, path);
      return 'saved';
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code ?? 'unknown';
      if (!there && code === 'EEXIST') {
        suggested = path; // it came into being this very moment: somebody else's file
        continue;
      }
      await deps.remove(target).catch(() => undefined); // half a picture is no picture
      throw new Error(`photo:save-failed (${code})`);
    }
  }
}
