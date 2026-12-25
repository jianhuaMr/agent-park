/**
 * Synthetic Claude Code sessions for the window tests: a transcript in the app's own config folder, line
 * by line, and what the hooks of precise mode would send. Placeholder texts and paths under /work only.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BASE_SETTINGS, expect, postJson, tempRoot, type LaunchedApp, type OfficeWindow } from './helpers';

/**
 * A folder for launchApp's `tmpDir` in which something was there before the app is started: its sessions go
 * to `claude`, and who has one sits at their place when the park opens.
 */
export function before(): { tmpDir: string; claude: string } {
  const tmpDir = tempRoot();
  mkdirSync(join(tmpDir, 'userData'), { recursive: true });
  writeFileSync(join(tmpDir, 'userData', 'settings.json'), JSON.stringify(BASE_SETTINGS));
  return { tmpDir, claude: join(tmpDir, 'claude') };
}

/** the n-th session of a test */
export const sessionId = (n: number): string => `7a0e5e55-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`;

export interface Session {
  id: string;
  cwd: string;
  /** one line of the transcript; `at`: epoch ms, now by default */
  line(rec: Record<string, unknown>, at?: number): void;
  /** the user hands over a task */
  ask(text: string, at?: number): void;
  /** a tool is called; with `result` it has already answered */
  call(name: string, input: Record<string, unknown>, result?: string, at?: number): void;
  /** the turn ends as it should */
  finish(text: string, at?: number): void;
}

export function session(configDir: string, id: string, cwd: string, facts: Record<string, unknown> = {}): Session {
  const dir = join(configDir, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  let n = 0;
  const line = (rec: Record<string, unknown>, at = Date.now()): void =>
    appendFileSync(file, `${JSON.stringify({ sessionId: id, cwd, version: '2.1.347', entrypoint: 'cli', uuid: `u-${(n += 1)}`, timestamp: new Date(at).toISOString(), ...facts, ...rec })}\n`);
  return {
    id,
    cwd,
    line,
    ask: (text, at) => line({ type: 'user', message: { role: 'user', content: text } }, at),
    call(name, input, result, at) {
      const call = `toolu_${id.slice(-4)}_${n}`;
      line({ type: 'assistant', message: { id: `msg_${call}`, role: 'assistant', model: 'claude-sonnet-4-5', content: [{ type: 'tool_use', id: call, name, input }] } }, at);
      if (result !== undefined) line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call, content: result }] } }, at);
    },
    finish(text, at) {
      line({ type: 'assistant', message: { id: `msg_end_${n}`, role: 'assistant', model: 'claude-sonnet-4-5', stop_reason: 'end_turn', content: [{ type: 'text', text }] } }, at);
      line({ type: 'system', subtype: 'stop_hook_summary', hookCount: 0, hookInfos: [], hookErrors: [], preventedContinuation: false, stopReason: '', hasOutput: false, level: 'suggestion' }, at);
    }
  };
}

/** Precise mode over http, installed into the config folder of the test; where the hooks report to. */
export async function hookUrl(app: LaunchedApp, page: Page): Promise<string> {
  const status = await page.evaluate(() => (globalThis as unknown as OfficeWindow).office.hooksInstall());
  expect(status).toMatchObject({ installed: true, serverRunning: true, transport: 'http' });
  const installed = JSON.parse(readFileSync(join(app.claudeConfigDir, 'settings.json'), 'utf8')) as { hooks: Record<string, Array<{ hooks: Array<{ url?: string }> }>> };
  const url = installed.hooks.SessionStart?.[0]?.hooks[0]?.url ?? '';
  expect(url).toMatch(/\/park-hooks\//);
  return url;
}

/** A session that waits, for certain, for permission to run a command (hooks only). */
export async function waitsForPermission(url: string, id: string, cwd: string): Promise<void> {
  const base = { session_id: id, transcript_path: `${cwd}/${id}.jsonl`, cwd };
  for (const body of [
    { hook_event_name: 'SessionStart', source: 'startup', model: 'claude-sonnet-4-5' },
    { hook_event_name: 'UserPromptSubmit', permission_mode: 'default', prompt: 'Placeholder task' },
    { hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Bash', tool_input: { command: 'make placeholder' }, tool_use_id: `toolu_${id.slice(-4)}` },
    { hook_event_name: 'Notification', message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' }
  ])
    expect((await postJson(url, { ...base, ...body })).status).toBe(200);
}
