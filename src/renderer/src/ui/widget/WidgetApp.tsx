/**
 * Desktop widget (docs/WIDGET.md): one transparent window, one of the forms in registry.tsx,
 * plus overlay cards (hover / quick / away digest / list, overlays.tsx).
 *
 * Layout: the content "frame" sits in the window corner the widget is anchored to (main pushes
 * `widget:anchor`); overlay cards stack on the inner side of the body, so they open toward the
 * inside of the screen. The frame's size is reported with `resizeWidget`: main resizes the
 * window keeping the anchored corner fixed (grow at once, shrink after a short delay). Pointer
 * over opaque content turns click-through off (`setWidgetInteractive`).
 *
 * Interactions (§5, the same in every form): hover 300 ms → hover card; click an employee →
 * quick card (and an unseen delivery counts as seen); double-click an employee → the office
 * opens on them; right click → native menu (which also switches the form); drag → move. The island
 * also turns: by the wheel, or by the small handle under it (turn.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildRoster, countAttention, type RosterEntry } from '@shared/attention';
import type { AgentId, AgentSnapshot, Delivery, WidgetAnchor, WidgetForm } from '@shared/types';
import type { OfficeEngine } from '../../engine/api';
import { connectOffice } from '../../store/bridge';
import { officeStore, useOffice } from '../../store/store';
import { useNow, useT } from '../hooks';
import { dndText, useMeState } from '../lib/me';
import { readWidgetDevParams } from './devParams';
import type { BodyHandlers } from './body';
import { attachDrag } from './drag';
import { look } from './look';
import {
  anchorIsBottom,
  anchorIsRight,
  awayDigest,
  domZoom,
  isFocusOn,
  needsMeEntries,
  overlayOffset,
  OVERLAY_WIDTH,
  pinnedLeaveDelay,
  refAgent
} from './model';
import { AwayCard, HoverCard, PillList, QuickCard, type QuickActions } from './overlays';
import { FORMS, PLAIN_FORM } from './registry';
import { HoverCard as HoverTimer, Taking, WindowSize, type Hover } from './pointer';
import './widget.css';

const HOVER_DELAY_MS = 300;
const SHRINK_DELAY_MS = 350;
/**
 * (v0.2.1) Room kept for the cards (hover, quick, away, pill list) next to the body at all times,
 * CSS px. Resizing a transparent window flashes on Windows, and the window used to grow and
 * shrink with every card: with the room always there, a card only appears in it. The room is
 * transparent and click-through; it is dropped while dragging, so the body can reach any edge.
 */
const CARD_ROOM = { width: 300, height: 340 } as const;
const AWAY_SHOW_MS = 10_000;

type Pinned =
  | { kind: 'quick'; id: AgentId; center: number; delivery?: Delivery; acked: boolean }
  /** `rest`: the pointer has not moved since; who comes to stand under it does not cover this card */
  | { kind: 'away'; since: number; awayMs: number; rest: boolean }
  /** `folded`: the people behind "+N"; else who needs the user (the status bar) */
  | { kind: 'pillList'; folded?: AgentId[] };

function initialAnchor(): WidgetAnchor {
  if (typeof location === 'undefined') return 'bottom-right';
  const a = new URLSearchParams(location.search).get('anchor');
  return a === 'top-left' || a === 'top-right' || a === 'bottom-left' || a === 'bottom-right' ? a : 'bottom-right';
}

