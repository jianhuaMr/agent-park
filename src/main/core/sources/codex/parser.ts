/**
 * Codex rollout (jsonl) line parser -> NormalizedEvent[]. Pure (no IO); `parseCodexLine` never throws.
 *
 * One file is one thread; every Codex front end (CLI, `codex exec`, desktop app) writes the same
 * records: `{ timestamp, type, payload }` (checked against codex-cli 0.177 - 0.179).
 *
 *   session_meta        the thread: id, cwd, version, front end, parent of a spawned agent
 *   turn_context        cwd, model, approval policy of the turn
 *   event_msg           task_started / task_complete / turn_aborted, item_completed (what happened)
 *   response_item       what the model was sent and answered; a tool call is written here when it
 *                       starts, its output when it ends
 *   token_usage_record  usage of one model response
 *
 * The same thing is often recorded twice (an item and a response item; older versions: an event
 * and a response item): texts are matched within the turn, calls by id.
 *
 * Code mode: the model calls one tool, `exec`, with a script that runs commands, edits and MCP
 * calls. The call is shown as one command while the script runs; the items completed meanwhile say
 * what it really did. Its first command takes the place of the call itself, so commands are
 * counted once.
 *
 * Approval requests are not recorded. What is: whether the thread may ask at all, whether a call
 * asked to leave the sandbox (a possible wait, never a certain one), and a refusal afterwards.
 */
import type { AgentRef, HeartbeatSignal, NormalizedEvent, NormalizedEventBody } from '@shared/events';
import type { TodoItem, TokenUsage } from '@shared/types';

export const CODEX_PREFIX = 'codex:';

type Rec = Record<string, unknown>;
type Body<T extends NormalizedEventBody['type']> = Extract<NormalizedEventBody, { type: T }>;

/* ------------------------------------- the thread ------------------------------------- */

export type CodexThread =
  /** a session of the person, or an agent one of them spawned */
  | { kind: 'main' | 'helper'; id: string; ref: AgentRef; meta: Body<'session.meta'>; helper?: Body<'subagent.meta'>; canAsk: boolean }
  /** Codex's own housekeeping (approval reviewers, memory, compaction): nobody */
  | { kind: 'internal' };

/**
 * Who a rollout file belongs to, from its first line. Undefined: not a (complete) session_meta.
 * `rootOf` finds the session of a parent thread that is itself a spawned agent.
 */
export function codexThread(firstLine: string, rootOf: (threadId: string) => string | undefined = () => undefined): CodexThread | undefined {
  let rec: unknown;
  try {
    rec = JSON.parse(firstLine);
  } catch {
    return undefined;
  }
  if (!isRec(rec) || rec.type !== 'session_meta' || !isRec(rec.payload)) return undefined;
  const p = rec.payload;
  const id = str(p.id);
  if (!id) return undefined;

  const source = p.source;
  const sub = isRec(source) ? source.subagent : undefined;
  if (p.thread_source === 'guardian_review' || p.thread_source === 'memory_consolidation' || (isRec(source) && source.internal !== undefined)) {
    return { kind: 'internal' };
  }
  const entrypoint = entrypointOf(str(p.originator), source);
  const meta: Body<'session.meta'> = { type: 'session.meta', entrypoint };
  const cwd = str(p.cwd);
  if (cwd) meta.cwd = cwd;
  const version = str(p.cli_version);
  if (version) meta.version = version;
  const branch = isRec(p.git) ? str(p.git.branch) : undefined;
  if (branch) meta.gitBranch = branch;
  // `codex exec` has nobody to ask: it refuses approval requests itself
  const canAsk = source !== 'exec';
  if (!canAsk) meta.permissionMode = 'never';

  if (sub === undefined) return { kind: 'main', id, ref: { sessionId: CODEX_PREFIX + id }, meta, canAsk };

  const spawn = isRec(sub) && isRec(sub.thread_spawn) ? sub.thread_spawn : undefined;
  if (!spawn && sub !== 'review') return { kind: 'internal' };
  const parent = str(p.parent_thread_id) ?? (spawn ? str(spawn.parent_thread_id) : undefined);
  if (!parent) return { kind: 'internal' };
  const session = str(p.session_id);
  const root = session && session !== id ? session : (rootOf(parent) ?? parent);
  const helper: Body<'subagent.meta'> = { type: 'subagent.meta' };
  const task = spawn ? str(spawn.agent_path)?.split('/').filter(Boolean).pop() : 'review';
  const description = task ?? (spawn ? str(spawn.agent_nickname) : undefined);
  if (description) helper.description = description;
  const role = spawn ? str(spawn.agent_role) : 'review';
  if (role) helper.subagentType = role;
  return { kind: 'helper', id, ref: { sessionId: CODEX_PREFIX + root, subagentId: id }, meta, helper, canAsk };
}

