/** Codex rollout lines -> normalized events. All records are hand-written, ids and texts neutral. */
import { describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@shared/events';
import { AgentRegistry } from '../../../src/main/core/model/registry';
import { CODEX_DIALECT } from '../../../src/main/core/sources/codex';
import { codexThread, createCodexContext, parseCodexLine, type CodexContext } from '../../../src/main/core/sources/codex/parser';
import { FakeClock, ofType } from './helpers';

const T0 = Date.parse('2026-01-05T10:00:00.000Z');
type Rec = Record<string, unknown>;

const line = (type: string, payload: Rec, s = 0): string => JSON.stringify({ timestamp: new Date(T0 + s * 1000).toISOString(), ordinal: s, type, payload });
const ev = (payload: Rec, s = 0): string => line('event_msg', payload, s);
const res = (payload: Rec, s = 0): string => line('response_item', payload, s);
const item = (it: Rec, s = 0): string => ev({ type: 'item_completed', thread_id: 'thread-1', turn_id: 't1', item: it, started_at_ms: T0 + s * 1000 - 500 }, s);
const meta = (over: Rec = {}): string =>
  line('session_meta', { id: 'thread-1', session_id: 'thread-1', cwd: '/work/demo', originator: 'codex_cli_rs', source: 'cli', thread_source: 'user', cli_version: '0.179.0', ...over });
const user = (text: string, s = 0): string => item({ type: 'UserMessage', id: `u${s}`, content: [{ type: 'text', text }] }, s);
const command = (id: string, cmd: string, s: number, over: Rec = {}): string =>
  item({ type: 'CommandExecution', id, command: ['pwsh', '-Command', cmd], status: 'completed', exit_code: 0, aggregated_output: 'ok', ...over }, s);
const started = (s = 0, trigger: string | null = 'composer'): string => ev({ type: 'task_started', turn_attribution: { turn_trigger: trigger } }, s);
const complete = (s: number, over: Rec = {}): string => ev({ type: 'task_complete', last_agent_message: null, ...over }, s);

function context(over: Rec = {}): CodexContext {
  const t = codexThread(meta(over));
  if (!t || t.kind === 'internal') throw new Error('not a session');
  return createCodexContext(t);
}
const parse = (lines: string[], c = context()): NormalizedEvent[] => lines.flatMap((l) => parseCodexLine(l, c));
const types = (es: NormalizedEvent[]): string[] => es.map((e) => e.type);

/** the park's own state machine on top */
function played(lines: string[], over: Rec = {}) {
  const clock = new FakeClock(T0);
  const reg = new AgentRegistry({ now: clock.now, locale: 'en', timers: { setTimeout: () => 0, clearTimeout: () => {} }, dialect: CODEX_DIALECT });
  reg.finishInitialLoad(T0);
  const c = context(over);
  const feed = (l: string): void => {
    for (const e of parseCodexLine(l, c)) {
      clock.t = Math.max(clock.t, e.at);
      reg.ingest(e);
    }
  };
  lines.forEach(feed);
  return { reg, clock, feed, agent: () => reg.get('codex:thread-1') };
}

describe('codexThread', () => {
  it('reads who a file belongs to', () => {
    expect(codexThread(meta({ git: { branch: 'main' } }))).toMatchObject({
      kind: 'main',
      ref: { sessionId: 'codex:thread-1' },
      meta: { cwd: '/work/demo', version: '0.179.0', entrypoint: 'codex-cli', gitBranch: 'main' },
      canAsk: true
    });
    expect(codexThread(meta({ source: 'exec', originator: 'codex_exec' }))).toMatchObject({ canAsk: false, meta: { entrypoint: 'codex-exec', permissionMode: 'never' } });
    expect(codexThread(meta({ source: 'vscode', originator: 'Codex Desktop' }))).toMatchObject({ meta: { entrypoint: 'codex-app' } });
    expect(codexThread(meta({ source: 'vscode', originator: 'orca_desktop' }))).toMatchObject({ meta: { entrypoint: 'codex-orca' } });
  });

  it('internal threads are nobody; spawned agents are helpers of their session', () => {
    expect(codexThread(meta({ source: { subagent: { other: 'guardian' } }, thread_source: 'guardian_review', parent_thread_id: 'p' }))).toEqual({ kind: 'internal' });
    expect(codexThread(meta({ source: { subagent: 'memory_consolidation' } }))).toEqual({ kind: 'internal' });
    const spawn = { subagent: { thread_spawn: { parent_thread_id: 'p', depth: 1, agent_path: '/root/check_totals', agent_role: 'worker' } } };
    expect(codexThread(meta({ source: spawn, session_id: 'root', parent_thread_id: 'p' }))).toMatchObject({
      kind: 'helper',
      ref: { sessionId: 'codex:root', subagentId: 'thread-1' },
      helper: { description: 'check_totals', subagentType: 'worker' }
    });
    expect(codexThread(meta({ source: spawn }), (id) => (id === 'p' ? 'top' : undefined))).toMatchObject({ ref: { sessionId: 'codex:top' } });
    expect(codexThread('{"type":"session_meta","payl')).toBeUndefined();
  });
});

describe('texts', () => {
  it('reports each message once, whatever forms it is recorded in, and never injected context', () => {
    const es = parse([
      started(),
      res({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }] }),
      user('# Context from my IDE setup:\n\n## Open tabs:\n- a.ts\n\n## My request for Codex:\nAdd a test', 1),
      item({ type: 'Reasoning', id: 'r', summary_text: ['**Planning**'] }, 2),
      res({ type: 'reasoning', summary: [{ type: 'summary_text', text: '**Planning**' }] }, 2),
      item({ type: 'AgentMessage', id: 'm', content: [{ type: 'Text', text: 'All good' }] }, 3),
      res({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'All good' }] }, 3),
      complete(4, { last_agent_message: 'All good' })
    ]);
    expect(ofType(es, 'user.prompt').map((e) => e.text)).toEqual(['Add a test']);
    expect(ofType(es, 'assistant.thinking').map((e) => e.text)).toEqual(['Planning']);
    expect(ofType(es, 'assistant.text').map((e) => e.text)).toEqual(['All good']);
    expect(es.at(-1)).toMatchObject({ type: 'turn.end', reason: 'end_turn', at: T0 + 4000 });
  });

  it('older files: events and response items', () => {
    const es = parse([
      started(),
      ev({ type: 'user_message', message: 'Hello' }, 1),
      ev({ type: 'agent_reasoning', text: 'Thinking' }, 2),
      ev({ type: 'agent_message', message: 'Hi' }, 3),
      res({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Hi' }] }, 3),
      complete(4, { last_agent_message: 'Hi' })
    ]);
    expect(types(es)).toEqual(['heartbeat', 'session.meta', 'user.prompt', 'assistant.thinking', 'assistant.text', 'turn.end']);
  });

  it('a turn the person did not start has no prompt of theirs', () => {
    const es = parse([started(0, 'automation'), user('Nightly check', 1)]);
    expect(types(es)).toEqual(['assistant.thinking', 'session.meta']);
  });
});

