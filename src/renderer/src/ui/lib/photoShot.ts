/** One picture: the engine paints it part by part, a worker makes the card and its PNG; whatever goes wrong is null. */
import type { OfficeEngine } from '../../engine/api';
import { PHOTO_H, PHOTO_W, type CardText } from './photoCard';
import { startCard, type CardMaker } from './photoPng';

export async function shoot(engine: Pick<OfficeEngine, 'develop'> | null, text: CardText): Promise<Blob | null> {
  if (!engine?.develop) return null;
  let card: CardMaker | null = null;
  try {
    // the moment of the picture is now: nothing comes before it
    const { add, make } = (card = startCard({ w: PHOTO_W, h: PHOTO_H, text }));
    return (await engine.develop(PHOTO_W, PHOTO_H, add)) ? await make() : null;
  } catch {
    return null;
  } finally {
    card?.stop();
  }
}
