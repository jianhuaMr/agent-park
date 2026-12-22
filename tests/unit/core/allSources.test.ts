/** Three tools side by side: isolation, switches, the gate, and the dialect per session. */
import { describe, expect, it, vi } from 'vitest';
import type { NormalizedEvent } from '@shared/events';
import { nativeSessionId, providerOf, PROVIDERS, type Provider } from '@shared/provider';
import { defaultSourceSettings, sanitizeSettings, sanitizeSourceSettings } from '@shared/settings';
import type { EventSink } from '../../../src/main/contracts';
import { AllSources, type AllSourcesOptions, type ToolSource } from '../../../src/main/core/sources/all';
import type { SourceDialect } from '../../../src/main/core/sources/sessionSource';
import { waitFor } from './helpers';

const dialect = (id: string): SourceDialect =>
  ({ isEditTool: (n: string) => n === `${id}-edit`, isDelegationTool: () => false, isQuestionTool: () => false, mayAskPermission: () => false, permissionPolicy: () => 'normal' });
const DIALECTS = { claude: dialect('claude'), codex: dialect('codex'), antigravity: dialect('antigravity') };
const ID: Record<Provider, string> = { claude: 's1', codex: 'codex:s1', antigravity: 'agy:s1' };

const event = (sessionId: string, source: NormalizedEvent['source'] = 'transcript'): NormalizedEvent => ({
  type: 'user.prompt',
  text: 'x',
  ref: { sessionId },
  at: 1,
  source
});

function setup(start: Partial<Record<Provider, () => Promise<void>>> = {}, over: Partial<AllSourcesOptions> = {}, broken?: Provider, stop: Partial<Record<Provider, () => Promise<void>>> = {}) {
  const got: string[] = [];
  const log: string[] = [];
  const removed: Provider[] = [];
  const sinks: Partial<Record<Provider, EventSink>> = {};
  const factory = (p: Provider) => (sink: EventSink): ToolSource => {
    if (p === broken) throw new Error('boom');
    sinks[p] = sink;
    return {
      id: p,
      dialect: DIALECTS[p],
      sink,
      start: async () => {
        log.push(`start ${p}`);
        await start[p]?.();
        sink.emitMany([event(ID[p])]);
      },
      stop: async () => {
        log.push(`stop ${p}`);
        await stop[p]?.();
      },
      setWindows: () => void log.push(`windows ${p}`),
      info: () => ({ path: '', exists: p !== 'antigravity', sessionCount: 3 })
    };
  };
  const all = new AllSources({
    sink: { emit: (e) => got.push(e.ref.sessionId), emitMany: (es) => got.push(...es.map((e) => e.ref.sessionId)) },
    factories: { claude: factory('claude'), codex: factory('codex'), antigravity: factory('antigravity') },
    dialects: DIALECTS,
    enabled: defaultSourceSettings(),
    windows: { historyHours: 24, activeWindowMinutes: 60 },
    onRemoved: (p) => removed.push(p),
    ...over
  });
  return { all, got, log, removed, sinks };
}

describe('provider of a session id', () => {
  it('reads the prefix; ids without one are Claude Code', () => {
    expect(PROVIDERS.map((p) => providerOf(ID[p]))).toEqual([...PROVIDERS]);
    expect(PROVIDERS.map((p) => nativeSessionId(ID[p]))).toEqual(['s1', 's1', 's1']);
  });
});

