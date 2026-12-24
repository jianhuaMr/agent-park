/** The small handle that turns the island (turn.ts): two arrows on a strip of paper, there only while the pointer is near. */
import { useEffect, useRef, type RefObject } from 'react';
import type { OfficeEngine } from '../../engine/api';
import { useT } from '../hooks';
import type { BodyHandlers } from './body';
import { attachTurn, type Shown } from './turn';

/** its size, CSS px (widget.css) */
export const HANDLE = { width: 46, height: 16 } as const;

export function TurnHandle(p: {
  engineRef: RefObject<OfficeEngine | null>;
  handlers: BodyHandlers;
  shown: boolean;
  /** hears about the pointer on it and the hand that holds it */
  near: Shown;
  place: { left: number; bottom: number };
  zoom: number;
}): React.JSX.Element {
  const t = useT();
  const ref = useRef<HTMLButtonElement>(null);
  const { engineRef, near } = p;
  const handlers = useRef(p.handlers);
  handlers.current = p.handlers;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const end = attachTurn(el, {
      engine: () => engineRef.current,
      held: (on, x, y) => {
        // let go outside, nobody may tell that the pointer left it
        if (!on) near.set('handle', el.contains(document.elementFromPoint(x, y)));
        near.set('held', on);
        handlers.current.turn(on, x, y);
      }
    });
    return () => {
      end();
      near.set('handle', false);
    };
  }, [engineRef, near]);
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      className={`ao-wturn${p.shown ? ' is-shown' : ''}`}
      // hidden it is not there for the pointer either: a click goes to what is behind
      data-hit={p.shown ? '' : undefined}
      data-testid="widget-turn"
      aria-label={t('wdg.turn')}
      style={{ left: p.place.left, bottom: p.place.bottom, transform: p.zoom === 1 ? undefined : `scale(${p.zoom})` }}
      onPointerEnter={() => near.set('handle', true)}
      onPointerLeave={() => near.set('handle', false)}
      onContextMenu={(e) => {
        e.preventDefault();
        p.handlers.context(null);
      }}
    >
      <svg width="36" height="10" viewBox="0 0 36 10" aria-hidden="true">
        <path d="M6 1.5 2.5 5 6 8.5M30 1.5 33.5 5 30 8.5M14.5 2.5v5M18 2.5v5M21.5 2.5v5" />
      </svg>
    </button>
  );
}
