/**
 * One person's details in the panel. Read-only towards the session: the park never sends it
 * anything (the user answers in the tool itself).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deliveryKind, type AgentSnapshot, type DeliveryItem, type DeliveryKind, type Locale, type TimelineEntry, type TodoItem } from '@shared/types';
import { statusLabel } from '@shared/tools';
import { agentPhrase, maybePhrase, waitingPhrase } from '../../i18n/agentText';
import { formatClock, formatCount, formatDateTime, formatDuration, formatTokens } from '../../i18n/format';
import type { MessageKey } from '../../i18n';
import { officeActions, useOffice } from '../../store/store';
import { toneOf } from '../../store/selectors';
import { useNow, useStaffOf, useT } from '../hooks';
import { openAgentDelivery, openRecordDelivery } from '../lib/deliveries';
import { KindIcon } from './KindIcon';
import { localizeError } from '../lib/errors';
import { resumeCommand } from '../lib/platform';
import { goToApp } from '@shared/goTo';
import { goHandle } from '../lib/goTo';
import { canResumeInTerminal, handleWhereKey } from '../lib/handleWhere';
import { AgentAvatar, Avatar, Badge, OriginBadge, ProviderMark, SectionTitle, StatusPill } from './common';
import { SideHead } from './SidePanel';
import { choosePerson } from './AgentList';
import { Icon, type IconName } from './Icon';
import { useStaffReadOnly } from './TeamPanel';
import { Markdown } from './Markdown';
import { PROVIDER_LABEL, providerOf } from '@shared/provider';
import { sourceI18nKey, sourceOf } from '@shared/sources';
import { unconfirmedText } from '../widget/model';
import { awaitingToolEntry, latestError, statusLineKey, toolRowNote, toolRowState } from '../lib/timeline';

const ACTIVITY_ICON: Record<string, IconName> = {
  thinking: 'dots',
  writing: 'pencil',
  reading: 'book',
  searching: 'search',
  running: 'terminal',
  browsing: 'globe',
  delegating: 'phone',
  planning: 'list',
  asking: 'chat',
  tooling: 'gear',
  none: 'dot'
};

function toastError(err: unknown, locale: Locale): void {
  officeActions().pushToast({ level: 'error', text: localizeError(err, locale) });
}

interface Timeline {
  entries: TimelineEntry[] | null;
  failed: boolean;
}

export function AgentDetail({ agent }: { agent: AgentSnapshot }): React.JSX.Element {
  return <DetailPage agent={agent} timeline={useTimeline(agent)} />;
}

/**
 * (v0.1.2) One person in the panel (docs/tasks/V012.md C2), always the same three parts: 现在
 * (who, one sentence, one button), 这件事 (what was asked, the steps, what was handed in) and
 * 经过 (the latest lines of the timeline). Everything else is behind 更多 at the top right.
 * Also drawn ahead of its time, with a timeline that is there already (panelAhead.tsx).
 */
