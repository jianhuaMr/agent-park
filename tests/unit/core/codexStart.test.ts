/**
 * How long CodexSource needs until its people are there, counted in rounds of file calls: a round
 * is everything asked for at the same time. On a busy computer one round can take most of a
 * second, so the rounds decide how soon a tool that was switched on again is back.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedEvent } from '@shared/events';

type AnyFn = (...a: unknown[]) => Promise<unknown>;

const io = vi.hoisted(() => ({ hold: false, waiting: [] as (() => void)[], active: 0 }));
vi.mock('node:fs/promises', async (original) => {
  const real = (await original()) as Record<string, unknown>;
  const held =
    (fn: AnyFn): AnyFn =>
    async (...a) => {
      if (io.hold) await new Promise<void>((go) => io.waiting.push(go));
      io.active++;
      return fn(...a).finally(() => io.active--);
    };
  const out: Record<string, unknown> = { ...real };
  for (const name of ['stat', 'readdir', 'readFile']) out[name] = held(real[name] as AnyFn);
  const open = held(real.open as AnyFn);
  out.open = async (...a: unknown[]) => {
    const fh = (await open(...a)) as Record<string, AnyFn>;
    return { read: held(fh.read!.bind(fh)), close: held(fh.close!.bind(fh)) };
  };
  return out;
});

import { CodexSource } from '../../../src/main/core/sources/codex';
import { ofType, tempDir } from './helpers';

const NOW = Date.now();
const homes: string[] = [];
let source: CodexSource | undefined;
afterEach(async () => {
  io.hold = false;
  for (const go of io.waiting.splice(0)) go();
  await source?.stop();
  source = undefined;
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
});

const rec = (type: string, payload: Record<string, unknown>, at: number): string => JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload }) + '\n';

/** `count` threads spread over five days of two months, each with one answer */
function home(count: number): string {
  const h = tempDir('codex-start-');
  homes.push(h);
  const days = ['2026/01/30', '2026/01/31', '2026/02/01', '2026/02/02', '2026/02/03'];
  for (let i = 0; i < count; i++) {
    const id = `t${String(i).padStart(3, '0')}`;
    const file = join(h, 'sessions', days[i % days.length]!, `rollout-2026-02-01T10-00-00-${id}.jsonl`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      rec('session_meta', { id, session_id: id, cwd: '/work/demo', originator: 'codex_cli_rs', source: 'cli', thread_source: 'user', cli_version: '0.179.0' }, NOW - 60_000) +
        rec('event_msg', { type: 'item_completed', thread_id: id, item: { type: 'AgentMessage', id: `m${i}`, content: [{ type: 'Text', text: `answer ${i}` }] } }, NOW - 50_000 + i)
    );
  }
  writeFileSync(join(h, 'session_index.jsonl'), '{"id":"t000","thread_name":"First"}\n');
  return h;
}

function open(path: string): { src: CodexSource; events: NormalizedEvent[] } {
  const events: NormalizedEvent[] = [];
  const src = new CodexSource({
    sink: { emit: (e) => void events.push(e), emitMany: (es) => void events.push(...es) },
    env: { CODEX_HOME: path },
    historyHours: 12,
    activeWindowMinutes: 30,
    now: () => NOW
  });
  source = src;
  return { src, events };
}

/** runs `job` with every file call held back until all others of its round were asked for too */
async function rounds(job: () => Promise<void>, onRound?: (n: number) => void): Promise<number> {
  io.hold = true;
  let done = false;
  const ended = job().finally(() => (done = true));
  let n = 0;
  while (!done) {
    // the round before is over when all its calls are answered and what follows was asked for
    do await new Promise((r) => setImmediate(r));
    while (io.active > 0);
    await new Promise((r) => setImmediate(r));
    if (!io.waiting.length) continue;
    n++;
    onRound?.(n);
    for (const go of io.waiting.splice(0)) go();
  }
  await ended;
  io.hold = false;
  return n;
}

describe('CodexSource: the first load', () => {
  it('needs a dozen rounds of file calls at most, for one thread as for thirty', async () => {
    const one = open(home(1));
    const few = await rounds(() => one.src.start());
    expect(ofType(one.events, 'assistant.text')).toHaveLength(1);
    await one.src.stop();
    const many = open(home(30));
    const lots = await rounds(() => many.src.start());
    expect(ofType(many.events, 'assistant.text').map((e) => e.text)).toEqual(Array.from({ length: 30 }, (_, i) => `answer ${i}`));
    expect(ofType(many.events, 'session.meta').filter((e) => e.title).map((e) => [e.ref.sessionId, e.title])).toEqual([['codex:t000', 'First']]);
    expect(many.src.info().sessionCount).toBe(30);
    // 12 now; one after the other it was 18 for one thread and 228 for thirty
    expect(few).toBeGreaterThan(4);
    expect(few).toBeLessThanOrEqual(12);
    expect(lots).toBeLessThanOrEqual(few + 1);
  });

  it('switched off in the middle: it stops reading soon and says nothing any more', async () => {
    const { src, events } = open(home(30));
    let stopped: Promise<void> | undefined;
    const n = await rounds(
      () => src.start(),
      (r) => {
        if (r === 5) stopped = src.stop();
      }
    );
    await stopped;
    expect(n).toBeLessThanOrEqual(8);
    expect(events).toEqual([]);
  });
});
