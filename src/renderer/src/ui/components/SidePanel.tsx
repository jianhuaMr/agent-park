/**
 * (v0.1.2) The panel floating at the right edge of the canvas (docs/tasks/V012.md C3): closed
 * until asked for; two pages, 同事 and 动态, or one person's details; pin and close at the top
 * right. In a wide window it stands beside the park (the canvas makes room, App.tsx); in a narrow
 * one it lies over it. Unpinned, a click on the canvas puts it away.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { clampPanelWidth, officeActions, useOffice, type SideTab } from '../../store/store';
import { useT } from '../hooks';
import { ActivityPage } from './ActivityPage';
import { AgentDetail } from './AgentDetail';
import { AgentList } from './AgentList';
import { Icon } from './Icon';

/** pin and close: the same two at the top right of every page of the panel */
export function SideControls(): React.JSX.Element {
  const t = useT();
  const pinned = useOffice((s) => s.ui.side.pinned);
  return (
    <>
      <button
        type="button"
        className={`ao-icon-btn sm${pinned ? ' is-toggled' : ''}`}
        aria-pressed={pinned}
        onClick={() => officeActions().setSidePinned(!pinned)}
        title={pinned ? t('side.unpin') : t('side.pin')}
        aria-label={pinned ? t('side.unpin') : t('side.pin')}
        data-testid="side-pin"
      >
        <Icon name="pin" size={14} />
      </button>
      <button type="button" className="ao-icon-btn sm" onClick={() => officeActions().closeSide()} title={`${t('common.close')} (Esc)`} aria-label={t('common.close')} data-testid="side-close">
        <Icon name="close" size={14} />
      </button>
    </>
  );
}

/** `aside`: what stands at the right, before pin and close */
export function SideHead({ children, aside }: { children: ReactNode; aside?: ReactNode }): React.JSX.Element {
  return (
    <div className="ao-side-head">
      {children}
      <span className="ao-side-gap" />
      {aside}
      <SideControls />
    </div>
  );
}

const TABS: readonly { tab: SideTab; label: 'list.title' | 'feed.title' }[] = [
  { tab: 'people', label: 'list.title' },
  { tab: 'feed', label: 'feed.title' }
];

export function SidePanel({ narrow }: { narrow: boolean }): React.JSX.Element | null {
  const t = useT();
  const width = useOffice((s) => s.ui.panelWidth);
  const side = useOffice((s) => s.ui.side);
  const detail = useOffice((s) => (s.ui.side.detailId ? s.agents[s.ui.side.detailId] : undefined));
  const drag = useRef<{ startX: number; startW: number } | null>(null);
  // the divider can go away in the hand (Esc, a narrow window): nobody is told of the release then
  useEffect(
    () => () => {
      drag.current = null;
      document.body.classList.remove('is-resizing');
    },
    [side.open, narrow]
  );

  if (!side.open) return null;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startW: width };
    document.body.classList.add('is-resizing');
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return;
    // the button went up where nobody told us
    if (e.buttons === 0) return onPointerUp();
    officeActions().setPanelWidth(clampPanelWidth(drag.current.startW + (drag.current.startX - e.clientX)));
  };
  const onPointerUp = (): void => {
    drag.current = null;
    document.body.classList.remove('is-resizing');
  };

  return (
    <aside className={`ao-side${side.pinned ? ' is-pinned' : ''}`} style={narrow ? undefined : { width }} data-testid="side-panel" data-tab={detail ? 'detail' : side.tab}>
      {narrow ? null : (
        <div
          className="ao-side-resize"
          role="separator"
          aria-orientation="vertical"
          aria-valuemin={320}
          aria-valuemax={520}
          aria-valuenow={width}
          aria-label={t('panel.resize')}
          title={t('panel.resize')}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={onPointerUp}
          onDoubleClick={() => officeActions().setPanelWidth(360)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') officeActions().setPanelWidth(width + 16);
            if (e.key === 'ArrowRight') officeActions().setPanelWidth(width - 16);
          }}
        />
      )}
      {detail ? (
        <AgentDetail key={detail.id} agent={detail} />
      ) : (
        <>
          <SideHead>
            <div className="ao-side-tabs" role="tablist">
              {TABS.map(({ tab, label }) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={side.tab === tab}
                  className={`ao-side-tab${side.tab === tab ? ' is-active' : ''}`}
                  onClick={() => officeActions().openSide(tab)}
                  data-testid={`side-tab-${tab}`}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          </SideHead>
          <div className="ao-side-body" role="tabpanel">
            {side.tab === 'people' ? <AgentList /> : <ActivityPage />}
          </div>
        </>
      )}
    </aside>
  );
}
