/**
 * The card and its PNG without stopping the park: to put it together and to pack it takes a tenth of a
 * second, and on the page's own thread that would be a tenth of a second without a picture. So a worker
 * does both, and does it without the graphics card: large pictures that go through it hold up everything
 * on the screen. A worker for each photo: it starts while the photo is being painted, and goes when
 * the island rests; a photo is seldom taken.
 */
import type { PhotoStripe } from '../../engine/api';
import { later, type Chore } from '../../engine/park/later';
import { Card, type CardText } from './photoCard';

/** no sign of life from the worker: the page does it itself */
export const START_MS = 3000;
/** it has the picture and does not answer: no photo */
export const PACK_MS = 15_000;

/** what the worker is told: which card, then the parts of its picture, then null: that was all of it. No other word: what is said here is on the card */
export type ToWorker = CardPlan | PhotoStripe | null;
export interface CardPlan {
  /** the picture, px */
  w: number;
  h: number;
  text: CardText;
}
export interface CardMaker {
  /** a part of the picture; its pixels are given away */
  add(part: PhotoStripe): void;
  /** all of them are there; null: no PNG */
  make(): Promise<Blob | null>;
  stop(): void;
}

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

/** without a worker */
async function here({ w, h, text }: CardPlan, parts: readonly PhotoStripe[]): Promise<Blob | null> {
  const card = new Card(document.createElement('canvas'), w, h, text);
  for (const p of parts) card.put(p);
  const c = card.finish();
  if (!c) return null;
  const png = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png'));
  // 17 MB, at once
  c.width = c.height = 0;
  return png;
}

/** the page waits until a worker that ends is really gone, up to two pictures long: not while the island moves */
function* end(w: Worker): Chore {
  w.terminate();
}

/** Ask for it with the first part of the picture: the worker starts while the others are painted. */
export function startCard(plan: CardPlan): CardMaker {
  let w: Worker | null = null;
  /** what came before the worker was there; only when it has said that it can, the page gives it away */
  const parts: PhotoStripe[] = [];
  let given = false;
  const give = (): void => {
    for (const p of parts.splice(0)) w!.postMessage(p, [p.pixels.buffer]);
  };
  let ready: Promise<boolean | null> = Promise.resolve(null);
  try {
    w = new Worker(new URL('./photoPng.worker.ts', import.meta.url), { type: 'module' });
    ready = answer<boolean>(w, START_MS).then((can) => {
      // (it may answer when nobody wants its card any more)
      if (!can || !w) return false;
      given = true;
      w.postMessage(plan);
      give();
      return true;
    });
    // told by `make`
    ready.catch(() => undefined);
  } catch {
    /* no worker to be had */
  }
  return {
    add(part) {
      parts.push(part);
      if (given) give();
    },
    async make() {
      if (!(await ready)) return here(plan, parts.splice(0));
      const png = answer<Blob>(w!, PACK_MS);
      w!.postMessage(null);
      return png;
    },
    stop() {
      parts.length = 0;
      if (w) later.add(end(w));
      w = null;
    }
  };
}
