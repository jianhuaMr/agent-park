/**
 * Synthetic session files of Codex and the Antigravity CLI, as small as the park can read them.
 * Used by the unit tests and the e2e spec; nothing here comes from a real session.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const CODEX_THREAD = '0a000000-0000-7000-8000-000000000001';
export const AGY_CONVERSATION = '0b000000-0000-4000-8000-000000000002';

const lines = (recs: object[]): string => recs.map((r) => JSON.stringify(r)).join('\n') + '\n';
const iso = (ms: number): string => new Date(ms).toISOString();

/** A Codex session that has been asked something and runs a command. Returns the rollout file. */
export function writeCodexSession(codexHome: string, cwd: string, at = Date.now()): string {
  const d = new Date(at);
  const two = (n: number): string => String(n).padStart(2, '0');
  const file = join(codexHome, 'sessions', String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate()), `rollout-test-${CODEX_THREAD}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  const rec = (type: string, payload: object): object => ({ timestamp: iso(at), type, payload });
  writeFileSync(
    file,
    lines([
      rec('session_meta', { id: CODEX_THREAD, cwd, originator: 'codex_cli_rs', source: 'cli', cli_version: '0.0.0' }),
      rec('turn_context', { cwd, model: 'test-model', approval_policy: 'on-request' }),
      rec('event_msg', { type: 'task_started' }),
      rec('event_msg', { type: 'user_message', message: 'synthetic codex task' })
    ])
  );
  return file;
}

export function finishCodexTurn(file: string, at = Date.now()): void {
  appendFileSync(file, lines([{ timestamp: iso(at), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'synthetic codex answer' } }]));
}

/** An Antigravity conversation that has been asked something. Returns the steps file. */
export function writeAgySession(agyHome: string, cwd: string, at = Date.now()): string {
  const file = join(agyHome, 'brain', AGY_CONVERSATION, '.system_generated', 'logs', 'transcript_full.jsonl');
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(join(agyHome, 'cache'), { recursive: true });
  writeFileSync(join(agyHome, 'cache', 'last_conversations.json'), JSON.stringify({ [cwd]: AGY_CONVERSATION }));
  writeFileSync(
    file,
    lines([
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: iso(at),
        content: '<USER_REQUEST>\nsynthetic agy task\n</USER_REQUEST>'
      }
    ])
  );
  return file;
}

export function finishAgyTurn(file: string, at = Date.now()): void {
  appendFileSync(
    file,
    lines([{ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: iso(at), content: 'synthetic agy answer', model: 'test-model' }])
  );
}
