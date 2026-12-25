/** (v0.1.2, V012 A8) Esc puts away one thing at a time: the card, then the panel */
import { describe, expect, it } from 'vitest';
import { escapeStep, type EscapeState } from '../../../../src/renderer/src/ui/lib/escape';

const none: EscapeState = { hooksPreviewOpen: false, dialogOpen: false, stacked: 0, onboarding: false, keptPhoto: false, photoOn: false, cardShown: false, sideOpen: false, selected: false };

describe('escapeStep', () => {
  it('nothing is up: Esc is left alone', () => {
    expect(escapeStep(none)).toBeNull();
  });

  it('the card first, then the panel, then the choice', () => {
    let s: EscapeState = { ...none, cardShown: true, sideOpen: true, selected: true };
    expect(escapeStep(s)).toBe('card');
    s = { ...s, cardShown: false, selected: false };
    expect(escapeStep(s)).toBe('side');
    s = { ...s, sideOpen: false };
    expect(escapeStep(s)).toBeNull();
  });

  it('the panel on a person: the panel goes, then the choice in the park', () => {
    expect(escapeStep({ ...none, sideOpen: true, selected: true })).toBe('side');
    expect(escapeStep({ ...none, selected: true })).toBe('selection');
  });

  it('what lies over everything goes before the card and the panel', () => {
    const under = { ...none, cardShown: true, sideOpen: true, selected: true };
    expect(escapeStep({ ...under, hooksPreviewOpen: true, dialogOpen: true })).toBe('hooksPreview');
    expect(escapeStep({ ...under, dialogOpen: true, stacked: 2 })).toBe('dialog');
    expect(escapeStep({ ...under, stacked: 1 })).toBe('stacked');
    expect(escapeStep({ ...under, photoOn: true })).toBe('photo');
    expect(escapeStep({ ...under, keptPhoto: true })).toBe('keptPhoto');
    // the settings opened over it with the keyboard lie on top
    expect(escapeStep({ ...under, keptPhoto: true, dialogOpen: true })).toBe('dialog');
  });

  it('the first-run pages keep Esc to themselves', () => {
    expect(escapeStep({ ...none, onboarding: 'first', cardShown: true, sideOpen: true })).toBeNull();
  });

  it('opened again they close like anything else, after what lies over them', () => {
    expect(escapeStep({ ...none, onboarding: 'again', sideOpen: true })).toBe('onboarding');
    expect(escapeStep({ ...none, onboarding: 'again', dialogOpen: true })).toBe('dialog');
  });
});