function entrypointOf(originator: string | undefined, source: unknown): string {
  if (source === 'exec' || originator === 'codex_exec') return 'codex-exec';
  if (originator === 'codex_vscode') return 'codex-vscode';
  if (originator === 'orca_desktop') return 'codex-orca'; // another program's window, not the Codex app
  // `vscode` is what every client of the app server reports, the desktop app included
  if (source === 'vscode' || (originator && /desktop/i.test(originator))) return 'codex-app';
  return 'codex-cli';
}

/* ------------------------------------- the context ------------------------------------ */

/** a call that has started and not ended */
interface OpenCall {
  id: string;
  name: string;
  /** the object the tool.start event carries */
  input: Rec;
  /** further tool ids of the same call (a patch of several files) */
  more: string[];
  /** a code-mode script */
  script: boolean;
  /** the item that takes the place of a script's call */
  result?: { isError: boolean; denied: boolean; preview?: string };
}

export interface CodexContext {
  readonly thread: Exclude<CodexThread, { kind: 'internal' }>;
  historical: boolean;
  lastAt: number;
  /** last reported values */
  meta: { cwd?: string; model?: string; permissionMode?: string; firstPrompt?: boolean };
  open: Map<string, OpenCall>;
  /** running script cells (`exec` yielded): cell id -> call id */
  cells: Map<string, string>;
  /** `wait` calls: call id -> cell id */
  waits: Map<string, string>;
  /** texts of this turn -> the record form that reported them */
  said: Map<string, string>;
  /** the file has item_completed records / token_usage_record records: older forms repeat them */
  items: boolean;
  usageRecords: boolean;
  /** the current turn was not started by the person */
  automatic: boolean;
  /** a question the thread asked without stopping; unanswered when its turn ends, it waits */
  asked?: string;
  /** an error was reported for this turn: its completion is not a success */
  failed: boolean;
  /** diagnostics (what growth without events means) */
  lines: number;
  unreadable: number;
}

export function createCodexContext(thread: CodexContext['thread'], opts: { historical?: boolean; at?: number } = {}): CodexContext {
  const c: CodexContext = {
    thread,
    historical: opts.historical === true,
    lastAt: opts.at ?? 0,
    meta: {},
    open: new Map(),
    cells: new Map(),
    waits: new Map(),
    said: new Map(),
    items: false,
    usageRecords: false,
    automatic: false,
    failed: false,
    lines: 0,
    unreadable: 0
  };
  if (thread.meta.cwd) c.meta.cwd = thread.meta.cwd;
  if (thread.meta.permissionMode) c.meta.permissionMode = thread.meta.permissionMode;
  return c;
}

/** What growth without any event says (docs/STATE-TABLE.md rows `alive` / `unknown`). */
export function codexGrowthSignal(c: CodexContext, before: { lines: number; unreadable: number }): HeartbeatSignal {
  const lines = c.lines - before.lines;
  return lines > 0 && c.unreadable - before.unreadable >= lines ? 'unknown' : 'alive';
}

/* -------------------------------------- the lines ------------------------------------- */