describe('AllSources', () => {
  it('starts all three and picks the dialect by session', async () => {
    const { all, got } = setup();
    await all.start();
    expect(got.sort()).toEqual(['agy:s1', 'codex:s1', 's1']);
    for (const p of PROVIDERS) expect(all.dialectFor(ID[p])).toBe(DIALECTS[p]);
  });

  it('one that fails or hangs does not hold up the others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onError = vi.fn();
    const { all, got } = setup({ codex: () => Promise.reject(new Error('boom')), antigravity: () => new Promise(() => {}) }, { startTimeoutMs: 20, onError });
    await all.start();
    expect(got).toEqual(['s1']);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBe('codex');
    warn.mockRestore();
  });

  it('one that cannot even be built leaves the others alone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { all, got } = setup({}, {}, 'codex');
    await all.start();
    expect(got.sort()).toEqual(['agy:s1', 's1']);
    expect(all.info().find((i) => i.provider === 'codex')).toEqual({ provider: 'codex', enabled: true, exists: false, sessionCount: 0 });
    warn.mockRestore();
  });

  it('switched off: people removed at once, events dropped, not started; on again: read again', async () => {
    const { all, got, log, removed, sinks } = setup();
    await all.start();
    await all.setEnabled({ claude: true, codex: false, antigravity: true });
    expect(removed).toEqual(['codex']);
    expect(log).toContain('stop codex');
    got.length = 0;
    sinks.codex?.emit(event('codex:s1'));
    all.sink.emitMany([event('codex:s1'), event('s1')]);
    expect(got).toEqual(['s1']);
    expect(all.info().find((i) => i.provider === 'codex')).toMatchObject({ enabled: false, sessionCount: 0 });

    got.length = 0;
    await all.setEnabled(defaultSourceSettings());
    await waitFor(() => got.length > 0);
    expect(got).toEqual(['codex:s1']);
    expect(removed).toEqual(['codex']);
  });

  it('on again right after off: back at once, although the old reader has not answered yet', async () => {
    const never = (): Promise<void> => new Promise(() => {});
    const { all, got, log } = setup({}, { startTimeoutMs: 20 }, undefined, { codex: never });
    await all.start();
    got.length = 0;
    void all.setEnabled({ claude: true, codex: false, antigravity: true });
    void all.setEnabled(defaultSourceSettings());
    await waitFor(() => got.includes('codex:s1'), 1000);
    expect(log.filter((l) => l.endsWith('codex'))).toEqual(['start codex', 'stop codex', 'start codex']);
  });

  it('a first load that never ends does not keep the tool away: off and on reads afresh', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let first = true;
    const { all, got } = setup({ codex: () => (first ? ((first = false), new Promise<void>(() => {})) : Promise.resolve()) }, { startTimeoutMs: 20 });
    await all.start();
    expect(got).not.toContain('codex:s1');
    void all.setEnabled({ claude: true, codex: false, antigravity: true });
    void all.setEnabled(defaultSourceSettings());
    await waitFor(() => got.includes('codex:s1'), 1000);
    warn.mockRestore();
  });

  it('what an old reader still finds after off and on is dropped: only the new one speaks', async () => {
    const { all, got, sinks } = setup();
    await all.start();
    const old = sinks.codex!;
    await all.setEnabled({ claude: true, codex: false, antigravity: true });
    await all.setEnabled(defaultSourceSettings());
    got.length = 0;
    old.emit(event('codex:left-over'));
    old.emitMany([event('codex:left-over')]);
    expect(got).toEqual([]);
    sinks.codex!.emit(event('codex:s1'));
    expect(got).toEqual(['codex:s1']);
  });

  it('switched to and fro quickly, the last word counts; the end of the app waits for old readers within its limit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { all, got, removed, sinks } = setup({}, { startTimeoutMs: 20 }, undefined, { codex: () => new Promise(() => {}) });
    await all.start();
    got.length = 0;
    void all.setEnabled({ claude: true, codex: false, antigravity: true });
    void all.setEnabled(defaultSourceSettings());
    void all.setEnabled({ claude: true, codex: false, antigravity: true });
    expect(removed).toEqual(['codex', 'codex']);
    await new Promise((r) => setTimeout(r, 30));
    expect(got).toEqual([]);
    sinks.codex!.emit(event('codex:s1'));
    expect(got).toEqual([]);
    await all.stop();
    warn.mockRestore();
  });

  it('live signals of a switched-off Claude Code are dropped too; demo people always pass', async () => {
    const { all, got } = setup({}, { enabled: { claude: false, codex: false, antigravity: false } });
    await all.start();
    all.sink.emit(event('s1', 'hook'));
    all.sink.emit(event('codex:demo-writer', 'demo'));
    expect(got).toEqual(['codex:demo-writer']);
  });
});

describe('settings.sources', () => {
  it('everything is on unless it was switched off', () => {
    expect(sanitizeSourceSettings(undefined)).toEqual({ claude: true, codex: true, antigravity: true });
    expect(sanitizeSourceSettings({ codex: false, antigravity: 'no', other: false })).toEqual({ claude: true, codex: false, antigravity: true });
    // settings written before the setting existed
    expect(sanitizeSettings({}).sources).toEqual(defaultSourceSettings());
  });
});
