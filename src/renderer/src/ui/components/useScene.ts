/**
 * (v0.1.2) The scene on a page's canvas, shared by the main window (OfficeCanvas.tsx) and the board on a
 * second display (ui/board/BoardApp.tsx): one engine per place on a fresh canvas, kept in step with the
 * store the page has (`StoreContext`), and what a hand does there told to that store. Hovering, choosing,
 * turning, zooming and following are therefore the same in both; a window adds only what is its own:
 * engine options, and what the clicks open that it does not show itself (`wire`).
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AgentSnapshot, Place } from '@shared/types';
import type { EngineOptions, OfficeEngine } from '../../engine/api';
import { createSceneEngine } from '../../engine/scene';
import { BeatFeed, feedBeats } from '../../store/beats';
import { collabRecord, useOffice, useOfficeStore } from '../../store/store';
import { useDrawnPlace, useLatest } from '../hooks';
import { watchDevicePixelRatio } from '../lib/dpr';
import { exposeForE2E } from '../lib/e2e';
import { useMeView } from '../lib/me';
import { isMac } from '../lib/platform';
import { isFocusOn } from '../widget/model';

/** one +/− click (or menu choice) zooms by this factor (the engine clamps and snaps, see engine/api.ts) */
const ZOOM_BUTTON_FACTOR = 1.2;

export interface SceneWindow {
  /** the name E2E tests find the engine under */
  e2eName: '__aoEngine' | '__aoBoardEngine';
  /** engine options that are this window's own, read when an engine is made */
  options: () => Partial<Omit<EngineOptions, 'canvas' | 'scene' | 'locale' | 'reducedMotion' | 'focusMode' | 'touchpad' | 'onFailed'>>;
  /** the listeners that are this window's own; what it returns undoes them */
  wire?: (engine: OfficeEngine) => (() => void)[];
  /** the park was asked for but cannot be drawn: the office is */
  onNoPark?: () => void;
}

export interface Scene {
  /** the place asked for: the key of the canvas (a new engine gets a fresh one) */
  place: Place;
  /** the place really on the canvas */
  shown: Place;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  engineRef: RefObject<OfficeEngine | null>;
  /** neither could be drawn */
  error: string | null;
  /** a step closer or further away, as the buttons do it */
  zoomBy: (dir: 1 | -1) => void;
}