describe('turn ends', () => {
  it('error, interruption, records of another thread', () => {
    expect(parse([started(), complete(1, { error: { message: 'usage limit', codex_error_info: 'usage_limit_exceeded' } })]).at(-1)).toMatchObject({ type: 'turn.end', reason: 'error', error: 'usage limit' });
    expect(parse([started(), ev({ type: 'turn_aborted', reason: 'interrupted' }, 1)]).at(-1)).toMatchObject({ type: 'turn.end', reason: 'interrupted' });
    const twice = parse([started(), ev({ type: 'error', message: 'broken' }, 1), complete(2)]);
    expect(ofType(twice, 'turn.end').map((e) => e.reason)).toEqual(['error']);
    expect(parse([ev({ type: 'item_completed', thread_id: 'other', item: { type: 'UserMessage', id: 'u', content: [{ type: 'text', text: 'x' }] } })])).toEqual([]);
  });

  it('never throws; growth it cannot read is unknown', () => {
    const c = context();
    expect(parse(['{"type":', 'null', '{"type":"brand_new","payload":{}}', ev({ type: 'brand_new' }), res({ type: 'function_call' }), item({ type: 'FileChange' })], c)).toEqual([]);
    expect(c.unreadable).toBe(3);
  });
});

describe('calls', () => {
  const shell = (id: string, args: Rec, s: number): string => res({ type: 'function_call', name: 'exec_command', call_id: id, arguments: JSON.stringify(args) }, s);
  const out = (id: string, output: unknown, s: number): string => res({ type: 'function_call_output', call_id: id, output }, s);

  it('commands: start, result, failure, refusal', () => {
    const es = parse([shell('a', { cmd: 'npm test' }, 1), out('a', 'Wall time: 1 s\nProcess exited with code 0\nOutput:\nfine', 2), shell('b', { cmd: 'x' }, 3), out('b', 'Exit code: 2\nOutput:\nbad', 4), shell('c', { cmd: 'y' }, 5), out('c', 'exec command rejected by user', 6)]);
    expect(ofType(es, 'tool.start')[0]).toMatchObject({ toolUseId: 'a', name: 'Bash', input: { command: 'npm test' } });
    expect(ofType(es, 'tool.end').map((e) => [e.isError, e.denied ?? false])).toEqual([[false, false], [true, false], [true, true]]);
    expect(ofType(es, 'tool.end')[0]?.preview).toBe('fine');
  });

  it('a patch is one edit per file, with full paths', () => {
    const patch = '*** Begin Patch\n*** Add File: docs/new.md\n+x\n*** Update File: /abs/b.ts\n@@\n*** End Patch';
    const es = parse([res({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'p', input: patch }, 1), res({ type: 'custom_tool_call_output', call_id: 'p', output: 'Exit code: 0\nOutput:\nDone' }, 2)]);
    expect(ofType(es, 'tool.start').map((e) => [e.name, e.input])).toEqual([['Write', { file_path: '/work/demo/docs/new.md' }], ['Edit', { file_path: '/abs/b.ts' }]]);
    expect(ofType(es, 'tool.end').map((e) => e.isError)).toEqual([false, false]);
  });

  it('plan, MCP, web search', () => {
    const es = parse([
      res({ type: 'function_call', name: 'update_plan', call_id: 'a', arguments: JSON.stringify({ plan: [{ step: 'One', status: 'completed' }, { step: 'Two', status: 'in_progress' }] }) }, 1),
      res({ type: 'function_call', name: 'find', namespace: 'mcp__docs', call_id: 'b', arguments: '{"q":1}' }, 2),
      res({ type: 'web_search_call', id: 'w', status: 'completed', action: { type: 'search', query: 'weather' } }, 3)
    ]);
    expect(ofType(es, 'todos')[0]?.todos).toEqual([{ content: 'One', status: 'completed' }, { content: 'Two', status: 'in_progress' }]);
    expect(ofType(es, 'tool.start').map((e) => [e.name, e.input])).toEqual([['mcp__docs__find', { q: 1 }], ['WebSearch', { query: 'weather' }]]);
  });

  it('usage: cached input is not counted twice, nor are two record forms', () => {
    const u = { input_tokens: 100, cached_input_tokens: 80, output_tokens: 7, total_tokens: 107 };
    const count = ev({ type: 'token_count', info: { total_token_usage: u, last_token_usage: u } });
    const es = parse([line('token_usage_record', { thread_id: 'thread-1', response_id: 'r1', model: 'm', usage: u }), count]);
    expect(ofType(es, 'usage').map((e) => [e.messageId, e.usage])).toEqual([['r1', { input: 20, output: 7, cacheRead: 80, cacheWrite: 0 }]]);
    expect(new Set(ofType(parse([count, count]), 'usage').map((e) => e.messageId)).size).toBe(1);
  });
});

