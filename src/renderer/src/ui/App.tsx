/**
 * Main window root: wires the OfficeAPI into the store, lays the park out over the whole window
 * with everything else floating at its edges (docs/tasks/V012.md A), renders dialogs and handles
 * global keyboard shortcuts.
 */
import { useEffect } from 'react';
import { connectOffice, reloadInitialState } from '../store/bridge';
import { neighborId } from '../store/reducers';
import { cardShown, officeActions, officeStore, useOffice } from '../store/store';
import { HooksPreviewModal } from './components/HooksPreviewModal';
import { Icon } from './components/Icon';
import { OfficeCanvas } from './components/OfficeCanvas';
import { Panels } from './components/Panels';
import { Onboarding } from './components/Onboarding';
import { useFacesAhead, usePanelAhead } from './components/panelAhead';
import { usePhotoAhead } from './components/photoAhead';
import { PhotoPreview } from './components/PhotoPreview';
import { SettingsDialog } from './components/SettingsDialog';
import { SidePanel } from './components/SidePanel';
import { TopBar } from './components/TopBar';
import { isTypingTarget, useAway, useMediaQuery, useT } from './hooks';
import { escapeStep } from './lib/escape';
import { NARROW_QUERY } from './lib/narrow';
import { buildPeople, peopleIds } from './lib/people';
import { openHere } from './lib/openHere';
import { runMenuCommand } from './mac/menuCommands';
import './app.css';
import './canvas.css';


function focusSearch(): void {
  officeActions().openSide('people');
  requestAnimationFrame(() => document.getElementById('ao-agent-search')?.focus());
}

/** Esc puts away one thing at a time (ui/lib/escape.ts) */
function escape(): boolean {
  const s = officeActions();
  const step = escapeStep({
    hooksPreviewOpen: s.ui.hooksPreviewOpen,
    dialogOpen: !!s.ui.dialog,
    stacked: s.ui.panels.length,
    onboarding: !s.ready ? false : !s.settings.onboardingDone ? 'first' : s.ui.onboardingOpen && 'again',
    keptPhoto: s.ui.keptPhoto !== null,
    photoOn: s.ui.photo.mode !== 'off',
    cardShown: cardShown(s),
    sideOpen: s.ui.side.open,
    selected: !!s.selectedId
  });
  switch (step) {
    case 'hooksPreview':
      s.setHooksPreviewOpen(false);
      break;
    case 'dialog':
      s.closeDialog();
      break;
    case 'stacked':
      s.closePanel();
      break;
    case 'onboarding':
      s.setOnboardingOpen(false);
      break;
    case 'keptPhoto':
      s.showKeptPhoto(null);
      break;
    case 'photo':
      s.photo({ type: 'back' });
      break;
    case 'card':
      // the panel may show somebody else's details: the choice in the park goes, the panel stays
      s.select(null);
      break;
    case 'side':
      s.closeSide();
      break;
    case 'selection':
      s.select(null);
      break;
    default:
      return false;
  }
  return true;
}

function useKeyboard(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = officeActions();
      const onboarding = s.ready && (!s.settings.onboardingDone || s.ui.onboardingOpen);
      if (e.key === 'Escape') {
        if (escape()) e.preventDefault();
        return;
      }
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (s.ui.dialog || s.ui.hooksPreviewOpen || s.ui.panels.length > 0 || onboarding) return;
      // the group photo: the picture is a dialog, and while posing nobody is chosen or followed
      if (s.ui.keptPhoto || s.ui.photo.mode === 'shown' || (s.ui.photo.mode === 'posing' && /^[f[\]]$/i.test(e.key))) return;
      switch (e.key) {
        case '/':
          focusSearch();
          break;
        case 'f':
        case 'F':
          s.toggleFollow();
          break;
        case '0':
        case 'Home':
          s.requestView('reset');
          break;
        case '[':
        case ']': {
          // in the order of the 同事 page, whether it is open or not
          const groups = buildPeople(s.agents, s.order, { query: s.ui.search, filter: s.ui.toolFilter, locale: s.locale });
          const next = neighborId(peopleIds(groups, s.ui.collapsedGroups), s.selectedId, e.key === ']' ? 1 : -1);
          if (next) {
            s.select(next, { focus: true });
            document.querySelector(`[data-agent-id="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
          }
          break;
        }
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function App(): React.JSX.Element {
  const t = useT();
  const narrow = useMediaQuery(NARROW_QUERY);
  const ready = useOffice((s) => s.ready);
  const loadError = useOffice((s) => s.loadError);
  const locale = useOffice((s) => s.locale);
  const dialog = useOffice((s) => s.ui.dialog);
  const hooksPreviewOpen = useOffice((s) => s.ui.hooksPreviewOpen);
  const showOnboarding = useOffice((s) => s.ready && (!s.settings.onboardingDone || s.ui.onboardingOpen));
  const reducedMotion = useOffice((s) => s.settings.reducedMotion);

  useEffect(() => connectOffice(window.office, officeStore), []);
  // (v0.1.2) the macOS menu bar
  useEffect(() => window.office.onMenu?.((command) => runMenuCommand(command, officeActions(), focusSearch)), []);
  // (v0.1.2) what a click on the board opens here
  useEffect(() => window.office.onOpen?.((what) => openHere(what, officeActions())), []);
  // (v0.1.2) in a wide window the open panel stands beside the park (the canvas makes room, so nobody
  // is hidden under it and the camera's centre is the centre of what is seen); in a narrow one it lies over it
  const sideOpen = useOffice((s) => s.ui.side.open);
  const docked = sideOpen && !narrow;
  const sideWidth = useOffice((s) => s.ui.panelWidth);
  useKeyboard();
  usePanelAhead();
  useFacesAhead();
  useAway();
  usePhotoAhead();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reducedMotion);
  }, [reducedMotion]);

  return (
    <div
      className={`ao-app${narrow ? ' is-narrow' : ''}${sideOpen ? ' has-side' : ''}${docked ? ' is-docked' : ''}`}
      style={{ '--side-w': `${sideWidth}px` } as React.CSSProperties}
      data-testid="app"
      data-ready={ready || undefined}
    >
      <div className="ao-main">
        <OfficeCanvas />
        <TopBar />
        <SidePanel narrow={narrow} />
        {!ready ? (
          <div className="ao-boot" data-testid={loadError ? 'load-error' : 'loading'}>
            {loadError ? (
              <div className="ao-boot-card">
                <Icon name="warning" size={28} />
                <h2>{t('app.loadFailed')}</h2>
                <p className="ao-mono-small">{loadError}</p>
                <button type="button" className="ao-btn primary" onClick={() => void reloadInitialState(window.office, officeStore)}>
                  <Icon name="refresh" size={14} />
                  {t('app.retry')}
                </button>
              </div>
            ) : (
              <div className="ao-boot-card is-loading">
                <span className="ao-boot-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                <p>{t('app.loading')}</p>
              </div>
            )}
          </div>
        ) : null}
      </div>

      <PhotoPreview />
      {dialog?.kind === 'settings' ? <SettingsDialog tab={dialog.tab} /> : null}
      <Panels />
      {hooksPreviewOpen ? <HooksPreviewModal /> : null}
      {showOnboarding && !dialog ? <Onboarding /> : null}
    </div>
  );
}
