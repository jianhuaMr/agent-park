/**
 * The status bar ("pill") and the "+N" chip of the drawn forms: DOM + small figure canvases
 * (docs/WIDGET.md §2.3). Pointer handling (hover / click / drag / menu) of the status bar is
 * delegated to WidgetApp through `data-agent-id`.
 */
import type { RosterEntry } from '@shared/attention';
import type { Locale } from '@shared/types';
import { textUnits } from '../../engine/text';
import { translate } from '../../i18n';
import { KindIcon } from '../components/KindIcon';
import { useStaffOf, useT } from '../hooks';
import type { BodyProps } from './body';
import { Figure } from './Figure';
import { Mark, Part } from './Mark';
import {
  deliveredKindOf,
  domZoom,
  foldedParts,
  hotLevel,
  moreLine,
  moreOf,
  pillHeads,
  pillText,
  poseFor
} from './model';

/** words of all states next to each other fit the pill up to this many letter widths */
const PILL_UNITS = 26;

/** The people a drawn form has no place for, whoever needs the user first (click: the list of them). */
export function FoldedChip({ entries, locale, small, zoom, onClick }: { entries: RosterEntry[]; locale: Locale; small: boolean; zoom: number; onClick(): void }): React.JSX.Element {
  const more = moreOf(entries);
  const parts = foldedParts(more, locale);
  const hot = hotLevel(more.counts);
  return (
    <button
      type="button"
      className={`ao-wchip ao-wfolded${hot ? ` is-hot lv-${hot}` : ''}`}
      data-hit=""
      data-testid="widget-folded"
      data-hot={hot ?? undefined}
      style={{ zoom }}
      title={moreLine(more, locale)}
      onClick={onClick}
    >
      <b>{hot ? `+${more.count}` : translate(locale, 'wdg.more.mixed', { n: more.count })}</b>
      {parts.map((q, i) => (
        <Part key={q.level} part={q} short={i > 0 || !hot || (small && textUnits(q.text) > 12)} />
      ))}
    </button>
  );
}

export function PillBody(p: BodyProps): React.JSX.Element {
  const t = useT();
  const text = pillText(p.counts, p.locale);
  // the capsule takes the colour of the most urgent level (WIDGET.md §2.3)
  const hot = text.hot ? hotLevel(p.counts) : null;
  const deliveredKind = p.counts.delivered > 0 ? deliveredKindOf(p.entries) : undefined;
  // in words: the state that gives the capsule its colour
  const parts = [...text.parts].sort((a, b) => Number(b.level === hot) - Number(a.level === hot));
  const tight = textUnits(text.text) > PILL_UNITS;
  return (
    <div
      className={`ao-wpill${hot ? ` is-hot lv-${hot}` : ''}${p.listOpen ? ' is-open' : ''}`}
      data-hit=""
      data-testid="widget-pill"
      data-hot={hot ?? undefined}
      aria-label={text.text}
    >
      {text.hot ? (
        <span className="ao-wpill-heads">
          {pillHeads(p.entries).map((e) => (
            <PillHead key={e.agent.id} entry={e} zoom={domZoom(p.scale)} />
          ))}
        </span>
      ) : null}
      {text.parts.length === 0 ? <span className="ao-wpill-text">{text.text}</span> : null}
      {parts.map((q, i) => (
        <Part
          key={q.level}
          part={q}
          short={i > 0 && tight}
          icon={
            q.level === 'delivered' && deliveredKind ? (
              <span className="ao-wpill-kind" data-testid="widget-pill-kind">
                <KindIcon kind={deliveredKind} size={14} />
              </span>
            ) : undefined
          }
        />
      ))}
      {p.focusMode && !text.hot ? <span className="ao-wpill-focus">{t('wdg.focus')}</span> : null}
    </div>
  );
}

function PillHead({ entry: e, zoom }: { entry: RosterEntry; zoom: number }): React.JSX.Element {
  const pose = poseFor(e);
  const staff = useStaffOf(e.agent);
  return (
    <span className="ao-wpill-head" data-agent-id={e.agent.id}>
      <Figure seed={e.agent.avatarSeed} kind={e.agent.kind} pose={pose.pose} uncertain={pose.uncertain} still={false} marker={false} height={28} zoom={zoom} appearance={staff?.appearance} />
    </span>
  );
}
