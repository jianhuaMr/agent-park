/**
 * The group photo in the real window (docs/tasks/V011.md C6, E17 to E20): the bar, the shutter, the
 * card with its paper edge, and the file in the place that was chosen. The system's own dialog is not
 * opened in E2E runs: the folder below stands for what a person picks in it (src/main/shell/index.ts).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atRest, backHome, drag, expectNothingPainted, groundPoint, openPark, sizeArrived } from './hand';
import { collectPageErrors, expect, personOf, sceneState, setWindowSize, tempRoot, test } from './helpers';
import { notWired } from './wired';

/** width and height a PNG says it has */
function pngSize(path: string): [number, number] {
  const b = readFileSync(path);
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('taken, looked at, saved where it was asked for; a second one does not replace the first; afterwards the park goes on', async () => {
  test.setTimeout(150_000);
  const folder = tempRoot('photo');
  const { page } = await openPark({ demo: true, env: { AGENT_OFFICE_E2E_SAVE_DIR: folder } });
  const pageErrors = collectPageErrors(page);
  const bar = page.getByTestId('photo-bar');
  const take = page.getByTestId('photo-take');
  // the PNG is made by a worker (ui/lib/photoPng.ts), which has to load from the built app's files and under its policy
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await page.evaluate(() => {
    const g = globalThis as unknown as { __packedHere: number; HTMLCanvasElement: { prototype: { toBlob(...a: unknown[]): void } } };
    const own = g.HTMLCanvasElement.prototype.toBlob;
    g.__packedHere = 0;
    g.HTMLCanvasElement.prototype.toBlob = function (...a) {
      g.__packedHere++;
      own.apply(this, a);
    };
  });

  // called off with Esc and with its button: nothing is left of it
  for (const off of [() => page.keyboard.press('Escape'), () => page.getByTestId('photo-cancel').click()]) {
    await page.getByTestId('open-photo').click();
    await expect(bar).toBeVisible();
    await off();
    await expect(bar).toHaveCount(0);
  }

  await page.getByTestId('open-photo').click();
  // the shutter opens when everybody is there, or after 8 seconds
  await expect(take).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
  await expect(take).toHaveText('拍照');
  // the angle is the photographer's: the island still turns
  const front = await atRest(page);
  await drag(page, await groundPoint(page), 120, 0, { ms: 300 });
  expect(Math.abs((await atRest(page)).yaw - front.yaw)).toBeGreaterThan(5);
  await expect(take).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
  await take.click();

  const preview = page.getByTestId('photo-preview');
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(bar).toHaveCount(0);
  const picture = preview.locator('img');
  await expect.poll(() => picture.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth), { timeout: 10_000 }).toBeGreaterThan(2160);
  // something is on it: neither one colour nor only paper and words
  const colours = await picture.evaluate((img) => {
    const doc = (globalThis as unknown as { document: { createElement(n: string): { width: number; height: number; getContext(k: string): { drawImage(...a: unknown[]): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } } } }).document;
    const c = doc.createElement('canvas');
    [c.width, c.height] = [160, 110];
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 160, 110);
    const d = ctx.getImageData(30, 20, 100, 60).data;
    const seen = new Set<number>();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i]! >> 3) << 10) | ((d[i + 1]! >> 3) << 5) | (d[i + 2]! >> 3));
    return seen.size;
  });
  expect(colours).toBeGreaterThan(60);
  expect(workers).toEqual([expect.stringMatching(/^file:.*\/photoPng\.worker-[\w-]+\.js$/)]);
  expect(await page.evaluate(() => (globalThis as unknown as { __packedHere: number }).__packedHere), 'the page itself packs nothing').toBe(0);
  await expect.poll(() => page.workers().length, { message: 'the worker goes with the photo' }).toBe(0);
  expect(readdirSync(folder), 'nothing is written before it is asked for').toEqual([]);

  const save = page.getByTestId('photo-save');
  await save.click();
  await expect(page.getByTestId('photo-note')).toHaveText('已保存');
  const [first, ...more] = readdirSync(folder);
  expect(more).toEqual([]);
  expect(first).toMatch(/^合影 \d{4}-\d\d-\d\d\.png$/);
  const [w, h] = pngSize(join(folder, first!));
  // the picture is 2160 x 1440, the card around it larger
  expect(w).toBeGreaterThan(2160);
  expect(h).toBeGreaterThan(1440);
  const bytes = readFileSync(join(folder, first!));

  // once more from the start
  await page.getByTestId('photo-again').click();
  await expect(take).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
  await take.click();
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('photo-note')).toHaveText('');
  await save.click();
  await expect(page.getByTestId('photo-note')).toHaveText('已保存');
  expect(readdirSync(folder)).toHaveLength(2);
  expect(readFileSync(join(folder, first!)).equals(bytes), 'the first one is as it was').toBe(true);
  await page.getByTestId('photo-done').click();
  await expect(preview).toHaveCount(0);

  await page.keyboard.press('Home');
  await backHome(page);
  expect((await sceneState(page))!.paused).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('the save dialog is closed without a choice: nothing is written and nothing is claimed', async () => {
  test.setTimeout(120_000);
  // no folder: in E2E runs that is a dialog somebody closed
  const { page } = await openPark();
  await page.getByTestId('open-photo').click();
  await expect(page.getByTestId('photo-take')).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 });
  await page.getByTestId('photo-take').click();
  const save = page.getByTestId('photo-save');
  await save.click({ timeout: 15_000 });
  await expect(save).toHaveAttribute('aria-disabled', 'false');
  await expect(page.getByTestId('photo-note')).toHaveText('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('photo-preview')).toHaveCount(0);
  await expectNothingPainted(page, 'after the photo');
});