/** big records without anything to show: recognised without parsing them */
const QUIET_LINE = /^.{0,120}?"type":"(?:world_state|additional_tools)"/;
const KNOWN_TYPES = new Set(['session_meta', 'turn_context', 'event_msg', 'response_item', 'compacted', 'token_usage_record']);

export function parseCodexLine(line: string, c: CodexContext): NormalizedEvent[] {
  if (!line.trim()) return [];
  c.lines++;
  if (QUIET_LINE.test(line)) return [];
  const out: NormalizedEvent[] = [];
  try {
    const rec: unknown = JSON.parse(line);
    if (!isRec(rec) || typeof rec.type !== 'string' || !KNOWN_TYPES.has(rec.type)) {
      c.unreadable++;
      return [];
    }
    const t = typeof rec.timestamp === 'string' ? Date.parse(rec.timestamp) : Number.NaN;
    if (Number.isFinite(t)) c.lastAt = t;
    const em = new Emitter(c, c.lastAt, out);
    const p = isRec(rec.payload) ? rec.payload : {};
    // a forked thread carries records of the thread it came from
    if (typeof p.thread_id === 'string' && p.thread_id !== c.thread.id) return [];
    switch (rec.type) {
      case 'turn_context':
        settings(p, c, em);
        break;
      case 'event_msg':
        eventMsg(p, c, em);
        break;
      case 'response_item':
        responseItem(p, c, em);
        break;
      case 'token_usage_record':
        c.usageRecords = true;
        usage(str(p.response_id), p.usage, str(p.model), em);
        break;
      case 'compacted':
        em.push({ type: 'heartbeat', signal: 'progress' });
        break;
      default:
        break; // session_meta: read once, by codexThread
    }
  } catch {
    c.unreadable++;
  }
  return out;
}

class Emitter {
  constructor(
    private readonly c: CodexContext,
    readonly at: number,
    private readonly out: NormalizedEvent[]
  ) {}
  push(body: NormalizedEventBody, at = this.at): void {
    const e = { ...body, ref: { ...this.c.thread.ref }, at, source: 'transcript' } as NormalizedEvent;
    if (this.c.historical) e.historical = true;
    this.out.push(e);
  }
}

function settings(p: Rec, c: CodexContext, em: Emitter): void {
  const body: Body<'session.meta'> = { type: 'session.meta' };
  let changed = false;
  const set = (key: 'cwd' | 'model' | 'permissionMode', v: string | undefined): void => {
    if (!v || c.meta[key] === v) return;
    c.meta[key] = v;
    body[key] = v;
    changed = true;
  };
  set('cwd', str(p.cwd));
  set('model', str(p.model));
  if (c.thread.canAsk && p.approval_policy !== undefined) {
    const policy = str(p.approval_policy) ?? 'granular';
    const reviewer = str(p.approvals_reviewer);
    set('permissionMode', policy !== 'never' && reviewer && reviewer !== 'user' ? `${policy}:${reviewer}` : policy);
  }
  if (changed) em.push(body);
}

/** turns nobody typed: automations, goals, messages of other agents (unknown values: the person) */
const AUTOMATIC_TRIGGER = /automation|heartbeat|schedul|goal|agent|system|timer|review/i;

