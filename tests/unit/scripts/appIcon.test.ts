import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { encodeIcns, ICNS, macIconSvg, packRuns, tilePath, withoutEdge } from '../../../scripts/lib/mac-icon.mjs';

describe('icon.ico', () => {
  const ico = readFileSync(new URL('../../../resources/icon.ico', import.meta.url));

  it('holds every size Windows asks for', () => {
    expect(ico.readUInt16LE(2)).toBe(1);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
    expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  });

  it('has entries that fill the file exactly', () => {
    const n = ico.readUInt16LE(4);
    let end = 6 + 16 * n;
    for (let i = 0; i < n; i++) {
      expect(ico.readUInt32LE(6 + 16 * i + 12)).toBe(end);
      end += ico.readUInt32LE(6 + 16 * i + 8);
    }
    expect(end).toBe(ico.length);
  });
});

/** the other way round, as the system reads it */
function unpackRuns(b: Uint8Array, n: number): { bytes: number[]; used: number } {
  const bytes: number[] = [];
  let i = 0;
  while (bytes.length < n) {
    const c = b[i++]!;
    if (c < 128) for (let k = 0; k <= c; k++) bytes.push(b[i++]!);
    else {
      for (let k = 0; k < c - 125; k++) bytes.push(b[i]!);
      i++;
    }
  }
  return { bytes, used: i };
}

describe('icon.icns', () => {
  const file = readFileSync(new URL('../../../resources/icon.icns', import.meta.url));

  it('holds every size the Finder and the Dock ask for, each as wide as it says', () => {
    expect(file.toString('latin1', 0, 4)).toBe('icns');
    expect(file.readUInt32BE(4)).toBe(file.length);
    const found: [string, number][] = [];
    for (let at = 8; at < file.length; at += file.readUInt32BE(at + 4)) {
      const type = file.toString('latin1', at, at + 4);
      const body = file.subarray(at + 8, at + file.readUInt32BE(at + 4));
      if (body.toString('latin1', 1, 4) === 'PNG') found.push([type, body.readUInt32BE(16)]);
      else {
        // alpha, red, green, blue one after the other, and nothing left over
        expect(body.toString('latin1', 0, 4)).toBe('ARGB');
        const px = type === 'ic04' ? 16 : 32;
        let used = 4;
        for (let c = 0; c < 4; c++) used += unpackRuns(body.subarray(used), px * px).used;
        expect(used).toBe(body.length);
        found.push([type, px]);
      }
    }
    expect(found).toEqual(ICNS.map((e) => [...e]));
  });

  it('packs runs so that they come out as they went in', () => {
    const cases = [[], [1], [1, 1], [1, 1, 1], [1, 2, 3, 3, 3, 3, 4], Array.from({ length: 700 }, () => 9), Array.from({ length: 700 }, (_, i) => (i * 37) % 251), [...Array.from({ length: 129 }, (_, i) => i), 5, 5, 5]];
    for (const c of cases) {
      const packed = packRuns(Uint8Array.from(c));
      expect(unpackRuns(packed, c.length)).toEqual({ bytes: c, used: packed.length });
    }
  });

  it('refuses to be written with a size missing', () => {
    expect(() => encodeIcns(new Map())).toThrow(/no picture of 16 px/);
  });

  it('stands on Apple’s grid: a tile of 824 in 1024, on whole pixels where it is tiny, without the paper edge', () => {
    const svg = (name: string): string => readFileSync(new URL(`../../../resources/${name}.svg`, import.meta.url), 'utf8');
    const drawings = { logo: svg('logo'), small: svg('logo-small') };
    expect(macIconSvg(1024, drawings)).toContain(tilePath(100, 824, 185.4));
    expect(macIconSvg(16, drawings)).toMatch(/d="M[\d.]+ 64H/);
    expect(withoutEdge(drawings.logo)).not.toContain('stroke="#fdf9ef"');
    expect(() => withoutEdge('<svg/>')).toThrow(/paper edge/);
  });
});
