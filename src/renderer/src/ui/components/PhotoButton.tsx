/** The group photo's button, next to the camera controls; only while the park is on the canvas. */
import { useEffect, useRef } from 'react';
import { officeActions, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { Icon } from './Icon';

export function PhotoButton(): React.JSX.Element | null {
  const t = useT();
  const park = useOffice((s) => s.ui.parkDrawn);
  const on = useOffice((s) => s.ui.photo.mode !== 'off');
  const ref = useRef<HTMLButtonElement>(null);
  const was = useRef(on);

  // the bar and the preview are gone and took the focus with them: back to where it began
  useEffect(() => {
    if (was.current && !on && (document.activeElement === null || document.activeElement === document.body)) ref.current?.focus({ preventScroll: true });
    was.current = on;
  }, [on]);

  if (!park) return null;
  return (
    <button
      ref={ref}
      type="button"
      className={`ao-tool-btn ao-photo-open${on ? ' is-toggled' : ''}`}
      aria-pressed={on}
      onClick={() => officeActions().photo({ type: on ? 'close' : 'open' })}
      title={t('photo.openHint')}
      aria-label={t('photo.open')}
      data-testid="open-photo"
    >
      <Icon name="camera" size={16} />
    </button>
  );
}