function eventMsg(p: Rec, c: CodexContext, em: Emitter): void {
  switch (p.type) {
    case 'task_started':
    case 'turn_started': {
      const trigger = isRec(p.turn_attribution) ? str(p.turn_attribution.turn_trigger) : undefined;
      c.automatic = trigger !== undefined && AUTOMATIC_TRIGGER.test(trigger);
      newTurn(c);
      // the prompt of a person follows and opens the turn; nothing else would for a helper
      if (c.automatic || c.thread.kind === 'helper') em.push({ type: 'assistant.thinking' });
      else em.push({ type: 'heartbeat', signal: 'progress' });
      break;
    }
    case 'task_complete':
    case 'turn_complete': {
      const last = str(p.last_agent_message);
      if (last) say(last, 'complete', c, em);
      const err = isRec(p.error) ? p.error : undefined;
      if (err) endTurn('error', c, em, str(err.message));
      else if (!c.failed) endTurn('end_turn', c, em);
      newTurn(c);
      break;
    }
    case 'turn_aborted':
      if (!c.failed) endTurn(p.reason === 'review_ended' ? 'end_turn' : p.reason === 'budget_limited' ? 'other' : 'interrupted', c, em);
      newTurn(c);
      break;
    case 'error':
      endTurn('error', c, em, str(p.message));
      c.failed = true;
      break;
    case 'stream_error':
    case 'context_compacted':
      em.push({ type: 'heartbeat', signal: 'progress' });
      break;
    case 'thread_settings_applied':
      if (isRec(p.thread_settings)) settings(p.thread_settings, c, em);
      break;
    case 'item_completed':
      if (isRec(p.item)) {
        c.items = true;
        item(p.item, num(p.started_at_ms), c, em);
      }
      break;
    // older forms of the items
    case 'user_message':
      if (!c.items) prompt(str(p.message), c, em);
      break;
    case 'agent_message':
      if (!c.items) say(str(p.message), 'event', c, em);
      break;
    case 'agent_reasoning':
      if (!c.items) think(str(p.text), 'event', c, em);
      break;
    case 'plan_update':
      todos(p.plan, em);
      break;
    case 'token_count': {
      if (c.usageRecords || !isRec(p.info) || !isRec(p.info.total_token_usage)) break;
      // the same count is written again when only the limits changed: its running total names it
      usage(`count-${num(p.info.total_token_usage.total_tokens) ?? 0}`, p.info.last_token_usage, undefined, em);
      break;
    }
    default:
      break;
  }
}

function newTurn(c: CodexContext): void {
  c.said.clear();
  c.open.clear();
  c.cells.clear();
  c.waits.clear();
  c.failed = false;
}

function endTurn(reason: Body<'turn.end'>['reason'], c: CodexContext, em: Emitter, error?: string): void {
  const question = c.asked;
  c.asked = undefined;
  if (reason === 'end_turn' && question !== undefined) {
    // it stopped with its question on the screen: the next move is the person's
    em.push({ type: 'waiting', reason: 'question', certain: true, message: question });
    return;
  }
  em.push(reason === 'error' ? { type: 'turn.end', reason, error: oneLine(error ?? 'Error', 300) } : { type: 'turn.end', reason });
}

/* --------------------------------------- texts ---------------------------------------- */

/** the same text in another record form is the same message */
function repeated(text: string, form: string, c: CodexContext): boolean {
  const first = c.said.get(text);
  if (first === undefined) c.said.set(text, form);
  return first !== undefined && first !== form;
}

function say(raw: string | undefined, form: string, c: CodexContext, em: Emitter): void {
  const text = raw?.trim();
  if (text && !repeated(text, form, c)) em.push({ type: 'assistant.text', text });
}

function think(raw: string | undefined, form: string, c: CodexContext, em: Emitter): void {
  // summaries are markdown with a bold headline
  const text = raw ? oneLine(raw.replace(/\*\*/g, ''), 1000) : '';
  if (!text) em.push({ type: 'assistant.thinking' });
  else if (!repeated(text, form, c)) em.push({ type: 'assistant.thinking', text });
}

