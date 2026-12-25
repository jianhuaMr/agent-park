/**
 * The main window as one canvas with small things floating at its edges (docs/tasks/V012.md A, C): the
 * four corners, the panel and its pin, the card and the three parts of the details, the notes that fold
 * into one, what Esc puts away first, and the two new settings. Synthetic sessions and hook requests only.
 */
import type { Locator, Page } from '@playwright/test';
import { atRest, groundPoint, openPark } from './hand';
import { HTTP_HOOKS, agentsOf, collectPageErrors, copiedText, expect, launchApp, personOf, personPoint, sceneState, setWindowSize, showDetail, showRoster, test, waitForUi, type OfficeWindow } from './helpers';
import { before, hookUrl, session, sessionId, waitsForPermission } from './sessions';

const levelOf = async (page: Page, id: string): Promise<string | null> => (await personOf(page, id))?.level ?? null;
const selected = async (page: Page): Promise<string | null> => (await sceneState(page))!.selected;
const box = async (l: Locator): Promise<{ x: number; y: number; width: number; height: number }> => (await l.boundingBox())!;

test('the four corners: each thing in its own, small, and named; a number is there only when it is not zero, and goes to who has waited longest', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark({ settings: { hooks: HTTP_HOOKS } });
  const pageErrors = collectPageErrors(page);
  const [w, h] = [1280, 800];

  const corners: [string, Locator, 'left' | 'right', 'top' | 'bottom'][] = [
    ['the mark', page.locator('.ao-brand'), 'left', 'top'],
    ['people, widget, settings', page.locator('.ao-actions'), 'right', 'top'],
    ['the feed', page.locator('.ao-feed-open'), 'left', 'bottom'],
    ['the camera', page.locator('.ao-office-corner'), 'right', 'bottom']
  ];
  for (const [name, it, x, y] of corners) {
    const b = await box(it);
    // on macOS the traffic lights come first (ui/mac/mac.css)
    const lights = process.platform === 'darwin' && name === 'the mark' ? 92 : 0;
    expect(x === 'left' ? b.x : w - b.x - b.width, name).toBeLessThanOrEqual(Math.max(24, lights));
    expect(y === 'top' ? b.y : h - b.y - b.height, name).toBeLessThanOrEqual(24);
    expect(b.width, name).toBeLessThan(w / 4);
    expect(b.height, name).toBeLessThan(h / 5);
  }
  // no word of their own, but a hint and a name
  for (const [id, name] of [['open-people', '同事'], ['toggle-widget', '挂件'], ['open-settings', '设置'], ['open-feed', '动态']] as const) {
    const button = page.getByTestId(id);
    await expect(button).toHaveAttribute('aria-label', name);
    await expect(button).toHaveAttribute('title', /.+/);
    expect((await button.innerText()).trim(), id).toBe('');
  }
  await expect(page.locator('.ao-office-corner').getByTestId('open-photo')).toBeVisible();
  for (const name of ['放大', '缩小', '回到主视角']) await expect(page.locator('.ao-office-controls').getByRole('button', { name })).toBeVisible();
  const counters = page.locator('[data-testid^="counter-"]');
  await expect(counters).toHaveCount(0);

  // two who wait, one after the other, and one at work
  const url = await hookUrl(app, page);
  const [first, second, third] = [sessionId(1), sessionId(2), sessionId(3)];
  await waitsForPermission(url, first, '/work/demo-one');
  await expect.poll(() => levelOf(page, first), { timeout: 20_000 }).toBe('waiting');
  await waitsForPermission(url, second, '/work/demo-two');
  session(app.claudeConfigDir, third, '/work/demo-three').ask('Placeholder task');
  await expect(page.getByTestId('count-waiting')).toHaveText('2', { timeout: 20_000 });
  await expect(page.getByTestId('count-working')).toHaveText('1');
  await expect(counters).toHaveCount(2);
  expect(await counters.evaluateAll((all) => all.map((e) => (e as unknown as { dataset: { testid: string } }).dataset.testid))).toEqual(['counter-waiting', 'counter-working']);
  for (const id of [first, second, first]) {
    await page.getByTestId('counter-waiting').click();
    await expect.poll(() => selected(page)).toBe(id);
    await expect(page.getByTestId('name-card')).toHaveAttribute('data-agent-id', id);
  }
  // the card says what for, and what is not known is not on it
  await expect(page.getByTestId('card-waiting')).toContainText('Bash');
  await expect(page.getByTestId('card-since')).toBeVisible();
  await expect(page.getByTestId('card-steps')).toHaveCount(0);
  await expect(page.getByTestId('card-error')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});

