/** CodexSource on a temporary folder with synthetic rollout files. */
import { appendFileSync, mkdirSync, renameSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@shared/events';
import { CodexSource } from '../../../src/main/core/sources/codex';
import { ofType, tempDir } from './helpers';

const NOW = Date.now();
type Rec = Record<string, unknown>;
const rec = (type: string, payload: Rec, at = NOW - 5000): string => JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload }) + '\n';
const meta = (id: string, over: Rec = {}): string =>
  rec('session_meta', { id, session_id: id, cwd: '/work/demo', originator: 'codex_cli_rs', source: 'cli', thread_source: 'user', cli_version: '0.179.0', base_instructions: { text: 'x'.repeat(90_000) }, ...over });
const says = (id: string, text: string, at?: number): string => rec('event_msg', { type: 'item_completed', thread_id: id, item: { type: 'AgentMessage', id: `m-${text}`, content: [{ type: 'Text', text }] } }, at);

let source: CodexSource | undefined;
afterEach(async () => {
  await source?.stop();
  source = undefined;
});

function setup(home = tempDir('codex-'), env: NodeJS.ProcessEnv = { CODEX_HOME: home }) {
  const day = join(home, 'sessions', '2026', '01', '05');
  const events: NormalizedEvent[] = [];
  const clock = { t: NOW };
  const src = new CodexSource({
    sink: { emit: (e: NormalizedEvent) => void events.push(e), emitMany: (es: NormalizedEvent[]) => void events.push(...es) } as never,
    env,
    homeDir: home,
    historyHours: 12,
    activeWindowMinutes: 30,
    now: () => clock.t
  });
  source = src;
  const file = (id: string): string => join(day, `rollout-2026-01-05T10-00-00-${id}.jsonl`);
  const write = (id: string, text: string): string => {
    mkdirSync(day, { recursive: true });
    writeFileSync(file(id), text);
    return file(id);
  };
  const texts = (): string[] => ofType(events, 'assistant.text').map((e) => e.text);
  return { home, events, src, clock, file, write, texts };
}

