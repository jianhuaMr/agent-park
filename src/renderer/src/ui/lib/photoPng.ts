/**
 * The card as a PNG without stopping the park: `toBlob` holds the page's own thread for some 40 ms
 * until the graphics card has given the picture back, and packs it there in pieces of 15 ms. So a
 * worker does both. A worker for each photo, gone with it: it starts while the card is being made,
 * and a photo is seldom taken.
 */

/** drop the pixels at once: two canvases of this size are 30 MB */
export function drop(c: HTMLCanvasElement | null | undefined): void {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

/** no sign of life from the worker: the page does it itself */
export const START_MS = 3000;
/** it has the picture and does not answer: no photo */
export const PACK_MS = 15_000;

export interface PngMaker {
  /** takes the canvas over and drops it; null: no PNG */
  make(c: HTMLCanvasElement): Promise<Blob | null>;
  stop(): void;
}

const here = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise((done) => c.toBlob(done, 'image/png'));

/** the next message, or null: an error, or nothing for `ms` */
function answer<T>(w: Worker, ms: number): Promise<T | null> {
  return new Promise((done) => {
    const late = setTimeout(done, ms, null);
    const end = (v: T | null): void => {
      clearTimeout(late);
      done(v);
    };
    w.onmessage = (e: MessageEvent<T>) => end(e.data);
    w.onmessageerror = () => end(null);
    w.onerror = (e) => {
      e.preventDefault();
      end(null);
    };
  });
}

/** hands the picture to the worker; false: the canvas still has it */
async function hand(c: HTMLCanvasElement, w: Worker): Promise<boolean> {
  let picture: ImageBitmap | undefined;
  try {
    picture = await createImageBitmap(c);
    w.postMessage(picture, [picture]);
    return true;
  } catch {
    picture?.close();
    return false;
  }
}

/** Ask for it before the card is made: the worker starts meanwhile. */
export function startPng(): PngMaker {
  let w: Worker | null = null;
  let ready: Promise<boolean | null> = Promise.resolve(null);
  try {
    w = new Worker(new URL('./photoPng.worker.ts', import.meta.url), { type: 'module' });
    ready = answer<boolean>(w, START_MS);
  } catch {
    /* no worker to be had */
  }
  return {
    async make(c) {
      try {
        if (!w || !(await ready) || !(await hand(c, w))) return await here(c);
        drop(c);
        return await answer<Blob>(w, PACK_MS);
      } finally {
        drop(c);
      }
    },
    stop: () => w?.terminate()
  };
}