export function DetailPage({ agent, timeline }: { agent: AgentSnapshot; timeline: Timeline }): React.JSX.Element {
  const t = useT();
  const locale = useOffice((s) => s.locale);
  const [editing, setEditing] = useState(false);
  return (
    <div className="ao-detail" data-testid="agent-detail">
      <SideHead aside={<MoreMenu agent={agent} locale={locale} onRename={() => setEditing(true)} />}>
        <button type="button" className="ao-icon-btn sm" onClick={() => officeActions().closeDetail()} title={t('detail.back')} aria-label={t('detail.back')} data-testid="detail-back">
          <Icon name="chevronLeft" size={14} />
        </button>
      </SideHead>
      <div className="ao-detail-scroll">
        <NowSection agent={agent} locale={locale} entries={timeline.entries} editing={editing} setEditing={setEditing} />
        <MatterSection agent={agent} locale={locale} />
        <section className="ao-dsec" data-testid="detail-course">
          <h3 className="ao-dsec-title">{t('detail.course')}</h3>
          <TimelineCard timeline={timeline} locale={locale} agent={agent} />
        </section>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ what was handed in */

interface Handed {
  kind: DeliveryKind;
  items: DeliveryItem[];
  at: number;
  /** not looked at yet: it still lies on the desk */
  unseen: boolean;
  /** (v0.1.6) how many others of theirs were not looked at */
  others: number;
  open: () => void;
}

/**
 * (WP10) The person's latest deliverable: the unseen one on the desk, else the newest of today
 * from their history (opening a delivery acknowledges it, so it usually lives there).
 */
function useHanded(a: AgentSnapshot): Handed | null {
  const staff = useStaffOf(a);
  const now = useNow(60_000);
  const current = a.delivery;
  const record = staff?.recent[0];
  const fresh = record && (record.unseen || now - record.at < 12 * 3_600_000) ? record : staff?.recent.find((r) => r.unseen);
  const at = current?.at ?? fresh?.at;
  const others = (staff?.recent ?? []).filter((r) => r.unseen && r.at !== at).length;
  if (current) return { kind: deliveryKind(current), items: current.items ?? [], at: current.at, unseen: true, others, open: () => openAgentDelivery(a.id) };
  if (staff && fresh) return { kind: fresh.kind, items: fresh.items ?? [], at: fresh.at, unseen: fresh.unseen === true, others, open: () => openRecordDelivery(staff.id, fresh, 'seen') };
  return null;
}

/* ------------------------------------------------------------------ 现在 */

function NowSection({
  agent: a,
  locale,
  entries,
  editing,
  setEditing
}: {
  agent: AgentSnapshot;
  locale: Locale;
  entries: TimelineEntry[] | null;
  editing: boolean;
  setEditing: (v: boolean) => void;
}): React.JSX.Element {
  const t = useT();
  const now = useNow(1000);
  const [draft, setDraft] = useState(a.displayName);
  const inputRef = useRef<HTMLInputElement>(null);
  const level = toneOf(a);
  // what is asked, or what went wrong, opens under the button; a new state starts closed again
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [a.id, level]);

  useEffect(() => {
    if (!editing) setDraft(a.displayName);
  }, [a.displayName, editing]);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const staff = useStaffOf(a);
  // (WP12) the staff record cannot be read: nothing would be saved, so renaming is closed like
  // in the team, profile, wardrobe and department panels
  const readOnly = useStaffReadOnly();
  useEffect(() => {
    if (readOnly) setEditing(false);
  }, [readOnly, setEditing]);
  const commit = async (): Promise<void> => {
    setEditing(false);
    const name = draft.trim();
    if (name === a.displayName) return;
    try {
      // (WP12) the name belongs to the person: rename them in the directory (park and list follow)
      if (staff) officeActions().mergeStaffInfo(await window.office.editStaff(staff.id, { name: name ? name.slice(0, 24) : null }));
      else await window.office.renameAgent(a.id, name ? name.slice(0, 24) : null);
      if (name) officeActions().pushToast({ level: 'success', text: t('detail.renamed', { name }) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (msg.includes('staff:name-taken')) officeActions().pushToast({ level: 'error', text: t('pf.nameTaken') });
      else if (/NOT_FOUND:/.test(msg)) officeActions().pushToast({ level: 'error', text: t('detail.renameNoStaff') });
      else toastError(err, locale);
    }
  };
  const openProfile = staff ? (): void => officeActions().openPanel({ kind: 'profile', staffId: staff.id }) : undefined;
  const parent = useOffice((s) => (a.parentId ? s.agents[a.parentId] : undefined));

  // one button, and only when there is something for the person to do
  const main: { label: string; onClick: () => void; expands?: boolean; testId: string } | null =
    a.status === 'waiting'
      ? goToApp(a, window.office.platform)
        ? { label: t('detail.goHandle'), onClick: () => (setOpen(true), void goHandle(a, locale)), testId: 'detail-handle' }
        : { label: t('detail.goHandle'), onClick: () => setOpen((v) => !v), expands: true, testId: 'detail-handle' }
      : a.status === 'error'
        ? { label: t('detail.seeError'), onClick: () => setOpen((v) => !v), expands: true, testId: 'detail-see-error' }
        : level === 'delivered'
          ? { label: t('detail.openDelivery'), onClick: () => openAgentDelivery(a.id), testId: 'detail-delivery-open' }
          : null;

  return (
    <section className={`ao-dsec ao-now st-${level}`} data-testid="detail-now">
      <div className="ao-now-head">
        {openProfile ? (
          <button type="button" className="ao-detail-avatar-btn" onClick={openProfile} title={t('detail.openProfile')} aria-label={t('detail.openProfile')} data-testid="detail-open-profile">
            <Avatar seed={a.avatarSeed} kind={a.kind} size={56} appearance={staff?.appearance} />
          </button>
        ) : (
          <Avatar seed={a.avatarSeed} kind={a.kind} size={56} />
        )}
        <div className="ao-now-id">
          {editing ? (
            <input
              ref={inputRef}
              className="ao-rename"
              data-testid="detail-rename-input"
              value={draft}
              maxLength={24}
              placeholder={t('detail.renamePlaceholder')}
              aria-label={t('detail.rename')}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void commit()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraft(a.displayName);
                  setEditing(false);
                }
              }}
            />
          ) : (
            <div className="ao-now-name-row">
              <h2 className="ao-detail-name" title={a.displayName}>
                {a.displayName}
              </h2>
              {a.kind === 'subagent' ? <Badge tone="violet">{t('kind.subagent')}</Badge> : <ProviderMark sessionId={a.sessionId} />}
              <OriginBadge origin={a.origin} />
            </div>
          )}
          <StatusPill
            agent={a}
            locale={locale}
            suffix={
              a.status === 'working' && a.unconfirmedSince !== undefined
                ? // (WP9) the label already says we cannot confirm; the time is how long it has been silent
                  t('wdg.silent', { time: formatDuration(now - a.lastActivityAt, locale) })
                : a.status === 'offline'
                  ? undefined
                  : t('detail.statusFor', { duration: formatDuration(now - a.statusSince, locale) })
            }
          />
        </div>
      </div>
      <p className="ao-now-line" data-testid="detail-now-line">
        {agentPhrase(a, locale)}
      </p>
      {parent ? (
        <p className="ao-now-parent">
          {t('detail.parent')}
          <button type="button" className="ao-link-chip" onClick={() => officeActions().showDetail(parent.id)}>
            <AgentAvatar agent={parent} size={16} />
            {parent.displayName}
          </button>
        </p>
      ) : null}
      {main ? (
        <button type="button" className="ao-btn primary ao-now-main" onClick={main.onClick} aria-expanded={main.expands ? open : undefined} data-testid={main.testId}>
          {main.label}
        </button>
      ) : null}
      {open && a.status === 'waiting' ? <WaitingCard agent={a} locale={locale} /> : null}
      {open && a.status === 'error' ? <ErrorCard agent={a} entries={entries} /> : null}
      {a.status === 'working' && a.unconfirmedSince !== undefined ? <UnconfirmedCard agent={a} locale={locale} /> : null}
    </section>
  );
}