export function useScene(own: SceneWindow): Scene {
  const store = useOfficeStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);
  const [error, setError] = useState<string | null>(null);

  const agentsMap = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const stats = useOffice((s) => s.stats);
  const selectedId = useOffice((s) => s.selectedId);
  const followId = useOffice((s) => s.followId);
  const locale = useOffice((s) => s.locale);
  const reducedMotion = useOffice((s) => s.settings.reducedMotion);
  // set from the widget's menu; the main process takes it back when its time is over
  const focusMode = useOffice((s) => isFocusOn(s.settings.widget.focusUntil, Date.now()));
  const viewCommand = useOffice((s) => s.viewCommand);
  const staff = useOffice((s) => s.staff);
  // (v0.3.0) my figure at my desk: name, look, at the computer or not, do-not-disturb
  const meSettings = useOffice((s) => s.settings.me);
  const meView = useMeView({ me: meSettings }, locale);
  const collab = useOffice(collabRecord);
  // one feed per engine: a new engine takes everything recorded so far as history
  const beatFeed = useRef(new BeatFeed());
  const asked = useOffice((s) => s.settings.place ?? 'park');
  const [place, giveUpPark] = useDrawnPlace(asked);
  /** the park was asked for but cannot be drawn here: the office is on the canvas */
  const [noPark, setNoPark] = useState(false);

  const agents = useMemo(() => order.map((id) => agentsMap[id]).filter((a): a is AgentSnapshot => !!a), [agentsMap, order]);

  // latest values for the engine (created once per place)
  const latest = useLatest({ locale, reducedMotion, focusMode, own });

  /* ---------- engine lifecycle ---------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const now = latest.current;
    let engine: OfficeEngine;
    try {
      const made = createSceneEngine(place, {
        scale: 'auto',
        ...now.own.options(),
        canvas,
        scene: 'office',
        locale: now.locale,
        reducedMotion: now.reducedMotion,
        focusMode: now.focusMode,
        touchpad: isMac(window.office.platform),
        onFailed: () => {
          giveUpPark();
          latest.current.own.onNoPark?.();
        }
      });
      engine = made.engine;
      const missing = made.place !== place;
      setNoPark(missing);
      if (missing) now.own.onNoPark?.();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    engineRef.current = engine;
    beatFeed.current = new BeatFeed();
    const offE2E = exposeForE2E(now.own.e2eName, engine);
    const offs = [
      // (v0.1.2) a click on a person: they are chosen and their card comes up next to them
      engine.on('select', (id) => store.getState().select(id)),
      engine.on('activate', (id) => store.getState().setFollow(id)),
      // (v0.1.1) let go of on the canvas itself
      engine.on('follow', (id) => store.getState().setFollow(id)),
      ...(now.own.wire?.(engine) ?? [])
    ];
    // push current state immediately (effects below only fire on change)
    const s = store.getState();
    if (s.staff) engine.setStaff(s.staff);
    engine.setAgents(s.order.map((id) => s.agents[id]).filter((a): a is AgentSnapshot => !!a));
    engine.setStats(s.stats);
    engine.select(s.selectedId);
    engine.follow(s.followId);

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(canvas);

    // moved to a display with another scale factor: the ResizeObserver does not fire
    const offDpr = watchDevicePixelRatio(() => engine.resize());

    const onVisibility = (): void => engine.setPaused(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();

    return () => {
      for (const off of offs) off();
      offE2E();
      ro.disconnect();
      offDpr();
      document.removeEventListener('visibilitychange', onVisibility);
      engine.destroy();
      engineRef.current = null;
    };
  }, [place, giveUpPark, store, latest]);

  // multiply the scale the engine actually uses (also right after an 'auto' fit); the engine
  // clamps it to its range and snaps it to whole device pixels when close (anchored at the centre).
  // The size is the engine's alone: kept here as well, it would be set again after the engine went elsewhere
  const zoomBy = (dir: 1 | -1): void => {
    const engine = engineRef.current;
    if (!engine) return;
    const scale = engine.getScale() * (dir > 0 ? ZOOM_BUTTON_FACTOR : 1 / ZOOM_BUTTON_FACTOR);
    engine.setOptions({ scale });
  };

  /* ---------- store → engine ---------- */
  // the lifecycle effect gives a new engine the staff, agents, stats, selection, follow, locale and
  // options; the record and my figure come from here, so these two also run for a new place
  useEffect(() => {
    if (staff) engineRef.current?.setStaff(staff);
  }, [staff]);
  useEffect(() => engineRef.current?.setAgents(agents), [agents]);
  // (v0.3.0) the record's new moments as beats, after the agents of the same update (docs/COLLAB.md §3)
  useEffect(() => {
    engineRef.current?.setCollab?.(collab);
    feedBeats(engineRef.current, beatFeed.current, collab, Date.now());
  }, [collab, agents, place]);
  useEffect(() => engineRef.current?.setStats(stats), [stats]);
  useEffect(() => engineRef.current?.select(selectedId), [selectedId]);
  useEffect(() => engineRef.current?.follow(followId), [followId]);
  useEffect(() => engineRef.current?.setLocale(locale), [locale]);
  useEffect(() => engineRef.current?.setMe?.(meView), [meView, place]);
  useEffect(() => engineRef.current?.setOptions({ reducedMotion }), [reducedMotion]);
  useEffect(() => engineRef.current?.setOptions({ focusMode }), [focusMode]);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !viewCommand) return;
    if (viewCommand.kind === 'focus' && viewCommand.id) engine.focus(viewCommand.id);
    else if (viewCommand.kind === 'reset') engine.resetView();
    else if (viewCommand.kind !== 'focus') zoomBy(viewCommand.kind === 'in' ? 1 : -1);
  }, [viewCommand]);

  return { place, shown: noPark ? 'office' : place, canvasRef, engineRef, error, zoomBy };
}
