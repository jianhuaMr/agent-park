/**
 * The office scene: owns ONE engine instance (`scene: 'office'`; the pixel office or, v0.3.0, the
 * park: `settings.place`; a new one on a fresh canvas when it changes) and keeps it in sync with
 * the store (agents, stats, selection, follow, locale, options). Handles resize/dpr,
 * visibility pause, camera commands, floating zoom/fit/follow controls and the empty strip.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgentSnapshot } from '@shared/types';
import type { OfficeEngine } from '../../engine/api';
import { createSceneEngine } from '../../engine/scene';
import { BeatFeed, feedBeats } from '../../store/beats';
import { presentCount } from '../../store/selectors';
import { collabRecord, officeActions, useOffice } from '../../store/store';
import { translate } from '../../i18n';
import { useDrawnPlace, useT } from '../hooks';
import { watchDevicePixelRatio } from '../lib/dpr';
import { openAgentDelivery } from '../lib/deliveries';
import { exposeForE2E } from '../lib/e2e';
import { useMeView } from '../lib/me';
import { linkParkMemory, type KeptPhoto as KeptPhotoShown } from '../lib/parkMemoryLink';
import { photoName } from '../lib/photoCard';
import { GroupPhoto } from './GroupPhoto';
import { Icon } from './Icon';
import { KeptPhoto } from './PhotoPreview';
import { patchSettings } from './SettingsDialog';
import { Toasts } from './Toasts';

/** one +/− click zooms by this factor (the engine clamps and snaps, see engine/api.ts) */
const ZOOM_BUTTON_FACTOR = 1.2;

/**
 * Narrow layout: a click on a person opens the roster drawer only after this long (the common
 * system double-click interval), and not at all when it turns out to be a double-click. Opened
 * at once, the drawer and its scrim cover the canvas before the second click lands, so a
 * double-click on a person (follow) could never reach the office.
 */
const DRAWER_AFTER_CLICK_MS = 500;

function toastNoPark(): void {
  const s = officeActions();
  s.pushToast({ id: 'no-park', level: 'info', text: translate(s.locale, 'place.noPark') });
}

