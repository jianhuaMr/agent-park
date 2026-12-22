/**
 * Equal vertices once (pure). The mesher writes three vertices per triangle; on round things most
 * of them are the same six times over, and a person is mostly round things. Drawn by index the
 * graphics chip works each of them out only once. Not a pixel changes.
 */
export function weld(verts: Float32Array, size: number): { verts: Float32Array; index: Uint32Array } {
  const n = verts.length / size;
  const bits = new Uint32Array(verts.buffer, verts.byteOffset, verts.length);
  const out = new Uint32Array(verts.length);
  const index = new Uint32Array(n);
  let cap = 16;
  while (cap < n * 2) cap *= 2;
  /** vertex number + 1 by its hash; 0: free */
  const table = new Uint32Array(cap);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const at = i * size;
    let h = 17;
    for (let k = 0; k < size; k++) h = Math.imul(h ^ bits[at + k]!, 0x9e3779b1) ^ (h >>> 13);
    h = (h ^ (h >>> 15)) & (cap - 1);
    for (;;) {
      const j = table[h]!;
      if (j === 0) {
        out.set(bits.subarray(at, at + size), count * size);
        table[h] = ++count;
        index[i] = count - 1;
        break;
      }
      const o = (j - 1) * size;
      let k = 0;
      while (k < size && out[o + k] === bits[at + k]) k++;
      if (k === size) {
        index[i] = j - 1;
        break;
      }
      h = (h + 1) & (cap - 1);
    }
  }
  return { verts: new Float32Array(out.buffer.slice(0, count * size * 4)), index };
}