describe('CodexSource', () => {
  it('replays recent history, leaves old files and internal threads alone, reads titles', async () => {
    const s = setup();
    s.write('a', meta('a') + says('a', 'hello'));
    s.write('g', meta('g', { thread_source: 'guardian_review', source: { subagent: { other: 'guardian' } } }) + says('g', 'internal'));
    const old = new Date(NOW - 48 * 3_600_000);
    utimesSync(s.write('old', meta('old') + says('old', 'old')), old, old);
    writeFileSync(join(s.home, 'session_index.jsonl'), '{"id":"a","thread_name":"First"}\n{"id":"a","thread_name":"Renamed"}\n{"id":');
    await s.src.start();
    expect(s.texts()).toEqual(['hello']);
    expect(s.events.every((e) => e.historical && e.ref.sessionId === 'codex:a')).toBe(true);
    expect(s.events[0]).toMatchObject({ type: 'session.meta', cwd: '/work/demo', entrypoint: 'codex-cli' });
    expect(ofType(s.events, 'session.meta').some((e) => e.title === 'Renamed')).toBe(true);
    expect(s.src.info()).toEqual({ path: s.home, exists: true, sessionCount: 1 });
  });

  it('follows appended text across split characters and half lines, then a replaced file', async () => {
    const s = setup();
    const path = s.write('a', meta('a') + says('a', 'one'));
    await s.src.start();
    const bytes = Buffer.from(says('a', '两个', NOW));
    const cut = bytes.indexOf(Buffer.from('两')) + 1;
    appendFileSync(path, bytes.subarray(0, cut));
    await s.src.pollFast();
    expect(s.texts()).toEqual(['one']);
    appendFileSync(path, bytes.subarray(cut));
    await s.src.pollFast();
    expect(s.texts()).toEqual(['one', '两个']);
    expect(ofType(s.events, 'assistant.text')[1]?.historical).toBeUndefined();
    truncateSync(path, 0);
    writeFileSync(path, meta('a') + says('a', 'three', NOW));
    await s.src.pollFast();
    expect(s.texts()).toEqual(['one', '两个', 'three']);
  });

  it('a missing folder is quiet and picked up when it appears; a thread shows up with its first event', async () => {
    const root = tempDir('codex-');
    const home = join(root, 'later');
    const s = setup(home);
    await s.src.start();
    expect(s.src.info()).toMatchObject({ exists: false, sessionCount: 0 });
    const path = s.write('a', meta('a').slice(0, 50));
    await s.src.pollSlow();
    writeFileSync(path, meta('a'));
    await s.src.pollFast();
    expect(s.events).toEqual([]);
    appendFileSync(path, says('a', 'now', NOW));
    await s.src.pollFast();
    expect(s.events.map((e) => e.type)).toEqual(['session.meta', 'assistant.text']);
    expect(s.events.some((e) => e.historical)).toBe(false);
  });

  it("the first thread of a day is seen at the next fast tick, not the slow one", async () => {
    const s = setup();
    s.write('a', meta('a') + says('a', 'old'));
    await s.src.start();
    const d = new Date(NOW);
    const two = (n: number): string => String(n).padStart(2, '0');
    const today = join(s.home, 'sessions', String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate()));
    mkdirSync(today, { recursive: true });
    writeFileSync(join(today, 'rollout-today-b.jsonl'), meta('b') + says('b', 'first today', NOW));
    await s.src.pollFast();
    expect(s.texts()).toEqual(['old', 'first today']);
  });

  it('finds an old thread that is resumed, without calling its past news', async () => {
    const s = setup();
    const past = NOW - 48 * 3_600_000;
    const path = s.write('a', meta('a') + says('a', 'past', past));
    utimesSync(path, new Date(past), new Date(past));
    await s.src.start();
    expect(s.events).toEqual([]);
    appendFileSync(path, says('a', 'back', NOW));
    s.clock.t = NOW + 61_000;
    await s.src.pollSlow();
    expect(ofType(s.events, 'assistant.text').map((e) => [e.text, !!e.historical])).toEqual([
      ['past', true],
      ['back', false]
    ]);
  });

  it("a helper's helper of today belongs to the thread of yesterday that began it all", async () => {
    const s = setup();
    const by = (parent: string): Rec => ({ session_id: undefined, parent_thread_id: parent, source: { subagent: { thread_spawn: { parent_thread_id: parent } } } });
    const day = (n: string, id: string, text: string): void => {
      const dir = join(s.home, 'sessions', '2026', '01', n);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `rollout-2026-01-${n}T10-00-00-${id}.jsonl`), text);
    };
    day('04', 'a', meta('a') + says('a', 'one'));
    day('04', 'b', meta('b', by('a')) + says('b', 'two'));
    day('05', 'c', meta('c', by('b')) + says('c', 'three'));
    await s.src.start();
    expect(ofType(s.events, 'assistant.text').map((e) => e.ref)).toEqual(
      expect.arrayContaining([{ sessionId: 'codex:a' }, { sessionId: 'codex:a', subagentId: 'b' }, { sessionId: 'codex:a', subagentId: 'c' }])
    );
  });

  it('an archived thread has ended; a deleted one is only no longer followed', async () => {
    const s = setup();
    const a = s.write('a', meta('a') + says('a', 'x'));
    await s.src.start();
    mkdirSync(join(s.home, 'archived_sessions'));
    renameSync(a, join(s.home, 'archived_sessions', a.split(/[\\/]/).pop() ?? ''));
    await s.src.pollSlow();
    expect(s.events.at(-1)).toMatchObject({ type: 'session.end', ref: { sessionId: 'codex:a' } });
    expect(s.src.info().sessionCount).toBe(0);
  });

  it('tests never read the real home; $CODEX_HOME replaces it', async () => {
    const home = tempDir('codex-');
    mkdirSync(join(home, '.codex'));
    const isolated = setup(home, { AGENT_OFFICE_E2E: '1' });
    await isolated.src.start();
    expect(isolated.src.info()).toEqual({ path: '', exists: false, sessionCount: 0 });
    expect(setup(home, {}).src.info().path).toBe(join(home, '.codex'));
  });
});
