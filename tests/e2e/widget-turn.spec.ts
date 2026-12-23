/**
 * The small handle of the widget's island (docs/tasks/V011.md A7, A9).
 *
 * It is pulled with a pen: the real cursor of the computer is somewhere else while a test runs, so
 * Windows says "the mouse left" (WM_MOUSELEAVE) after every press a test makes, and Chromium takes the
 * mouse from whatever holds it. That is not so under a real hand, and a pen is held like a mouse is.
 */
import { atRest, CANVAS, fromFront, groundPoint, openIsland, viewOf, widgetBounds } from './hand';
import { collectPageErrors, expect, mainLogs, test, waitForLog } from './helpers';
import { notWired } from './wired';

test('the small handle: there with the pointer, turns the island and leaves the window alone, a double click brings the front back', async () => {
  const why = notWired('handle');
  test.info().skip(why !== '', why);
  test.setTimeout(120_000);
  const { app, widget } = await openIsland();
  const widgetErrors = collectPageErrors(widget);
  const start = await atRest(widget, 'widget');
  const place = await widgetBounds(app.electronApp);
  const handle = widget.getByTestId('widget-turn');

  await expect(handle).toHaveCSS('opacity', '0');
  const on = await groundPoint(widget, 'widget', { x: 0.5, y: 0.75 });
  await widget.mouse.move(on.x, on.y);
  await expect(handle).toHaveCSS('opacity', '1');
  await waitForLog(app, /widget interactive: true/);

  // to the left, far beyond the window: it holds on, and the window does not let the mouse through
  const box = (await handle.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const width = (await widget.locator(CANVAS.widget).boundingBox())!.width;
  const cdp = await widget.context().newCDPSession(widget);
  const pen = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', at: number, down: boolean): Promise<unknown> =>
    cdp.send('Input.dispatchMouseEvent', { type, x: at, y, button: type === 'mouseMoved' && !down ? 'none' : 'left', buttons: down ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'pen' });
  await pen('mouseMoved', x, false);
  await pen('mousePressed', x, true);
  // the leaving that Windows tells of can come before the press, and then the window lets go for a moment:
  // from the press on it is the hand that counts
  const told = async (): Promise<string[]> => (await mainLogs(app)).filter((l) => /widget interactive: /.test(l));
  await expect(handle).toHaveAttribute('data-held', '');
  await expect.poll(async () => (await told()).at(-1), { message: 'the window takes the mouse' }).toMatch(/interactive: true/);
  const before = (await told()).length;
  for (let i = 1; i <= 30; i++) {
    await pen('mouseMoved', x - (i * width) / 30, true);
    await widget.waitForTimeout(16);
  }
  const outside = (await viewOf(widget, 'widget')).yaw;
  expect(Math.abs(outside - start.yaw)).toBeGreaterThan(10);
  expect((await told()).slice(before), 'and does so as long as the hand holds on').toEqual([]);
  await pen('mouseReleased', x - width, false);
  const turned = await atRest(widget, 'widget');
  expect(fromFront(turned.yaw)).toBeGreaterThan(10);
  expect(await widgetBounds(app.electronApp), 'the window neither moves nor changes its size').toEqual(place);

  await widget.mouse.move(on.x, on.y);
  await widget.mouse.move(x, y);
  await expect(handle).toHaveCSS('opacity', '1');
  await widget.mouse.dblclick(x, y);
  await expect.poll(async () => fromFront((await viewOf(widget, 'widget')).yaw), { timeout: 15_000 }).toBeLessThan(0.01);
  expect(await widgetBounds(app.electronApp)).toEqual(place);

  expect(widgetErrors).toEqual([]);
});
