/**
 * tests/e2e/hand.ts openPark, without a window: a test gets the park when the engine works with the size
 * the window has now. The engine hears of a new size later than the page; the zoom read in between is that
 * of the old size, and every comparison with it afterwards fails.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const park = vi.hoisted(() => ({
  /** so many looks at the page after the new size the engine hears of it */
  late: 0,
  /** as many again until the page has laid itself out once more: the side panel went */
  again: false,
  looks: 0,
  canvas: { clientWidth: 1000, clientHeight: 700 },
  orbit: { home: true, busy: false, w: 1500, h: 1050 },
  asked: false,
  reduced: false
}));
const tell = (): void => {
  park.orbit.w = Math.round(park.canvas.clientWidth * 1.5);
  park.orbit.h = Math.round(park.canvas.clientHeight * 1.5);
};
const page = {
  emulateMedia: (o: { reducedMotion: string }) => Promise.resolve(void (park.reduced = o.reducedMotion === 'reduce')),
  evaluate: (fn: (a: unknown) => unknown, arg: unknown) => {
    if (park.asked && ++park.looks === park.late) {
      tell();
      if (park.again) {
        Object.assign(park, { again: false, looks: 0 });
        queueMicrotask(() => (park.canvas.clientWidth += 280));
      }
    }
    return Promise.resolve(fn(arg));
  }
};
vi.mock('../../e2e/helpers', async () => ({
  expect: (await import('vitest')).expect,
  launchApp: () => Promise.resolve({ mainWindow: () => Promise.resolve(page) }),
  waitForUi: () => Promise.resolve(),
  personOf: () => Promise.resolve({ spot: 'mine' }),
  sceneState: () => Promise.resolve({ reducedMotion: park.reduced, people: [] }),
  setWindowSize: (_app: unknown, _page: unknown, width: number, height: number) => {
    park.canvas = { clientWidth: width - 400, clientHeight: height - 90 };
    park.asked = true;
    return Promise.resolve({ width, height });
  }
}));
const { openPark } = await import('../../e2e/hand');

beforeEach(() => {
  Object.assign(park, { looks: 0, asked: false, again: false, orbit: { home: true, busy: false, w: 1500, h: 1050 } });
  vi.stubGlobal('devicePixelRatio', 1.5);
  vi.stubGlobal('document', { querySelector: () => park.canvas });
  vi.stubGlobal('__aoEngine', { orbit: park.orbit, resetView: () => {}, getPose: () => ({ yaw: 0, pitch: 0.6, scale: 'auto', x: 0, z: 0 }) });
  return () => vi.unstubAllGlobals();
});

it.each([1, 2, 7])('the engine hears of the new size at look %i: only then the test goes on', async (late) => {
  park.late = late;
  await openPark();
  expect(park.looks).toBeGreaterThanOrEqual(late);
  expect(park.orbit).toMatchObject({ w: 880 * 1.5, h: 710 * 1.5 });
});

it('the page lays itself out once more for the new size: that one counts', async () => {
  Object.assign(park, { late: 3, again: true });
  await openPark();
  expect(park.orbit).toMatchObject({ w: 1160 * 1.5, h: 710 * 1.5 });
});