export function OfficeCanvas({ narrow }: { narrow: boolean }): React.JSX.Element {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);
  const homeRef = useRef<HTMLButtonElement>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  // (v0.1.2) a photo from the line between the flags, looked at again
  const [kept, setKept] = useState<KeptPhotoShown | null>(null);
  const closeKept = useCallback(() => setKept(null), []);

  const agentsMap = useOffice((s) => s.agents);
  const order = useOffice((s) => s.order);
  const stats = useOffice((s) => s.stats);
  const selectedId = useOffice((s) => s.selectedId);
  const followId = useOffice((s) => s.followId);
  const locale = useOffice((s) => s.locale);
  const sound = useOffice((s) => s.settings.sound);
  const reducedMotion = useOffice((s) => s.settings.reducedMotion);
  const viewCommand = useOffice((s) => s.viewCommand);
  const ready = useOffice((s) => s.ready);
  const drawerOpen = useOffice((s) => s.ui.drawerOpen);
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
  const shown = noPark ? 'office' : place;
  // (v0.1.1) the group photo is taken in the park only
  useEffect(() => officeActions().setParkDrawn(shown === 'park' && !engineError), [shown, engineError]);

  const agents = useMemo(
    () => order.map((id) => agentsMap[id]).filter((a): a is AgentSnapshot => !!a),
    [agentsMap, order]
  );
  const present = useMemo(() => presentCount(agentsMap), [agentsMap]);
  const followName = followId ? agentsMap[followId]?.displayName : undefined;

  // latest values for the engine (created once per place)
  const initial = useRef({ locale, sound, reducedMotion });
  initial.current = { locale, sound, reducedMotion };
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;

  /* ---------- engine lifecycle ---------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: OfficeEngine;
    try {
      const made = createSceneEngine(place, {
        canvas,
        scene: 'office',
        locale: initial.current.locale,
        scale: 'auto',
        sound: initial.current.sound,
        reducedMotion: initial.current.reducedMotion,
        onFailed: () => {
          giveUpPark();
          toastNoPark();
        }
      });
      engine = made.engine;
      const missing = made.place !== place;
      setNoPark(missing);
      if (missing) toastNoPark();
      setEngineError(null);
    } catch (err) {
      setEngineError(err instanceof Error ? err.message : String(err));
      return;
    }
    engineRef.current = engine;
    beatFeed.current = new BeatFeed();
    const offE2E = exposeForE2E('__aoEngine', engine);
    let drawerTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelDrawer = (): void => {
      if (drawerTimer !== undefined) clearTimeout(drawerTimer);
      drawerTimer = undefined;
    };
    const offs = [
      engine.on('select', (id) => {
        officeActions().select(id);
        cancelDrawer();
        if (!id || !narrowRef.current) return;
        drawerTimer = setTimeout(() => {
          drawerTimer = undefined;
          const s = officeActions();
          if (narrowRef.current && s.selectedId === id) s.setDrawerOpen(true);
        }, DRAWER_AFTER_CLICK_MS);
      }),
      engine.on('activate', (id) => {
        cancelDrawer(); // a double-click follows the person on the canvas: no drawer over it
        officeActions().setFollow(id);
      }),
      cancelDrawer,
      // (v0.1.1) let go of on the canvas itself; and strong or faint, without a render in the middle of a turn
      engine.on('follow', (id) => officeActions().setFollow(id)),
      engine.on('view', (home) => {
        homeRef.current?.classList.toggle('is-home', home);
        homeRef.current?.classList.toggle('is-away', !home);
      }),
      () => homeRef.current?.classList.remove('is-home', 'is-away'),
      // (WP10/WP12) the desk object, a department sign, a person's name tag
      engine.on('openDelivery', (id) => void openAgentDelivery(id)),
      engine.on('openDepartment', (departmentId) => officeActions().openPanel({ kind: 'department', departmentId })),
      engine.on('openStaff', (staffId) => officeActions().openPanel({ kind: 'profile', staffId })),
      // (v0.1.2) what the island remembers, both ways; the photos on the line open in the photo window
      linkParkMemory(engine, window.office, setKept)
    ];
    // push current state immediately (effects below only fire on change)
    const s = officeActions();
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
  }, [place, giveUpPark]);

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
  useEffect(() => engineRef.current?.setOptions({ sound, reducedMotion }), [sound, reducedMotion]);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !viewCommand) return;
    if (viewCommand.kind === 'focus' && viewCommand.id) engine.focus(viewCommand.id);
    else if (viewCommand.kind === 'reset') engine.resetView();
  }, [viewCommand]);

  // multiply the scale the engine actually uses (also right after an 'auto' fit); the engine
  // clamps it to its range and snaps it to whole device pixels when close (anchored at the centre).
  // The size is the engine's alone: kept here as well, it would be set again after the engine went elsewhere
  const zoomBy = (dir: 1 | -1): void => {
    const engine = engineRef.current;
    if (!engine) return;
    const scale = engine.getScale() * (dir > 0 ? ZOOM_BUTTON_FACTOR : 1 / ZOOM_BUTTON_FACTOR);
    engine.setOptions({ scale });
  };

  // the follow chip sits where the strip would: one line at the top at a time
  const showEmpty = ready && present === 0 && !engineError && !followName;

  return (
    <section className="ao-office" aria-label={t('office.label')} data-testid="office" data-place={shown}>
      <canvas key={place} ref={canvasRef} className="ao-office-canvas" data-testid="office-canvas" />

      {engineError ? <div className="ao-office-error">{engineError}</div> : null}

      {followName ? (
        <div className="ao-follow-chip">
          <Icon name="eye" size={14} />
          <span>{t('office.following', { name: followName })}</span>
          <button type="button" className="ao-chip-close" onClick={() => officeActions().setFollow(null)} aria-label={t('office.stopFollow')} title={t('office.stopFollow')}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ) : null}

      <div className="ao-office-corner">
        <div className="ao-office-controls" role="toolbar" aria-label={t('office.label')}>
          <button type="button" className="ao-tool-btn" onClick={() => zoomBy(1)} title={t('office.zoomIn')} aria-label={t('office.zoomIn')}>
            <Icon name="plus" size={14} />
          </button>
          <button type="button" className="ao-tool-btn" onClick={() => zoomBy(-1)} title={t('office.zoomOut')} aria-label={t('office.zoomOut')}>
            <Icon name="minus" size={14} />
          </button>
          <button ref={homeRef} type="button" className="ao-tool-btn ao-home-btn" onClick={() => officeActions().requestView('reset')} title={`${t('office.fit')} (Home)`} aria-label={t('office.fit')}>
            <Icon name="fit" size={14} />
          </button>
          <span className="ao-tool-sep" />
          <button
            type="button"
            className={`ao-tool-btn${followId ? ' is-toggled' : ''}`}
            onClick={() => officeActions().toggleFollow()}
            disabled={!selectedId && !followId}
            aria-pressed={!!followId}
            title={t('office.follow')}
            aria-label={t('office.follow')}
          >
            <Icon name="eye" size={14} />
          </button>
        </div>
      </div>

      <GroupPhoto engineRef={engineRef} />
      {kept ? <KeptPhoto blob={kept.blob} name={photoName(locale, kept.at)} onClose={closeKept} /> : null}

      {/* narrow layouts: the drawer covers the right edge, toasts move next to it */}
      <Toasts besideDrawer={narrow && drawerOpen} />

      {showEmpty ? <EmptyOffice /> : null}
    </section>
  );
}

/**
 * (v0.3.0) No session yet: one quiet line at the top. The team is in the office all the same
 * (resting, reading, at their desks), so nothing covers it, and there is nothing to click.
 */
function EmptyOffice(): React.JSX.Element {
  const t = useT();
  return (
    <div className="ao-empty-strip" role="status" data-testid="empty-office">
      {t('office.empty.strip')}
    </div>
  );
}