export function WidgetApp(): React.JSX.Element {
  const t = useT();
  const agentsMap = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const stats = useOffice((s) => s.stats);
  const staff = useOffice((s) => s.staff);
  const locale = useOffice((s) => s.locale);
  const ready = useOffice((s) => s.ready);
  const w = useOffice((s) => s.settings.widget);
  const reducedMotion = useOffice((s) => s.settings.reducedMotion);
  const sound = useOffice((s) => s.settings.sound);
  const place = useOffice((s) => s.settings.place ?? 'park');
  // (WP9) precise mode known to be off (hooks not installed): guessed waits say how to make them certain
  const preciseOff = useOffice((s) => s.env?.hooks.installed === false);
  const now = useNow(1000);
  const { dnd } = useMeState();
  const quietLine = dndText(dnd, now, locale);

  const agents = useMemo(() => order.map((id) => agentsMap[id]).filter((a): a is AgentSnapshot => !!a), [agentsMap, order]);
  const entries = useMemo(() => buildRoster(agents), [agents]);
  const counts = useMemo(() => countAttention(entries), [entries]);
  // demo people are drawn like everyone else: the widget says that they are a demo
  const demoCount = useMemo(() => entries.filter((e) => e.agent.origin === 'demo').length, [entries]);

  const [anchor, setAnchor] = useState<WidgetAnchor>(initialAnchor);
  const [hover, setHover] = useState<Hover | null>(null);
  const [pinned, setPinned] = useState<Pinned | null>(null);
  const dev = useRef(readWidgetDevParams());

  const focusOn = isFocusOn(w.focusUntil, now);
  const calm = focusOn || reducedMotion;
  // a form that cannot be drawn here gives way to the status bar until another one is chosen
  const [broken, setBroken] = useState<WidgetForm | null>(null);
  const form = broken === w.form ? PLAIN_FORM : w.form;
  const { Body, drawn } = FORMS[form];

  const frameRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);

  /* ------------------------------------------------------------ wiring */

  useEffect(() => connectOffice(window.office, officeStore), []);
  useEffect(() => window.office.onWidgetAnchor((a) => setAnchor(a)), []);
  const awayEnabled = useRef(w.awayDigest);
  awayEnabled.current = w.awayDigest;
  useEffect(
    () =>
      window.office.onReturned((r) => {
        if (!awayEnabled.current) return;
        setHover(null);
        setPinned((p) => (p?.kind === 'quick' ? p : { kind: 'away', since: r.since, awayMs: r.awayMs, rest: true }));
      }),
    []
  );
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    const wall = dev.current.wall;
    if (wall) document.documentElement.classList.add(`ao-wall-${wall}`);
  }, []);

  useEffect(() => setBroken(null), [w.form]);
  // form switch: overlays belong to the old layout
  useEffect(() => {
    setHover(null);
    setPinned((p) => (p?.kind === 'away' ? p : null));
  }, [form]);

  /* ------------------------------------------------------------ click-through */

  const [taking] = useState(() => new Taking((on) => window.office.setWidgetInteractive(on)));
  const dragging = useRef(false);
  /** a hand holds the island's handle: neither the window's place nor its size changes */
  const turning = useRef(false);
  const [dragActive, setDragActive] = useState(false);
  const setDragging = useCallback(
    (on: boolean) => {
      dragging.current = on;
      setDragActive(on);
      taking.set('drag', on);
    },
    [taking]
  );
  useEffect(() => {
    taking.sync();
    const onMove = (e: MouseEvent): void => {
      const el = e.target instanceof Element ? e.target : null;
      taking.set('dom', !!el?.closest('[data-hit]'));
    };
    const onLeave = (): void => taking.set('dom', false);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseover', onMove);
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseover', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [taking]);

  /* ------------------------------------------------------------ window size */

  const [size] = useState(() => new WindowSize((wpx, hpx) => window.office.resizeWidget(wpx, hpx), SHRINK_DELAY_MS));
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = (): void => {
      const r = frame.getBoundingClientRect();
      size.fit(Math.ceil(r.width), Math.ceil(r.height));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    measure();
    return () => {
      ro.disconnect();
      size.stop();
    };
  }, [size]);

  /* ------------------------------------------------------------ actions */

  const entryById = useCallback((id: AgentId): RosterEntry | undefined => entries.find((e) => e.agent.id === id), [entries]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const openQuick = useCallback((id: AgentId, center: number) => {
    const e = entriesRef.current.find((x) => x.agent.id === id);
    if (!e) return;
    const delivery = e.agent.delivery;
    // clicking an employee with an unseen delivery = the user has seen it (§1.1)
    if (delivery) void window.office.acknowledge(id, delivery.at).catch(() => undefined);
    setHover(null);
    setPinned({ kind: 'quick', id, center, delivery, acked: !!delivery });
  }, []);

  const closePinned = useCallback(() => setPinned(null), []);
  const openMain = useCallback((id?: AgentId) => {
    setPinned(null);
    setHover(null);
    void window.office.showMainWindow(id);
  }, []);
  // (TRUST.md §2.6) open the one who needs the user — the intern who made the lead wait — like the top bar
  const openPerson = useCallback(
    (id: AgentId) => {
      const e = entriesRef.current.find((x) => x.agent.id === id);
      openMain(e ? refAgent(e).id : id);
    },
    [openMain]
  );
  const menu = useCallback((id?: AgentId | null) => {
    setHover(null);
    window.office.showWidgetMenu(id ?? undefined);
  }, []);

  const quickActions: QuickActions = useMemo(
    () => ({
      openDetail: (id) => openMain(id),
      acknowledge: (id, at) => {
        void window.office.acknowledge(id, at).catch(() => undefined);
        setPinned((p) => (p?.kind === 'quick' && p.id === id ? { ...p, acked: true } : p));
      },
      resume: async (id) => {
        const res = await window.office.resumeInTerminal(id);
        if (!res.ok && res.command) await window.office.copyText(res.command).catch(() => undefined);
        return res;
      },
      close: () => setPinned(null)
    }),
    [openMain]
  );

  /* ------------------------------------------------------------ hover */

  /** where the pointer is, CSS px of the page; null: not in the window */
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [hoverCard] = useState(
    () =>
      new HoverTimer({
        delay: HOVER_DELAY_MS,
        show: setHover,
        busy: () => dragging.current || turning.current,
        yaw: () => engineRef.current?.getYaw?.(),
        center: (id) => {
          const r = engineRef.current?.agentScreenRect(id);
          return r ? r.x + r.width / 2 : null;
        },
        look: () => {
          if (pointer.current) look(pointer.current.x, pointer.current.y);
        }
      })
  );
  useEffect(() => {
    const onMove = (e: MouseEvent): void => {
      const was = pointer.current;
      pointer.current = { x: e.clientX, y: e.clientY };
      // Chromium also tells of a move when only the page under the pointer changed
      if (was?.x !== e.clientX || was.y !== e.clientY) setPinned((p) => (p?.kind === 'away' && p.rest ? { ...p, rest: false } : p));
      hoverCard.moved();
    };
    const onLeave = (): void => {
      pointer.current = null;
    };
    document.addEventListener('mousemove', onMove);
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      hoverCard.stop();
    };
  }, [hoverCard]);

  const centerOf = useCallback((el: Element): number => {
    const body = bodyRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2 - (body?.left ?? 0);
  }, []);

  /* ------------------------------------------------------------ pointer (DOM forms) */

  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || drawn) return;
    const agentEl = (e: Event): HTMLElement | null => (e.target instanceof Element ? (e.target.closest('[data-agent-id]') as HTMLElement | null) : null);
    const drag = attachDrag(body, {
      canStart: (e) => !(e.target instanceof Element && e.target.closest('button')),
      onStart: () => {
        setDragging(true);
        hoverCard.over(null, 0);
        setPinned((p) => (p?.kind === 'away' ? p : null));
      },
      onEnd: () => setDragging(false),
      move: (dx, dy) => window.office.dragWidget(dx, dy),
      end: () => window.office.endWidgetDrag()
    });
    const onOver = (e: MouseEvent): void => {
      const el = agentEl(e);
      hoverCard.over(el?.dataset.agentId ?? null, el ? centerOf(el) : 0);
    };
    const onLeave = (): void => hoverCard.over(null, 0);
    const onClick = (e: MouseEvent): void => {
      if (drag.justDragged()) return;
      const el = agentEl(e);
      const id = el?.dataset.agentId;
      if (id && el) {
        const p = pinnedRef.current;
        if (p?.kind === 'quick' && p.id === id) setPinned(null);
        else openQuick(id, centerOf(el));
        return;
      }
      setPinned((p) => (p?.kind === 'pillList' ? null : { kind: 'pillList' }));
    };
    // (v0.2.1) a double click on blank space does nothing
    const onDbl = (e: MouseEvent): void => {
      const id = agentEl(e)?.dataset.agentId;
      if (id) openPerson(id);
    };
    const onCtx = (e: MouseEvent): void => {
      e.preventDefault();
      menu(agentEl(e)?.dataset.agentId);
    };
    body.addEventListener('mouseover', onOver);
    body.addEventListener('mouseleave', onLeave);
    body.addEventListener('click', onClick);
    body.addEventListener('dblclick', onDbl);
    body.addEventListener('contextmenu', onCtx);
    return () => {
      drag.detach();
      body.removeEventListener('mouseover', onOver);
      body.removeEventListener('mouseleave', onLeave);
      body.removeEventListener('click', onClick);
      body.removeEventListener('dblclick', onDbl);
      body.removeEventListener('contextmenu', onCtx);
    };
  }, [form, drawn, ready, hoverCard, centerOf, openQuick, openPerson, menu, setDragging]);

  /* ------------------------------------------------------------ dismissal */

  // the pill list folds 2 s after the pointer leaves; the away card shows 10 s or until the pointer leaves it;
  // the quick card too when the window has no focus, so no blur will close it (pinnedLeaveDelay)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerInside = useRef(false);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const clear = (): void => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    };
    const onEnter = (): void => {
      pointerInside.current = true;
      clear();
    };
    const onLeave = (): void => {
      pointerInside.current = false;
      clear();
      const p = pinnedRef.current;
      const delay = p ? pinnedLeaveDelay(p.kind, document.hasFocus()) : null;
      if (p && delay !== null) leaveTimer.current = setTimeout(() => setPinned((q) => (q?.kind === p.kind ? null : q)), delay);
    };
    frame.addEventListener('mouseenter', onEnter);
    frame.addEventListener('mouseleave', onLeave);
    return () => {
      frame.removeEventListener('mouseenter', onEnter);
      frame.removeEventListener('mouseleave', onLeave);
      clear();
    };
  }, []);
  const awaySince = pinned?.kind === 'away' ? pinned.since : null;
  useEffect(() => {
    if (awaySince === null) return;
    const timer = setTimeout(() => {
      if (!pointerInside.current) setPinned((q) => (q?.kind === 'away' ? null : q));
    }, AWAY_SHOW_MS);
    return () => clearTimeout(timer);
  }, [awaySince]);
  useEffect(() => {
    const onBlur = (): void => setPinned((p) => (p?.kind === 'quick' || p?.kind === 'pillList' ? null : p));
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setPinned(null);
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  /* ------------------------------------------------------------ dev params (browser mock only) */

  useEffect(() => {
    if (!ready) return;
    const d = dev.current;
    if (d.hover === undefined && d.quick === undefined && !d.pillOpen) return;
    const timer = setTimeout(() => {
      const list = entriesRef.current;
      const pick = (i: number): { id: AgentId; center: number } | null => {
        const e = list[i];
        if (!e) return null;
        const id = e.agent.id;
        if (engineRef.current) {
          const r = engineRef.current.agentScreenRect(id);
          return { id, center: r ? r.x + r.width / 2 : 0 };
        }
        const el = bodyRef.current?.querySelector(`[data-agent-id="${CSS.escape(id)}"]`);
        return { id, center: el ? centerOf(el) : 0 };
      };
      if (d.quick !== undefined) {
        const p = pick(d.quick);
        if (p) openQuick(p.id, p.center);
      } else if (d.hover !== undefined) {
        const p = pick(d.hover);
        if (p) setHover(p);
      } else if (d.pillOpen) setPinned({ kind: 'pillList' });
    }, 900);
    return () => clearTimeout(timer);
  }, [ready, centerOf, openQuick]);

  /* ------------------------------------------------------------ handlers of the drawn forms */

  const handlers: BodyHandlers = useMemo(
    () => ({
      hover: (id: AgentId | null, center: number) => hoverCard.over(id, center),
      delivery: (id: AgentId, center: number) => openQuick(id, center),
      click: (id: AgentId | null, center: number) => {
        if (id) {
          const p = pinnedRef.current;
          if (p?.kind === 'quick' && p.id === id) setPinned(null);
          else openQuick(id, center);
        } else setPinned((p) => (p?.kind === 'quick' || p?.kind === 'pillList' ? null : p));
      },
      activate: (id: AgentId) => openPerson(id),
      context: (id: AgentId | null) => menu(id),
      over: (over: boolean) => taking.set('island', over),
      drag: (dx: number, dy: number) => window.office.dragWidget(dx, dy),
      dragStart: () => {
        setDragging(true);
        hoverCard.over(null, 0);
        setPinned((p) => (p?.kind === 'away' ? p : null));
      },
      dragEnd: () => {
        window.office.endWidgetDrag();
        setDragging(false);
      },
      turn: (on: boolean, x: number, y: number) => {
        turning.current = on;
        if (on) {
          hoverCard.away();
          setPinned((p) => (p?.kind === 'away' ? p : null));
        }
        // no move may ever tell where the pointer is: it may be outside, or rest on the island
        else taking.set('dom', !!look(x, y)?.closest('[data-hit]'));
        taking.set('turn', on);
        size.hold(on);
      },
      wheel: () => hoverCard.away()
    }),
    [hoverCard, openQuick, openPerson, menu, setDragging, taking, size]
  );

  /* ------------------------------------------------------------ render */

  const bodyWidth = bodyRef.current?.getBoundingClientRect().width ?? 0;
  const precise = { off: preciseOff, open: () => void window.office.showMainWindow(undefined, { settingsTab: 'hooks' }) };
  const common = { t, locale, now, still: calm, precise };
  let overlay: React.JSX.Element | null = null;
  let overlayMargin = 0;
  const quickEntry = pinned?.kind === 'quick' ? entryById(pinned.id) : undefined;
  // the same person delivered again while their quick card is open: show the new one, and the
  // open card counts as having seen it (docs/OFFICE.md §2.6)
  const newerDelivery = pinned?.kind === 'quick' && quickEntry?.agent.delivery && quickEntry.agent.delivery.at !== pinned.delivery?.at ? quickEntry.agent.delivery : undefined;
  useEffect(() => {
    if (!newerDelivery || pinned?.kind !== 'quick') return;
    const id = pinned.id;
    void window.office.acknowledge(id, newerDelivery.at).catch(() => undefined);
    setPinned((p) => (p?.kind === 'quick' && p.id === id ? { ...p, delivery: newerDelivery, acked: true } : p));
  }, [newerDelivery, pinned]);
  const hoverEntry = hover ? entryById(hover.id) : undefined;
  if (pinned?.kind === 'quick' && quickEntry) {
    overlay = <QuickCard {...common} entry={quickEntry} delivery={pinned.delivery} acked={pinned.acked} actions={quickActions} />;
    overlayMargin = overlayOffset(pinned.center, OVERLAY_WIDTH.quick, bodyWidth, anchor);
  } else if (hover && hoverEntry && !(pinned?.kind === 'away' && pinned.rest)) {
    overlay = <HoverCard {...common} entry={hoverEntry} />;
    overlayMargin = overlayOffset(hover.center, OVERLAY_WIDTH.hover, bodyWidth, anchor);
  } else if (pinned?.kind === 'away') {
    const digest = awayDigest(agents, pinned.since, pinned.awayMs, now);
    if (digest) {
      overlay = (
        <AwayCard
          {...common}
          digest={digest}
          onPick={(e) => {
            const el = bodyRef.current?.querySelector(`[data-agent-id="${CSS.escape(e.agent.id)}"]`);
            openQuick(e.agent.id, el ? centerOf(el) : bodyWidth / 2);
          }}
        />
      );
    }
  } else if (pinned?.kind === 'pillList') {
    const needs = needsMeEntries(entries);
    const ids = pinned.folded;
    const folded = ids ? entries.filter((e) => ids.includes(e.agent.id)) : null;
    const list = folded ?? (needs.length > 0 ? needs : entries.slice(0, 5));
    if (list.length > 0) overlay = (
      <PillList
        {...common}
        entries={list}
        title={folded ? t('wdg.more.mixed', { n: folded.length }) : needs.length > 0 ? t('wdg.list.title') : t('wdg.list.team')}
        onPick={(e) => openQuick(e.agent.id, bodyWidth / 2)}
      />
    );
  }

  const frameClass = [
    'ao-wframe',
    anchorIsBottom(anchor) ? 'is-bottom' : 'is-top',
    anchorIsRight(anchor) ? 'is-right' : 'is-left',
    `form-${form}`,
    focusOn ? 'is-focus' : '',
    reducedMotion ? 'is-reduced' : ''
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="ao-widget-root" data-testid="widget" data-form={form} data-anchor={anchor}>
      <div className={frameClass} ref={frameRef} data-testid="widget-frame" style={dragActive ? undefined : { minWidth: CARD_ROOM.width }}>
        <div className="ao-wbody" ref={bodyRef} style={drawn ? undefined : { zoom: domZoom(w.scale) }}>
          {drawn || ready ? (
            <Body
              key={form}
              agents={agents}
              entries={entries}
              counts={counts}
              stats={stats}
              staff={staff}
              ready={ready}
              locale={locale}
              now={now}
              anchor={anchor}
              scale={w.scale}
              place={place}
              reducedMotion={reducedMotion}
              sound={sound}
              focusMode={focusOn}
              listOpen={pinned?.kind === 'pillList'}
              handlers={handlers}
              engineRef={engineRef}
              onFolded={(ids) => setPinned((p) => (p?.kind === 'pillList' ? null : { kind: 'pillList', folded: ids }))}
              onBroken={() => setBroken(w.form)}
            />
          ) : null}
          {demoCount > 0 ? (
            <span className={`ao-wdemo${anchorIsBottom(anchor) ? '' : ' is-below'}`} title={t('top.demoHint')} data-testid="widget-demo-tag">
              {t('wdg.demo')}
            </span>
          ) : null}
        </div>
        {quietLine ? (
          <span className="ao-wdnd" data-testid="widget-dnd">
            {quietLine}
          </span>
        ) : null}
        {overlay || !dragActive ? (
          <div
            className="ao-woverlay-slot"
            style={{
              ...(anchorIsRight(anchor) ? { marginRight: overlayMargin } : { marginLeft: overlayMargin }),
              ...(dragActive ? {} : { minHeight: CARD_ROOM.height })
            }}
          >
            {overlay}
          </div>
        ) : null}
      </div>
    </div>
  );
}
