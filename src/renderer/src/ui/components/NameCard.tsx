/**
 * (v0.1.2) The small card next to the chosen person (docs/tasks/V012.md C1). It stands beside
 * them, never over them, and goes where they and the camera go: its place is worked out every
 * frame from the engine's own box of the person and written straight to the element, so nothing
 * is rendered again while the island turns. The side it is on is kept as long as it fits.
 * The main window and the board both have it; where the details open is the window's (`onDetail`).
 */
import { useEffect, useRef, type RefObject } from 'react';
import type { AgentId, AgentSnapshot } from '@shared/types';
import type { OfficeEngine } from '../../engine/api';
import { ME_ID } from '../../engine/sim/presence';
import { formatDuration } from '../../i18n/format';
import { cardShown, useOffice, useOfficeStore } from '../../store/store';
import { useNow, useT } from '../hooks';
import { goToApp } from '@shared/goTo';
import { goHandle } from '../lib/goTo';
import { handleWhereKey } from '../lib/handleWhere';
import { cardFacts, faceOf, placeCard, type CardPlace, type Shy } from '../lib/nameCard';
import { AgentAvatar, CARD_FACE } from './common';
import { Icon } from './Icon';

/** what floats over the park: the card goes round it */
const FLOATS = '.ao-corner > *, .ao-actions, .ao-feed-open, .ao-office-corner > *, .ao-toast, .ao-follow-chip';

/** the other people's faces, and what floats, in the canvas's own px */
function shyOf(engine: OfficeEngine, id: string, host: DOMRect, people: readonly string[]): Shy[] {
  const out: Shy[] = [];
  for (const other of [ME_ID, ...people]) {
    const r = other === id ? null : engine.agentScreenRect(other);
    if (r) out.push({ ...faceOf(r), weight: 1 });
  }
  for (const el of document.querySelectorAll(FLOATS)) {
    const b = el.getBoundingClientRect();
    if (b.width > 0) out.push({ x: b.left - host.left, y: b.top - host.top, width: b.width, height: b.height, weight: 3 });
  }
  return out;
}

interface CardWindow {
  engineRef: RefObject<OfficeEngine | null>;
  onDetail: (id: AgentId) => void;
}

export function NameCard({ engineRef, onDetail }: CardWindow): React.JSX.Element | null {
  const shown = useOffice(cardShown);
  const agent = useOffice((s) => (s.selectedId ? s.agents[s.selectedId] : undefined));
  const posing = useOffice((s) => s.ui.photo.mode !== 'off');
  // somebody who left has no place in the park to stand next to
  if (!shown || posing || !agent || agent.status === 'offline') return null;
  return <Card key={agent.id} agent={agent} engineRef={engineRef} onDetail={onDetail} />;
}

function Card({ agent: a, engineRef, onDetail }: CardWindow & { agent: AgentSnapshot }): React.JSX.Element {
  // the page's own store: the board shows this card too
  const store = useOfficeStore();
  const t = useT();
  const locale = useOffice((s) => s.locale);
  const now = useNow(1000);
  const box = useRef<HTMLDivElement>(null);
  const f = cardFacts(a, locale);

  useEffect(() => {
    let raf = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let place: CardPlace | null = null;
    let seen = '';
    let last = '';
    const tick = (): void => {
      raf = requestAnimationFrame(tick);
      const el = box.current;
      const host = el?.parentElement;
      if (!el || !host) return;
      const engine = engineRef.current;
      const person = engine?.agentScreenRect(a.id) ?? null;
      // what the panel covers is not a place for the card
      const panel = document.querySelector<HTMLElement>('.ao-side');
      const hostBox = host.getBoundingClientRect();
      const free = panel ? Math.min(hostBox.width, panel.offsetLeft - hostBox.left) : hostBox.width;
      const card = { width: el.offsetWidth, height: el.offsetHeight };
      const area = { x: 0, y: 0, width: free, height: hostBox.height };
      const shy = engine && person ? shyOf(engine, a.id, hostBox, Object.keys(store.getState().agents)) : [];
      // nobody moved and nothing was opened: it stays where it is
      const now = [person, card, area, ...shy].map((b) => (b ? Object.values(b).map((v: number) => Math.round(v * 2)).join() : '')).join(';');
      if (now === seen) {
        // the window is not in use (useAway) and nothing moves: a look now and then is enough
        if (!document.hidden && document.documentElement.classList.contains('is-away')) {
          cancelAnimationFrame(raf);
          rest = setTimeout(tick, 100);
        }
        return;
      }
      seen = now;
      place = person ? placeCard(person, card, area, shy, place ?? undefined) : null;
      const next = place ? `${place.left},${place.top},${place.side}` : '';
      if (next === last) return;
      last = next;
      if (place) {
        el.style.transform = `translate(${place.left}px, ${place.top}px)`;
        el.dataset.side = place.side;
      }
      el.classList.toggle('is-placed', !!place);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(rest);
    };
  }, [a.id, engineRef]);

  return (
    <div ref={box} className={`ao-card st-${f.level}`} role="group" aria-label={f.name} data-testid="name-card" data-agent-id={a.id}>
      <div className="ao-card-head">
        <AgentAvatar agent={a} size={CARD_FACE} status={f.level} />
        <div className="ao-card-who">
          <b title={f.name}>{f.name}</b>
          {f.tool ? <span className="ao-provider">{f.tool}</span> : <span className="ao-provider">{t('kind.subagent')}</span>}
        </div>
      </div>
      {f.doing ? (
        <p className="ao-card-doing" data-testid="card-doing">
          {f.doing}
        </p>
      ) : null}
      {f.steps ? (
        <div className="ao-card-steps" data-testid="card-steps">
          <span className="ao-card-bar" aria-hidden="true">
            <span style={{ width: `${(f.steps.done / f.steps.total) * 100}%` }} />
          </span>
          <span>{t('detail.todosCount', f.steps)}</span>
        </div>
      ) : null}
      {f.waitingFor ? (
        <p className="ao-card-why is-wait" data-testid="card-waiting">
          <Icon name="bell" size={12} />
          <span>
            <b>{f.waitingFor}</b>
            {f.waitingMessage ? <span className="ao-card-msg">{f.waitingMessage}</span> : null}
          </span>
        </p>
      ) : null}
      {f.error ? (
        <p className="ao-card-why is-error" data-testid="card-error">
          <Icon name="warning" size={12} />
          <span className="ao-card-msg">{f.error}</span>
        </p>
      ) : null}
      {a.status === 'waiting' && goToApp(a, window.office.platform) ? (
        <button type="button" className="ao-btn primary sm ao-card-go" onClick={() => void goHandle(a, locale)} data-testid="card-handle">
          {t('detail.goHandle')}
        </button>
      ) : a.status === 'waiting' ? (
        <p className="ao-card-where" data-testid="card-where">
          {t(handleWhereKey(a))}
        </p>
      ) : null}
      <div className="ao-card-foot">
        {f.since !== undefined ? <span data-testid="card-since">{t(f.level === 'unconfirmed' ? 'wdg.silent' : 'detail.statusFor', { time: formatDuration(now - f.since, locale), duration: formatDuration(now - f.since, locale) })}</span> : <span />}
        <button type="button" className="ao-link-btn" onClick={() => onDetail(a.id)} data-testid="card-detail">
          {t('card.detail')}
          <Icon name="chevronRight" size={12} />
        </button>
      </div>
    </div>
  );
}
