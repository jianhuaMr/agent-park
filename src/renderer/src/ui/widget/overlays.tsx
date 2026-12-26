/**
 * Widget overlay cards (docs/WIDGET.md §4, §5, §7): hover card, quick card (pinned on click),
 * "while you were away" card and the pill's "needs me" list. They open toward the inside of
 * the screen (the window grows temporarily, see WidgetApp).
 */
import { useState } from 'react';
import type { AttentionLevel, RosterEntry } from '@shared/attention';
import { PROVIDER_LABEL, providerOf } from '@shared/provider';
import type { AgentSnapshot, Delivery, Locale } from '@shared/types';
import { formatRelativeTime } from '../../i18n/format';
import { translateCount, type TFunction } from '../../i18n';
import { departmentById } from '../../store/staff';
import { isDemoPath } from '../../store/delivery';
import { useOffice } from '../../store/store';
import { DeliveryFiles } from '../components/DeliveryFiles';
import { KindIcon } from '../components/KindIcon';
import { useStaffOf } from '../hooks';
import { Figure } from './Figure';
import { Mark } from './Mark';
import { goToApp } from '@shared/goTo';
import { goToWords } from '../lib/goTo';
import { canResumeInTerminal, handleWhereKey } from '../lib/handleWhere';
import {
  animatesInFocus,
  activityWithElapsed,
  deliveryFacts,
  levelWord,
  minutesLabel,
  poseFor,
  refAgent,
  statusLine,
  timeLabel,
  waitingDetail,
  type AwayDigest
} from './model';

interface Common {
  t: TFunction;
  locale: Locale;
  now: number;
  still: boolean;
  /**
   * (WP9) precise mode (hooks) is known to be off: a guessed wait says how it becomes certain,
   * with a link to the settings (TRUST.md §2.4). Absent = on, or not known yet.
   */
  precise?: { off: boolean; open(): void };
}

/** (WP9) "开启精准模式后，这里会是确定的。" + a link to the hooks settings */
function PreciseHint({ agent, precise, t }: { agent: Pick<AgentSnapshot, 'sessionId'>; precise: Common['precise']; t: TFunction }): React.JSX.Element | null {
  const tool = providerOf(agent.sessionId);
  // precise mode exists for Claude Code only: say so instead of offering it
  if (tool !== 'claude') {
    return (
      <p className="ao-wline is-muted ao-wprecise" data-testid="widget-guess-only">
        {t('detail.guessOnly', { tool: PROVIDER_LABEL[tool] })}
      </p>
    );
  }
  if (!precise?.off) return null;
  return (
    <p className="ao-wline is-muted ao-wprecise" data-testid="widget-precise-hint">
      {t('wdg.preciseHint')}{' '}
      <button type="button" className="ao-wlink" onClick={precise.open}>
        {t('wdg.preciseLink')}
      </button>
    </p>
  );
}

function LevelTag({ entry }: { entry: Pick<RosterEntry, 'level' | 'agent'> }): React.JSX.Element {
  const locale = useOffice((s) => s.locale);
  return (
    <span className={`ao-wtag lv-${entry.level}`}>
      <Mark level={entry.level} />
      {levelWord(entry, locale)}
    </span>
  );
}

/** `delivery`: the delivery the quick card was opened for (already acknowledged since). */
function CardHead({ entry, t, still, delivery }: { entry: RosterEntry; t: TFunction; still: boolean; delivery?: Delivery }): React.JSX.Element {
  const a = entry.agent;
  const shown: RosterEntry = delivery && entry.level === 'calm' ? { ...entry, level: 'delivered', agent: { ...a, delivery } } : entry;
  const pose = poseFor(shown);
  const staff = useStaffOf(a);
  const dept = useOffice((s) => (staff ? departmentById(s.staff, staff.departmentId) : undefined));
  return (
    <div className="ao-wcard-head">
      <div className={`ao-wcard-fig lv-${shown.level}`}>
        <Figure
          seed={a.avatarSeed}
          kind={a.kind}
          pose={pose.pose}
          uncertain={pose.uncertain}
          still={still && entry.level !== 'waiting'}
          height={30}
          appearance={staff?.appearance}
          deskItem={pose.deskItem}
        />
      </div>
      <div className="ao-wcard-id">
        <b>{staff?.name ?? a.displayName}</b>
        <span>
          {dept?.name ?? a.project.name}
          {a.origin === 'demo' ? (
            <em className="ao-wdemo-mark" title={t('wdg.demoHint')}>
              {t('wdg.demo')}
            </em>
          ) : null}
        </span>
      </div>
      {shown === entry ? (
        <LevelTag entry={shown} />
      ) : (
        <span className="ao-wtag lv-delivered">
          <Mark level="delivered" />
          {t('wdg.level.deliveredSeen')}
        </span>
      )}
    </div>
  );
}

