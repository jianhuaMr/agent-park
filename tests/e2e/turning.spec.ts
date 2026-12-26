/**
 * The island in the hand, in the real window (docs/tasks/V011.md, A, D and E): a drag on empty ground
 * turns it with weight and it comes to rest by itself; up and down has ends that give; the ways back
 * to the main view; right button and Shift move the picture, the wheel makes it larger; somebody
 * followed stays followed while it turns; less motion is direct; a window that loses the focus lets go;
 * the small island of the widget turns under the wheel and still moves its window when it is dragged.
 *
 * Milliseconds are not judged here: that is scripts/turn-check. What the display did is printed.
 * How the picture keeps up with its window is in picture.spec.ts.
 */
import {
  atRest,
  backHome,
  CANVAS,
  drag,
  expectNothingPainted,
  byIsland,
  fastest,
  FRONT_PITCH,
  fromFront,
  groundPoint,
  notch,
  note,
  noted,
  openIsland,
  openPark,
  turnAway,
  viewOf,
  widgetBounds,
  type Point,
  type View
} from './hand';
import { collectPageErrors, expect, personOf, personPoint, sceneState, showRoster, test, type OfficeWindow } from './helpers';

test('a drag on the ground turns the island: with the hand, never too fast, to rest by itself; then nothing is painted', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  const start = await viewOf(page);
  expect(start).toMatchObject({ home: true, scale: 'auto' });
  expect(start.pitch).toBeCloseTo(FRONT_PITCH, 1);

  // a quarter of the window to the right in 0.6 s: 45 degrees of the hand, and what it rolls on
  const from = await groundPoint(page, 'main', { x: 0.35, y: 0.6 });
  await note(page);
  await drag(page, from, 320, 0, { ms: 600, hold: true });
  const letGo = await viewOf(page);
  await page.mouse.up();
  const end = await atRest(page);
  const way = await noted(page, 'turned by hand');
  const by = end.yaw - start.yaw;
  expect(by, 'pulled to the right it turns the front to the right').toBeLessThan(-20);
  expect(by, 'it does not go on turning').toBeGreaterThan(-80);
  // about 30 degrees more at the very most (V011 D3), counted from the last look at it in the hand
  expect(letGo.yaw - end.yaw, 'what it rolls on').toBeLessThan(35);
  expect(end.pitch).toBeCloseTo(start.pitch, 1);
  // one way only: no swing back at any moment
  expect(Math.max(...way.slice(1).map((s, i) => s.yaw - way[i]!.yaw))).toBeLessThan(0.01);
  await expect(page.locator('.ao-home-btn')).toHaveClass(/is-away/);
  expect((await sceneState(page))!.selected).toBeNull();
  await expectNothingPainted(page, 'turned away from the front');

  // torn at, half the window in an eighth of a second: 100 degrees a second at most (V011 D2), and a
  // little for the clock of the pictures
  const left = await groundPoint(page, 'main', { x: 0.7, y: 0.6 });
  await note(page);
  await drag(page, left, -600, 0, { ms: 130 });
  const torn = await atRest(page);
  const pulled = await noted(page, 'torn at');
  expect(fastest(pulled, 'yaw')).toBeLessThan(108);
  expect(fastest(byIsland(pulled), 'yaw')).toBeLessThan(108);
  expect(fastest(byIsland(pulled), 'yaw'), 'but it does not feel slow either').toBeGreaterThan(20);

  // a press that trembles is a click: what little it pulled is taken back
  const still = await groundPoint(page);
  await page.mouse.move(still.x, still.y);
  await page.mouse.down();
  await page.mouse.move(still.x + 3, still.y);
  await page.waitForTimeout(120);
  await page.mouse.up();
  expect((await atRest(page)).yaw).toBeCloseTo(torn.yaw, 1);

  expect(pageErrors).toEqual([]);
});

