/** The group photo without its looks: the steps, and what the store does around them. One shot: photoPng.test.ts */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '@shared/types';
import { makeFakeAgent, statsOf } from '../../../../src/renderer/src/mock/fakeAgents';
import { PHOTO_OFF, photoStep, photoWithoutPark, type PhotoState } from '../../../../src/renderer/src/store/photo';
import { createOfficeStore } from '../../../../src/renderer/src/store/store';
import { READY_AFTER_MS, startShutter } from '../../../../src/renderer/src/ui/lib/shutter';

const blob = new Blob(['x']);
const POSING: PhotoState = { mode: 'posing' };
const SHOWN: PhotoState = { mode: 'shown', blob, name: 'n' };
const taken = { type: 'taken', blob, name: 'n' } as const;

describe('the steps', () => {
  it('open, take, retake, done', () => {
    let s = photoStep(PHOTO_OFF, { type: 'open' }, true);
    expect(s).toEqual(POSING);
    s = photoStep(s, taken, true);
    expect(s).toEqual(SHOWN);
    s = photoStep(s, { type: 'retake' }, true);
    expect(s).toEqual(POSING);
    expect(photoStep(photoStep(s, taken, true), { type: 'close' }, true)).toEqual(PHOTO_OFF);
  });

  it('Esc goes back one step at a time', () => {
    const one = photoStep(SHOWN, { type: 'back' }, true);
    expect(one).toEqual(POSING);
    expect(photoStep(one, { type: 'back' }, true)).toEqual(PHOTO_OFF);
    expect(photoStep(PHOTO_OFF, { type: 'back' }, true)).toBe(PHOTO_OFF);
  });

  it('only in the park; a picture outlives the park, but there is no other one then', () => {
    expect(photoStep(PHOTO_OFF, { type: 'open' }, false)).toBe(PHOTO_OFF);
    expect(photoWithoutPark(POSING)).toEqual(PHOTO_OFF);
    expect(photoWithoutPark(SHOWN)).toBe(SHOWN);
    expect(photoStep(SHOWN, { type: 'retake' }, false)).toEqual(PHOTO_OFF);
    expect(photoStep(SHOWN, { type: 'back' }, false)).toEqual(PHOTO_OFF);
  });

  it('a picture that comes after "cancel" is dropped; one in view is not replaced', () => {
    expect(photoStep(PHOTO_OFF, taken, true)).toBe(PHOTO_OFF);
    expect(photoStep(SHOWN, { type: 'taken', blob: new Blob(['y']), name: 'other' }, true)).toBe(SHOWN);
  });

  it('a hidden window or another choice ends the posing and keeps the picture', () => {
    for (const type of ['hidden', 'elsewhere'] as const) {
      expect(photoStep(POSING, { type }, true)).toEqual(PHOTO_OFF);
      expect(photoStep(SHOWN, { type }, true)).toBe(SHOWN);
      expect(photoStep(PHOTO_OFF, { type }, true)).toBe(PHOTO_OFF);
    }
  });
});

describe('the shutter', () => {
  const start = () => {
    vi.useFakeTimers();
    const heard: boolean[] = [];
    return { heard, s: startShutter((open) => heard.push(open)) };
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens when everybody is there, else after a while', () => {
    const a = start();
    a.s.gathered(true);
    expect(a.heard).toEqual([true]);
    vi.advanceTimersByTime(READY_AFTER_MS * 2);
    expect(a.heard).toEqual([true]);
    const b = start();
    vi.advanceTimersByTime(READY_AFTER_MS - 1);
    expect(b.heard).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(b.heard).toEqual([true]);
  });

  it('"not any more" shuts it, however often, and never for good', () => {
    const { heard, s } = start();
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(READY_AFTER_MS);
      s.gathered(false);
    }
    expect(heard).toEqual([true, false, true, false, true, false]);
    vi.advanceTimersByTime(READY_AFTER_MS);
    expect(heard.at(-1)).toBe(true);
  });

  it('"not yet" said again and again does not put the moment off', () => {
    const { heard, s } = start();
    for (let t = 0; t < READY_AFTER_MS; t += 500) {
      s.gathered(false);
      vi.advanceTimersByTime(500);
    }
    expect(heard).toEqual([true]);
  });

  it('after the end nothing is said any more', () => {
    const { heard, s } = start();
    s.stop();
    vi.advanceTimersByTime(READY_AFTER_MS * 2);
    expect(heard).toEqual([]);
  });
});

describe('in the store', () => {
  const agents: AgentSnapshot[] = ['a', 'b'].map((id) => makeFakeAgent({ id }, 1_765_000_000_000));
  const boot = (park = true) => {
    const store = createOfficeStore({ persistUi: false });
    store.getState().applyUpdate({ seq: 1, stats: statsOf(agents), full: agents });
    store.getState().setParkDrawn(park);
    return store;
  };

  // (v0.1.2, V012 C3) the panel floats: unpinned it would cover the tree, pinned it stands beside the park
  it('opening lets go of the chosen person and puts an unpinned panel away', () => {
    const store = boot();
    store.getState().setFollow('a');
    store.getState().openSide('people');
    store.getState().photo({ type: 'open' });
    expect(store.getState()).toMatchObject({ selectedId: null, followId: null, ui: { photo: POSING, card: false, side: { open: false } } });
  });

  it('a pinned panel stays while the photo is taken', () => {
    const store = boot();
    store.getState().openSide('people');
    store.getState().setSidePinned(true);
    store.getState().photo({ type: 'open' });
    expect(store.getState().ui).toMatchObject({ photo: POSING, side: { open: true, pinned: true } });
  });

  it('without the park nothing happens at all', () => {
    const store = boot(false);
    store.getState().setFollow('a');
    const before = store.getState();
    before.photo({ type: 'open' });
    expect(store.getState()).toBe(before);
  });

  it('choosing or following a person ends the posing; choosing nobody does not', () => {
    const store = boot();
    const open = (): void => store.getState().photo({ type: 'open' });
    open();
    store.getState().select(null);
    store.getState().select('nobody');
    expect(store.getState().ui.photo).toEqual(POSING);
    store.getState().select('a', { focus: true });
    expect(store.getState()).toMatchObject({ selectedId: 'a', ui: { photo: PHOTO_OFF } });
    open();
    store.getState().setFollow('b');
    expect(store.getState()).toMatchObject({ followId: 'b', ui: { photo: PHOTO_OFF } });
  });

  it('the pixel office takes over: posing ends', () => {
    const store = boot();
    store.getState().photo({ type: 'open' });
    store.getState().setParkDrawn(false);
    expect(store.getState().ui).toMatchObject({ parkDrawn: false, photo: PHOTO_OFF });
  });
});
