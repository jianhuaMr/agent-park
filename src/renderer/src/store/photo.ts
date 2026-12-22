/**
 * The steps of the group photo: off → posing (everybody comes to the tree) → shown (the picture).
 * Pure; the store keeps the state in `ui.photo` and never writes it to disk.
 */
export type PhotoState =
  | { mode: 'off' }
  | { mode: 'posing' }
  /** the finished card; the blob lives only as long as it is shown */
  | { mode: 'shown'; blob: Blob; /** the name offered in the save dialog */ name: string };

export type PhotoStep =
  | { type: 'open' }
  | { type: 'taken'; blob: Blob; name: string }
  | { type: 'retake' }
  /** Esc: one step back, picture → posing → off */
  | { type: 'back' }
  | { type: 'close' }
  /** the window is hidden: nobody poses for a closed window; a picture stays */
  | { type: 'hidden' }
  /** something else was chosen (a person in the list): posing ends, a picture stays */
  | { type: 'elsewhere' };

export const PHOTO_OFF: PhotoState = { mode: 'off' };
const POSING: PhotoState = { mode: 'posing' };

/** `park`: the park is on the canvas (the pixel office has no tree to stand under) */
export function photoStep(s: PhotoState, step: PhotoStep, park: boolean): PhotoState {
  switch (step.type) {
    case 'open':
      return s.mode === 'off' && park ? POSING : s;
    case 'taken':
      // a picture that comes after "cancel" is nobody's picture
      return s.mode === 'posing' ? { mode: 'shown', blob: step.blob, name: step.name } : s;
    case 'retake':
      return s.mode !== 'shown' ? s : park ? POSING : PHOTO_OFF;
    case 'back':
      return s.mode === 'shown' && park ? POSING : s.mode === 'off' ? s : PHOTO_OFF;
    case 'close':
      return s.mode === 'off' ? s : PHOTO_OFF;
    case 'hidden':
    case 'elsewhere':
      return s.mode === 'posing' ? PHOTO_OFF : s;
  }
}

/** the park left the canvas (settings, a lost graphics context): posing ends, a picture stays */
export const photoWithoutPark = (s: PhotoState): PhotoState => photoStep(s, { type: 'elsewhere' }, false);