/** context the app or an IDE puts in front of what was typed */
const REQUEST_MARK = /^#+ My request for Codex:?[ \t]*$/im;
const INJECTED = /^\s*(?:<(?:environment_context|user_instructions|turn_aborted|subagent_notification|skill|INSTRUCTIONS)\b|# AGENTS\.md instructions)/;

function prompt(raw: string | undefined, c: CodexContext, em: Emitter): void {
  if (!raw || INJECTED.test(raw)) return;
  const mark = REQUEST_MARK.exec(raw);
  const text = (mark ? raw.slice(mark.index + mark[0].length) : raw).trim();
  if (!text) return;
  if (!c.meta.firstPrompt) {
    c.meta.firstPrompt = true;
    em.push({ type: 'session.meta', firstPrompt: text.slice(0, 500) });
  }
  // a helper's task and an automation's text were not typed by the person
  if (c.thread.kind === 'helper' || c.automatic) return;
  c.asked = undefined;
  em.push({ type: 'user.prompt', text });
}

function textsOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (typeof b === 'string' ? b : isRec(b) && typeof b.text === 'string' ? b.text : '')).filter(Boolean).join('\n');
}

/* ------------------------------------ completed items --------------------------------- */

function item(it: Rec, startedAt: number | undefined, c: CodexContext, em: Emitter): void {
  const id = str(it.id) ?? `${em.at}-${c.lines}`;
  const failed = it.status === 'failed';
  const denied = it.status === 'declined';
  switch (it.type) {
    case 'UserMessage':
      prompt(textsOf(it.content), c, em);
      break;
    case 'AgentMessage':
      say(textsOf(it.content), 'item', c, em);
      break;
    case 'Reasoning':
      think(textsOf(it.summary_text), 'item', c, em);
      break;
    case 'ContextCompaction':
      em.push({ type: 'heartbeat', signal: 'progress' });
      break;
    case 'CommandExecution': {
      const exit = typeof it.exit_code === 'number' ? it.exit_code : 0;
      done(id, 'Bash', { command: commandText(it.command) }, failed || exit !== 0, denied, str(it.aggregated_output), startedAt, c, em);
      break;
    }
    case 'FileChange': {
      const changes = isRec(it.changes) ? Object.entries(it.changes) : [];
      changes.forEach(([path, change], i) => {
        const add = isRec(change) && change.type === 'add';
        done(i ? `${id}#${i}` : id, add ? 'Write' : 'Edit', { file_path: absolute(path, c) }, failed, denied, undefined, startedAt, c, em);
      });
      break;
    }
    case 'McpToolCall': {
      const bad = failed || (isRec(it.result) && it.result.isError === true);
      done(id, `mcp__${str(it.server) ?? 'mcp'}__${str(it.tool) ?? 'tool'}`, it.arguments, bad, denied, undefined, startedAt, c, em);
      break;
    }
    case 'ImageView':
      done(id, 'Read', { file_path: absolute(str(it.path) ?? '', c) }, failed, denied, undefined, startedAt, c, em);
      break;
    case 'WebSearch':
    case 'Extension': {
      if (it.type === 'Extension' && it.kind !== 'web.search') break;
      const [name, input] = webCall(it.action, str(it.query));
      done(id, name, input, failed, denied, undefined, startedAt, c, em);
      break;
    }
    default:
      break; // agents' messages, plans, ...: the calls that made them are shown
  }
}

/** Something a call did has completed. */
function done(
  id: string,
  name: string,
  input: unknown,
  isError: boolean,
  denied: boolean,
  output: string | undefined,
  startedAt: number | undefined,
  c: CodexContext,
  em: Emitter
): void {
  const result: NonNullable<OpenCall['result']> = { isError: isError || denied, denied };
  const preview = output ? oneLine(output, 200) : '';
  if (preview) result.preview = preview;

  const own = c.open.get(id);
  if (own) {
    own.result = result; // its output ends it
    return;
  }
  for (const call of c.open.values()) {
    if (!call.script || call.result) continue;
    if (call.name !== name && !(isEdit(call.name) && isEdit(name))) continue;
    // the first such thing a running script does is what its call stands for. The call has been
    // reported already; its input object is shared with that event and learns the real target here,
    // before the end is reported, so that the result is known by the right command / file
    Object.assign(call.input, input);
    call.result = result;
    return;
  }
  em.push({ type: 'tool.start', toolUseId: id, name, input: input ?? {} }, startedAt !== undefined ? Math.min(startedAt, em.at) : em.at);
  em.push(endBody(id, result));
}

