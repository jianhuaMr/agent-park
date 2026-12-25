import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeStore } from '../../../../src/renderer/src/store/store';
import { openHere } from '../../../../src/renderer/src/ui/lib/openHere';

let said: string[];
const store = (o: { ready?: boolean; onboardingDone?: boolean; onboardingOpen?: boolean } = {}): OfficeStore =>
  ({
    ready: o.ready ?? true,
    settings: { onboardingDone: o.onboardingDone ?? true },
    ui: { onboardingOpen: o.onboardingOpen ?? false },
    closeDialog: () => said.push('closeDialog'),
    closePanels: () => said.push('closePanels'),
    showKeptPhoto: (p: unknown) => said.push(`kept ${p}`),
    photo: (p: { type: string }) => said.push(`photo ${p.type}`),
    showDetail: (id: string) => said.push(`detail ${id}`),
    openPanel: (p: unknown) => said.push(`panel ${JSON.stringify(p)}`)
  }) as unknown as OfficeStore;

beforeEach(() => {
  said = [];
});

describe('openHere (the main window opens what was clicked on the board)', () => {
  it('puts away what lies over the window, then opens it', () => {
    openHere({ kind: 'detail', agentId: 'a' }, store());
    openHere({ kind: 'profile', staffId: 's' }, store());
    openHere({ kind: 'department', departmentId: 'd' }, store());
    const away = ['closeDialog', 'closePanels', 'kept null', 'photo close'];
    expect(said).toEqual([...away, 'detail a', ...away, 'panel {"kind":"profile","staffId":"s"}', ...away, 'panel {"kind":"department","departmentId":"d"}']);
  });

  it('a delivery; the person themselves when it has been looked at in the meantime', () => {
    const open = vi.fn(() => true);
    openHere({ kind: 'delivery', agentId: 'a' }, store(), open);
    expect(open).toHaveBeenCalledWith('a');
    expect(said).not.toContain('detail a');
    openHere({ kind: 'delivery', agentId: 'a' }, store(), () => false);
    expect(said).toContain('detail a');
  });

  it('the first-run pages stay as they are', () => {
    for (const s of [store({ ready: false }), store({ onboardingDone: false }), store({ onboardingOpen: true })]) openHere({ kind: 'detail', agentId: 'a' }, s);
    expect(said).toEqual([]);
  });
});