test('up and down has its ends: they give a little under the hand and take it back', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark();
  const pull = async (dy: number, there: (pitch: number) => boolean): Promise<View> => {
    let v = await atRest(page);
    for (let i = 0; i < 8 && !there(v.pitch); i++) {
      await drag(page, await groundPoint(page, 'main', { x: 0.5, y: 0.5 }), 0, dy, { ms: 400 });
      v = await atRest(page);
    }
    return v;
  };
  await note(page);
  expect((await pull(220, (p) => p > 67.9)).pitch).toBeCloseTo(68, 1);
  expect((await pull(-220, (p) => p < 14.1)).pitch).toBeCloseTo(14, 1);
  // once more against the end it already stands at: that is where it gives
  await drag(page, await groundPoint(page, 'main', { x: 0.5, y: 0.6 }), 0, -160, { ms: 400 });
  expect((await atRest(page)).pitch).toBeCloseTo(14, 1);
  const way = await noted(page, 'tilted by hand');
  const lowest = Math.min(...way.map((s) => s.pitch));
  expect(lowest, 'the end gives').toBeLessThan(13.5);
  // beyond an end by 15 degrees at the very most, as in scripts/turn-check/limits.mjs
  expect(lowest).toBeGreaterThanOrEqual(14 - 15);
  expect(Math.max(...way.map((s) => s.pitch))).toBeLessThanOrEqual(68 + 15);
  expect(fastest(way, 'pitch')).toBeLessThan(108);
});

test('four ways back to the main view: Home, 0, the button, a double click on the ground', async () => {
  test.setTimeout(150_000);
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  const button = page.getByRole('button', { name: '回到主视角' });
  const z0 = (await sceneState(page))!.zoom;
  const ways: Record<string, () => Promise<void>> = {
    Home: () => page.keyboard.press('Home'),
    '0': () => page.keyboard.press('0'),
    button: () => button.click(),
    'double click': async () => {
      const at = await groundPoint(page);
      await page.mouse.dblclick(at.x, at.y);
    }
  };
  for (const [name, go] of Object.entries(ways)) {
    await page.getByRole('button', { name: '放大' }).click();
    await turnAway(page);
    await expect(button, name).toHaveClass(/is-away/);
    expect((await viewOf(page)).home, name).toBe(false);
    await go();
    const v = await backHome(page, name);
    expect(fromFront(v.yaw), name).toBeLessThan(0.01);
    expect(v.pitch, name).toBeCloseTo(FRONT_PITCH, 2);
    expect(v.scale, name).toBe('auto');
    expect((await sceneState(page))!.zoom, name).toBeCloseTo(z0, 4);
    await expect(button, name).toHaveClass(/is-home/);
  }
  expect(pageErrors).toEqual([]);
});

test('from more than half a turn away it goes back by the nearer side; while typing the same keys are only letters', async () => {
  test.setTimeout(150_000);
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  await page.locator(CANVAS.main).focus();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('ArrowRight');
    await atRest(page);
  }
  const far = await viewOf(page);
  expect(fromFront(far.yaw)).toBeCloseTo(150, 0);
  await note(page);
  await page.keyboard.press('Home');
  await backHome(page);
  const way = await noted(page, 'back from the far side');
  const turned = way.slice(1).reduce((sum, s, i) => {
    const step = Math.abs(s.yaw - way[i]!.yaw);
    return sum + Math.min(step, Math.abs(step - 360)); // the same place under another number is no turn
  }, 0);
  expect(turned).toBeLessThan(155);

  // in a field the same keys are only letters
  const away = await turnAway(page);
  await showRoster(page);
  const search = page.locator('#ao-agent-search');
  await search.fill('');
  await search.focus();
  await page.keyboard.press('0');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(search).toHaveValue('0');
  expect((await atRest(page)).yaw).toBeCloseTo(away.yaw, 2);
  await search.fill('');

  expect(pageErrors).toEqual([]);
});

