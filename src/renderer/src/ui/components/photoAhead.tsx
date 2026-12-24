/**
 * The window of the finished photo, painted once while nothing happens. Its soft shadow, its round
 * corners and a picture made smaller are ways to paint that the graphics card has to be taught the first
 * time, and that takes as long as one or two pictures of the display: the island behind it, which a hand
 * may be turning just then, would stand still. So a plain copy of it lies over the park for a moment, a
 * thousandth of it: no point of the screen changes by it, and no pointer, tab key or screen reader meets it.
 */
import { useEffect, useRef, type ReactElement } from 'react';
import { later, type Chore } from '../../engine/park/later';
import { officeStore, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { still } from './panelAhead';
import { PhotoWindow } from './PhotoPreview';

/**
 * Pictures of the display it lies there: until it has come up and its image is in. Not a time: in a window
 * that is hidden nothing is painted, and there it waits
 */
const STAYS = 24;
/** one point, drawn as large as the photo */
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function Copy(): ReactElement {
  const t = useT();
  const words = (['photo.again', 'photo.done', 'photo.save'] as const).map((w, i) => (
    <button key={w} type="button" className={`ao-btn${i === 2 ? ' primary' : ''}`}>
      {t(w)}
    </button>
  ));
  return <PhotoWindow url={DOT} footer={words} onClose={() => undefined} />;
}

/** over the page, as good as invisible */
export function lay(page: HTMLElement): () => void {
  const box = document.createElement('div');
  box.className = 'ao-painted-ahead';
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  box.append(page);
  document.body.append(box);
  return () => box.remove();
}

function* paint(): Chore {
  // it is open for real, or another window lies there: nothing is to be put over that
  if (officeStore.getState().ui.photo.mode !== 'off' || document.querySelector('[aria-modal="true"]')) return;
  const page = still(<Copy />);
  if (!page) return;
  for (const el of page.querySelectorAll('[role="dialog"]')) for (const a of ['role', 'aria-modal']) el.removeAttribute(a);
  for (const img of page.querySelectorAll('img')) [img.width, img.height] = [2376, 1778];
  yield;
  const off = lay(page);
  let left = STAYS;
  const seen = (): void => void (left-- > 0 ? requestAnimationFrame(seen) : off());
  seen();
}

/** once per window, as soon as there is a park to take a photo in */
export function usePhotoAhead(): void {
  const begun = useRef(false);
  const park = useOffice((s) => s.ready && s.ui.parkDrawn && s.order.length > 0);
  useEffect(() => {
    if (!park || begun.current) return;
    begun.current = true;
    later.add(paint());
  }, [park]);
}