// runs since the engine calls them together; without that call it is skipped with a reason (wired.ts)
test('everybody comes to the tree, at most sixteen, and goes back to their own places', async () => {
  const why = notWired('gathering');
  test.info().skip(why !== '', why);
  test.setTimeout(180_000);
  const { app, page } = await openPark({ demo: true });
  // the park is as wide as its window now (docs/tasks/V012.md A1): in a wide one these few are as close as it goes already
  await setWindowSize(app, page, 960, 640);
  await sizeArrived(page);
  await atRest(page);
  const WHO = 'demo-sleepy';
  await expect.poll(async () => (await personOf(page, WHO))?.spot ?? null, { timeout: 40_000 }).not.toBeNull();
  const seats = async (): Promise<Record<string, string | null>> => Object.fromEntries((await sceneState(page))!.people.map((p) => [p.id, p.spot]));
  const before = await seats();
  const posing = (): Promise<{ gathered: boolean; helpers: number }> =>
    page.evaluate(() => {
      const { sim } = (globalThis as unknown as { __aoEngine: { sim: { gathered: boolean; actors: Map<string, { helper: boolean; play: { kind: string } | null }> } } }).__aoEngine;
      return { gathered: sim.gathered, helpers: [...sim.actors.values()].filter((a) => a.helper && a.play?.kind === 'photo').length };
    });

  await page.getByTestId('open-photo').click();
  await expect.poll(async () => (await posing()).gathered, { timeout: 40_000 }).toBe(true);
  expect((await posing()).helpers).toBe(0);
  expect((await seats())[WHO]).not.toBe(before[WHO]);
  // from above at least 20 degrees, so that the back row is seen (E17)
  expect((await atRest(page)).pitch).toBeGreaterThan(19.9);

  // closer with the button, then the main view in each of its ways: all of them again, not the whole island
  const size = (): Promise<number> => page.evaluate(() => (globalThis as unknown as { __aoEngine: { getScale(): number } }).__aoEngine.getScale());
  const all = await size();
  const [closer, front] = [page.locator('.ao-office-controls .ao-tool-btn').first(), page.locator('.ao-home-btn')];
  for (const back of [() => front.click(), () => page.keyboard.press('Home')]) {
    await closer.click();
    await atRest(page);
    expect(await size()).toBeGreaterThan(all * 1.1);
    await back();
    await atRest(page);
    expect((await size()) / all).toBeCloseTo(1, 1);
  }

  await page.getByTestId('photo-cancel').click();
  await expect.poll(async () => (await posing()).gathered).toBe(false);
  await expect.poll(async () => (await seats())[WHO], { timeout: 60_000, message: 'back at their own place' }).toBe(before[WHO]);
  await expect.poll(async () => (await seats())['@me'], { timeout: 60_000 }).toBe(before['@me']);
});
