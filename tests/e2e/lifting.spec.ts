/**
 * Somebody is lifted and put down (docs/tasks/V011.md B3, E5 to E7, E21). Written ahead: skipped with a
 * reason until the engine takes the drag (wired.ts).
 */
import type { Page } from '@playwright/test';
import { atRest, openPark, type Point } from './hand';
import { collectPageErrors, expect, personOf, personPoint, sceneState, test, type LaunchedApp } from './helpers';
import { notWired } from './wired';

const WHO = 'demo-sleepy'; // rests: does not walk around

test.beforeEach(() => {
  const why = notWired('lifting');
  test.info().skip(why !== '', why);
});

/** how high they are and where */
const body = (page: Page): Promise<{ x: number; y: number; z: number; air: boolean }> =>
  page.evaluate((id) => {
    const a = (globalThis as unknown as { __aoEngine: { sim: { actors: Map<string, { x: number; y: number; z: number; air: unknown }> } } }).__aoEngine.sim.actors.get(id)!;
    return { x: a.x, y: a.y, z: a.z, air: a.air !== null };
  }, WHO);

async function parkWithThem(): Promise<{ app: LaunchedApp; page: Page; at: Point; seat: string }> {
  const { app, page } = await openPark({ demo: true });
  await expect.poll(async () => (await personOf(page, WHO))?.spot ?? null, { timeout: 40_000 }).not.toBeNull();
  let at: Point | null = null;
  await expect.poll(async () => (at = await personPoint(page, WHO)), { timeout: 15_000 }).not.toBeNull();
  return { app, page, at: at!, seat: (await personOf(page, WHO))!.spot! };
}

/** press on them and pull aside, still holding */
async function pullUp(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(at.x + i * 4, at.y + i);
    await page.waitForTimeout(16);
  }
  await expect.poll(async () => (await body(page)).y, { message: 'up in the air' }).toBeGreaterThan(0.3);
}

test('a drag that begins on a person lifts them: the island stands, nobody is selected; let go they come down and go back', async () => {
  test.setTimeout(150_000);
  const { page, at, seat } = await parkWithThem();
  const pageErrors = collectPageErrors(page);
  const before = await atRest(page);
  const stood = await body(page);

  await pullUp(page, at);
  const held = await body(page);
  expect(held.air).toBe(true);
  expect(Math.hypot(held.x - stood.x, held.z - stood.z)).toBeGreaterThan(0.3);
  const during = await atRest(page);
  expect([during.yaw, during.pitch, during.x, during.z]).toEqual([before.yaw, before.pitch, before.x, before.z].map((v) => expect.closeTo(v, 4)));

  await page.mouse.up();
  await expect.poll(async () => await body(page), { timeout: 5_000, message: 'down again' }).toMatchObject({ y: 0, air: false });
  expect((await sceneState(page))!.selected).toBeNull();
  await expect.poll(async () => (await personOf(page, WHO))?.spot, { timeout: 30_000, message: 'back where they belong' }).toBe(seat);
  expect((await atRest(page)).yaw).toBeCloseTo(before.yaw, 4);

  // and a click is still a click
  await expect.poll(async () => await personPoint(page, WHO), { timeout: 15_000 }).not.toBeNull();
  const again = (await personPoint(page, WHO))!;
  await page.mouse.click(again.x, again.y);
  await expect.poll(async () => (await sceneState(page))?.selected).toBe(WHO);
  expect((await body(page)).air).toBe(false);

  expect(pageErrors).toEqual([]);
});

test('nobody stays in the air when the window loses the focus', async () => {
  test.setTimeout(150_000);
  const { page, at } = await parkWithThem();
  await pullUp(page, at);
  await page.evaluate(() => {
    const g = globalThis as unknown as { dispatchEvent(e: unknown): boolean; Event: new (t: string) => unknown };
    g.dispatchEvent(new g.Event('blur'));
  });
  await expect.poll(async () => await body(page), { timeout: 5_000, message: 'without the focus' }).toMatchObject({ y: 0, air: false });
  await page.mouse.up();
});

test('nobody stays in the air when the group photo is called', async () => {
  // comes later than lifting itself
  const why = notWired('gathering');
  test.info().skip(why !== '', why);
  test.setTimeout(150_000);
  const { page, at } = await parkWithThem();
  await pullUp(page, at);
  // by the keyboard: the pointer has its hands full
  await page.getByTestId('open-photo').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => await body(page), { timeout: 5_000, message: 'called to the photo' }).toMatchObject({ y: 0, air: false });
  await page.mouse.up();
});
