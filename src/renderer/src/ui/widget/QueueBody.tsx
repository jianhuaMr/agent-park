/**
 * Queue form (docs/WIDGET.md §2.1): cut-out people on a strip of ground, whoever needs the user
 * in line at the anchored side (engine/park/queue). The canvas is as wide as the ground; people
 * without a place are on the signpost at the far end.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RosterEntry } from '@shared/attention';
import { QueueEngine, queueSize } from '../../engine/park/queue/engine';
import { LENGTHS } from '../../engine/park/queue/sim';
import { useT } from '../hooks';
import type { BodyProps } from './body';
import { FoldedChip } from './forms';
import { anchorIsRight } from './model';
import { useWidgetEngine } from './useWidgetEngine';

export function QueueBody(p: BodyProps): React.JSX.Element {
  const t = useT();
  const [cast, setCast] = useState<{ length: number; folded: RosterEntry[] }>({ length: LENGTHS[0], folded: [] });
  const [over, setOver] = useState(false);
  const engine = useRef<QueueEngine | null>(null);
  const side = anchorIsRight(p.anchor) ? 'right' : 'left';
  const { handlers } = p;
  const own = useMemo(
    () => ({
      ...handlers,
      over: (v: boolean) => {
        setOver(v);
        handlers.over(v);
      }
    }),
    [handlers]
  );
  const canvasRef = useWidgetEngine({ ...p, handlers: own }, 'queue', (common) => {
    engine.current = new QueueEngine({ ...common, side, onCast: (length, folded) => setCast({ length, folded }), onFailed: p.onBroken });
    return engine.current;
  });
  useEffect(() => engine.current?.setSide(side), [side]);
  const size = queueSize(cast.length, p.scale);
  return (
    <div className={`ao-wqueue is-${side}`} data-engine="" style={size} data-testid="widget-queue">
      <canvas ref={canvasRef} className="ao-widget-canvas" />
      {cast.folded.length > 0 ? (
        <div className="ao-wsign" style={{ zoom: p.scale <= 1 ? 0.92 : p.scale >= 3 ? 1.2 : 1 }}>
          <FoldedChip entries={cast.folded} locale={p.locale} small zoom={1} onClick={() => p.onFolded(cast.folded.map((e) => e.agent.id))} />
        </div>
      ) : null}
      {over && p.ready && p.entries.length === 0 ? (
        <span className="ao-wchip ao-wempty" data-testid="widget-empty">
          {t('widget.empty')}
        </span>
      ) : null}
    </div>
  );
}
