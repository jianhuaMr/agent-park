/**
 * I walk where I click (docs/tasks/V011.md B1, E1, E2). Runs since the engine takes the click; it would
 * be skipped with a reason only if that call were taken out again (wired.ts).
 */
import type { Page } from '@playwright/test';
import { atRest, backHome, drag, expectNothingPainted, groundPoint, openPark, viewOf, type EngineLike, type Point } from './hand';
import { agentsOf, collectPageErrors, expect, personOf, personPoint, sceneState, test } from './helpers';
import { notWired } from './wired';

test.beforeEach(() => {
  const why = notWired('walking');
  test.info().skip(why !== '', why);
});

interface Ground {
  x: number;
  z: number;
}

/** the place on the ground under a point of the page */
function groundAt(page: Page, at: Point): Promise<Ground> {
  return page.evaluate((p) => {
    const hit = (globalThis as unknown as { __aoEngine: EngineLike }).__aoEngine.pick(p.x, p.y) as unknown as Ground & { kind: string };
    if (hit?.kind !== 'ground') throw new Error('no ground there');
    return { x: hit.x, z: hit.z };
  }, at);
}
const me = (page: Page): Promise<Ground> =>
  page.evaluate(() => {
    const a = (globalThis as unknown as { __aoEngine: { sim: { actors: Map<string, Ground> } } }).__aoEngine.sim.actors.get('@me')!;
    return { x: a.x, z: a.z };
  });
const apart = (a: Ground, b: Ground): number => Math.hypot(a.x - b.x, a.z - b.z);

test('a click on the ground sends me there, and after a minute I go home; a double click does not', async () => {
  test.setTimeout(200_000);
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  const home = await me(page);

  // the camera only: whatever the first click began is taken back
  await page.getByRole('button', { name: '放大' }).click();
  await atRest(page);
  const twice = await groundPoint(page);
  await page.mouse.dblclick(twice.x, twice.y);
  await backHome(page);
  await page.waitForTimeout(1_000);
  expect(apart(await me(page), home)).toBeLessThan(0.1);

  // a drag turns the island and nothing else
  await drag(page, await groundPoint(page), 120, 0, { ms: 300 });
  await atRest(page);
  await page.waitForTimeout(500);
  expect(apart(await me(page), home)).toBeLessThan(0.1);
  await page.keyboard.press('Home');
  await backHome(page);

  const at = await groundPoint(page, 'main', { x: 0.62, y: 0.6 });
  const there = await groundAt(page, at);
  expect(apart(there, home)).toBeGreaterThan(1);
  await page.mouse.click(at.x, at.y);
  // the nearest free place: the point itself on open lawn, beside a seat up to 0.86 m from it
  await expect.poll(async () => apart(await me(page), there), { timeout: 25_000, message: 'I am there' }).toBeLessThan(0.9);
  expect((await viewOf(page)).home, 'the camera stays').toBe(true);
  await expectNothingPainted(page, 'I stand where I was sent');
  await expect.poll(async () => apart(await me(page), home), { timeout: 100_000, message: 'and home again' }).toBeLessThan(0.1);
  await expectNothingPainted(page, 'back at my place');

  expect(pageErrors).toEqual([]);
});

test('with somebody selected a click on the ground only lets go of them', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark({ demo: true });
  const WHO = 'demo-sleepy';
  await expect.poll(async () => (await agentsOf(page)).some((a) => a.id === WHO), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await personOf(page, WHO))?.spot ?? null, { timeout: 40_000 }).not.toBeNull();
  let at: Point | null = null;
  await expect.poll(async () => (at = await personPoint(page, WHO)), { timeout: 15_000 }).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  await expect.poll(async () => (await sceneState(page))?.selected).toBe(WHO);

  const before = await me(page);
  const free = await groundPoint(page, 'main', { x: 0.62, y: 0.6 });
  await page.mouse.click(free.x, free.y);
  await expect.poll(async () => (await sceneState(page))?.selected).toBeNull();
  await page.waitForTimeout(1_000);
  expect(apart(await me(page), before)).toBeLessThan(0.1);
});
