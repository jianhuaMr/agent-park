import { describe, expect, it } from 'vitest';
import { dumpKinds, glMegabytes, graphicsBytes, pictureBytes } from '../../../scripts/lib/memory-parts.mjs';

const MB = 1048576;
const colour = { w: 1024, h: 1024, format: 0x8058, samples: 4, kind: 'renderbuffer' as const };

describe('what the park has on the graphics card', () => {
  it('counts every point of a smooth picture, and smaller copies of a texture', () => {
    expect(pictureBytes(colour)).toBe(16 * MB);
    expect(pictureBytes({ w: 256, h: 2048, format: 0x8229, samples: 1, kind: 'texture' })).toBe(MB / 2);
    expect(pictureBytes({ w: 4, h: 4, format: 0x8229, samples: 1, levels: 3, kind: 'texture' })).toBe(16 + 4 + 1);
  });
  it('is told by kind, the largest first, and adds up', () => {
    const seen = { pictures: [colour], buffers: [{ target: 0x8892, bytes: MB }, { target: 0x8892, bytes: MB }, { target: 0x8893, bytes: MB }] };
    expect(Object.entries(glMegabytes(seen))).toEqual([['renderbuffer 1024x1024, 4 samples, colour', 16], ['2 buffers of points', 2], ['1 buffers of indices', 1]]);
    expect(graphicsBytes(seen)).toBe(19 * MB);
  });
});

describe("Chromium's own accounting", () => {
  const size = (mb: number): object => ({ attrs: { size: { type: 'scalar', units: 'bytes', value: (mb * MB).toString(16) } } });
  it('is taken by process and kind: the kind itself, or what lies right below it', () => {
    const traceEvents = [
      { ph: 'v', pid: 7, args: { dumps: { allocators: { malloc: size(8), 'malloc/partitions': size(6), 'gpu/a': size(1), 'gpu/b': size(2), 'gpu/b/deep': size(2), 'global/x': size(9) } } } },
      { ph: 'v', pid: 7, args: { dumps: { allocators: { v8: size(3) } } } },
      { ph: 'X', pid: 8 }
    ];
    expect(dumpKinds({ traceEvents })).toEqual({ 7: { malloc: 8, gpu: 3, v8: 3 } });
  });
});
