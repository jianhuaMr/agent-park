/** The other thread of photoPng.ts: one picture comes in, one PNG (or null) goes out. */

/**
 * While the picture is read back the graphics process does nothing else, and at first it also has to
 * wait there until the photo is drawn. The park's next picture goes back to the size of the window and
 * cannot do that without the graphics process: it stood for 28 ms. So the park goes first; by then
 * only the copying is left.
 */
const PARK_FIRST_MS = 120;

async function png(picture: ImageBitmap): Promise<Blob | null> {
  try {
    await new Promise((r) => setTimeout(r, PARK_FIRST_MS));
    const c = new OffscreenCanvas(picture.width, picture.height);
    // the picture itself becomes the canvas: nothing is drawn once more, no pixel can change
    c.getContext('bitmaprenderer')!.transferFromImageBitmap(picture);
    return await c.convertToBlob({ type: 'image/png' });
  } catch {
    return null;
  }
}

self.onmessage = async (e: MessageEvent<ImageBitmap>): Promise<void> => self.postMessage(await png(e.data));
// it has loaded and can do it: only then the page gives its picture away
self.postMessage(typeof OffscreenCanvas === 'function');

export {};