const isEdit = (name: string): boolean => name === 'Edit' || name === 'Write';

function endBody(toolUseId: string, r: NonNullable<OpenCall['result']>): Body<'tool.end'> {
  const b: Body<'tool.end'> = { type: 'tool.end', toolUseId, isError: r.isError };
  if (r.denied) b.denied = true;
  if (r.preview) b.preview = r.preview;
  return b;
}

/* ----------------------------------- calls and outputs --------------------------------- */

function responseItem(p: Rec, c: CodexContext, em: Emitter): void {
  switch (p.type) {
    case 'message':
      // user messages here also carry injected context: prompts come from the items / events
      if (p.role === 'assistant') say(textsOf(p.content), 'response', c, em);
      break;
    case 'reasoning':
      if (!c.items) think(textsOf(p.summary), 'response', c, em);
      break;
    case 'function_call':
    case 'custom_tool_call':
    case 'local_shell_call':
      call(p, c, em);
      break;
    case 'function_call_output':
    case 'custom_tool_call_output':
      output(p, c, em);
      break;
    case 'web_search_call': {
      if (c.items) break;
      const id = str(p.id) ?? `web-${em.at}-${c.lines}`;
      const [name, input] = webCall(p.action, undefined);
      em.push({ type: 'tool.start', toolUseId: id, name, input });
      em.push({ type: 'tool.end', toolUseId: id, isError: p.status === 'failed' });
      break;
    }
    default:
      break;
  }
}

function call(p: Rec, c: CodexContext, em: Emitter): void {
  const id = str(p.call_id) ?? str(p.id);
  if (!id) return;
  const custom = p.type === 'custom_tool_call';
  const raw = custom ? (str(p.input) ?? '') : (str(p.arguments) ?? '');
  const args = custom ? {} : p.type === 'local_shell_call' ? (isRec(p.action) ? p.action : {}) : json(raw);
  const ns = str(p.namespace);
  const fn = p.type === 'local_shell_call' ? 'shell' : (str(p.name) ?? 'tool');
  const start = (name: string, input: Rec, script = false): OpenCall => {
    const o: OpenCall = { id, name, input, more: [], script };
    c.open.set(id, o);
    em.push({ type: 'tool.start', toolUseId: id, name, input });
    return o;
  };

  if (ns?.startsWith('mcp__')) {
    start(`${ns.replace(/_+$/, '')}__${fn}`, args);
    return;
  }
  switch (fn) {
    case 'exec': {
      if (!custom) break;
      const [name, input] = scriptCall(raw, c);
      start(name, input, true);
      if (/require_escalated/.test(raw)) mayWait(c, em);
      return;
    }
    case 'wait': {
      const cell = str(args.cell_id) ?? (typeof args.cell_id === 'number' ? String(args.cell_id) : undefined);
      if (cell) c.waits.set(id, cell);
      return; // the script it waits for is what is shown
    }
    case 'shell':
    case 'shell_command':
    case 'exec_command':
    case 'container.exec': {
      const command = commandText(args.cmd ?? args.command);
      const files = /^\s*apply_patch\b/.test(command) ? patchFiles(command, c) : [];
      if (files.length) patch(files, start, em);
      else {
        const input: Rec = { command };
        const why = str(args.justification);
        if (why) input.description = why;
        start('Bash', input);
      }
      if (args.sandbox_permissions === 'require_escalated' || args.with_escalated_permissions === true) mayWait(c, em);
      return;
    }
    case 'apply_patch':
      patch(patchFiles(custom ? raw : (str(args.input) ?? raw), c), start, em);
      return;
    case 'update_plan':
      todos(args.plan, em);
      return;
    case 'view_image':
      start('Read', { file_path: absolute(str(args.path) ?? '', c) });
      return;
    case 'request_user_input':
      start('AskUserQuestion', { questions: questions(args.questions) });
      return;
    case 'request_user_input_async':
      // it goes on working; only an unanswered question at the end of the turn is a wait
      c.asked = questions(args.questions)[0]?.question ?? '';
      return;
    case 'send_message_to_user_async':
      return; // the message itself is an item
    case 'spawn_agent': {
      const input: Rec = {};
      const task = str(args.task_name) ?? str(args.agent_type);
      if (task) input.description = task;
      const type = str(args.agent_type);
      if (type) input.subagent_type = type;
      start('Agent', input);
      return;
    }
    default:
      break;
  }
  start(fn, args);
}