/** Body lines shared by the hover and the quick card (`hover`: names only, nothing to click). */
function Details(p: Common & { entry: RosterEntry; delivery?: Delivery; hover?: boolean }): React.JSX.Element {
  const { entry, delivery, t, locale, now } = p;
  const a = entry.agent;
  const ref = refAgent(entry);
  const d = delivery ?? a.delivery;
  const time = timeLabel(entry, now, locale);
  if (entry.level === 'delivered' || (d && delivery)) {
    const summary = d?.summary ?? a.lastText;
    return (
      <>
        <p className="ao-wline is-strong">{a.title ? t('wdg.doneTitle', { title: a.title }) : t('phrase.deliveredNoTitle')}</p>
        {d ? (
          <p className="ao-wline is-muted ao-wfacts">
            {[...deliveryFacts(d, locale), formatRelativeTime(d.at, now, locale)].map((f) => (
              <span key={f}>{f}</span>
            ))}
          </p>
        ) : null}
        {summary ? <p className="ao-wline ao-wclamp2">{summary}</p> : null}
        {d?.items?.length ? p.hover ? <HoverFiles delivery={d} t={t} /> : <WidgetFiles agent={a} delivery={d} /> : null}
      </>
    );
  }
  if (entry.level === 'waiting' || entry.level === 'maybeWaiting') {
    const detail = waitingDetail(ref, locale);
    return (
      <>
        <p className="ao-wline is-strong">
          {statusLine(entry, now, locale)}
          {time ? <span className="ao-wline-time">{time}</span> : null}
        </p>
        {detail ? <p className="ao-wline ao-wcode">{detail}</p> : null}
        <p className="ao-wline is-muted">{t(handleWhereKey(a))}</p>
        {entry.level === 'maybeWaiting' ? <PreciseHint agent={a} precise={p.precise} t={t} /> : null}
      </>
    );
  }
  if (entry.level === 'unconfirmed') {
    // (WP9) what we know: how long it has been silent and what it was last seen doing — never "正在 X"
    return (
      <>
        <p className="ao-wline is-strong">{statusLine(entry, now, locale)}</p>
        {a.title ? <p className="ao-wline is-muted">{a.title}</p> : null}
      </>
    );
  }
  if (entry.level === 'error') {
    return (
      <>
        <p className="ao-wline is-strong">
          {t('phrase.error')}
          {time ? <span className="ao-wline-time">{time}</span> : null}
        </p>
        {ref.lastError ? <p className="ao-wline ao-wclamp3">{ref.lastError}</p> : null}
      </>
    );
  }
  if (entry.level !== 'working') {
    return <p className="ao-wline is-strong">{statusLine(entry, now, locale)}</p>;
  }
  // working: what it is doing (+ how long), then its live thoughts — never a bare "…"
  const live = a.liveText?.text;
  return (
    <>
      <p className="ao-wline is-strong">{a.title ?? activityWithElapsed(a, now, locale)}</p>
      {live ? <p className={`ao-wline ao-wclamp3 ${a.liveText?.kind === 'thinking' ? 'is-thought' : ''}`}>{live}</p> : null}
      {a.title ? <p className="ao-wline is-muted">{activityWithElapsed(a, now, locale)}</p> : null}
      {entry.children.length > 0 ? <p className="ao-wline is-muted">{t('wdg.interns', { n: entry.children.length })}</p> : null}
    </>
  );
}

/** (WP10, OFFICE.md §2.6) the delivered files in the quick and away cards: kind icon, name, [Open] [Show in folder] */
function WidgetFiles({ agent: a, delivery: d, max = 3, hint = true }: { agent: AgentSnapshot; delivery: Delivery; max?: number; hint?: boolean }): React.JSX.Element {
  const staff = useStaffOf(a);
  const items = d.items ?? [];
  return (
    <DeliveryFiles
      deliveryRef={{ agentId: a.id, ...(staff ? { staffId: staff.id } : {}) }}
      items={items}
      demo={a.origin === 'demo' || items.every((i) => isDemoPath(i.path))}
      compact
      max={max}
      stopPropagation
      hint={hint}
    />
  );
}

