/** One picture: ask the engine, put it on the card, make the PNG; whatever goes wrong is null. */
import type { OfficeEngine } from '../../engine/api';
import { composeCard, PHOTO_H, PHOTO_W, type CardText } from './photoCard';
import { drop, startPng, type PngMaker } from './photoPng';

export async function shoot(
  engine: Pick<OfficeEngine, 'photo'> | null,
  text: CardText,
  /** lets the page draw between the two heavy parts */
  breathe: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0)),
  compose: typeof composeCard = composeCard
): Promise<Blob | null> {
  let photo: HTMLCanvasElement | null | undefined;
  let card: HTMLCanvasElement | null = null;
  let png: PngMaker | null = null;
  try {
    photo = engine?.photo?.(PHOTO_W, PHOTO_H);
    if (!photo || !photo.width || !photo.height) return null;
    png = startPng();
    await breathe();
    card = compose(photo, text);
    drop(photo);
    return card ? await png.make(card) : null;
  } catch {
    return null;
  } finally {
    png?.stop();
    drop(photo);
    drop(card);
  }
}