/** The call asked to leave the sandbox: someone decides, possibly the person (never certain). */
function mayWait(c: CodexContext, em: Emitter): void {
  const mode = c.meta.permissionMode;
  if (!mode || mode === 'never' || mode.includes(':')) return; // nobody / a reviewer decides
  em.push({ type: 'waiting', reason: 'permission', certain: false });
}

function patch(files: { name: string; path: string }[], start: (name: string, input: Rec) => OpenCall, em: Emitter): void {
  const [first, ...rest] = files;
  const o = start(first?.name ?? 'Edit', first ? { file_path: first.path } : {});
  rest.forEach((f, i) => {
    const id = `${o.id}#${i + 1}`;
    o.more.push(id);
    em.push({ type: 'tool.start', toolUseId: id, name: f.name, input: { file_path: f.path } });
  });
}

const PATCH_FILE = /^\*\*\* (Add|Update|Delete) File: (.+?)\s*$/gm;

function patchFiles(text: string, c: CodexContext): { name: string; path: string }[] {
  return [...text.matchAll(PATCH_FILE)].map((m) => ({ name: m[1] === 'Add' ? 'Write' : 'Edit', path: absolute(m[2] ?? '', c) }));
}

/** What a code-mode script is shown as while it runs: its first tool when the text names it. */
function scriptCall(js: string, c: CodexContext): [string, Rec] {
  const tool = /\btools\.([A-Za-z_]\w*)/.exec(js)?.[1];
  if (tool === 'apply_patch') {
    const f = patchFiles(js.replace(/\\n/g, '\n'), c)[0];
    return ['Edit', f ? { file_path: f.path } : {}];
  }
  if (tool === 'view_image') return ['Read', {}];
  if (tool === 'web__run') return ['WebSearch', {}];
  if (tool?.startsWith('mcp__')) return [tool, {}];
  const command = literal(/\b(?:cmd|command)["']?\s*:\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.)*`)/.exec(js)?.[1]);
  return ['Bash', command ? { command } : {}];
}

function literal(src: string | undefined): string | undefined {
  if (!src) return undefined;
  const body = src.slice(1, -1);
  return body.replace(/\\(.)/gs, (_, ch: string) => (ch === 'n' ? '\n' : ch === 't' ? '\t' : ch)) || undefined;
}

function output(p: Rec, c: CodexContext, em: Emitter): void {
  const id = str(p.call_id);
  if (!id) return;
  const raw = isRec(p.output) ? (p.output.content ?? p.output.body) : p.output;
  const text = textsOf(raw);
  const cell = c.waits.get(id);
  c.waits.delete(id);
  const o = c.open.get(cell !== undefined ? (c.cells.get(cell) ?? '') : id);
  if (!o) return;

  const running = o.script ? /^Script running with cell ID (\S+)/.exec(text)?.[1] : undefined;
  if (running) {
    c.cells.set(running, o.id); // it goes on: `wait` calls follow it
    return;
  }
  c.open.delete(o.id);
  if (cell !== undefined) c.cells.delete(cell);

  const head = text.slice(0, 400);
  if (/\baborted by user\b/.test(head) || /^aborted\b/.test(head)) {
    for (const t of [o.id, ...o.more]) em.push({ type: 'tool.end', toolUseId: t, isError: true, interrupted: true });
    return;
  }
  let r = o.result;
  if (!r) {
    if (o.script && isEdit(o.name)) {
      // no edit was recorded: nothing is known to have changed
      em.push({ type: 'tool.end', toolUseId: o.id, isError: true, interrupted: true });
      return;
    }
    const denied = /\brejected by user\b/.test(head);
    r = { isError: denied || failedOutput(text, p.output), denied };
    const preview = oneLine(text.replace(/^[\s\S]{0,300}?\bOutput:\s*\n/, ''), 200);
    if (preview) r.preview = preview;
  }
  for (const t of [o.id, ...o.more]) em.push(endBody(t, r));
}

function failedOutput(text: string, raw: unknown): boolean {
  if (isRec(raw) && raw.success === false) return true;
  if (/^Script failed\b/.test(text)) return true;
  const code = /^(?:[\s\S]{0,300}?\n)?(?:Exit code: |Process exited with code )(-?\d+)/.exec(text.slice(0, 400))?.[1] ?? /"metadata":\{"exit_code":(-?\d+)/.exec(text.slice(-200))?.[1];
  return code !== undefined && Number(code) !== 0;
}

/* --------------------------------------- pieces --------------------------------------- */

function webCall(action: unknown, query: string | undefined): [string, Rec] {
  const a = isRec(action) ? action : {};
  const url = str(a.url);
  if (url) return ['WebFetch', { url }];
  const q = str(a.query) ?? query;
  return ['WebSearch', q ? { query: q } : {}];
}

function questions(v: unknown): { question: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((q) => {
    const question = isRec(q) ? (str(q.question) ?? str(q.title)) : undefined;
    return question ? [{ question }] : [];
  });
}

function todos(plan: unknown, em: Emitter): void {
  if (!Array.isArray(plan)) return;
  const list: TodoItem[] = [];
  for (const s of plan) {
    if (!isRec(s) || typeof s.step !== 'string') continue;
    list.push({ content: s.step, status: s.status === 'in_progress' || s.status === 'completed' ? s.status : 'pending' });
  }
  em.push({ type: 'todos', todos: list });
}

function usage(id: string | undefined, u: unknown, model: string | undefined, em: Emitter): void {
  if (!id || !isRec(u)) return;
  const n = (k: string): number => num(u[k]) ?? 0;
  const cacheRead = n('cached_input_tokens');
  const cacheWrite = n('cache_write_input_tokens');
  // Codex counts cached tokens as part of the input
  const t: TokenUsage = { input: Math.max(0, n('input_tokens') - cacheRead - cacheWrite), output: n('output_tokens'), cacheRead, cacheWrite };
  if (t.input + t.output + t.cacheRead + t.cacheWrite === 0) return;
  em.push(model ? { type: 'usage', messageId: id, usage: t, model } : { type: 'usage', messageId: id, usage: t });
}

/** the command a person would read: `[shell, "-Command", script]` is the script */
function commandText(v: unknown): string {
  if (typeof v === 'string') return v;
  if (!Array.isArray(v)) return '';
  const parts = v.filter((x): x is string => typeof x === 'string');
  const flag = parts.length >= 3 ? parts[parts.length - 2] : undefined;
  if (flag && /^(?:-l?i?c|-command|\/c)$/i.test(flag)) return parts[parts.length - 1] ?? '';
  return parts.join(' ');
}

/** patches name files relative to the thread's folder */
function absolute(path: string, c: CodexContext): string {
  const cwd = c.meta.cwd;
  if (!path || !cwd || /^(?:[\\/]|[A-Za-z]:|~)/.test(path)) return path;
  const sep = cwd.includes('\\') ? '\\' : '/';
  return cwd.replace(/[\\/]+$/, '') + sep + path.replace(/^\.[\\/]/, '');
}

function json(s: string): Rec {
  try {
    const v: unknown = JSON.parse(s);
    return isRec(v) ? v : {};
  } catch {
    return {};
  }
}

function isRec(v: unknown): v is Rec {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
}

function oneLine(s: string, n: number): string {
  const t = s.slice(0, n * 8).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