test('the right button and Shift move the picture instead of turning it; the wheel makes it larger under the pointer', async () => {
  test.setTimeout(180_000);
  const { page } = await openPark();
  const zoom = async (): Promise<number> => (await sceneState(page))!.zoom;
  // the whole island cannot be moved aside: closer first, one notch at a time
  const at = await groundPoint(page);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 6; i++) {
    const before = await zoom();
    const px = await notch(page, -100);
    expect(px).toBeLessThan(-30);
    await expect.poll(async () => (await zoom()) / before, { message: `notch ${i + 1}` }).toBeCloseTo(Math.exp(-px * 0.0012), 2);
    await atRest(page);
  }
  const near = await viewOf(page);
  expect([near.home, near.scale === 'auto']).toEqual([false, false]);
  expect([near.yaw, near.pitch]).toEqual([expect.closeTo(0, 3), expect.closeTo(FRONT_PITCH, 3)]);

  for (const how of ['right', 'shift'] as const) {
    const before = await atRest(page);
    const from = await groundPoint(page);
    if (how === 'shift') await page.keyboard.down('Shift');
    await drag(page, from, how === 'right' ? -140 : 140, 0, { button: how === 'right' ? 'right' : 'left', ms: 300 });
    if (how === 'shift') await page.keyboard.up('Shift');
    const after = await atRest(page);
    expect(after.yaw, how).toBeCloseTo(before.yaw, 3);
    expect(after.pitch, how).toBeCloseTo(before.pitch, 3);
    expect(Math.hypot(after.x - before.x, after.z - before.z), how).toBeGreaterThan(0.5);
  }
  await expectNothingPainted(page, 'closer and moved aside');
});

test('out as far as the wheel goes: it stops, and stands still there', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark();
  const zoom = async (): Promise<number> => (await sceneState(page))!.zoom;
  const at = await groundPoint(page);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 3; i++) await notch(page, -100);
  await atRest(page);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 100);
  await atRest(page);
  const least = await zoom();
  await page.mouse.wheel(0, 100);
  await atRest(page);
  expect(await zoom()).toBeCloseTo(least, 4);
});

test('close to somebody: turned they stay followed, moved aside they do not; a drag that ends on somebody selects nobody', async () => {
  test.setTimeout(150_000);
  const { page } = await openPark({ demo: true });
  const pageErrors = collectPageErrors(page);
  const WHO = 'demo-sleepy';
  // whoever rests gets up now and then for something to do, and the camera would go with them: not here
  await page.evaluate(() => (globalThis as unknown as { __aoEngine: { sim: { leisure(on: boolean): void } } }).__aoEngine.sim.leisure(false));
  await expect.poll(async () => (await personOf(page, WHO))?.spot ?? null, { timeout: 40_000 }).not.toBeNull();
  const them = async (): Promise<Point> => {
    let at: Point | null = null;
    await expect.poll(async () => (at = await personPoint(page, WHO)), { timeout: 15_000 }).not.toBeNull();
    return at!;
  };

  // from the ground onto the person: less motion, or they would turn away from under the pointer
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ reducedMotion: true }));
  await expect.poll(async () => (await sceneState(page))?.reducedMotion).toBe(true);
  const on = await them();
  const free = await groundPoint(page);
  await page.mouse.move(free.x, free.y);
  await page.mouse.down();
  await page.mouse.move(free.x + 30, free.y);
  await page.mouse.move(free.x, free.y);
  await page.mouse.move(on.x, on.y, { steps: 4 });
  await page.mouse.up();
  await atRest(page);
  expect((await sceneState(page))!.selected).toBeNull();
  await page.keyboard.press('Home');
  await backHome(page);
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ reducedMotion: false }));
  await expect.poll(async () => (await sceneState(page))?.reducedMotion).toBe(false);

  const z0 = (await sceneState(page))!.zoom;
  const at = await them();
  await page.mouse.dblclick(at.x, at.y);
  await expect.poll(async () => (await sceneState(page))?.followId).toBe(WHO);
  const near = await atRest(page);
  expect((await sceneState(page))!.zoom).toBeGreaterThan(z0 * 1.3);
  await expect(page.locator('.ao-follow-chip')).toBeVisible();

  await drag(page, await groundPoint(page), 200, 0, { ms: 400 });
  const turned = await atRest(page);
  expect(Math.abs(turned.yaw - near.yaw)).toBeGreaterThan(10);
  expect((await sceneState(page))!.followId).toBe(WHO);

  await drag(page, await groundPoint(page), 120, 0, { button: 'right', ms: 300 });
  await expect.poll(async () => (await sceneState(page))?.followId).toBeNull();
  await expect(page.locator('.ao-follow-chip')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});