/**
 * (OFFICE.md §2.6) The hover card takes no clicks (the widget window is click-through over it):
 * the files by kind icon and name only — the quick card has the buttons.
 */
function HoverFiles({ delivery: d, t, max = 3 }: { delivery: Delivery; t: TFunction; max?: number }): React.JSX.Element {
  const items = d.items ?? [];
  const rest = items.length - max;
  return (
    <div className="ao-dfiles is-compact is-names" data-testid="widget-hover-files">
      <ul>
        {items.slice(0, max).map((i) => (
          <li key={i.path} className="ao-dfile">
            <KindIcon kind={i.kind} size={16} />
            <span className="ao-dfile-text">
              <span className="ao-dfile-name">{i.name}</span>
            </span>
          </li>
        ))}
      </ul>
      {rest > 0 ? <p className="ao-wline is-muted">{t('wdg.hover.moreFiles', { n: rest })}</p> : null}
    </div>
  );
}

export function HoverCard(p: Common & { entry: RosterEntry }): React.JSX.Element {
  return (
    <div className="ao-woverlay ao-whover" data-testid="widget-hover" role="tooltip">
      <CardHead entry={p.entry} t={p.t} still={p.still} />
      <Details {...p} hover />
    </div>
  );
}

export interface QuickActions {
  openDetail(id: string): void;
  /** `at`: the `Delivery.at` on the card (main clears only up to it) */
  acknowledge(id: string, at?: number): void;
  resume(id: string): Promise<{ ok: boolean; command: string }>;
  close(): void;
}