/* ------------------------------------------------------------------ 这件事 */

function MatterSection({ agent: a, locale }: { agent: AgentSnapshot; locale: Locale }): React.JSX.Element | null {
  const t = useT();
  const handed = useHanded(a);
  const task = a.lastPrompt ?? a.firstPrompt;
  const kids = useOffice((s) => s.order.some((id) => s.agents[id]?.parentId === a.id));
  const todos = a.todos && a.todos.length > 0 ? a.todos : null;
  if (!a.title && !a.role && !task && !todos && !handed && !kids && !a.lastText) return null;
  return (
    <section className="ao-dsec" data-testid="detail-matter">
      <h3 className="ao-dsec-title">{t('detail.matter')}</h3>
      {a.title ? (
        <p className="ao-matter-title" title={a.title}>
          {a.title}
        </p>
      ) : null}
      {a.kind === 'subagent' && a.role ? (
        <p className="ao-matter-role">
          {t('detail.subagentType')} <code>{a.role}</code>
        </p>
      ) : null}
      {task ? <TaskCard text={task} /> : null}
      {todos ? <TodosCard todos={todos} /> : null}
      {handed ? <HandedCard handed={handed} locale={locale} duration={a.delivery?.durationSec} /> : null}
      <InternsCard agent={a} locale={locale} />
      {a.lastText ? <LastTextCard text={a.lastText} /> : null}
    </section>
  );
}

function HandedCard({ handed, locale, duration }: { handed: Handed; locale: Locale; duration?: number }): React.JSX.Element {
  const t = useT();
  const { kind, items, at, others } = handed;
  return (
    <Card className="ao-handed">
      <SectionTitle icon="check" aside={<span className="ao-count-chip">{formatClock(at)}</span>}>
        {t('detail.handed')}
      </SectionTitle>
      <button type="button" className="ao-handed-open" onClick={handed.open} data-testid="detail-delivery" title={t('dlv.view')}>
        <KindIcon kind={kind} size={28} count={items.length} />
        <span className="ao-handed-text">
          {items.length > 0 ? (
            items.slice(0, 5).map((it) => (
              <b key={it.path} title={it.name}>
                {it.name}
              </b>
            ))
          ) : (
            <b>{t(`dk.${kind}` as MessageKey)}</b>
          )}
          {items.length > 5 ? <span>{t('detail.handedMore', { n: items.length - 5 })}</span> : null}
          {others > 0 ? <span className="ao-unseen">{t('detail.unseenMore', { n: others })}</span> : null}
          {duration ? <span>{t('dlv.took', { duration: formatDuration(duration * 1000, locale) })}</span> : null}
        </span>
        <Icon name="chevronRight" size={14} />
      </button>
    </Card>
  );
}

