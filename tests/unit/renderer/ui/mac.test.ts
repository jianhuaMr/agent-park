/** The main window's page on macOS: the classes and the strip that moves the window, and the menu bar's choices. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { MainWindowState, MenuCommand } from '../../../../src/shared/ipc';
import { defaultSettings } from '../../../../src/shared/settings';
import { createOfficeStore, type OfficeStore } from '../../../../src/renderer/src/store/store';
import { installMacWindow } from '../../../../src/renderer/src/ui/mac/macWindow';
import { runMenuCommand } from '../../../../src/renderer/src/ui/mac/menuCommands';

function page(): { doc: Document; classes: Set<string>; body: unknown[] } {
  const classes = new Set<string>();
  const body: unknown[] = ['root'];
  const classList = {
    add: (c: string) => classes.add(c),
    remove: (...cs: string[]) => cs.forEach((c) => classes.delete(c)),
    toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c))
  };
  const doc = {
    documentElement: { classList },
    body: { prepend: (e: unknown) => body.unshift(e) },
    createElement: () => {
      const e = { className: '', setAttribute: () => undefined, remove: () => body.splice(body.indexOf(e), 1) };
      return e;
    }
  };
  return { doc: doc as unknown as Document, classes, body };
}

describe('the page of the main window on macOS', () => {
  it('marks the page, lays the strip under everything and follows full screen; all of it goes again', () => {
    const { doc, classes, body } = page();
    let tell: (s: MainWindowState) => void = () => undefined;
    const off = installMacWindow({ platform: 'darwin', onWindowState: (cb) => ((tell = cb), () => (tell = () => undefined)) }, doc);
    expect([...classes]).toEqual(['is-mac']);
    expect(body).toHaveLength(2);
    expect(body[1]).toBe('root');
    tell({ fullScreen: true });
    expect(classes.has('is-fullscreen')).toBe(true);
    tell({ fullScreen: false });
    expect(classes.has('is-fullscreen')).toBe(false);
    off();
    expect(classes.size).toBe(0);
    expect(body).toEqual(['root']);
  });

  it('does nothing on another system, and does without the event an older preload lacks', () => {
    const { doc, classes, body } = page();
    installMacWindow({ platform: 'win32' }, doc);
    expect(classes.size).toBe(0);
    expect(body).toEqual(['root']);
    installMacWindow({ platform: 'darwin' }, doc)();
    expect(body).toEqual(['root']);
  });
});

describe('a choice from the menu bar', () => {
  let store: StoreApi<OfficeStore>;
  const search = vi.fn();
  const run = (c: MenuCommand): OfficeStore => {
    runMenuCommand(c, store.getState(), search);
    return store.getState();
  };
  beforeEach(() => {
    search.mockClear();
    store = createOfficeStore({ persistUi: false });
    store.setState({ ready: true, settings: { ...defaultSettings(), onboardingDone: true } });
  });

  it('moves the camera', () => {
    expect(run('zoomIn').viewCommand).toMatchObject({ kind: 'in', nonce: 1 });
    expect(run('zoomOut').viewCommand).toMatchObject({ kind: 'out', nonce: 2 });
    expect(run('home').viewCommand).toMatchObject({ kind: 'reset', nonce: 3 });
  });

  it('opens and closes the panel, and goes to its search field', () => {
    expect(run('people').ui.side).toMatchObject({ open: true, tab: 'people' });
    expect(run('feed').ui.side).toMatchObject({ open: true, tab: 'feed' });
    expect(run('feed').ui.side.open).toBe(false);
    run('search');
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('opens the settings; open already, they stay on their page', () => {
    expect(run('settings').ui.dialog).toEqual({ kind: 'settings', tab: 'general' });
    store.getState().openDialog({ kind: 'settings', tab: 'widget' });
    expect(run('settings').ui.dialog).toEqual({ kind: 'settings', tab: 'widget' });
    expect(run('selfCheck').ui.dialog).toEqual({ kind: 'settings', tab: 'about' });
  });

  it('shows the welcome pages, in place of an open dialog', () => {
    run('settings');
    const s = run('welcome');
    expect(s.ui.dialog).toBeNull();
    expect(s.ui.onboardingOpen).toBe(true);
  });

  it('takes the group photo only where the park is on the canvas', () => {
    store.getState().setParkDrawn(false);
    expect(run('photo').ui.photo.mode).toBe('off');
    store.getState().setParkDrawn(true);
    expect(run('photo').ui.photo.mode).not.toBe('off');
    expect(run('photo').ui.photo.mode).toBe('off');
  });

  it('leaves what is under a dialog alone', () => {
    run('settings');
    for (const c of ['home', 'zoomIn', 'zoomOut', 'people', 'feed', 'search', 'photo'] as const) run(c);
    expect(store.getState().viewCommand).toBeNull();
    expect(store.getState().ui.side.open).toBe(false);
    expect(search).not.toHaveBeenCalled();
  });
});
