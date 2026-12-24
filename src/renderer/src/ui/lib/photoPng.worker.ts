/** The other thread of photoPng.ts: a picture comes in, part by part, one PNG of its card (or null) goes out. */
import { Card } from './photoCard';
import type { ToWorker } from './photoPng';

let card: Card<OffscreenCanvas> | null = null;

async function png(): Promise<Blob | null> {
  try {
    const c = card?.finish();
    if (!c) return null;
    const made = await c.convertToBlob({ type: 'image/png' });
    // 17 MB, at once: the worker itself stays until the island rests
    c.width = c.height = 0;
    return made;
  } catch {
    return null;
  } finally {
    card = null;
  }
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>): Promise<void> => {
  if (!data) return self.postMessage(await png());
  try {
    if ('text' in data) card = new Card(new OffscreenCanvas(1, 1), data.w, data.h, data.text);
    else card?.put(data);
  } catch {
    // no card: that is the answer when it is asked for
    card = null;
  }
};
// it has loaded and can do it: only then the page gives its picture away
self.postMessage(typeof OffscreenCanvas === 'function');
