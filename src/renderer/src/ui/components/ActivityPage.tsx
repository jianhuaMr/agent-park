/**
 * (v0.1.2) The 动态 page of the panel (docs/tasks/V012.md C6): today, newest first, hour by hour;
 * yesterday folded away below. A line names a colleague and goes to them; nothing needs a click.
 * The collaboration record is read through `collabView` (ui/lib/today.ts), never interpreted here.
 */
import { useMemo } from 'react';
import type { FeedItem, Locale } from '@shared/types';
import { localizeFeed } from '../../i18n/agentText';
import { formatClock } from '../../i18n/format';
import { feedLook, officeActions, useOffice, type ToastLevel } from '../../store/store';
import { useNow, useT } from '../hooks';
import { choosePerson } from './AgentList';
import { buildActivity, type ActivityKind, type ActivityRow } from '../lib/activity';
import { buildToday, type TodayRow } from '../lib/today';
import { Icon, type IconName } from './Icon';

const KIND_ICON: Record<ActivityKind, IconName> = {
  asked: 'chat',
  came: 'bell',
  delivered: 'check',
  finished: 'check',
  error: 'warning'
};

const KIND_LOOK: Record<ActivityKind, ToastLevel> = { asked: 'info', came: 'warning', delivered: 'success', finished: 'success', error: 'error' };

function lookOf(r: ActivityRow): ToastLevel {
  // a guessed wait keeps its pale look (TRUST.md §2.4)
  return r.feed ? feedLook(r.feed) : KIND_LOOK[r.kind];
}

function textOf(r: ActivityRow, locale: Locale): string {
  return r.text ?? (r.feed ? localizeFeed(r.feed as FeedItem, locale) : '');
}

export function ActivityPage(): React.JSX.Element {
  const t = useT();
  const feed = useOffice((s) => s.feed);
  const collab = useOffice((s) => s.collab);
  const agents = useOffice((s) => s.agents);
  const locale = useOffice((s) => s.locale);
  const now = useNow(60_000); // the day turns over; times are minutes
  const record = useMemo(() => buildToday(collab ?? undefined, now, agents, locale), [collab, agents, locale, now]);
  const hours = useMemo(() => buildActivity(feed, record.today, now), [feed, record, now]);

  const go = (id: string | null): void => {
    const who = id ? officeActions().agents[id] : undefined;
    if (who) choosePerson(who);
  };

  return (
    <div className="ao-activity" role="log" aria-label={t('feed.title')} data-testid="today">
      {hours.length === 0 ? (
        <p className="ao-list-empty" data-testid="today-empty">
          {t('feed.empty')}
        </p>
      ) : (
        hours.map((h) => (
          <section key={h.start} className="ao-hour">
            <h3 className="ao-hour-head">{formatClock(h.start)}</h3>
            <ol className="ao-act-rows" data-testid="today-rows">
              {h.rows.map((r) => {
                const known = !!r.agentId && r.agentId in agents;
                const body = (
                  <>
                    <time dateTime={new Date(r.at).toISOString()}>{formatClock(r.at)}</time>
                    <span className="ao-act-icon">
                      <Icon name={KIND_ICON[r.kind]} size={12} />
                    </span>
                    <span className="ao-act-text">{textOf(r, locale)}</span>
                  </>
                );
                return (
                  <li key={r.id} className={`ao-act lv-${lookOf(r)}${r.demo ? ' is-demo' : ''}`} data-kind={r.kind} data-moment={r.id}>
                    {known ? (
                      <button type="button" className="ao-act-btn" onClick={() => go(r.agentId)}>
                        {body}
                      </button>
                    ) : (
                      <div className="ao-act-btn is-static">{body}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
      {record.yesterday.length > 0 ? (
        <details className="ao-yesterday" data-testid="today-yesterday">
          <summary>{t('today.yesterday')}</summary>
          <ol className="ao-act-rows" data-testid="today-yesterday-rows">
            {record.yesterday.map((r: TodayRow) => (
              <li key={r.id} className={`ao-act${r.demo ? ' is-demo' : ''}`} data-moment={r.id}>
                {r.agentId && r.agentId in agents ? (
                  <button type="button" className="ao-act-btn" onClick={() => go(r.agentId)}>
                    <time dateTime={new Date(r.at).toISOString()}>{r.time}</time>
                    <span className="ao-act-text">{r.text}</span>
                  </button>
                ) : (
                  <div className="ao-act-btn is-static">
                    <time dateTime={new Date(r.at).toISOString()}>{r.time}</time>
                    <span className="ao-act-text">{r.text}</span>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
