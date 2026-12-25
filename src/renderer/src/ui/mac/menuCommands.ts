/** (v0.1.2) What a choice from the macOS menu bar does in the main window (src/main/shell/appMenu.ts). */
import type { MenuCommand } from '@shared/ipc';
import type { OfficeStore } from '../../store/store';

/** something lies over the whole window: what is under it does not move until it is put away */
function covered(s: OfficeStore): boolean {
  return !!s.ui.dialog || s.ui.hooksPreviewOpen || s.ui.panels.length > 0 || s.ui.photo.mode === 'shown' || !!s.ui.keptPhoto || !s.ready || !s.settings.onboardingDone || s.ui.onboardingOpen;
}

export function runMenuCommand(command: MenuCommand, s: OfficeStore, focusSearch: () => void): void {
  switch (command) {
    case 'settings':
      // open already: it keeps the page it is on
      if (!s.ui.dialog) s.openDialog({ kind: 'settings', tab: 'general' });
      return;
    case 'selfCheck':
      s.openDialog({ kind: 'settings', tab: 'about' });
      return;
    case 'welcome':
      s.closeDialog();
      s.setOnboardingOpen(true);
      return;
  }
  if (covered(s)) return;
  switch (command) {
    case 'home':
      s.requestView('reset');
      return;
    case 'zoomIn':
      s.requestView('in');
      return;
    case 'zoomOut':
      s.requestView('out');
      return;
    case 'people':
    case 'feed':
      s.toggleSide(command);
      return;
    case 'search':
      focusSearch();
      return;
    case 'photo':
      if (s.ui.parkDrawn) s.photo({ type: s.ui.photo.mode === 'off' ? 'open' : 'close' });
      return;
  }
}
