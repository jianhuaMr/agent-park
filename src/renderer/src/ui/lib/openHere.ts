/**
 * (v0.1.2) The main window opens what was clicked on the board (`ShowMainOptions.open`): the board shows the
 * card next to a person and nothing larger. What lies over the window and would cover it is put away first;
 * the first-run pages stay.
 */
import type { OpenInMain } from '@shared/ipc';
import type { OfficeStore } from '../../store/store';
import { openAgentDelivery } from './deliveries';

export function openHere(what: OpenInMain, s: OfficeStore, openDelivery: (agentId: string) => boolean = openAgentDelivery): void {
  if (!s.ready || !s.settings.onboardingDone || s.ui.onboardingOpen) return;
  s.closeDialog();
  s.closePanels();
  s.showKeptPhoto(null);
  // (the island has kept the one that was just taken)
  s.photo({ type: 'close' });
  switch (what.kind) {
    case 'detail':
      s.showDetail(what.agentId);
      return;
    case 'delivery':
      // looked at elsewhere in the meantime: then the person themselves
      if (!openDelivery(what.agentId)) s.showDetail(what.agentId);
      return;
    case 'profile':
      s.openPanel({ kind: 'profile', staffId: what.staffId });
      return;
    case 'department':
      s.openPanel({ kind: 'department', departmentId: what.departmentId });
      return;
  }
}