describe('scripts (code mode)', () => {
  const script = (js: string, s: number): string => res({ type: 'custom_tool_call', name: 'exec', call_id: 'x', input: js }, s);
  const out = (text: string, s: number): string => res({ type: 'custom_tool_call_output', call_id: 'x', output: [{ type: 'input_text', text }] }, s);

  it('counts what ran, once, and knows the real commands', () => {
    const p = played([started(), user('Go', 1), script('await run(list)', 2)]);
    expect(p.agent()).toMatchObject({ status: 'working', activity: 'running' });
    p.feed(command('e1', 'build --out /work/demo/report.csv', 3));
    expect(p.agent()?.activity).toBe('running'); // the script still runs
    p.feed(command('e2', 'check', 4, { status: 'failed', exit_code: 1 }));
    p.feed(out('Script completed\nWall time 2 s\nOutput:\n', 5));
    p.feed(complete(6, { last_agent_message: 'Done' }));
    expect(p.agent()).toMatchObject({ status: 'done', counters: { commands: 1, toolCalls: 2, errors: 1 } });
    // the first command replaced what the script's call was reported with
    const c = context();
    const es = parse([script('run()', 1), command('e1', 'real command', 2), out('Script completed\n', 3)], c);
    expect(ofType(es, 'tool.start')).toHaveLength(1);
    expect(ofType(es, 'tool.start')[0]?.input).toEqual({ command: 'real command' });
  });

  it('a yielded script goes on until a wait says it ended', () => {
    const wait = (id: string, s: number): string => res({ type: 'function_call', name: 'wait', call_id: id, arguments: '{"cell_id":"7"}' }, s);
    const waited = (id: string, text: string, s: number): string => res({ type: 'function_call_output', call_id: id, output: text }, s);
    const es = parse([script('tools.exec_command({cmd: "npm run \\"all\\""})', 1), out('Script running with cell ID 7\n', 2), wait('w1', 3), waited('w1', 'Script running with cell ID 7', 4), wait('w2', 5), waited('w2', 'Script completed\n', 6)]);
    expect(ofType(es, 'tool.start').map((e) => e.input)).toEqual([{ command: 'npm run "all"' }]);
    expect(ofType(es, 'tool.end').map((e) => e.at)).toEqual([T0 + 6000]);
  });

  it('claims an edit only when one was recorded', () => {
    const js = 'await tools.apply_patch("*** Begin Patch\\n*** Update File: a.ts\\n*** End Patch")';
    const change = item({ type: 'FileChange', id: 'f', status: 'completed', changes: { '/work/demo/a.ts': { type: 'update' }, '/work/demo/b.ts': { type: 'add' } } }, 2);
    const ok = parse([script(js, 1), change, out('Script completed\n', 3)]);
    expect(ofType(ok, 'tool.start').map((e) => [e.name, e.input])).toEqual([['Edit', { file_path: '/work/demo/a.ts' }], ['Write', { file_path: '/work/demo/b.ts' }]]);
    expect(ofType(ok, 'tool.end').every((e) => !e.isError)).toBe(true);
    expect(ofType(parse([script(js, 1), out('Script completed\n', 3)]), 'tool.end')[0]).toMatchObject({ isError: true, interrupted: true });
  });
});