export function QuickCard(p: Common & { entry: RosterEntry; delivery?: Delivery; acked: boolean; actions: QuickActions }): React.JSX.Element {
  const { entry, t, actions } = p;
  const a = entry.agent;
  const ref = refAgent(entry);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasDelivery = !!a.delivery || !!p.delivery;
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ao-woverlay ao-wquick" data-testid="widget-quick" data-agent={a.id} data-hit="">
      <button type="button" className="ao-wclose" aria-label={t('wdg.q.close')} onClick={actions.close}>
        ×
      </button>
      <CardHead entry={entry} t={t} still={p.still} delivery={p.delivery} />
      <Details {...p} />
      {note ? <p className="ao-wline is-note">{note}</p> : null}
      <div className="ao-wbtns">
        {ref.status === 'waiting' && goToApp(a, window.office.platform) ? (
          <button
            type="button"
            className="ao-wbtn"
            data-testid="widget-quick-handle"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await window.office.goToSession(a.id);
                if (res) setNote(goToWords(res, p.locale));
              })
            }
          >
            {t('detail.goHandle')}
          </button>
        ) : null}
        <button type="button" className="ao-wbtn" onClick={() => actions.openDetail(ref.id)}>
          {t('wdg.q.detail')}
        </button>
        <button type="button" className="ao-wbtn" disabled={!hasDelivery || p.acked} onClick={() => actions.acknowledge(a.id, (p.delivery ?? a.delivery)?.at)} data-testid="widget-quick-ack">
          {p.acked ? t('wdg.q.acked') : t('wdg.q.ack')}
        </button>
        {canResumeInTerminal(a) ? (
          <button
            type="button"
            className="ao-wbtn"
            title={t('wdg.q.resumeTip')}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await actions.resume(a.id);
                setNote(res.ok ? t('wdg.q.resumeOk') : t('wdg.q.resumeCopied'));
              })
            }
          >
            {t('wdg.q.resume')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function NameChips({ entries, onPick }: { entries: RosterEntry[]; onPick: (e: RosterEntry) => void }): React.JSX.Element {
  return (
    <span className="ao-wchips">
      {entries.slice(0, 4).map((e) => {
        return (
          <button type="button" key={e.agent.id} className={`ao-wnamechip lv-${e.level}`} onClick={() => onPick(e)}>
            {e.agent.displayName}
          </button>
        );
      })}
      {entries.length > 4 ? <span className="ao-wmore-names">+{entries.length - 4}</span> : null}
    </span>
  );
}

export function AwayCard(p: Common & { digest: AwayDigest; onPick: (e: RosterEntry) => void }): React.JSX.Element {
  const { digest: d, t, locale } = p;
  const rows: { key: string; level: AttentionLevel; cls: string; text: string; entries: RosterEntry[] }[] = [];
  if (d.delivered.length) rows.push({ key: 'done', level: 'delivered', cls: 'lv-delivered', text: t('wdg.away.done', { n: d.delivered.length }), entries: d.delivered });
  if (d.waiting.length)
    rows.push({
      key: 'waiting',
      level: 'waiting',
      cls: 'lv-waiting',
      text: d.longestWaitMs >= 60_000 ? t('wdg.away.waitingLong', { n: d.waiting.length, time: minutesLabel(d.longestWaitMs, locale) }) : t('wdg.away.waiting', { n: d.waiting.length }),
      entries: d.waiting
    });
  // (WP9) guessed waits get their own row: never added to the certain "N 人等你"
  if (d.maybe.length) rows.push({ key: 'maybe', level: 'maybeWaiting', cls: 'lv-maybeWaiting', text: t('wdg.away.maybe', { n: d.maybe.length }), entries: d.maybe });
  if (d.errors.length) rows.push({ key: 'error', level: 'error', cls: 'lv-error', text: translateCount(locale, 'wdg.away.error', d.errors.length), entries: d.errors });
  if (d.working.length) rows.push({ key: 'working', level: 'working', cls: 'lv-working', text: t('wdg.away.working', { n: d.working.length }), entries: d.working });
  return (
    <div className="ao-woverlay ao-waway" data-testid="widget-away" data-hit="">
      <p className="ao-waway-title">{t('wdg.away.title', { time: minutesLabel(d.awayMs, locale) })}</p>
      {rows.map((r) => (
        <div key={r.key} className={`ao-waway-row ${r.cls}`}>
          <button type="button" className="ao-waway-head" onClick={() => r.entries[0] && p.onPick(r.entries[0])}>
            <Mark level={r.level} />
            {r.text}
          </button>
          <NameChips entries={r.entries} onPick={p.onPick} />
          {r.key === 'done' ? (
            <div className="ao-waway-files" data-testid="widget-away-files">
              {r.entries
                .filter((e) => e.agent.delivery?.items?.length)
                .slice(0, 3)
                .map((e) => (
                  <WidgetFiles key={e.agent.id} agent={e.agent} delivery={e.agent.delivery!} max={1} hint={false} />
                ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** One person in the list: who, in which state, for how long. */
function PersonRow({ entry: e, t, locale, now, still, onPick }: Common & { entry: RosterEntry; onPick: (e: RosterEntry) => void }): React.JSX.Element {
  const pose = poseFor(e);
  const staff = useStaffOf(e.agent);
  const time = timeLabel(e, now, locale);
  return (
    <button type="button" className={`ao-wrow lv-${e.level}`} data-agent-id={e.agent.id} onClick={() => onPick(e)}>
      <span className="ao-wrow-fig">
        <Figure
          seed={e.agent.avatarSeed}
          kind={e.agent.kind}
          pose={pose.pose}
          uncertain={pose.uncertain}
          still={still || !animatesInFocus(e.level)}
          marker={false}
          height={30}
          appearance={staff?.appearance}
          deskItem={pose.deskItem}
        />
      </span>
      <span className="ao-wrow-text">
        <b>
          <span>{staff?.name ?? e.agent.displayName}</span>
          {time ? <em>{time}</em> : null}
          {e.agent.origin === 'demo' ? <em>{t('wdg.demo')}</em> : null}
        </b>
        <span>{statusLine(e, now, locale)}</span>
      </span>
      <Mark level={e.level} />
    </button>
  );
}

/** Who needs the user (the pill), or the people behind "+N" (row and mini park). */
export function PillList({ title, entries, onPick, ...common }: Common & { title: string; entries: RosterEntry[]; onPick: (e: RosterEntry) => void }): React.JSX.Element {
  return (
    <div className="ao-woverlay ao-wpill-list" data-testid="widget-pill-list" data-hit="">
      <p className="ao-wpill-list-title">{title}</p>
      <div className="ao-wpill-list-rows">
        {entries.map((e) => (
          <PersonRow key={e.agent.id} {...common} entry={e} onPick={onPick} />
        ))}
      </div>
    </div>
  );
}
