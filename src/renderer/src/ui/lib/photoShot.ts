/** One picture: ask the engine, put it on the card, make the PNG; whatever goes wrong is null. */
import type { OfficeEngine } from '../../engine/api';
import { composeCard, PHOTO_H, PHOTO_W, type CardText } from './photoCard';

/** drop the pixels at once: two canvases of this size are 30 MB */
function drop(c: HTMLCanvasElement | null | undefined): void {
  if (!c) return;
  c.width = 0;
  c.height = 0;
}

export async function shoot(
  engine: Pick<OfficeEngine, 'photo'> | null,
  text: CardText,
  /** lets the page draw between the two heavy parts */
  breathe: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0)),
  compose: typeof composeCard = composeCard
): Promise<Blob | null> {
  let photo: HTMLCanvasElement | null | undefined;
  let card: HTMLCanvasElement | null = null;
  try {
    photo = engine?.photo?.(PHOTO_W, PHOTO_H);
    if (!photo || !photo.width || !photo.height) return null;
    await breathe();
    card = compose(photo, text);
    drop(photo);
    const c = card;
    return c ? await new Promise<Blob | null>((done) => c.toBlob(done, 'image/png')) : null;
  } catch {
    return null;
  } finally {
    drop(photo);
    drop(card);
  }
}
