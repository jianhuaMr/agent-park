/**
 * The mark of a state, the same signs as on the bubbles in the park (engine/park/render/labels.ts):
 * "!" waits for you, "?" may wait (pale) or is unconfirmed (grey), "×" an error, a small sheet of
 * paper for a delivery, a dot for the quiet states. Colours: the shared legend (widget.css).
 */
import type { AttentionLevel } from '@shared/attention';
import type { CountPart } from './model';

const SIGN: Partial<Record<AttentionLevel, string>> = { waiting: '!', maybeWaiting: '?', error: '×', unconfirmed: '?' };

export function Mark({ level }: { level: AttentionLevel }): React.JSX.Element {
  return (
    <i className={`ao-wmark mk-${level}`} aria-hidden="true">
      {SIGN[level] ?? ''}
    </i>
  );
}

/** a mark with its words, or only with its number */
export function Part({ part, short, icon }: { part: CountPart; short?: boolean; icon?: React.ReactNode }): React.JSX.Element {
  return (
    <span className={`ao-wpart lv-${part.level}`} title={short ? part.text : undefined}>
      {icon ?? <Mark level={part.level} />}
      <span>{short ? part.n : part.text}</span>
    </span>
  );
}
