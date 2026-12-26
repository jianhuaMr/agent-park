/** One delivery of a person in a list: what it is, when, and whether it was looked at. */
import type { DeliveryRecord } from '@shared/staff';
import type { Locale } from '@shared/types';
import type { TFunction } from '../../i18n';
import { formatClock, formatDateTime } from '../../i18n/format';
import { localDate } from '../../store/staff';
import { KindIcon } from './KindIcon';

export function whenLabel(at: number, now: number, t: TFunction): string {
  const day = localDate(at);
  if (day === localDate(now)) return `${t('time.today')} ${formatClock(at)}`;
  if (day === localDate(now - 86_400_000)) {
    const y = t('time.yesterday');
    return `${y.charAt(0).toUpperCase()}${y.slice(1)} ${formatClock(at)}`;
  }
  return day.slice(5).replace('-', '/');
}

export function DeliveryRow({
  record: r,
  now,
  locale,
  t,
  open,
  current,
  testId
}: {
  record: DeliveryRecord;
  now: number;
  locale: Locale;
  t: TFunction;
  open: () => void;
  /** it is the one on the card */
  current?: boolean;
  testId: string;
}): React.JSX.Element {
  const items = r.items ?? [];
  const first = items[0];
  const text = r.summary ?? '';
  const label = r.kind === 'note' || !first ? t('pf.noteItem', { text: text.slice(0, 24) + (text.length > 24 ? '…' : '') }) : first.name;
  return (
    <li className={`ao-pf-row${current ? ' is-current' : ''}`} data-testid={testId} data-unseen={r.unseen ? 'true' : undefined}>
      <KindIcon kind={r.kind} size={20} count={items.length} />
      <span className="ao-pf-row-name" title={r.summary ?? label}>
        {label}
      </span>
      {r.unseen ? <span className="ao-unseen">{t('dlv.unseen')}</span> : null}
      <span className="ao-pf-row-when" title={formatDateTime(r.at, locale)}>
        {whenLabel(r.at, now, t)}
      </span>
      <button type="button" className="ao-btn sm" onClick={open} disabled={current}>
        {t('dlv.open')}
      </button>
    </li>
  );
}
