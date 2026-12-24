/**
 * Notes floating at the top right of the canvas, under the three buttons (store/toasts.ts says
 * which are up at once and for how long). A click goes to the person; the folded line "又有 N 件完成"
 * opens the 动态 page.
 */
import { useEffect, useRef, useState } from 'react';
import { localizeFeed } from '../../i18n/agentText';
import { officeActions, useOffice, type Toast } from '../../store/store';
import { lifeOf } from '../../store/toasts';
import { useT } from '../hooks';
import { AgentAvatar } from './common';
import { Icon, type IconName } from './Icon';

const ICON: Record<Toast['level'], IconName> = {
  info: 'info',
  success: 'check',
  warning: 'bell',
  maybe: 'bell',
  error: 'warning'
};

export function Toasts(): React.JSX.Element {
  const toasts = useOffice((s) => s.toasts);
  return (
    <div className="ao-toasts" aria-live="polite" data-testid="toasts">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}

function ToastItem({ toast }: { toast: Toast }): React.JSX.Element {
  const t = useT();
  const locale = useOffice((s) => s.locale);
  const agent = useOffice((s) => (toast.agentId ? s.agents[toast.agentId] : undefined));
  const [hover, setHover] = useState(false);
  const life = lifeOf(toast);
  const remaining = useRef(life);
  const startedAt = useRef(Date.now());

  // the folded line starts over whenever another finished turn is folded into it
  useEffect(() => {
    remaining.current = life;
  }, [toast.at, life]);
  useEffect(() => {
    if (hover) return;
    startedAt.current = Date.now();
    const timer = setTimeout(() => officeActions().dismissToast(toast.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(1200, remaining.current - (Date.now() - startedAt.current));
    };
  }, [hover, toast.id, toast.at]);

  const title =
    toast.feed?.kind === 'waiting'
      ? // (WP9) a guessed wait is headed as a guess
        toast.level === 'maybe'
        ? t('toast.maybeWaiting')
        : t('toast.waiting')
      : toast.feed?.kind === 'error'
        ? t('toast.error')
        : toast.feed?.kind === 'finished'
          ? t('toast.finished')
          : null;
  const folded = toast.more !== undefined;
  const body = folded ? t('toast.moreDone', { n: toast.more ?? 0 }) : toast.feed ? localizeFeed(toast.feed, locale) : (toast.text ?? '');
  const clickable = !!agent || folded;

  const onClick = (): void => {
    if (folded) officeActions().openSide('feed');
    else if (agent) officeActions().select(agent.id, { focus: true });
    else return;
    officeActions().dismissToast(toast.id);
  };

  return (
    <div
      className={`ao-toast lv-${toast.level}${clickable ? ' is-clickable' : ''}${folded ? ' is-folded' : ''}`}
      role="status"
      data-testid={folded ? 'toast-more' : undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button type="button" className="ao-toast-main" onClick={onClick} disabled={!clickable}>
        {agent ? (
          <AgentAvatar agent={agent} size={28} />
        ) : (
          <span className="ao-toast-icon">
            <Icon name={ICON[toast.level]} size={14} />
          </span>
        )}
        <span className="ao-toast-text">
          {title ? <b>{title}</b> : null}
          <span>{body}</span>
        </span>
      </button>
      <button
        type="button"
        className="ao-toast-close"
        onClick={() => officeActions().dismissToast(toast.id)}
        aria-label={t('toast.dismiss')}
        title={t('toast.dismiss')}
      >
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}
