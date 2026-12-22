/**
 * Island form (docs/WIDGET.md §2.2): the engine's `widget` scene (a small island of the park,
 * places by priority, live bubbles) in a canvas of the native size × scale. Dragging works on
 * empty island space.
 */
import { useState } from 'react';
import type { Place } from '@shared/types';
import { createSceneEngine } from '../../engine/scene';
import { useDrawnPlace, useT } from '../hooks';
import type { BodyProps } from './body';
import { FoldedChip } from './forms';
import { PARK_PLACES } from './model';
import { useWidgetEngine } from './useWidgetEngine';

/** Native size of the island scene (world px), × the widget scale = CSS px (main: WIDGET_NATIVE). */
export const OFFICE_NATIVE = { width: 210, height: 124 } as const;

export function OfficeBody(p: BodyProps): React.JSX.Element {
  const t = useT();
  const [place, giveUpPark] = useDrawnPlace(p.place);
  const [shown, setShown] = useState<Place>(place);
  const canvasRef = useWidgetEngine(p, place, (common) => {
    const made = createSceneEngine(place, { ...common, onFailed: giveUpPark });
    setShown(made.place);
    return made.engine;
  });
  const folded = p.entries.slice(PARK_PLACES);
  return (
    <div className="ao-woffice" data-engine="" data-place={shown} style={{ width: OFFICE_NATIVE.width * p.scale, height: OFFICE_NATIVE.height * p.scale }} data-testid="widget-office">
      <canvas key={place} ref={canvasRef} className="ao-widget-canvas" />
      {shown !== 'park' ? null : folded.length > 0 ? (
        <FoldedChip entries={folded} locale={p.locale} small={p.scale <= 1} zoom={p.scale >= 3 ? 1.2 : 1} onClick={() => p.onFolded(folded.map((e) => e.agent.id))} />
      ) : p.ready && p.entries.length === 0 ? (
        <span className="ao-wchip ao-wempty" data-testid="widget-empty">
          {t('widget.empty')}
        </span>
      ) : null}
    </div>
  );
}