/* ------------------------------------------------------------------ 更多 */

function MoreMenu({ agent: a, locale, onRename }: { agent: AgentSnapshot; locale: Locale; onRename: () => void }): React.JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const staff = useStaffOf(a);
  const readOnly = useStaffReadOnly();
  useEffect(() => setOpen(false), [a.id]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const real = a.origin !== 'demo';
  const platform = window.office.platform;
  const run = async (key: string, fn: () => Promise<void>): Promise<void> => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toastError(err, locale);
    } finally {
      setBusy(null);
    }
  };
  const copyResume = (): Promise<void> =>
    run('copy', async () => {
      const cmd = resumeCommand(a, platform);
      await window.office.copyText(cmd);
      officeActions().pushToast({ level: 'success', text: t('detail.copied', { text: cmd }) });
    });
  const resumeTerminal = (): Promise<void> =>
    run('resume', async () => {
      const res = await window.office.resumeInTerminal(a.id);
      if (res.ok) {
        officeActions().pushToast({ level: 'success', text: t('detail.resumeOpened') });
      } else {
        // the renderer's copy (PowerShell on Windows), not the cmd line main tried to launch
        const command = resumeCommand(a, platform);
        await window.office.copyText(command).catch(() => undefined);
        officeActions().pushToast({ level: 'warning', text: t('detail.resumeFailed', { command }) });
      }
    });

  const permKey = a.permissionMode ? (`perm.${a.permissionMode}` as MessageKey) : null;
  const permLabel = permKey && ['default', 'acceptEdits', 'plan', 'bypassPermissions'].includes(a.permissionMode ?? '') ? t(permKey) : providerOf(a.sessionId) === 'claude' ? a.permissionMode : undefined; // the other tools' own words say nothing here
  const source = sourceOf(a);
  // (v0.3.0) only a session that runs in a terminal is continued in one
  const resumable = canResumeInTerminal(a);
  const item = (key: string, icon: IconName, label: string, onClick: () => void, opts: { disabled?: boolean; title?: string; testId?: string } = {}): React.JSX.Element => (
    <button
      key={key}
      type="button"
      role="menuitem"
      className="ao-menu-item"
      disabled={opts.disabled}
      title={opts.title}
      data-testid={opts.testId}
      onClick={() => {
        setOpen(false);
        onClick();
      }}
    >
      <Icon name={icon} size={14} />
      {label}
    </button>
  );

  return (
    <div
      className="ao-moremenu"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button type="button" className={`ao-icon-btn sm${open ? ' is-toggled' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={t('detail.more')} aria-label={t('detail.more')} data-testid="detail-more">
        <Icon name="dots" size={14} />
      </button>
      {open ? (
        <div className="ao-menu" role="menu" data-testid="detail-menu">
          <dl className="ao-kv ao-menu-facts">
            <dt>{t('detail.project')}</dt>
            <dd title={a.project.cwd}>{a.project.name}</dd>
            {staff ? (
              <>
                <dt>{t('detail.post')}</dt>
                <dd>{staff.title}</dd>
              </>
            ) : null}
            {a.project.gitBranch ? (
              <>
                <dt>{t('detail.branchLabel')}</dt>
                <dd title={a.project.gitBranch}>{a.project.gitBranch}</dd>
              </>
            ) : null}
            {a.model ? (
              <>
                <dt>{t('detail.model')}</dt>
                <dd>{a.model.replace(/^claude-/, '')}</dd>
              </>
            ) : null}
            {source === 'unknown' ? null : (
              <>
                <dt>{t('detail.source')}</dt>
                <dd data-testid="agent-source">{t(sourceI18nKey(source) as MessageKey, { raw: a.entrypoint ?? '' })}</dd>
              </>
            )}
            {permLabel ? (
              <>
                <dt>{t('detail.permission')}</dt>
                <dd className={a.permissionMode === 'bypassPermissions' ? 'is-danger' : undefined}>{permLabel}</dd>
              </>
            ) : null}
          </dl>
          <StatsCard agent={a} />
          <div className="ao-menu-items">
            {item('rename', 'pencil', staff ? t('detail.renameStaff') : t('detail.rename'), onRename, { disabled: readOnly, title: readOnly ? t('staff.readOnly') : undefined, testId: 'detail-rename' })}
            {staff ? item('wardrobe', 'shirt', t('detail.wardrobe'), () => officeActions().openPanel({ kind: 'wardrobe', staffId: staff.id }), { disabled: readOnly, title: readOnly ? t('staff.readOnly') : undefined, testId: 'detail-wardrobe' }) : null}
            {staff ? item('profile', 'user', t('detail.openProfile'), () => officeActions().openPanel({ kind: 'profile', staffId: staff.id }), { testId: 'detail-profile-link' }) : null}
            {real ? item('dir', 'folder', t('detail.openDir'), () => void run('dir', () => window.office.openPath(a.project.cwd)), { title: a.project.cwd }) : null}
            {real && a.kind === 'main' ? item('copy', 'copy', t('detail.copyResume'), () => void copyResume(), { disabled: busy === 'copy' }) : null}
            {resumable ? item('term', 'terminal', t('detail.resumeTerminal'), () => void resumeTerminal(), { disabled: busy === 'resume', title: t('detail.resumeNote') }) : null}
          </div>
          {/* (v0.2.1) resuming starts a second process when the session is still open somewhere */}
          {resumable ? (
            <p className="ao-hint ao-resume-note" data-testid="detail-resume-note">
              {t('detail.resumeNote')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ cards */

function Card({ children, className, tone }: { children: ReactNode; className?: string; tone?: string }): React.JSX.Element {
  return <section className={`ao-card-sec${tone ? ` tone-${tone}` : ''}${className ? ` ${className}` : ''}`}>{children}</section>;
}

/** (WP9) working, but no evidence for minutes: say so, and what was last seen — no progress bar */
function UnconfirmedCard({ agent: a, locale }: { agent: AgentSnapshot; locale: Locale }): React.JSX.Element {
  const t = useT();
  const now = useNow(15_000);
  return (
    <Card className="ao-current is-unconfirmed" tone="unconfirmed">
      <SectionTitle icon="info">{t('wdg.level.unconfirmed')}</SectionTitle>
      <p className="ao-unconfirmed-line" data-testid="unconfirmed-line">
        {unconfirmedText(a, now, locale)}
      </p>
      <p className="ao-hint">
        <Icon name="info" size={14} />
        {t('detail.unconfirmedHint')}
      </p>
    </Card>
  );
}

/** (WP9) "开启精准模式后，这里会是确定的。" with a link to the hooks settings, when they are off */
function PreciseHint({ agent }: { agent: AgentSnapshot }): React.JSX.Element | null {
  const t = useT();
  const off = useOffice((s) => s.env?.hooks.installed === false);
  const tool = providerOf(agent.sessionId);
  // precise mode exists for Claude Code only: say so instead of offering it
  if (tool !== 'claude') {
    return (
      <p className="ao-hint" data-testid="guess-only-hint">
        <Icon name="info" size={14} />
        {t('detail.guessOnly', { tool: PROVIDER_LABEL[tool] })}
      </p>
    );
  }
  if (!off) return null;
  return (
    <p className="ao-hint" data-testid="precise-hint">
      <Icon name="info" size={14} />
      <span>
        {t('wdg.preciseHint')}{' '}
        <button type="button" className="ao-link-btn" onClick={() => officeActions().openDialog({ kind: 'settings', tab: 'hooks' })}>
          {t('wdg.preciseLink')}
        </button>
      </span>
    </p>
  );
}

function ErrorCard({ agent, entries }: { agent: AgentSnapshot; entries: TimelineEntry[] | null }): React.JSX.Element {
  const t = useT();
  // the registry keeps the message that ended the turn; the timeline is the fallback
  const message = agent.lastError ?? latestError(entries);
  return (
    <Card tone="error" className="ao-error-card">
      <SectionTitle icon="warning">{t('detail.errorTitle')}</SectionTitle>
      {message ? <ClippedText text={message} lines={4} className="ao-error-msg" /> : null}
    </Card>
  );
}

function WaitingCard({ agent: a, locale }: { agent: AgentSnapshot; locale: Locale }): React.JSX.Element {
  const t = useT();
  const w = a.waiting;
  const reason = w?.reason ?? 'unknown';
  // a guessed wait is not dressed as a certain one (TRUST.md §2.4, §2.6): grey, "可能在等你",
  // and no reason tag (the reason itself is a guess)
  const guess = !!w && !w.certain;
  return (
    <Card tone={guess ? 'maybeWaiting' : 'waiting'} className="ao-waiting">
      <SectionTitle
        icon={reason === 'permission' ? 'lock' : reason === 'question' ? 'chat' : 'bell'}
        aside={guess ? null : <span className="ao-reason">{t(`reason.${reason}`)}</span>}
      >
        {guess ? t('wdg.level.maybeWaiting') : t('detail.waitingTitle')}
      </SectionTitle>
      <p className="ao-waiting-phrase">
        {w && !w.certain
          ? maybePhrase(waitingPhrase(reason, a.currentTool?.name, locale), locale)
          : waitingPhrase(reason, a.currentTool?.name, locale)}
      </p>
      {w?.message ? <ClippedText text={w.message} lines={4} className="ao-waiting-msg" /> : null}
      <p className="ao-hint">
        <Icon name="info" size={14} />
        {w && !w.certain ? `${t('detail.uncertain')} ${t(handleWhereKey(a))}` : t(handleWhereKey(a))}
      </p>
      {w && !w.certain ? <PreciseHint agent={a} /> : null}
    </Card>
  );
}

const TODO_ICON: Record<TodoItem['status'], IconName> = {
  pending: 'todo',
  in_progress: 'play',
  completed: 'todoDone'
};

function TodosCard({ todos }: { todos: TodoItem[] }): React.JSX.Element {
  const t = useT();
  const done = todos.filter((x) => x.status === 'completed').length;
  return (
    <Card className="ao-todos">
      <SectionTitle icon="list" aside={<span className="ao-count-chip">{t('detail.todosCount', { done, total: todos.length })}</span>}>
        {t('detail.todos')}
      </SectionTitle>
      <div className="ao-todo-progress" aria-hidden="true">
        <span style={{ width: `${(done / Math.max(1, todos.length)) * 100}%` }} />
      </div>
      <ul className="ao-todo-list">
        {todos.map((td, i) => (
          <li key={i} className={`todo-${td.status}`}>
            <Icon name={TODO_ICON[td.status]} size={14} />
            <span>{td.status === 'in_progress' && td.activeForm ? td.activeForm : td.content}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function TaskCard({ text }: { text: string }): React.JSX.Element {
  const t = useT();
  return (
    <Card className="ao-task">
      <SectionTitle icon="user">{t('detail.task')}</SectionTitle>
      <ClippedText text={text} lines={4} />
    </Card>
  );
}

function LastTextCard({ text }: { text: string }): React.JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = text.length > 280 || text.split('\n').length > 6;
  return (
    <Card className="ao-last-text">
      <SectionTitle icon="chat">{t('detail.lastText')}</SectionTitle>
      <div className={`ao-clip${long && !open ? ' is-clipped' : ''}`}>
        <Markdown text={text} />
      </div>
      {long ? (
        <button type="button" className="ao-more" onClick={() => setOpen((v) => !v)}>
          {open ? t('common.showLess') : t('common.showMore')}
        </button>
      ) : null}
    </Card>
  );
}

/** Plain text clipped to N lines with an expand toggle. */
export function ClippedText({ text, lines = 3, className }: { text: string; lines?: number; className?: string }): React.JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = text.length > lines * 60 || text.split('\n').length > lines;
  return (
    <div className={className}>
      <p className={`ao-clip-text${long && !open ? ' is-clipped' : ''}`} style={{ WebkitLineClamp: long && !open ? lines : undefined }}>
        {text}
      </p>
      {long ? (
        <button type="button" className="ao-more" onClick={() => setOpen((v) => !v)}>
          {open ? t('common.showLess') : t('common.showMore')}
        </button>
      ) : null}
    </div>
  );
}

function StatsCard({ agent: a }: { agent: AgentSnapshot }): React.JSX.Element {
  const t = useT();
  const u = a.usage;
  const c = a.counters;
  const tokens: [MessageKey, number][] = [
    ['stats.input', u.input],
    ['stats.output', u.output],
    ['stats.cacheRead', u.cacheRead],
    ['stats.cacheWrite', u.cacheWrite]
  ];
  const counters: [MessageKey, number, IconName][] = [
    ['stats.toolCalls', c.toolCalls, 'gear'],
    ['stats.edits', c.edits, 'pencil'],
    ['stats.commands', c.commands, 'terminal'],
    ['stats.errors', c.errors, 'warning'],
    ['stats.turns', c.turns, 'refresh']
  ];
  return (
    <Card className="ao-stats">
      <SectionTitle icon="coin">{t('detail.stats')}</SectionTitle>
      <div className="ao-token-grid">
        {tokens.map(([k, v]) => (
          <div key={k} className="ao-token-cell" title={formatCount(v)}>
            <span className="ao-stat-label">{t(k)}</span>
            <b>{formatTokens(v)}</b>
          </div>
        ))}
      </div>
      <div className="ao-counter-grid">
        {counters.map(([k, v, icon]) => (
          <div key={k} className={`ao-counter-cell${k === 'stats.errors' && v > 0 ? ' is-bad' : ''}`}>
            <Icon name={icon} size={11} />
            <span className="ao-stat-label">{t(k)}</span>
            <b>{formatCount(v)}</b>
          </div>
        ))}
      </div>
    </Card>
  );
}

function InternsCard({ agent, locale }: { agent: AgentSnapshot; locale: Locale }): React.JSX.Element | null {
  const t = useT();
  const agents = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const kids = useMemo(
    () => order.map((id) => agents[id]).filter((x): x is AgentSnapshot => !!x && x.parentId === agent.id),
    [agents, order, agent.id]
  );
  if (kids.length === 0) return null;
  return (
    <Card className="ao-interns">
      <SectionTitle icon="user">{t('detail.interns')}</SectionTitle>
      <ul>
        {kids.map((k) => (
          <li key={k.id}>
            <button type="button" className="ao-intern" onClick={() => choosePerson(k)}>
              <AgentAvatar agent={k} size={24} status={toneOf(k)} />
              <span className="ao-intern-name">{k.displayName}</span>
              <span className="ao-intern-phrase">{agentPhrase(k, locale)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------------ timeline */

/** 经过 shows this many lines until all are asked for */
export const COURSE_LINES = 5;

const TL_ICON: Record<TimelineEntry['kind'], IconName> = {
  prompt: 'user',
  text: 'chat',
  tool: 'gear',
  status: 'dot',
  subagent: 'user',
  error: 'warning'
};

function useTimeline(agent: AgentSnapshot): Timeline {
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const req = useRef(0);
  const lastFetch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = agent.id;

  const fetchNow = (): void => {
    const n = ++req.current;
    lastFetch.current = Date.now();
    window.office.getTimeline(id).then(
      (list) => {
        if (n !== req.current) return;
        setEntries(list);
        setFailed(false);
      },
      () => {
        if (n === req.current) setFailed(true);
      }
    );
  };

  // reset + fetch on selection change
  useEffect(() => {
    setEntries(null);
    setFailed(false);
    fetchNow();
    return () => {
      req.current++;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [id]);

  // refresh (throttled to 1/s) whenever this agent updates
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const wait = 1000 - (Date.now() - lastFetch.current);
    if (wait <= 0) fetchNow();
    else if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = null;
        fetchNow();
      }, wait);
    }
  }, [agent.lastActivityAt, agent.status, agent.statusSince, agent.currentTool?.id, agent.currentTool?.endedAt]);

  return { entries, failed };
}

function TimelineCard({
  timeline: { entries, failed },
  locale,
  agent
}: {
  timeline: Timeline;
  locale: Locale;
  agent: AgentSnapshot;
}): React.JSX.Element {
  // (WP9) tools without a result are "running" only within the agent's current, active turn
  const activeSince = agent.status === 'working' || agent.status === 'waiting' ? (agent.turnStartedAt ?? 0) : Number.POSITIVE_INFINITY;
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const now = useNow(1000);
  // newest first; entries recorded in the same millisecond keep their real order (the later one on top)
  const sorted = useMemo(
    () => (entries ? entries.map((e, i) => ({ e, i })).sort((a, b) => b.e.at - a.e.at || b.i - a.i).map(({ e }) => e) : []),
    [entries]
  );
  const visible = showAll ? sorted : sorted.slice(0, COURSE_LINES);
  // the tool the agent asks permission for has not started: not drawn as running (TRUST.md §2.5)
  const awaitingId = useMemo(() => awaitingToolEntry(sorted, agent), [sorted, agent]);

  return (
    <Card className="ao-timeline-card">
      {failed ? (
        <p className="ao-muted">{t('detail.timelineFailed')}</p>
      ) : entries === null ? (
        <p className="ao-muted">{t('common.loading')}</p>
      ) : sorted.length === 0 ? (
        <p className="ao-muted">{t('detail.timelineEmpty')}</p>
      ) : (
        <ol className="ao-timeline">
          {visible.map((e) => (
            <TimelineRow key={e.id} entry={e} locale={locale} now={now} active={e.at >= activeSince} agent={agent} awaiting={e.id === awaitingId} />
          ))}
        </ol>
      )}
      {sorted.length > COURSE_LINES ? (
        <button type="button" className="ao-more" onClick={() => setShowAll((v) => !v)} data-testid="detail-course-all">
          {showAll ? t('common.showLess') : t('detail.courseAll', { n: sorted.length })}
        </button>
      ) : null}
    </Card>
  );
}

function TimelineRow({
  entry: e,
  locale,
  now,
  active,
  agent,
  awaiting
}: {
  entry: TimelineEntry;
  locale: Locale;
  now: number;
  active: boolean;
  agent: AgentSnapshot;
  /** this is the tool the agent is asking permission for */
  awaiting: boolean;
}): React.JSX.Element {
  const t = useT();
  const tool = e.tool;
  const icon = tool ? (ACTIVITY_ICON[tool.activity] ?? 'gear') : TL_ICON[e.kind];
  const denied = tool?.denied === true;
  const isError = e.kind === 'error' || (tool?.isError === true && !denied);
  // (WP9) a tool without a result is only "running" while its agent still works / waits and has
  // been heard from lately; a silent agent's open tool reads "no news since HH:MM" (the last
  // evidence), in grey; the tool waiting for approval reads 等你授权, with no ring and no timer
  const rowState = tool ? toolRowState(tool, { active, unconfirmedSince: agent.unconfirmedSince, awaitingApproval: awaiting }) : 'ended';
  const running = rowState === 'running';
  const silent = rowState === 'silent';
  const note = toolRowNote(rowState, agent);
  const outcome = denied
    ? t('tl.denied')
    : tool?.isError
      ? t('tl.failed')
      : note
        ? t(note.key, note.time !== undefined ? { time: formatClock(note.time) } : undefined)
        : null;
  let text: ReactNode = e.text;
  // (WP9) a guessed wait is worded as a guess (可能在等你), never as 等你处理
  // a turn that ended is logged as that, not "刚完成" (the list and the pill call it 空闲 / 已交付)
  if (e.kind === 'status' && e.status) {
    const key = statusLineKey(e);
    text = key === 'tl.statusMaybe' ? t('tl.statusMaybe') : e.status === 'done' ? t('tl.turnEnded') : t('tl.status', { status: statusLabel(e.status, locale) });
  }
  const iconTone = e.status ? (e.uncertain && e.status === 'waiting' ? 'maybeWaiting' : e.status) : null;
  return (
    <li
      className={`tl-row kind-${e.kind}${isError ? ' is-error' : ''}${denied ? ' is-denied' : ''}${running ? ' is-running' : ''}${silent ? ' is-silent' : ''}${rowState === 'awaiting' ? ' is-awaiting' : ''}`}
    >
      <time className="tl-time" dateTime={new Date(e.at).toISOString()} title={formatDateTime(e.at, locale)}>
        {formatClock(e.at)}
      </time>
      <span className={`tl-icon${iconTone ? ` st-${iconTone}` : ''}`}>
        <Icon name={icon} size={14} />
      </span>
      <div className="tl-body">
        {tool ? (
          <>
            <div className="tl-tool">
              <code>{tool.name}</code>
              <span className="tl-dur">
                {running ? formatDuration(now - tool.startedAt, locale) : tool.endedAt && !denied ? formatDuration(tool.endedAt - tool.startedAt, locale) : ''}
              </span>
              {isError ? <Icon name="warning" size={11} className="tl-err" /> : null}
              {outcome ? (
                <span className={`tl-outcome${denied ? ' is-denied' : isError ? ' is-error' : ''}`} data-testid="tl-outcome">
                  {outcome}
                </span>
              ) : null}
            </div>
            <div className="tl-text" title={tool.summary}>
              {tool.summary || e.text}
            </div>
          </>
        ) : (
          <div className={`tl-text${e.kind === 'prompt' ? ' is-prompt' : ''}`} title={typeof text === 'string' ? text : undefined}>
            {e.kind === 'prompt' ? <b className="tl-you">{t('tl.you')}</b> : null}
            {text}
          </div>
        )}
      </div>
    </li>
  );
}
