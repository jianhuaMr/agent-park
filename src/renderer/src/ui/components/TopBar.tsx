/**
 * (v0.1.2) What floats in the corners of the canvas (docs/tasks/V012.md A2–A4): top left the mark,
 * the name and the numbers that are not zero; top right three small buttons; bottom left the
 * button of the 动态 page. Nothing here has a bar of its own: the park lies under all of it.
 */
import { useMemo, useState } from 'react';
import type { AttentionLevel } from '@shared/attention';
import { signalFactsFromEnv, signalLevel } from '@shared/signal';
import type { MessageKey } from '../../i18n';
import { officeRoster } from '../../store/selectors';
import { officeActions, useOffice } from '../../store/store';
import { useNow, useT } from '../hooks';
import { localizeError } from '../lib/errors';
import { cornerCounts, nextAtLevel, type CornerLevel } from '../lib/people';
import { signalText } from '../lib/signalText';
import { Icon, LogoMark } from './Icon';

const COUNT: Record<CornerLevel, { label: MessageKey; hint: MessageKey; testId: string }> = {
  waiting: { label: 'top.waiting', hint: 'top.waitingHint', testId: 'waiting' },
  error: { label: 'top.error', hint: 'top.errorHint', testId: 'error' },
  delivered: { label: 'top.delivered', hint: 'top.deliveredHint', testId: 'delivered' },
  working: { label: 'top.working', hint: 'top.workingHint', testId: 'working' },
  maybeWaiting: { label: 'top.maybe', hint: 'top.maybeHint', testId: 'maybe' }
};

/** to the one who has been at that level longest; pressed again, to the next */
function jumpTo(level: AttentionLevel): void {
  const s = officeActions();
  const id = nextAtLevel(officeRoster(s.agents), level, s.selectedId);
  if (id) s.select(id, { focus: true });
}

export function TopBar(): React.JSX.Element {
  return (
    <>
      <Corner />
      <Actions />
      <FeedButton />
    </>
  );
}

function Corner(): React.JSX.Element {
  const t = useT();
  const agents = useOffice((s) => s.agents);
  // one way to count (TRUST.md §2.6): the roster the widget and the tray count
  const roster = useMemo(() => officeRoster(agents), [agents]);
  const counts = useMemo(() => cornerCounts(roster), [roster]);
  // demo people are counted like everyone else, so the corner says plainly that they are a demo
  const demoCount = useMemo(() => roster.filter((e) => e.agent.origin === 'demo').length, [roster]);
  // where the picture comes from: precise / estimating / not connected; unknown until the environment info has arrived
  const env = useOffice((s) => s.env);
  const now = useNow(60_000);
  const signal = env ? signalLevel(signalFactsFromEnv(env), now) : null;
  const signalWords = signal ? signalText(signal, t) : null;

  return (
    <header className="ao-corner" data-testid="topbar">
      <div className="ao-float ao-brand">
        <LogoMark size={22} />
        <span className="ao-brand-name">{t('app.title')}</span>
        {signal && signalWords ? (
          <span className={`ao-signal is-${signal}`} role="img" aria-label={signalWords.line} title={signalWords.line} data-testid="signal-light" data-level={signal}>
            <span className="ao-signal-dot" aria-hidden="true" />
          </span>
        ) : null}
      </div>
      {counts.length > 0 || demoCount > 0 ? (
        <div className="ao-float ao-counts" role="group" aria-label={t('top.counts')}>
          {counts.map(({ level, n }) => (
            <button
              key={level}
              type="button"
              className={`ao-count st-${level}`}
              onClick={() => jumpTo(level)}
              title={t(COUNT[level].hint)}
              data-testid={`counter-${COUNT[level].testId}`}
            >
              <span className={`ao-dot st-${level}`} aria-hidden="true" />
              <span className="ao-count-label">{t(COUNT[level].label)}</span>
              <b data-testid={`count-${COUNT[level].testId}`}>{n}</b>
            </button>
          ))}
          {demoCount > 0 ? (
            <button
              type="button"
              className="ao-count st-demo"
              onClick={() => officeActions().openDialog({ kind: 'settings', tab: 'office' })}
              title={t('top.demoHint')}
              data-testid="demo-indicator"
            >
              <span className="ao-count-label">{t('top.demoShort', { n: demoCount })}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

function Actions(): React.JSX.Element {
  const t = useT();
  const locale = useOffice((s) => s.locale);
  const widgetEnabled = useOffice((s) => s.settings.widget.enabled);
  const peopleOpen = useOffice((s) => s.ui.side.open && s.ui.side.tab === 'people' && !s.ui.side.detailId);
  const [widgetBusy, setWidgetBusy] = useState(false);

  const toggleWidget = async (): Promise<void> => {
    setWidgetBusy(true);
    try {
      await window.office.setWidgetEnabled(!widgetEnabled);
    } catch (err) {
      officeActions().pushToast({ level: 'error', text: localizeError(err, locale) });
    } finally {
      setWidgetBusy(false);
    }
  };

  return (
    <div className="ao-float ao-actions" role="toolbar" aria-label={t('top.actions')}>
      <button
        type="button"
        className={`ao-tool-btn${peopleOpen ? ' is-toggled' : ''}`}
        aria-pressed={peopleOpen}
        onClick={() => officeActions().toggleSide('people')}
        title={t('top.people')}
        aria-label={t('top.people')}
        data-testid="open-people"
      >
        <Icon name="team" size={16} />
      </button>
      <button
        type="button"
        className={`ao-tool-btn${widgetEnabled ? ' is-toggled' : ''}`}
        aria-pressed={widgetEnabled}
        disabled={widgetBusy}
        onClick={() => void toggleWidget()}
        title={widgetEnabled ? t('top.widgetOnHint') : t('top.widgetOffHint')}
        aria-label={t('top.widget')}
        data-testid="toggle-widget"
      >
        <Icon name="widget" size={16} />
      </button>
      <button
        type="button"
        className="ao-tool-btn"
        onClick={() => officeActions().openDialog({ kind: 'settings', tab: 'general' })}
        title={t('top.settings')}
        aria-label={t('top.settings')}
        data-testid="open-settings"
      >
        <Icon name="gear" size={16} />
      </button>
    </div>
  );
}

function FeedButton(): React.JSX.Element {
  const t = useT();
  const open = useOffice((s) => s.ui.side.open && s.ui.side.tab === 'feed' && !s.ui.side.detailId);
  return (
    <div className="ao-float ao-feed-open">
      <button
        type="button"
        className={`ao-tool-btn${open ? ' is-toggled' : ''}`}
        aria-pressed={open}
        onClick={() => officeActions().toggleSide('feed')}
        title={t('feed.title')}
        aria-label={t('feed.title')}
        data-testid="open-feed"
      >
        <Icon name="bolt" size={16} />
      </button>
    </div>
  );
}
