/**
 * The office scene in the main window: the engine on its canvas is ./useScene.ts, the same as on the board
 * (v0.1.2). Here is what this window adds: sound, the island's memory, what the clicks open, and what
 * floats over the picture: the zoom/fit/follow controls with the photo button, the notes and the card next
 * to the chosen person.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { officeActions, useOffice } from '../../store/store';
import { translate } from '../../i18n';
import { useT } from '../hooks';
import { openAgentDelivery } from '../lib/deliveries';
import { linkParkMemory, type KeptPhoto as KeptPhotoShown } from '../lib/parkMemoryLink';
import { photoName } from '../lib/photoCard';
import { GroupPhoto } from './GroupPhoto';
import { Icon } from './Icon';
import { NameCard } from './NameCard';
import { PhotoButton } from './PhotoButton';
import { KeptPhoto } from './PhotoPreview';
import { Toasts } from './Toasts';
import { useScene } from './useScene';

/** a press and a release this close together, in place and in time, is a click on the canvas and not a pull at the island */
const TAP_PX = 5;
const TAP_MS = 600;

function toastNoPark(): void {
  const s = officeActions();
  s.pushToast({ id: 'no-park', level: 'info', text: translate(s.locale, 'place.noPark') });
}

export function OfficeCanvas(): React.JSX.Element {
  const t = useT();
  const homeRef = useRef<HTMLButtonElement>(null);
  // (v0.1.2) a photo from the line between the flags, looked at again
  const [kept, setKept] = useState<KeptPhotoShown | null>(null);
  const closeKept = useCallback(() => setKept(null), []);

  const selectedId = useOffice((s) => s.selectedId);
  const followId = useOffice((s) => s.followId);
  const followName = useOffice((s) => (s.followId ? s.agents[s.followId]?.displayName : undefined));
  const locale = useOffice((s) => s.locale);
  const sound = useOffice((s) => s.settings.sound);
  // (v0.1.2) how long somebody with nothing to do stays in the park
  const leaveMinutes = useOffice((s) => s.settings.parkLeaveMinutes);

  const { place, shown, canvasRef, engineRef, error, zoomBy } = useScene({
    e2eName: '__aoEngine',
    options: () => ({ sound, leaveMinutes }),
    onNoPark: toastNoPark,
    wire: (engine) => [
      // (v0.1.1) strong or faint, without a render in the middle of a turn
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
    ]
  });
  // (v0.1.1) the group photo is taken in the park only
  useEffect(() => officeActions().setParkDrawn(shown === 'park' && !error), [shown, error]);
  useEffect(() => engineRef.current?.setOptions({ sound, leaveMinutes }), [engineRef, sound, leaveMinutes]);

  // (v0.1.2) a click on the canvas that chose nobody puts an unpinned panel away; asked after the engine has had the click
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent): void => {
    press.current = e.button === 0 ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
  };
  const onPointerUp = (e: React.PointerEvent): void => {
    const p = press.current;
    press.current = null;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TAP_PX && e.timeStamp - p.at <= TAP_MS) setTimeout(() => officeActions().canvasTap(), 0);
  };

  return (
    <section className="ao-office" aria-label={t('office.label')} data-testid="office" data-place={shown}>
      <canvas key={place} ref={canvasRef} className="ao-office-canvas" data-testid="office-canvas" onPointerDown={onPointerDown} onPointerUp={onPointerUp} />

      {error ? <div className="ao-office-error">{error}</div> : null}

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
        <PhotoButton />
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

      <NameCard engineRef={engineRef} onDetail={(id) => officeActions().showDetail(id)} />
      <Toasts />
    </section>
  );
}
