/**
 * What the island remembers, through the real preload and main process (docs/tasks/V012.md G1): told by
 * the main window only, added up, written to the app's own data folder when the window is put away and
 * when the app quits, read again at the next start, and emptied. The park's own telling is not part of
 * this: the page speaks to `window.office` as the park would.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import type { ParkMemory } from '../../src/shared/parkMemory';
import { expect, launchApp, test, waitForUi, type LaunchedApp, type OfficeWindow } from './helpers';

let first: LaunchedApp | undefined;
let app: LaunchedApp | undefined;

test.afterEach(async () => {
  await first?.close();
  await app?.close();
  first = app = undefined;
});

const memoryFile = (a: LaunchedApp): string => join(a.userDataDir, 'park-memory.json');
const photoFolder = (a: LaunchedApp): string => join(a.userDataDir, 'park-photos');
const written = (a: LaunchedApp): ParkMemory | null => (existsSync(memoryFile(a)) ? (JSON.parse(readFileSync(memoryFile(a), 'utf8')) as ParkMemory) : null);
const remembered = (page: Page): Promise<ParkMemory> => page.evaluate(() => (globalThis as unknown as OfficeWindow).office.parkMemory!());
const came = (page: Page, staffId: string): Promise<void> =>
  page.evaluate((id) => (globalThis as unknown as OfficeWindow).office.noteParkMemory!([{ kind: 'came', staffId: id, at: Date.now(), with: [] }]), staffId);

/** a small whole PNG and a small picture, made in the page; the kept photo's id and what comes back for it */
function keepPhoto(page: Page): Promise<{ id: string; sent: number[]; back: number[] | null }> {
  return page.evaluate(async () => {
    const office = (globalThis as unknown as OfficeWindow).office;
    const head = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];
    const end = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
    const sent = [...head, 1, 2, 3, 4, 5, 6, 7, 8, ...end];
    const m = await office.addParkPhoto!(Uint8Array.from(sent), 'A'.repeat(48 * 32 * 4));
    const id = m.photos[m.photos.length - 1]!.id;
    const back = await office.parkPhoto!(id);
    return { id, sent, back: back ? Array.from(back) : null };
  });
}

async function widgetPage(electronApp: ElectronApplication): Promise<Page> {
  await expect.poll(() => electronApp.windows().some((p) => p.url().includes('widget')), { timeout: 15_000 }).toBe(true);
  const page = electronApp.windows().find((p) => p.url().includes('widget'))!;
  await page.waitForLoadState('domcontentloaded');
  return page;
}

