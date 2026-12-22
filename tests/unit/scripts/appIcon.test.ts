import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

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
