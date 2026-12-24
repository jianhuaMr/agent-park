/**
 * Board page (docs/BOARD.md): the park, full size, on a second display.
 *
 * - Its own store instance (`persistUi: false`): the main window's saved UI preferences are never
 *   read or written from here, and who is chosen here is chosen here only.
 * - One engine of the chosen place (v0.3.0, `settings.place`: the pixel office or the park), the pixel
 *   office at the largest whole number of device pixels per art pixel that fits (`autoMinFill: 0`), with
 *   everyone's name tag. No sound; what moves by itself at 20 fps (15 with reduced motion).
 * - (v0.1.2) The mouse and the touchpad do what they do in the main window: the canvas is the same one
 *   (components/useScene.ts), and so is the card next to a chosen person. The board has no panels: what a
 *   click opens beyond the card opens in the main window. It never acknowledges a delivery itself.
 * - The pointer that has rested for a while is not drawn: it would lie on the picture all day.
 * - Esc turns board mode off (main also catches it before the page does).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { OpenInMain } from '@shared/ipc';
import type { AgentId, AgentSnapshot } from '@shared/types';
import { connectOffice } from '../../store/bridge';
import { createOfficeStore, StoreContext, useOffice } from '../../store/store';
import { NameCard } from '../components/NameCard';
import { useScene } from '../components/useScene';
import { watchDevicePixelRatio } from '../lib/dpr';
import { makeT } from '../../i18n';
import { boardLayout, cardArea } from './layout';
import { BoardStrip } from './BoardStrip';
import { hideRestingPointer } from './restingPointer';
import { demoCount } from './strip';
import '../app.css';
import '../canvas.css';
import './board.css';

export const boardStore = createOfficeStore({ persistUi: false });

interface Viewport {
  w: number;
  h: number;
  dpr: number;
}

function viewport(): Viewport {
  return { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 };
}

/** the main window comes forward with it; `agentId`: its camera goes to them */
function openInMain(open: OpenInMain, agentId?: AgentId): void {
  void window.office.showMainWindow(agentId, { open }).catch(() => undefined);
}

export function BoardApp(): React.JSX.Element {
  return (
    <StoreContext value={boardStore}>
      <Board />
    </StoreContext>
  );
}

function Board(): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState<Viewport>(viewport);
  const layout = useMemo(() => boardLayout(vp.w, vp.h, vp.dpr), [vp]);

  const ready = useOffice((s) => s.ready);
  const agentsMap = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const staff = useOffice((s) => s.staff);
  const feed = useOffice((s) => s.feed);
  const locale = useOffice((s) => s.locale);
  const reducedMotion = useOffice((s) => s.settings.reducedMotion);
  const agents = useMemo(() => order.map((id) => agentsMap[id]).filter((a): a is AgentSnapshot => !!a), [agentsMap, order]);
  // invented people present: say so on the board itself, as the top bar and the widget do
  const demo = useMemo(() => demoCount(agents), [agents]);

  const { place, shown, canvasRef, engineRef, error } = useScene({
    e2eName: '__aoBoardEngine',
    options: () => ({ autoMinFill: 0, tagsAlways: true, sound: false, maxFps: reducedMotion ? 15 : 20, playsUnfocused: true }),
    wire: (engine) => [
      engine.on('openDelivery', (agentId) => openInMain({ kind: 'delivery', agentId }, agentId)),
      engine.on('openStaff', (staffId) => openInMain({ kind: 'profile', staffId })),
      engine.on('openDepartment', (departmentId) => openInMain({ kind: 'department', departmentId }))
    ]
  });
  // neither place can be drawn: the page's own error screen, which tries again (RootErrorBoundary)
  if (error) throw new Error(error);

  /* ---------- data: the same streams as every window; no toasts (never "focused") ---------- */
  useEffect(() => connectOffice(window.office, boardStore, { isFocused: () => false }), []);

  /* ---------- viewport ---------- */
  useEffect(() => {
    const update = (): void => setVp(viewport());
    window.addEventListener('resize', update);
    const offDpr = watchDevicePixelRatio(update);
    return () => {
      window.removeEventListener('resize', update);
      offDpr();
    };
  }, []);

  /* ---------- keys: Esc leaves, 0 and Home as in the main window; its menu bar on macOS ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void window.office.setBoard?.(false);
      else if ((e.key === '0' || e.key === 'Home') && !e.metaKey && !e.ctrlKey && !e.altKey) boardStore.getState().requestView('reset');
    };
    window.addEventListener('keydown', onKey);
    const offMenu = window.office.onMenu?.((command) => {
      if (command === 'home') boardStore.getState().requestView('reset');
      else if (command === 'zoomIn') boardStore.getState().requestView('in');
      else if (command === 'zoomOut') boardStore.getState().requestView('out');
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      offMenu?.();
    };
  }, []);

  useEffect(() => (rootRef.current ? hideRestingPointer(rootRef.current) : undefined), []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reducedMotion);
  }, [reducedMotion]);
  useEffect(() => engineRef.current?.setOptions({ maxFps: reducedMotion ? 15 : 20 }), [engineRef, reducedMotion]);
  // the canvas got its new CSS size from the layout: measure it now
  useLayoutEffect(() => engineRef.current?.resize(), [engineRef, layout]);

  useEffect(() => {
    if (ready) window.__aoReady = true;
  }, [ready]);

  const c = layout.canvas;
  const cards = cardArea(layout);
  return (
    <div ref={rootRef} className="ao-board" data-testid="board" data-ready={ready ? 'true' : 'false'} data-k={layout.k} data-place={shown}>
      <canvas key={place} ref={canvasRef} className="ao-board-canvas" style={{ left: c.x, top: c.y, width: c.w, height: c.h }} />
      {ready ? <BoardStrip rect={layout.strip} agents={agentsMap} feed={feed} staff={staff} locale={locale} /> : null}
      {ready && demo > 0 ? (
        <div className="ao-board-demo-badge" data-testid="board-demo">
          {makeT(locale)('top.demo', { n: demo })}
        </div>
      ) : null}
      <div className="ao-board-cards" style={{ left: cards.x, top: cards.y, width: cards.w, height: cards.h }}>
        <NameCard engineRef={engineRef} onDetail={(agentId) => openInMain({ kind: 'detail', agentId }, agentId)} />
      </div>
    </div>
  );
}
