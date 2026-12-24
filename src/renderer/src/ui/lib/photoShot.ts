/** One picture: the engine paints it part by part, a worker makes the card and its PNG; whatever goes wrong is null. */
import type { OfficeEngine } from '../../engine/api';
import { whenIdle } from '../../engine/park/later';
import { PHOTO_H, PHOTO_W, type CardText } from './photoCard';
import { startCard, type CardMaker } from './photoPng';

/** ms the page needs to put up the window of the finished photo: it begins when that much is left until the next picture */
const SHOW_MS = 8;

export async function shoot(engine: Pick<OfficeEngine, 'develop'> | null, text: CardText): Promise<Blob | null> {
  if (!engine?.develop) return null;
  const its: { card?: CardMaker } = {};
  try {
    // the moment of the picture is now: nothing comes before it. The worker begins with the first part, not with
    // the shutter: it takes the graphics card and the page some time, and the island in the hand needs both just then
    const all = await engine.develop(PHOTO_W, PHOTO_H, (part) => (its.card ??= startCard({ w: PHOTO_W, h: PHOTO_H, text })).add(part));
    const png = all && its.card ? await its.card.make() : null;
    if (png) await new Promise<void>((free) => whenIdle(free, SHOW_MS));
    return png;
  } catch {
    return null;
  } finally {
    its.card?.stop();
  }
}
