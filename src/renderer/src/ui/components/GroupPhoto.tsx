/**
 * The group photo over the canvas: everybody comes to the big tree (`OfficeEngine.gather`), a bar
 * with the shutter, a short flash. The finished card is shown by PhotoPreview.
 * An engine without `gather` is photographed as it is; one without `develop` says "no picture".
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { OfficeEngine } from '../../engine/api';
import { translate } from '../../i18n';
import { officeActions, useOffice } from '../../store/store';
import { useT } from '../hooks';
import { keepParkPhoto } from '../lib/parkMemoryLink';
import { cardText, photoName } from '../lib/photoCard';
import { shoot } from '../lib/photoShot';
import { startShutter } from '../lib/shutter';
import { Icon } from './Icon';
import '../photo.css';

/** the picture is being looked at: after this long everybody goes back to their seats */
const REST_AFTER_MS = 60_000;
/** nobody touched anything: the photo ends by itself, people are not kept standing */
const IDLE_MS = 5 * 60_000;

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

export function GroupPhoto({ engineRef }: { engineRef: RefObject<OfficeEngine | null> }): React.JSX.Element | null {
  const mode = useOffice((s) => s.ui.photo.mode);
  const [ready, setReady] = useState(false);
  const [rested, setRested] = useState(false);
  const together = mode === 'posing' || (mode === 'shown' && !rested);

  useEffect(() => {
    if (mode !== 'shown') {
      setRested(false);
      return;
    }
    const id = setTimeout(() => setRested(true), REST_AFTER_MS);
    return () => clearTimeout(id);
  }, [mode]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!together || !engine) return;
    if (!engine.gather) {
      setReady(true);
      return () => setReady(false);
    }
    const shutter = startShutter(setReady);
    const off = engine.on('gathered', shutter.gathered);
    engine.gather(true);
    return () => {
      off();
      shutter.stop();
      setReady(false);
      // another engine may be on the canvas by now, and this one gone
      if (engineRef.current === engine) engine.gather?.(false);
    };
  }, [together, engineRef]);

  useEffect(() => {
    if (mode !== 'posing') return;
    let last = performance.now();
    const seen = (): void => {
      last = performance.now();
    };
    const onHide = (): void => {
      if (document.hidden) officeActions().photo({ type: 'hidden' });
    };
    const id = setInterval(() => {
      if (performance.now() - last > IDLE_MS) officeActions().photo({ type: 'close' });
    }, 15_000);
    const inputs = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const;
    for (const e of inputs) window.addEventListener(e, seen, { passive: true });
    document.addEventListener('visibilitychange', onHide);
    onHide();
    return () => {
      clearInterval(id);
      for (const e of inputs) window.removeEventListener(e, seen);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [mode]);

  return mode === 'posing' ? <PosingBar engineRef={engineRef} ready={ready} /> : null;
}

function PosingBar({ engineRef, ready }: { engineRef: RefObject<OfficeEngine | null>; ready: boolean }): React.JSX.Element {
  const t = useT();
  const shutter = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    alive.current = true;
    shutter.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
    };
  }, []);

  const take = async (): Promise<void> => {
    if (!ready || busyRef.current) return;
    busyRef.current = true;
    setBusy(true); // the flash
    await frame();
    await frame();
    const s = officeActions();
    const at = Date.now();
    const blob = alive.current ? await shoot(engineRef.current, cardText(s.locale, at, s.stats.today.finished)) : null;
    if (!alive.current) return; // cancelled meanwhile
    busyRef.current = false;
    setBusy(false);
    if (blob) {
      s.photo({ type: 'taken', blob, name: photoName(s.locale, at) });
      // (v0.1.2) the island keeps it, saved or not: once for every picture that was really taken
      void keepParkPhoto(blob, window.office);
    }
    else s.pushToast({ id: 'photo-failed', level: 'error', text: translate(s.locale, 'photo.failed') });
  };

  return (
    <>
      {busy ? <div className="ao-photo-flash" aria-hidden="true" /> : null}
      <div className="ao-photo-bar" role="toolbar" aria-label={t('photo.open')} data-testid="photo-bar">
        {/* aria-disabled, not disabled: it keeps the focus while the others are still coming */}
        <button
          ref={shutter}
          type="button"
          className="ao-btn primary ao-photo-shutter"
          aria-disabled={!ready || busy}
          onClick={() => void take()}
          data-testid="photo-take"
        >
          {ready ? <Icon name="camera" size={16} /> : null}
          {ready ? t('photo.take') : t('photo.gathering')}
        </button>
        <button type="button" className="ao-btn" onClick={() => officeActions().photo({ type: 'close' })} data-testid="photo-cancel">
          {t('photo.cancel')}
        </button>
      </div>
    </>
  );
}
