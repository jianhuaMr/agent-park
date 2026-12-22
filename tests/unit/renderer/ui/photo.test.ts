/** The group photo without its looks: the steps, what the store does around them, and one shot. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSnapshot } from '@shared/types';
import { makeFakeAgent, statsOf } from '../../../../src/renderer/src/mock/fakeAgents';
import { PHOTO_OFF, photoStep, photoWithoutPark, type PhotoState } from '../../../../src/renderer/src/store/photo';
import { createOfficeStore } from '../../../../src/renderer/src/store/store';
import type { CardText } from '../../../../src/renderer/src/ui/lib/photoCard';
import { shoot } from '../../../../src/renderer/src/ui/lib/photoShot';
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

  it('opening lets go of the chosen person and closes the drawer', () => {
    const store = boot();
    store.getState().setFollow('a');
    store.getState().setDrawerOpen(true);
    store.getState().photo({ type: 'open' });
    expect(store.getState()).toMatchObject({ selectedId: null, followId: null, ui: { photo: POSING, drawerOpen: false } });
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

describe('one shot', () => {
  const text: CardText = { date: 'd', count: null };
  const canvas = (out: Blob | null = blob) => ({ width: 30, height: 20, toBlob: (cb: (b: Blob | null) => void) => cb(out) }) as unknown as HTMLCanvasElement;
  const now = async (): Promise<void> => undefined;

  it('asks once for the picture, puts it on the card, and drops the pixels of both', async () => {
    const pic = canvas();
    const card = canvas();
    const photo = vi.fn(() => pic);
    const compose = vi.fn((p: HTMLCanvasElement) => {
      expect(p.width).toBe(30);
      return card;
    });
    await expect(shoot({ photo }, text, now, compose)).resolves.toBe(blob);
    expect(photo.mock.calls).toEqual([[2160, 1440]]);
    expect(compose).toHaveBeenCalledWith(pic, text);
    expect([pic.width, pic.height, card.width, card.height]).toEqual([0, 0, 0, 0]);
  });

  it('no engine, no picture, a throw or no PNG: null, and nothing stays behind', async () => {
    const pic = canvas();
    const card = canvas(null);
    const boom = (): never => {
      throw new Error('x');
    };
    await expect(shoot(null, text, now)).resolves.toBeNull();
    await expect(shoot({}, text, now)).resolves.toBeNull();
    await expect(shoot({ photo: () => null }, text, now)).resolves.toBeNull();
    await expect(shoot({ photo: boom }, text, now)).resolves.toBeNull();
    await expect(shoot({ photo: () => pic }, text, now, boom)).resolves.toBeNull();
    await expect(shoot({ photo: () => canvas() }, text, now, () => card)).resolves.toBeNull();
    expect([pic.width, card.width]).toEqual([0, 0]);
  });
});
