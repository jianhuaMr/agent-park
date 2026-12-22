import { describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@shared/events';
import { createAgyContext, decodeArg, endTurn, mapTool, parseJson, parseStep, promptText } from '../../../src/main/core/sources/antigravity/parser';
import { args, CHILD, CONV, failure, model, result, system, user, type Step } from './antigravity.helpers';
import { ofType } from './helpers';

const T = Date.parse('2026-01-05T09:00:00Z');
const S = 1000;

function run(steps: Step[], ctx = createAgyContext(CONV)): NormalizedEvent[] {
  return steps.flatMap((s) => parseStep(parseJson(JSON.stringify(s)), ctx));
}

describe('antigravity parser', () => {
  it('a whole turn: prompt, tools, answer, end', () => {
    const es = run([
      user(0, T, 'Write the summary'),
      model(1, T + S, { thinking: 'Look first', calls: [['run_command', { CommandLine: 'make list', toolSummary: 'List the inputs' }], ['read_file', { Path: '/work/demo/a.md' }]] }),
      result(2, T + 2 * S),
      result(3, T + 2 * S),
      model(4, T + 5 * S, { text: 'All done.' })
    ]);
    expect(es.map((e) => e.type)).toEqual([
      'session.meta', 'user.prompt', 'session.meta', 'assistant.thinking', 'tool.start', 'tool.start', 'usage',
      'tool.end', 'tool.end', 'assistant.text', 'usage', 'turn.end'
    ]);
    expect(es.every((e) => e.ref.sessionId === `agy:${CONV}`)).toBe(true);
    expect(ofType(es, 'user.prompt')[0]!.text).toBe('Write the summary');
    expect(ofType(es, 'session.meta')[0]).toMatchObject({ entrypoint: 'agy-cli', firstPrompt: 'Write the summary' });
    const starts = ofType(es, 'tool.start');
    expect(starts[0]).toMatchObject({ name: 'Bash', input: { command: 'make list', description: 'List the inputs' } });
    expect(starts[1]).toMatchObject({ name: 'Read', input: { file_path: '/work/demo/a.md' } });
    const ends = ofType(es, 'tool.end');
    expect(ends.map((e) => e.toolUseId)).toEqual(starts.map((e) => e.toolUseId));
    expect(ends[0]).toMatchObject({ isError: false, preview: 'ok', at: T + 3 * S });
    expect(ofType(es, 'usage')[0]!.usage).toEqual({ input: 10, output: 5, cacheRead: 100, cacheWrite: 0 });
    expect(ofType(es, 'turn.end')[0]!.reason).toBe('end_turn');
    expect(es.every((e, i) => i === 0 || e.at >= es[i - 1]!.at)).toBe(true);
  });

  it('failed, refused, stopped and background calls', () => {
    const call = (i: number, r: Step): NormalizedEvent => ofType(run([model(i, T, { calls: [['run_command', { CommandLine: 'x' }]] }), r]), 'tool.end')[0]!;
    expect(call(1, result(2, T, 'no', { exit_code: 2 }))).toMatchObject({ isError: true });
    expect(call(1, result(2, T, 'no', { status: 'ERROR', error: 'file does not exist' }))).not.toHaveProperty('denied');
    expect(call(1, result(2, T, 'no', { status: 'ERROR', error: 'permission to run this was denied' }))).toMatchObject({ isError: true, denied: true });
    expect(call(1, result(2, T, '', { status: 'CANCELED' }))).toMatchObject({ interrupted: true });
    expect(call(1, result(2, T, 'Tool is running as a background task', { status: 'RUNNING' }))).toMatchObject({ isError: false });
  });

  it('an error message ends the turn only when nothing follows; a cancelled answer is an interruption', () => {
    const ctx = createAgyContext(CONV);
    expect(ofType(run([user(0, T, 'Go'), failure(1, T + S, 'model overloaded')], ctx), 'turn.end')).toEqual([]);
    expect(ctx.pendingEnd).toEqual({ reason: 'error', error: 'model overloaded' });
    const more = run([model(2, T + 9 * S, { text: 'Back again' })], ctx);
    expect(ofType(more, 'turn.end').map((e) => e.reason)).toEqual(['end_turn']);
    expect(ofType(run([model(1, T, { status: 'CANCELED' })]), 'turn.end')[0]!.reason).toBe('interrupted');
    expect(endTurn(ctx, 'error', 'x')).toMatchObject({ type: 'turn.end', reason: 'error', error: 'x' });
  });

  it('a question, a plan and a subagent use the names the core knows', () => {
    const ctx = createAgyContext(CONV);
    const es = run(
      [
        model(0, T, {
          calls: [
            ['ask_question', { questions: [{ question: 'Blue or green?', is_multi_select: false, options: ['Blue', 'Green'] }] }],
            ['update_steps', { steps: [{ title: 'One', status: 'done' }, { title: 'Two', status: 'in_progress' }, { title: 'Three', status: 'pending' }] }],
            ['invoke_subagent', { Role: 'Check numbers', TypeName: 'research', Prompt: 'Check' }]
          ]
        }),
        result(1, T),
        result(2, T),
        result(3, T, `Started conversation ${CHILD} (${CHILD}) for ${CONV}`)
      ],
      ctx
    );
    const starts = ofType(es, 'tool.start');
    expect(starts.map((s) => s.name)).toEqual(['AskUserQuestion', 'TodoWrite', 'Agent']);
    expect(starts[0]!.input).toMatchObject({ questions: [{ question: 'Blue or green?' }] });
    expect(ofType(es, 'todos')[0]!.todos.map((t) => t.status)).toEqual(['completed', 'in_progress', 'pending']);
    expect(ctx.children).toEqual([{ conversationId: CHILD, toolUseId: starts[2]!.toolUseId, description: 'Check numbers', subagentType: 'research' }]);
  });

  it('cut texts: whole prompts and commands as far as known, never half a path', () => {
    expect(promptText('<USER_REQUEST>\nFirst part\n<truncated 900 bytes>\nend</ADDITIONAL_METADATA>')).toBe('First part …');
    expect(decodeArg('"make a\\\\\n<truncated 900 bytes>\nb"')).toEqual({ value: 'make a\\', cut: true });
    expect(decodeArg('12')).toEqual({ value: 12, cut: false });
    expect(mapTool('edit_file', { Path: '"/work/de\n<truncated 9 bytes>\nx"' })).toEqual({ name: 'Edit', input: {} });
    expect(mapTool('write_file', args({ Path: '/work/demo/out.md', Content: 'x' }))).toEqual({ name: 'Write', input: { file_path: '/work/demo/out.md' } });
    expect(mapTool('some_new_tool', {}).name).toBe('some_new_tool');
  });

  it('lines it cannot read are no evidence of work, and nothing throws', () => {
    const ctx = createAgyContext(CONV);
    expect(parseStep(parseJson('{"half'), ctx)).toMatchObject([{ type: 'heartbeat', signal: 'unknown' }]);
    expect(run([{ step_index: 1, source: 'SYSTEM', type: 'NEW_KIND' }], ctx)).toMatchObject([{ type: 'heartbeat', signal: 'unknown' }]);
    expect(run([system(2, T)], ctx)).toMatchObject([{ type: 'heartbeat', signal: 'alive' }]);
    expect(run([{ step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', tool_calls: 'x', content: 5 }], ctx)).toMatchObject([{ type: 'turn.end' }]);
  });

  it('what a subagent is asked is not a prompt of the person', () => {
    const ctx = createAgyContext(CHILD, { ref: { sessionId: `agy:${CONV}`, subagentId: CHILD } });
    const es = run([user(0, T, 'Check')], ctx);
    expect(ofType(es, 'user.prompt')).toEqual([]);
    expect(ofType(es, 'session.meta')[0]!.firstPrompt).toBe('Check');
  });
});