describe('waiting', () => {
  const context1 = (policy: string, reviewer = 'user'): string => line('turn_context', { cwd: '/work/demo', model: 'm', approval_policy: policy, approvals_reviewer: reviewer });
  const escalated = res({ type: 'function_call', name: 'exec_command', call_id: 'a', arguments: JSON.stringify({ cmd: 'x', sandbox_permissions: 'require_escalated' }) }, 2);

  it('a call that asks to leave the sandbox may wait, never certainly', () => {
    const p = played([context1('on-request'), started(), user('Go', 1), escalated]);
    expect(p.agent()).toMatchObject({ status: 'waiting', waiting: { reason: 'permission', certain: false } });
    p.feed(res({ type: 'function_call_output', call_id: 'a', output: 'Exit code: 0\nOutput:\n' }, 3));
    expect(p.agent()?.status).toBe('working');
    for (const c of [context1('never'), context1('on-request', 'auto_review')]) expect(played([c, started(), user('Go', 1), escalated]).agent()?.status).toBe('working');
    expect(played([context1('on-request'), started(), user('Go', 1), escalated], { source: 'exec' }).agent()?.status).toBe('working');
  });

  it('a long silent command: guessed only when the thread may ask', () => {
    const silent = (policy: string, s: number): string | undefined => {
      const p = played([context1(policy), started(), user('Go', 1), res({ type: 'function_call', name: 'exec_command', call_id: 'a', arguments: '{"cmd":"x"}' }, 2)]);
      p.clock.advance(s * 1000);
      p.reg.tick();
      return p.agent()?.status;
    };
    expect([silent('never', 100), silent('untrusted', 10), silent('on-request', 10), silent('on-request', 60)]).toEqual(['working', 'waiting', 'working', 'waiting']);
  });

  it('a question on the screen is a certain wait until it is answered', () => {
    const p = played([started(), user('Go', 1), res({ type: 'function_call', name: 'request_user_input', call_id: 'q', arguments: JSON.stringify({ questions: [{ id: 'a', question: 'Which one?' }] }) }, 2)]);
    expect(p.agent()).toMatchObject({ status: 'waiting', waiting: { reason: 'question', certain: true, message: 'Which one?' } });
    p.feed(res({ type: 'function_call_output', call_id: 'q', output: '{"answers":{}}' }, 3));
    expect(p.agent()?.status).toBe('working');
  });

  it('a question asked on the side waits only once the turn stops without an answer', () => {
    const ask = res({ type: 'function_call', name: 'request_user_input_async', call_id: 'q', arguments: JSON.stringify({ questions: [{ title: 'Which one?' }] }) }, 2);
    const p = played([started(), user('Go', 1), ask]);
    expect(p.agent()?.status).toBe('working');
    p.feed(complete(3, { last_agent_message: 'Tell me' }));
    expect(p.agent()).toMatchObject({ status: 'waiting', waiting: { certain: true, message: 'Which one?' } });
    p.feed(started(9));
    p.feed(user('The first', 10));
    expect(p.agent()?.status).toBe('working');
    expect(played([started(), user('Go', 1), ask, user('The first', 3), complete(4)]).agent()?.status).toBe('done');
  });
});

it('the dialect speaks the names the parser uses', () => {
  const d = CODEX_DIALECT;
  expect(d.isEditTool('Write') && d.isDelegationTool('Agent') && d.isQuestionTool('AskUserQuestion') && d.mayAskPermission('Bash') && !d.mayAskPermission('Read')).toBe(true);
});