test('the panel: closed until asked for, two pages, put away by a click beside it; pinned it stays, also over a restart', async () => {
  test.setTimeout(150_000);
  const first = await launchApp({ keepTmp: true });
  let page = await first.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  await setWindowSize(first, page, 1280, 800);
  await expect.poll(async () => (await personOf(page, '@me'))?.spot ?? null, { timeout: 20_000 }).not.toBeNull();
  const panel = page.getByTestId('side-panel');
  await expect(panel).toHaveCount(0);

  // each button opens its own page, and closes it again
  for (const [button, tab] of [['open-people', 'people'], ['open-feed', 'feed']] as const) {
    await page.getByTestId(button).click();
    await expect(panel).toHaveAttribute('data-tab', tab);
    await expect(page.getByTestId(button)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId(button).click();
    await expect(panel).toHaveCount(0);
  }
  await showRoster(page);
  await page.getByTestId('side-tab-feed').click();
  await expect(page.getByTestId('today')).toBeVisible();
  await expect(page.getByTestId('open-feed')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('side-tab-people').click();
  await expect(page.getByTestId('agent-list')).toBeVisible();

  const clickBeside = async (): Promise<void> => {
    await atRest(page);
    const at = await groundPoint(page);
    await page.mouse.click(at.x, at.y);
  };
  await clickBeside();
  await expect(panel).toHaveCount(0);

  // Esc while the divider is held: nothing of the pull stays behind
  await showRoster(page);
  // it slides in
  await panel.evaluate((e) => Promise.all((e as unknown as { getAnimations(): { finished: Promise<unknown> }[] }).getAnimations().map((x) => x.finished)));
  const edge = await box(page.locator('.ao-side-resize'));
  const [ex, ey] = [edge.x + edge.width / 2, edge.y + edge.height / 2];
  await page.mouse.move(ex, ey);
  await page.mouse.down();
  await expect(page.locator('body')).toHaveClass(/is-resizing/);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('body')).not.toHaveClass(/is-resizing/);
  // and the bare pointer does not pull the panel that is opened again
  await showRoster(page);
  const wide = (await box(panel)).width;
  await page.mouse.move(ex, ey);
  await page.mouse.move(ex - 3, ey);
  await page.mouse.move(ex - 40, ey);
  expect((await box(panel)).width).toBeCloseTo(wide, 1);
  await page.getByTestId('side-close').click();
  await expect(panel).toHaveCount(0);

  await showRoster(page);
  const pin = page.getByTestId('side-pin');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await clickBeside();
  await page.waitForTimeout(600);
  await expect(panel).toBeVisible();
  expect(pageErrors).toEqual([]);
  await first.close();

  const second = await launchApp({ tmpDir: first.tmpDir });
  page = await second.mainWindow();
  await waitForUi(page);
  await expect(page.getByTestId('side-panel')).toHaveAttribute('data-tab', 'people');
  await expect(page.getByTestId('side-pin')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('side-close').click();
  await expect(page.getByTestId('side-panel')).toHaveCount(0);
});

test('the card goes where the person and the camera go; the details have three parts, and the rest is under 更多', async () => {
  test.setTimeout(150_000);
  const { tmpDir, claude } = before();
  const s = session(claude, sessionId(4), '/work/demo-ledger', { gitBranch: 'feat/placeholder', permissionMode: 'acceptEdits' });
  s.ask(['Placeholder task, line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6'].join('\n'));
  s.call('TodoWrite', { todos: ['First step', 'Second step', 'Third step'].map((content, i) => ({ content, activeForm: content, status: i === 0 ? 'completed' : i === 1 ? 'in_progress' : 'pending' })) }, 'ok');
  for (let i = 1; i <= 6; i++) s.call('Read', { file_path: `/work/demo-ledger/part-${i}.md` }, 'placeholder');
  s.call('Edit', { file_path: '/work/demo-ledger/total.md', old_string: 'one', new_string: 'two' });
  const { app, page } = await openPark({ tmpDir });
  const pageErrors = collectPageErrors(page);
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === s.id)?.todos?.length ?? 0, { timeout: 20_000 }).toBe(3);
  await expect.poll(async () => {
    const p = await personOf(page, s.id);
    return !!p && p.spot !== null && p.spot === p.home;
  }, { timeout: 40_000, message: 'at their place' }).toBe(true);

  // a click on them
  let at: { x: number; y: number } | null = null;
  await expect.poll(async () => (at = await personPoint(page, s.id)), { timeout: 15_000 }).not.toBeNull();
  await page.mouse.click(at!.x, at!.y);
  const card = page.getByTestId('name-card');
  await expect(card).toHaveClass(/is-placed/);
  await expect(card.locator('.ao-provider')).toHaveText('Claude');
  await expect(card.getByTestId('card-doing')).toContainText('total.md');
  await expect(card.getByTestId('card-steps')).toHaveText('1/3');
  await expect(card.getByTestId('card-since')).toBeVisible();
  await expect(card.getByTestId('card-waiting')).toHaveCount(0);
  await expect(card.getByTestId('card-error')).toHaveCount(0);

  // the island turns, and the card with it: always as far from the person as before
  const them = (): Promise<{ x: number; y: number; width: number; height: number }> =>
    page.evaluate((id) => (globalThis as unknown as { __aoEngine: { agentScreenRect(id: string): { x: number; y: number; width: number; height: number } } }).__aoEngine.agentScreenRect(id), s.id);
  const gap = async (): Promise<number> => {
    const [p, c] = [await them(), await box(card)];
    return Math.max(c.x - (p.x + p.width), p.x - (c.x + c.width));
  };
  await atRest(page);
  const was = [await them(), await box(card)] as const;
  const away = await gap();
  expect(away).toBeGreaterThanOrEqual(0);
  await page.getByTestId('office-canvas').focus();
  await page.keyboard.press('ArrowRight');
  await atRest(page);
  expect(Math.abs((await them()).x - was[0].x) + Math.abs((await them()).y - was[0].y), 'they are somewhere else in the picture').toBeGreaterThan(20);
  await expect.poll(async () => Math.abs((await gap()) - away)).toBeLessThan(4);
  expect(await box(card)).not.toEqual(was[1]);

  // 详情: the card gives way to the panel
  await page.getByTestId('card-detail').click();
  const detail = page.getByTestId('agent-detail');
  await expect(detail).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(await detail.locator('.ao-dsec').evaluateAll((all) => all.map((e) => (e as unknown as { dataset: { testid: string } }).dataset.testid))).toEqual(['detail-now', 'detail-matter', 'detail-course']);
  // 现在: at work there is nothing for the person to press
  await expect(page.getByTestId('detail-now-line')).toContainText('total.md');
  await expect(detail.locator('.ao-now-main')).toHaveCount(0);
  // 这件事: what was asked, four lines of it until all is wanted, and the steps
  const matter = page.getByTestId('detail-matter');
  const asked = matter.locator('.ao-task .ao-clip-text');
  const lines = (): Promise<number> => asked.evaluate((e) => {
    const g = globalThis as unknown as { getComputedStyle(e: unknown): { lineHeight: string } };
    return Math.round((e as unknown as { clientHeight: number }).clientHeight / parseFloat(g.getComputedStyle(e).lineHeight));
  });
  expect(await lines()).toBe(4);
  await matter.locator('.ao-task .ao-more').click();
  expect(await lines()).toBe(6);
  await expect(matter.locator('.ao-todo-list li')).toHaveCount(3);
  // 经过: five lines, then all of them
  const course = page.getByTestId('detail-course').locator('.ao-timeline > li');
  await expect(course).toHaveCount(5);
  await page.getByTestId('detail-course-all').click();
  await expect.poll(() => course.count()).toBeGreaterThanOrEqual(9);

  // 更多: the facts, and what can be done
  await expect(page.getByTestId('detail-menu')).toHaveCount(0);
  await expect(detail).not.toContainText('feat/placeholder');
  await page.getByTestId('detail-more').click();
  const menu = page.getByTestId('detail-menu');
  for (const fact of ['demo-ledger', 'feat/placeholder', 'sonnet-4-5']) await expect(menu).toContainText(fact);
  await expect(menu.getByTestId('agent-source')).toBeVisible();
  for (const name of [/改名/, '换装', '查看档案', '打开目录', '复制恢复命令', '在终端继续']) await expect(menu.getByRole('menuitem', { name })).toBeEnabled();
  await menu.getByRole('menuitem', { name: '复制恢复命令' }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(() => copiedText(app)).toContain(s.id);
  await page.getByTestId('detail-more').click();
  await page.getByTestId('detail-rename').click();
  await page.getByTestId('detail-rename-input').fill('小新');
  await page.getByTestId('detail-rename-input').press('Enter');
  await expect(detail.locator('.ao-detail-name')).toHaveText('小新');

  // back: the page it covers, not the park
  await page.getByTestId('detail-back').click();
  await expect(page.getByTestId('agent-list').locator(`[data-agent-id="${s.id}"] .ao-person-name`)).toHaveText('小新');
  expect(pageErrors).toEqual([]);
});

test('the one button of the details: what is asked, what went wrong, what was handed in', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark({ demo: true, settings: { hooks: HTTP_HOOKS } });
  const pageErrors = collectPageErrors(page);
  // (the pages that are laid out ahead of their time, seen by nobody, have one too: ui/components/panelAhead.tsx)
  const main = page.getByTestId('agent-detail').locator('.ao-now-main');

  const waits = sessionId(5);
  await waitsForPermission(await hookUrl(app, page), waits, '/work/demo-one');
  await expect.poll(() => levelOf(page, waits), { timeout: 20_000 }).toBe('waiting');
  const detail = await showDetail(page, waits);
  await expect(main).toHaveText('去处理');
  await expect(detail.locator('.ao-waiting')).toHaveCount(0);
  await main.click();
  await expect(detail.locator('.ao-waiting')).toContainText('等待授权');

  // a session of its own that ended with an error
  const failed = session(app.claudeConfigDir, sessionId(6), '/work/demo-two');
  failed.ask('Placeholder task');
  failed.line({ type: 'assistant', isApiErrorMessage: true, message: { id: 'msg_err', role: 'assistant', model: '<synthetic>', stop_reason: 'stop_sequence', content: [{ type: 'text', text: 'API Error: 500 placeholder failure' }] } });
  await expect.poll(() => levelOf(page, failed.id), { timeout: 20_000 }).toBe('error');
  await showDetail(page, failed.id);
  await expect(main).toHaveText('看哪里错了');
  await expect(detail.locator('.ao-error-card')).toHaveCount(0);
  await main.click();
  await expect(detail.locator('.ao-error-card')).toContainText('placeholder failure');

  const holder = (await agentsOf(page)).find((a) => a.id === 'demo-sleepy');
  expect(holder?.delivery).toBeDefined();
  await showDetail(page, 'demo-sleepy');
  await expect(main).toHaveText('打开交付');
  await main.click();
  await expect(page.getByTestId('delivery-card')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('notes: finished turns go by themselves after four seconds, two at most, the others folded into one line; who waits is told as before', async () => {
  test.setTimeout(120_000);
  const { app, page } = await openPark({ settings: { hooks: HTTP_HOOKS } });
  const pageErrors = collectPageErrors(page);
  const crew = [11, 12, 13, 14, 15].map((n) => session(app.claudeConfigDir, sessionId(n), `/work/demo-${n}`));
  // a turn of a few seconds only is no news (finishedMinMs)
  const ask = (text: string): void => crew.forEach((s) => s.ask(text, Date.now() - 30_000));
  ask('Placeholder task');
  await expect.poll(async () => (await agentsOf(page)).filter((a) => a.status === 'working').length, { timeout: 20_000 }).toBe(5);
  const url = await hookUrl(app, page);

  // the page keeps its own notes: every note that came, with the time it was up, and how many at once
  interface Seen {
    text: string;
    kind: string;
    from: number;
    to: number | null;
  }
  await page.evaluate(() => {
    interface El {
      className: string;
      innerText: string;
      children: Iterable<El>;
    }
    const g = globalThis as unknown as { __notes: { seen: Map<El, Seen>; most: number }; document: { querySelector(s: string): El }; MutationObserver: new (f: () => void) => { observe(e: El, o: object): void } };
    const host = g.document.querySelector('[data-testid="toasts"]');
    const notes = (g.__notes = { seen: new Map<El, Seen>(), most: 0 });
    const look = (): void => {
      const now = Date.now();
      const up = [...host.children];
      for (const e of up) {
        const s = notes.seen.get(e) ?? { text: '', kind: e.className, from: now, to: null };
        s.text = e.innerText;
        notes.seen.set(e, s);
      }
      for (const [e, s] of notes.seen) if (s.to === null && !up.includes(e)) s.to = now;
      notes.most = Math.max(notes.most, up.filter((e) => /lv-success/.test(e.className)).length);
    };
    new g.MutationObserver(look).observe(host, { childList: true, subtree: true, characterData: true });
  });
  const notes = (): Promise<{ seen: Seen[]; most: number }> =>
    page.evaluate(() => {
      const n = (globalThis as unknown as { __notes: { seen: Map<unknown, Seen>; most: number } }).__notes;
      return { seen: [...n.seen.values()], most: n.most };
    });

  const waits = sessionId(16);
  await waitsForPermission(url, waits, '/work/demo-16');
  await expect(page.getByTestId('toasts').locator('.lv-warning')).toContainText('需要你处理');
  await page.waitForTimeout(500);
  for (const s of crew) s.finish('Done.');
  await expect(page.getByTestId('toast-more')).toHaveText(/又有 4 件完成/, { timeout: 15_000 });
  await expect(page.getByTestId('toasts').locator('.lv-success')).toHaveCount(2);
  await expect(page.getByTestId('toasts').locator('.ao-toast')).toHaveCount(0, { timeout: 15_000 });
  const { seen, most } = await notes();
  expect(most, 'finished turns up at once').toBe(2);
  const time = (s: Seen): number => s.to! - s.from;
  const last = seen.filter((s) => /lv-success/.test(s.kind)).at(-1)!;
  const wait = seen.find((s) => /lv-warning/.test(s.kind))!;
  console.log(`[park] notes: the last finished one ${time(last)} ms, the one who waits ${time(wait)} ms`);
  expect(time(last)).toBeGreaterThan(3_800);
  expect(time(last)).toBeLessThan(5_500);
  expect(time(wait)).toBeGreaterThan(5_800);

  // the folded line leads to the 动态 page, where all of them are
  ask('Placeholder follow-up');
  await expect.poll(async () => (await agentsOf(page)).filter((a) => a.status === 'working').length, { timeout: 20_000 }).toBe(5);
  for (const s of crew) s.finish('Done again.');
  await page.getByTestId('toast-more').locator('.ao-toast-main').click({ timeout: 15_000 });
  await expect(page.getByTestId('side-panel')).toHaveAttribute('data-tab', 'feed');
  await expect.poll(() => page.getByTestId('today').locator('li[data-kind="finished"]').count()).toBeGreaterThanOrEqual(5);
  const times = await page.getByTestId('today').locator('li time').evaluateAll((all) => all.map((e) => (e as unknown as { dateTime: string }).dateTime));
  expect(times, 'the newest first').toEqual([...times].sort().reverse());

  // a line goes to the one it tells of
  await page.getByTestId('today').locator('li[data-kind="finished"] button').first().click();
  await expect.poll(() => selected(page)).toMatch(/^7a0e5e55-/);
  expect(pageErrors).toEqual([]);
});

test('Esc puts away one thing at a time: what lies on top, the card, the panel; then nothing more', async () => {
  test.setTimeout(120_000);
  const { page } = await openPark({ demo: true });
  const pageErrors = collectPageErrors(page);
  const [card, panel, settings] = [page.getByTestId('name-card'), page.getByTestId('side-panel'), page.locator('.ao-dialog, [role="dialog"]')];
  const list = await showRoster(page);
  await list.locator('[data-agent-id="demo-coder"]').click();
  await expect(card).toBeVisible();
  await page.getByTestId('open-settings').click();
  await expect(settings).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  expect(await selected(page)).toBeNull();
  await expect(panel).toBeVisible();
  // the team over the panel goes first
  await page.getByTestId('open-team').click();
  await expect(page.getByTestId('team')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('team')).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // somebody's details: the panel goes, then the choice
  await showDetail(page, 'demo-coder');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  expect(await selected(page)).toBe('demo-coder');
  await page.keyboard.press('Escape');
  await expect.poll(() => selected(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('office-canvas')).toBeVisible();

  // while typing in the search it empties it first
  await showRoster(page);
  const search = page.locator('#ao-agent-search');
  await search.fill('zzz');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(panel).toBeVisible();

  // the only one a search finds is chosen once: put away they stay away, however often there is news of them
  const coder = (await agentsOf(page)).find((a) => a.id === 'demo-coder')!;
  await search.fill(coder.displayName);
  await expect.poll(() => selected(page)).toBe('demo-coder');
  await search.blur();
  await page.keyboard.press('Escape');
  await expect.poll(() => selected(page)).toBeNull();
  await page.waitForTimeout(6000);
  expect(await selected(page)).toBeNull();

  // nothing in the window goes on moving when it is not the one in use
  await showDetail(page, 'demo-coder');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('name-card')).toHaveClass(/is-placed/);
  await page.evaluate(() => (globalThis as unknown as EventTarget).dispatchEvent(new Event('blur')));
  await expect(page.locator('html')).toHaveClass(/is-away/, { timeout: 6000 });
  await page.waitForTimeout(1500);
  const asked = await page.evaluate(async () => {
    const w = globalThis as unknown as { requestAnimationFrame: (f: (t: number) => void) => number };
    const real = w.requestAnimationFrame;
    let card = 0;
    w.requestAnimationFrame = (f) => {
      if (String(f).includes('.ao-side')) card++;
      return real.call(globalThis, f);
    };
    await new Promise((r) => setTimeout(r, 2000));
    w.requestAnimationFrame = real;
    return card;
  });
  // each look asks for one frame and gives it back: about ten a second, not one per picture of the display
  expect(asked).toBeLessThanOrEqual(24);
  await page.evaluate(() => (globalThis as unknown as EventTarget).dispatchEvent(new Event('focus')));
  await expect(page.locator('html')).not.toHaveClass(/is-away/);
  expect(pageErrors).toEqual([]);
});

test('settings: how long somebody without anything to do stays, and what the park remembers is emptied only when asked twice', async () => {
  test.setTimeout(150_000);
  // finished twenty minutes ago, before the app was started
  const { tmpDir, claude } = before();
  const id = sessionId(7);
  const old = session(claude, id, '/work/demo-ledger');
  const ago = Date.now() - 20 * 60_000;
  old.ask('Placeholder task', ago - 60_000);
  old.finish('Done.', ago);
  const app = await launchApp({ tmpDir });
  const page = await app.mainWindow();
  const pageErrors = collectPageErrors(page);
  await waitForUi(page);
  const here = async (): Promise<boolean> => {
    const p = await personOf(page, id);
    return !!p && !p.leaving;
  };
  await expect.poll(here, { timeout: 20_000, message: 'thirty minutes: still here' }).toBe(true);

  await page.getByTestId('open-settings').click();
  await page.getByTestId('settings-tab-office').click();
  const stay = page.getByRole('radiogroup', { name: '空闲多久后离开公园' });
  await expect(stay.getByRole('radio')).toHaveText(['10 分钟', '30 分钟', '2 小时', '一直留着']);
  await expect(stay.getByRole('radio', { name: '30 分钟' })).toHaveAttribute('aria-checked', 'true');
  const stored = (): Promise<number | undefined> => page.evaluate(async () => (await (globalThis as unknown as OfficeWindow).office.getSettings()).parkLeaveMinutes);
  await stay.getByRole('radio', { name: '10 分钟' }).click();
  await expect.poll(stored).toBe(10);
  await expect.poll(here, { timeout: 40_000, message: 'ten minutes: gone' }).toBe(false);
  await stay.getByRole('radio', { name: '一直留着' }).click();
  await expect.poll(stored).toBe(0);
  await expect.poll(here, { timeout: 40_000, message: 'whoever stays for good is here' }).toBe(true);

  // the memory: one press asks, the second does it
  const people = (): Promise<string[]> => page.evaluate(async () => Object.keys((await (globalThis as unknown as OfficeWindow).office.parkMemory!()).people));
  await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.noteParkMemory!([{ kind: 'came', staffId: 's-one', at: Date.now(), with: [] }]));
  await expect.poll(people).toContain('s-one');
  await page.getByTestId('park-memory-clear').click();
  await expect(page.getByTestId('park-memory-yes')).toHaveText('确定清空');
  await page.getByTestId('park-memory-confirm').getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('park-memory-confirm')).toHaveCount(0);
  expect(await people()).toContain('s-one');
  await page.getByTestId('park-memory-clear').click();
  await page.getByTestId('park-memory-yes').click();
  await expect.poll(people).not.toContain('s-one');
  await expect(page.getByTestId('toasts')).toContainText('公园的记忆已清空');
  expect(pageErrors).toEqual([]);
});

test('what was opened in one person’s details is closed in the next one’s', async () => {
  test.setTimeout(150_000);
  const { tmpDir, claude } = before();
  const two = [5, 6].map((n) => {
    const s = session(claude, sessionId(n), `/work/demo-${n}`);
    s.ask('Placeholder task');
    for (let i = 1; i <= 8; i++) s.call('Read', { file_path: `/work/demo-${n}/part-${i}.md` }, 'placeholder');
    return s.id;
  });
  const { page } = await openPark({ tmpDir });
  await expect.poll(async () => (await agentsOf(page)).length, { timeout: 20_000 }).toBe(2);
  await showDetail(page, two[0]!);
  const course = page.getByTestId('detail-course').locator('.ao-timeline > li');
  await expect(course).toHaveCount(5);
  await page.getByTestId('detail-course-all').click();
  await expect.poll(() => course.count()).toBeGreaterThan(5);
  await page.keyboard.press(']'); // the other one, their card; the panel stays
  await expect(page.getByTestId('name-card')).toHaveAttribute('data-agent-id', two[1]!);
  await expect(page.getByTestId('name-card')).toHaveClass(/is-placed/, { timeout: 20_000 });
  await page.getByTestId('card-detail').press('Enter');
  await expect(course).toHaveCount(5);
});

test('focus mode, chosen in the menu of the widget, is there in the park as well, and ends in it', async () => {
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  const quiet = (): Promise<boolean> => page.evaluate(() => (globalThis as unknown as { __aoEngine: { focusMode: boolean } }).__aoEngine.focusMode);
  const until = (at: number): Promise<unknown> => page.evaluate((focusUntil) => (globalThis as unknown as { office: { updateSettings(p: unknown): Promise<unknown> } }).office.updateSettings({ widget: { focusUntil } }), at);
  expect(await quiet()).toBe(false);
  await until(Date.now() + 5_000);
  await expect.poll(quiet).toBe(true);
  // nobody touches anything: its time is over
  await expect.poll(quiet, { timeout: 15_000 }).toBe(false);
  await until(Date.now() + 60_000);
  await expect.poll(quiet).toBe(true);
  await until(0);
  await expect.poll(quiet).toBe(false);
  expect(pageErrors).toEqual([]);
});