test('told, kept, written when the window is put away and at quit, there again after a restart, emptied', async () => {
  test.setTimeout(180_000);
  first = await launchApp({ keepTmp: true, settings: { widget: { enabled: true } as never } });
  const page = await first.mainWindow();
  await waitForUi(page);

  // nothing yet, and nothing written for it
  expect(await remembered(page)).toMatchObject({ v: 1, days: [], people: {}, photos: [] });
  expect(written(first)).toBeNull();

  // what the park tells is added up, and the page hears of it
  await page.evaluate(() => {
    const w = globalThis as unknown as OfficeWindow & { __memoryPushed: number };
    w.__memoryPushed = 0;
    w.office.onParkMemory!(() => w.__memoryPushed++);
  });
  await came(page, 's-one');
  await expect.poll(async () => Object.keys((await remembered(page)).people)).toEqual(['s-one']);
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __memoryPushed: number }).__memoryPushed)).toBeGreaterThan(0);
  expect((await remembered(page)).days).toHaveLength(1);

  // what is not a note changes nothing
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.noteParkMemory!([{ kind: 'came', staffId: 'a name', at: 0, with: [] }, { kind: 'zone', project: '/a/path', zone: 'table', at: 0 }] as never));

  // the other window has no part in it
  const widget = await widgetPage(first.electronApp);
  await expect(widget.evaluate(() => (globalThis as unknown as OfficeWindow).office.parkMemory!())).rejects.toThrow(/park-memory:not-allowed/);
  await expect(widget.evaluate(() => (globalThis as unknown as OfficeWindow).office.clearParkMemory!())).rejects.toThrow(/park-memory:not-allowed/);
  await widget.evaluate(() => (globalThis as unknown as OfficeWindow).office.noteParkMemory!([{ kind: 'came', staffId: 's-widget', at: Date.now(), with: [] }]));

  // put away, as with its close button: written at once (the picture has no part in this)
  const visible = await first.electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes('index.html'));
    win?.hide();
    return win?.isVisible();
  });
  expect(visible).toBe(false);
  await expect.poll(() => Object.keys(written(first!)?.people ?? {})).toEqual(['s-one']);

  // a photo: a file of the app's own naming in its own folder, and in the memory on disk at once
  const kept = await keepPhoto(page);
  expect(kept.id).toMatch(/^[0-9a-z]{6,12}-[0-9a-f]{8}$/);
  expect(kept.back).toEqual(kept.sent);
  expect(readdirSync(photoFolder(first))).toEqual([`${kept.id}.png`]);
  expect(written(first)?.photos.map((p) => p.id)).toEqual([kept.id]);

  // only a picture is kept, and a photo is had by its name only
  const refused = await page.evaluate(async (id) => {
    const office = (globalThis as unknown as OfficeWindow).office;
    const say = (p: Promise<unknown>): Promise<string> => p.then(() => 'kept', (e: Error) => e.message);
    const whole = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    const notPng = await say(office.addParkPhoto!(new Uint8Array([1, 2, 3]), 'A'.repeat(48 * 32 * 4)));
    const noThumb = await say(office.addParkPhoto!(whole, 'AAAA'));
    const others: unknown[] = [];
    for (const v of ['../settings', '../settings.json', `${id}.png`, `../park-photos/${id}`, '', 7, null]) others.push(await office.parkPhoto!(v as string));
    return { notPng, noThumb, others };
  }, kept.id);
  expect(refused.notPng).toMatch(/INVALID_ARGS/);
  expect(refused.noThumb).toMatch(/INVALID_ARGS/);
  expect(refused.others.every((v) => v === null)).toBe(true);
  expect(readdirSync(photoFolder(first))).toHaveLength(1);

  // told just before the quit: written all the same
  await came(page, 's-late');
  await expect.poll(async () => Object.keys((await remembered(page)).people).sort()).toEqual(['s-late', 's-one']);
  const tmpDir = first.tmpDir;
  await first.electronApp.close();
  expect(Object.keys(written(first)?.people ?? {}).sort()).toEqual(['s-late', 's-one']);
  // nothing but the two of its own, by these names, in the data folder
  expect(readdirSync(first.userDataDir).filter((n) => /park/i.test(n)).sort()).toEqual(['park-memory.json', 'park-photos']);
  first = undefined;

  // the next start reads it
  app = await launchApp({ tmpDir });
  const again = await app.mainWindow();
  await waitForUi(again);
  const m = await remembered(again);
  expect(Object.keys(m.people).sort()).toEqual(['s-late', 's-one']);
  expect(m.photos.map((p) => p.id)).toEqual([kept.id]);
  expect(await again.evaluate(async (id) => Array.from((await (globalThis as unknown as OfficeWindow).office.parkPhoto!(id)) ?? []), kept.id)).toEqual(kept.sent);

  // emptied: an empty memory on disk, the photos gone
  const empty = await again.evaluate(() => (globalThis as unknown as OfficeWindow).office.clearParkMemory!());
  expect(empty).toMatchObject({ v: 1, days: [], people: {}, projects: {}, sat: {}, walked: {}, photos: [] });
  expect(written(app)).toEqual(empty);
  expect(existsSync(photoFolder(app))).toBe(false);
  expect(await again.evaluate((id) => (globalThis as unknown as OfficeWindow).office.parkPhoto!(id), kept.id)).toBeNull();
});
