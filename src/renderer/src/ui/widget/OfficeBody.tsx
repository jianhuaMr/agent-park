/**
 * Island form (docs/WIDGET.md §2.2): the engine's `widget` scene (a small island of the park,
 * places by priority, live bubbles) in a canvas of the native size × scale. Dragging works on
 * empty island space; the handle under it turns the island.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Place } from '@shared/types';
import { createSceneEngine } from '../../engine/scene';
import { useDrawnPlace, useT } from '../hooks';
import { isMac } from '../lib/platform';
import type { BodyProps } from './body';
import { FoldedChip } from './forms';
import { PARK_PLACES } from './model';
import { handlePlace, Shown, turnable } from './turn';
import { HANDLE, TurnHandle } from './TurnHandle';
import { useWidgetEngine } from './useWidgetEngine';

/** Native size of the island scene (world px), × the widget scale = CSS px (main: WIDGET_NATIVE). */
export const OFFICE_NATIVE = { width: 210, height: 124 } as const;

export function OfficeBody(p: BodyProps): React.JSX.Element {
  const t = useT();
  const [place, giveUpPark] = useDrawnPlace(p.place);
  const [shown, setShown] = useState<Place>(place);
  /** what is drawn can be turned by hand */
  const [turns, setTurns] = useState(false);
  const [handle, setHandle] = useState(false);
  const [near] = useState(() => new Shown(setHandle));
  useEffect(() => () => near.stop(), [near]);
  const { handlers } = p;
  const own = useMemo(
    () => ({
      ...handlers,
      over: (on: boolean) => {
        near.set('island', on);
        handlers.over(on);
      }
    }),
    [handlers, near]
  );
  const canvasRef = useWidgetEngine({ ...p, handlers: own }, place, (common) => {
    const made = createSceneEngine(place, { ...common, touchpad: isMac(window.office.platform), onFailed: giveUpPark });
    setShown(made.place);
    setTurns(turnable(made.engine));
    return made.engine;
  });
  const folded = p.entries.slice(PARK_PLACES);
  const zoom = p.scale >= 3 ? 1.2 : 1;
  const width = OFFICE_NATIVE.width * p.scale;

  // the handle keeps clear of the "+N" chip, which is as wide as its words
  const boxRef = useRef<HTMLDivElement>(null);
  const [chip, setChip] = useState(0);
  useLayoutEffect(() => setChip(boxRef.current?.querySelector('.ao-wfolded')?.getBoundingClientRect().width ?? 0));
  return (
    <div ref={boxRef} className="ao-woffice" data-engine="" data-place={shown} style={{ width, height: OFFICE_NATIVE.height * p.scale }} data-testid="widget-office">
      <canvas key={place} ref={canvasRef} className="ao-widget-canvas" />
      {shown !== 'park' ? null : folded.length > 0 ? (
        <FoldedChip entries={folded} locale={p.locale} small={p.scale <= 1} zoom={zoom} onClick={() => p.onFolded(folded.map((e) => e.agent.id))} />
      ) : p.ready && p.entries.length === 0 ? (
        <span className="ao-wchip ao-wempty" data-testid="widget-empty">
          {t('widget.empty')}
        </span>
      ) : null}
      {turns ? <TurnHandle engineRef={p.engineRef} handlers={handlers} shown={handle} near={near} zoom={zoom} place={handlePlace(width, chip, HANDLE.width * zoom, zoom)} /> : null}
    </div>
  );
}