test('less motion: turned at once and exactly, no rolling on; a window without the focus lets go', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark();

  // the focus goes in the middle of a drag: it rolls out and the pointer no longer holds it
  const from = await groundPoint(page, 'main', { x: 0.35, y: 0.6 });
  await drag(page, from, 160, 0, { ms: 300, hold: true });
  await page.evaluate(() => {
    const g = globalThis as unknown as { dispatchEvent(e: unknown): boolean; Event: new (t: string) => unknown };
    g.dispatchEvent(new g.Event('blur'));
  });
  const left = await atRest(page);
  await page.mouse.move(from.x + 400, from.y);
  await page.waitForTimeout(300);
  expect((await atRest(page)).yaw).toBeCloseTo(left.yaw, 3);
  await page.mouse.up();

  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.updateSettings({ reducedMotion: true }));
  await expect.poll(async () => (await sceneState(page))?.reducedMotion).toBe(true);
  await page.locator(CANVAS.main).focus();
  const a = await viewOf(page);
  await page.keyboard.press('ArrowLeft');
  const b = await atRest(page);
  expect(b.yaw - a.yaw).toBeCloseTo(30, 3);

  // half a turn is the width of the window
  const width = await page.evaluate(() => (globalThis as unknown as { innerWidth: number }).innerWidth);
  await drag(page, await groundPoint(page), 128, 0, { ms: 300 });
  const c = await atRest(page);
  expect(c.yaw - b.yaw).toBeCloseTo((-128 * 180) / Math.max(640, width), 1);
  await page.waitForTimeout(400);
  expect((await viewOf(page)).yaw).toBe(c.yaw);

  await page.keyboard.press('Home');
  await backHome(page);
});

/* --------------------------------------- the widget --------------------------------------- */

test('the small island: the wheel turns it, a double click on its ground brings the front back, a drag still moves the window', async () => {
  test.setTimeout(120_000);
  const { app, widget } = await openIsland();
  const widgetErrors = collectPageErrors(widget);
  const start = await atRest(widget, 'widget');

  // a fifth of a degree for a px, 20 degrees for a notch of 100, and notches add up
  const at = await groundPoint(widget, 'widget', { x: 0.5, y: 0.75 });
  await widget.mouse.move(at.x, at.y);
  const px = (await notch(widget, 100)) + (await notch(widget, 100));
  expect(px).toBeGreaterThan(60);
  await expect.poll(async () => (await atRest(widget, 'widget')).yaw - start.yaw).toBeCloseTo(px * 0.2, 1);

  const again = await groundPoint(widget, 'widget', { x: 0.5, y: 0.75 });
  await widget.mouse.dblclick(again.x, again.y);
  await expect.poll(async () => fromFront((await viewOf(widget, 'widget')).yaw), { timeout: 15_000 }).toBeLessThan(0.01);
  const front = await atRest(widget, 'widget');

  // one step only: the window moves under the pointer, and a made-up pointer does not stay on the screen
  const before = await widgetBounds(app.electronApp);
  const grip = await groundPoint(widget, 'widget', { x: 0.5, y: 0.75 });
  // with a pen, as in widget-turn.spec.ts: the computer's real cursor is somewhere else, and as soon as the window
  // takes the mouse Windows may say that it left, before the press. Under a real hand it is on the island
  const cdp = await widget.context().newCDPSession(widget);
  const pen = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number, down: boolean): Promise<unknown> =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !down ? 'none' : 'left', buttons: down ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'pen' });
  await pen('mouseMoved', grip.x, grip.y, false);
  await pen('mousePressed', grip.x, grip.y, true);
  await pen('mouseMoved', grip.x - 90, grip.y - 70, true);
  await widget.waitForTimeout(200);
  await pen('mouseReleased', grip.x - 90, grip.y - 70, false);
  await expect
    .poll(async () => {
      const b = await widgetBounds(app.electronApp);
      return Math.abs(b.x - before.x) + Math.abs(b.y - before.y);
    })
    .toBeGreaterThan(40);
  expect((await atRest(widget, 'widget')).yaw).toBeCloseTo(front.yaw, 3);

  expect(widgetErrors).toEqual([]);
});
