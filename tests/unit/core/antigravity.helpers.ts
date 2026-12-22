/** Hand-written Antigravity CLI conversations (invented content, neutral ids). */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONV = '11111111-1111-4111-8111-111111111111';
export const CHILD = '22222222-2222-4222-8222-222222222222';

export type Step = Record<string, unknown> & { step_index: number };
const iso = (at: number): string => new Date(at).toISOString();
/** arguments as agy writes them: every value is JSON in a string */
export const args = (o: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));

export const user = (i: number, at: number, text: string): Step => ({
  step_index: i,
  source: 'USER_EXPLICIT',
  type: 'USER_INPUT',
  status: 'DONE',
  created_at: iso(at),
  content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x\n</ADDITIONAL_METADATA>`
});
export const model = (i: number, at: number, o: { text?: string; thinking?: string; calls?: [string, Record<string, unknown>][]; status?: string }): Step => ({
  step_index: i,
  source: 'MODEL',
  type: 'PLANNER_RESPONSE',
  status: o.status ?? 'DONE',
  created_at: iso(at),
  model: 'test-model-high',
  input_tokens: 10,
  output_tokens: 5,
  cache_read_tokens: 100,
  ...(o.text ? { content: o.text } : {}),
  ...(o.thinking ? { thinking: o.thinking } : {}),
  ...(o.calls ? { tool_calls: o.calls.map(([name, a]) => ({ name, args: args(a) })) } : {})
});
export const result = (i: number, at: number, text = 'ok', o: Record<string, unknown> = {}): Step => ({
  step_index: i,
  source: 'MODEL',
  type: 'GENERIC',
  status: 'DONE',
  created_at: iso(at),
  content: `Created At: ${iso(at)}\nCompleted At: ${iso(at + 1000)}\n\n${text}`,
  ...o
});
export const system = (i: number, at: number, text = 'note'): Step => ({ step_index: i, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', created_at: iso(at), content: text });
export const failure = (i: number, at: number, error: string): Step => ({ step_index: i, source: 'SYSTEM', type: 'ERROR_MESSAGE', status: 'DONE', created_at: iso(at), error });

export const toLines = (steps: Step[]): string => steps.map((s) => JSON.stringify(s) + '\n').join('');

export function logPath(home: string, id: string, file = 'transcript_full.jsonl'): string {
  return join(home, 'brain', id, '.system_generated', 'logs', file);
}
export function writeSteps(home: string, id: string, steps: Step[], file?: string): string {
  const p = logPath(home, id, file);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, toLines(steps));
  return p;
}
export function addSteps(home: string, id: string, steps: Step[]): void {
  appendFileSync(logPath(home, id), toLines(steps));
}
