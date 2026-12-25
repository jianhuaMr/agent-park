/**
 * (v0.1.2) What one press of Esc puts away (docs/tasks/V012.md A8): whatever lies on top first,
 * then the card next to a person, then the panel, and last the choice of a person. Pure.
 */
export type EscapeStep = 'hooksPreview' | 'dialog' | 'stacked' | 'onboarding' | 'keptPhoto' | 'photo' | 'card' | 'side' | 'selection';

export interface EscapeState {
  hooksPreviewOpen: boolean;
  dialogOpen: boolean;
  /** team, profile, wardrobe, department, delivery card */
  stacked: number;
  /** the welcome pages are up: the first time one of their two buttons has to be chosen, opened again from the menu they just close */
  onboarding: false | 'first' | 'again';
  /** one from the line between the flags is looked at */
  keptPhoto: boolean;
  photoOn: boolean;
  cardShown: boolean;
  sideOpen: boolean;
  selected: boolean;
}

export function escapeStep(s: EscapeState): EscapeStep | null {
  if (s.hooksPreviewOpen) return 'hooksPreview';
  if (s.dialogOpen) return 'dialog';
  if (s.stacked > 0) return 'stacked';
  if (s.onboarding) return s.onboarding === 'again' ? 'onboarding' : null;
  if (s.keptPhoto) return 'keptPhoto';
  if (s.photoOn) return 'photo';
  if (s.cardShown) return 'card';
  if (s.sideOpen) return 'side';
  if (s.selected) return 'selection';
  return null;
}
