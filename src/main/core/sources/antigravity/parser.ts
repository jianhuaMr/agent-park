/**
 * Antigravity CLI ("agy") conversation steps (jsonl) -> NormalizedEvent[]. Pure (no IO), never throws.
 *
 * Format facts (agy 1.6.1), `brain/<conversation>/.system_generated/logs/transcript_full.jsonl`:
 *   {step_index, source, type, status, created_at, content?, tool_calls?, error?, exit_code?, model?, …}
 * - `transcript.jsonl` has the same lines with long texts cut in the middle (`<truncated N bytes>`).
 * - A step is written once, when it is complete; `created_at` is when it began. A tool result's
 *   text starts with `Created At:` / `Completed At:` lines.
 * - PLANNER_RESPONSE is one answer of the model. With `tool_calls` the turn goes on: the result of
 *   call i is the step `step_index + 1 + i`. Without them the turn is over.
 * - The values of `tool_calls[].args` are JSON encoded strings.
 * - A conversation started by another one (a subagent) begins with a SYSTEM_MESSAGE, and the result
 *   of the parent's `invoke_subagent` call names it.
 */
import { fileURLToPath } from 'node:url';
import type { AgentRef, NormalizedEvent, NormalizedEventBody, TurnEndReason } from '@shared/events';
import type { TodoItem } from '@shared/types';

export const AGY_PREFIX = 'agy:';
const PREVIEW_MAX = 200;
const THINKING_MAX = 1000;

type Rec = Record<string, unknown>;

/** a conversation this one started */
export interface ChildLink {
  conversationId: string;
  toolUseId: string;
  description?: string;
  subagentType?: string;
}

export interface AgyContext {
  readonly conversationId: string;
  ref: AgentRef;
  configDir?: string;
  historical: boolean;
  /** time for steps without one */
  fallbackAt: number;
  /** time of the last event (events of a conversation never go back in time) */
  lastAt: number;
  /** when the person (or the parent) last asked for something */
  promptAt: number;
  lastStep: number;
  /** the model has not finished its answer */
  turnOpen: boolean;
  /** the last step looks like the end of the turn, but the agent may still go on by itself */
  pendingEnd?: { reason: TurnEndReason; error?: string };
  model?: string;
  firstPrompt?: string;
  sawEntrypoint: boolean;
  calls: Map<string, { name: string; args: Rec }>;
  children: ChildLink[];
}

export function createAgyContext(conversationId: string, o: { ref?: AgentRef; configDir?: string; historical?: boolean; fallbackAt?: number } = {}): AgyContext {
  return {
    conversationId,
    ref: o.ref ?? { sessionId: AGY_PREFIX + conversationId },
    ...(o.configDir ? { configDir: o.configDir } : {}),
    historical: o.historical ?? false,
    fallbackAt: o.fallbackAt ?? 0,
    lastAt: 0,
    promptAt: 0,
    lastStep: -1,
    turnOpen: false,
    sawEntrypoint: false,
    calls: new Map(),
    children: []
  };
}

/* ------------------------------------- helpers ------------------------------------- */

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

function time(v: unknown): number | undefined {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : undefined;
}

function oneLine(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

const TRUNCATED = /\n?<truncated \d+ bytes>\n?/;

/** A text that was cut in the middle: only what comes before the cut is sure to be in order. */
const cutTo = (s: string): string => s.replace(TRUNCATED, ' … ');

/** One argument of a tool call (a JSON encoded string, maybe cut). */
export function decodeArg(v: unknown): { value: unknown; cut: boolean } {
  if (typeof v !== 'string') return { value: v, cut: false };
  try {
    return { value: JSON.parse(v), cut: false };
  } catch {
    // cut in the middle, or not JSON at all
  }
  const m = TRUNCATED.exec(v);
  if (!m) return { value: v, cut: false };
  const head = v.slice(0, m.index);
  if (!head.startsWith('"')) return { value: head, cut: true };
  for (let drop = 0; drop <= 6 && drop < head.length; drop++) {
    try {
      return { value: JSON.parse(head.slice(0, head.length - drop) + '"'), cut: true };
    } catch {
      // cut inside an escape sequence: shorten
    }
  }
  return { value: head.slice(1), cut: true };
}

export function fromFileUri(p: string): string {
  if (!/^file:\/\//i.test(p)) return p;
  try {
    return fileURLToPath(p);
  } catch {
    try {
      return decodeURIComponent(p.replace(/^file:\/\//i, ''));
    } catch {
      return p;
    }
  }
}

/** What the person typed, without the context the CLI adds around it. */
export function promptText(content: string): string {
  const open = content.indexOf('<USER_REQUEST>');
  if (open < 0) return cutTo(content.replace(/<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>[\s\S]*?<\/\1>/g, '')).trim();
  const body = content.slice(open + '<USER_REQUEST>'.length);
  const close = body.lastIndexOf('</USER_REQUEST>');
  if (close >= 0) return cutTo(body.slice(0, close)).trim();
  const cut = TRUNCATED.exec(body);
  return (cut ? body.slice(0, cut.index) + ' …' : body).trim();
}

/** Text of a tool result without its time stamps. */
function resultText(content: string): string {
  return cutTo(content.replace(/^(?:(?:Created|Completed) At: .*(?:\r?\n|$))+/, '')).trim();
}

function toTodos(steps: unknown): TodoItem[] | undefined {
  if (!Array.isArray(steps)) return undefined;
  const out: TodoItem[] = [];
  for (const s of steps) {
    const content = isRec(s) ? (str(s.title) ?? str(s.content)) : undefined;
    if (!isRec(s) || !content) continue;
    const st = String(s.status ?? '').toLowerCase();
    out.push({ content, status: st === 'done' || st === 'completed' ? 'completed' : st === 'in_progress' ? 'in_progress' : 'pending' });
  }
  return out;
}

/* ------------------------------------ tool names ------------------------------------ */

/** agy's tool -> the name (and input) the core and the windows already know. Unknown tools keep their name. */
export function mapTool(name: string, args: Rec): { name: string; input: Rec } {
  const val = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (args[k] === undefined) continue;
      const d = decodeArg(args[k]);
      if (d.value !== undefined && d.value !== null && d.value !== '') return d.value;
    }
    return undefined;
  };
  const text = (...keys: string[]): string | undefined => {
    const v = val(...keys);
    return typeof v === 'string' ? v : undefined;
  };
  const input = (o: Rec): Rec => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const file = (): string | undefined => {
    for (const k of ['Path', 'AbsolutePath', 'TargetFile', 'FilePath', 'File', 'DirectoryPath', 'SearchPath']) {
      const d = decodeArg(args[k]);
      // half a path would name another file
      if (typeof d.value === 'string' && d.value && !d.cut) return fromFileUri(d.value);
    }
    return undefined;
  };
  const summary = text('toolSummary', 'toolAction', 'Description');

  switch (name) {
    case 'run_command':
    case 'shell_exec':
      return { name: 'Bash', input: input({ command: text('CommandLine', 'Command'), description: summary }) };
    case 'manage_task':
    case 'command_status':
    case 'send_command_input':
    case 'read_terminal':
      return { name: 'BashOutput', input: input({ description: summary ?? text('Action') }) };
    case 'read_file':
    case 'view_file':
    case 'view_file_outline':
    case 'view_code_item':
    case 'read_notebook':
      return { name: 'Read', input: input({ file_path: file() }) };
    case 'write_file':
    case 'write_to_file':
      return { name: 'Write', input: input({ file_path: file() }) };
    case 'edit_file':
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'edit_notebook':
      return { name: 'Edit', input: input({ file_path: file() }) };
    case 'list_dir':
    case 'list_directory':
      return { name: 'LS', input: input({ path: file() }) };
    case 'find':
    case 'find_by_name':
      return { name: 'Glob', input: input({ pattern: text('Pattern', 'Query'), path: file() }) };
    case 'grep_search':
    case 'code_search':
    case 'codebase_search':
      return { name: 'Grep', input: input({ pattern: text('Query', 'Pattern', 'query'), path: file() }) };
    case 'search_web':
      return { name: 'WebSearch', input: input({ query: text('query', 'Query') }) };
    case 'read_url_content':
    case 'open_browser_url':
    case 'browser_subagent':
      return { name: 'WebFetch', input: input({ url: text('Url', 'URL', 'url'), query: summary }) };
    case 'update_steps':
      return { name: 'TodoWrite', input: { todos: toTodos(val('steps')) ?? [] } };
    case 'ask_question': {
      const q = val('questions');
      const questions = Array.isArray(q) ? q.filter(isRec) : [];
      return { name: 'AskUserQuestion', input: { questions } };
    }
    case 'invoke_subagent':
      return { name: 'Agent', input: input({ description: text('Role') ?? summary, subagent_type: text('TypeName'), prompt: text('Prompt') }) };
    case 'send_message':
      return { name: 'SendMessage', input: input({ description: summary }) };
    case 'call_mcp_tool':
    case 'mcp_tool': {
      const server = text('ServerName', 'server_name');
      const tool = text('ToolName', 'tool_name');
      return { name: `mcp__${server ?? 'mcp'}__${tool ?? 'tool'}`, input: {} };
    }
    default:
      return { name: name.startsWith('browser_') ? 'WebFetch' : name, input: input({ file_path: file(), description: summary, url: text('Url', 'url') }) };
  }
}

/* -------------------------------------- steps -------------------------------------- */

export function parseJson(line: string): Rec | undefined {
  try {
    const v: unknown = JSON.parse(line);
    return isRec(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** When a step began. */
export const stepTime = (rec: Rec | undefined): number | undefined => time(rec?.created_at);

const DENIED = /permission[^.\n]{0,60}\bdenied\b|\bdenied\b[^.\n]{0,40}\b(?:permission|by the user|by user)\b|\buser (?:denied|rejected|declined)\b/i;

function make(ctx: AgyContext, at: number, body: NormalizedEventBody): NormalizedEvent {
  const e = { ...body, ref: { ...ctx.ref }, at, source: 'transcript' } as NormalizedEvent;
  if (ctx.historical) e.historical = true;
  if (ctx.configDir) e.configDir = ctx.configDir;
  return e;
}

/** An event of this conversation that comes from elsewhere than a step (title, workspace, …). */
export function agyEvent(ctx: AgyContext, body: NormalizedEventBody, at = ctx.lastAt || ctx.fallbackAt): NormalizedEvent {
  return make(ctx, at, body);
}

/** The turn is over (a pending end nobody contradicted, or proof found elsewhere). */
export function endTurn(ctx: AgyContext, reason: TurnEndReason, error?: string, at = ctx.lastAt): NormalizedEvent {
  ctx.pendingEnd = undefined;
  ctx.turnOpen = false;
  ctx.lastAt = Math.max(ctx.lastAt, at);
  return make(ctx, ctx.lastAt, error ? { type: 'turn.end', reason, error } : { type: 'turn.end', reason });
}

/**
 * One step. `writtenAt`: when the step was complete, as far as known from outside (the time of the
 * file for its last line, the beginning of the next step for others).
 */
export function parseStep(rec: Rec | undefined, ctx: AgyContext, writtenAt?: number): NormalizedEvent[] {
  try {
    return parseUnsafe(rec, ctx, writtenAt);
  } catch {
    return [];
  }
}

function parseUnsafe(rec: Rec | undefined, ctx: AgyContext, writtenAt: number | undefined): NormalizedEvent[] {
  const out: NormalizedEvent[] = [];
  const began = stepTime(rec);
  let at = Math.max(ctx.lastAt, began ?? (ctx.lastAt || ctx.fallbackAt));
  const push = (body: NormalizedEventBody): void => {
    ctx.lastAt = Math.max(ctx.lastAt, at);
    out.push(make(ctx, ctx.lastAt, body));
  };
  const type = str(rec?.type);
  if (!rec || !type) {
    push({ type: 'heartbeat', signal: 'unknown' });
    return out;
  }
  const step = typeof rec.step_index === 'number' ? rec.step_index : ctx.lastStep + 1;
  ctx.lastStep = Math.max(ctx.lastStep, step);
  const status = str(rec.status) ?? '';
  const content = typeof rec.content === 'string' ? rec.content : '';

  // The agent went on after what looked like its end (e.g. it tried again after an error).
  // A card shown by the program does not count as going on.
  if (type !== 'SYSTEM_MESSAGE') ctx.pendingEnd = undefined;

  if (type === 'USER_INPUT') {
    const text = promptText(content);
    ctx.promptAt = at;
    ctx.turnOpen = true;
    if (!ctx.firstPrompt && text) {
      ctx.firstPrompt = text.slice(0, 500);
      push({ type: 'session.meta', firstPrompt: ctx.firstPrompt, ...entrypoint(ctx) });
    }
    // what a subagent is asked, or what the program says in the person's place, is no prompt of the person
    const typed = !ctx.ref.subagentId && rec.source !== 'USER_IMPLICIT';
    if (typed && (text || Array.isArray(rec.media))) push({ type: 'user.prompt', text: text || '[image]' });
    else push({ type: 'heartbeat', signal: 'alive' });
    return out;
  }

  if (type === 'PLANNER_RESPONSE') {
    const calls = (Array.isArray(rec.tool_calls) ? rec.tool_calls : []).filter(isRec);
    if (writtenAt !== undefined) at = Math.max(at, writtenAt);
    const model = str(rec.model);
    if (model && model !== ctx.model) {
      ctx.model = model;
      push({ type: 'session.meta', model, ...entrypoint(ctx) });
    }
    ctx.turnOpen = true;
    const thinking = typeof rec.thinking === 'string' ? oneLine(cutTo(rec.thinking), THINKING_MAX) : '';
    if (thinking) push({ type: 'assistant.thinking', text: thinking });
    const text = cutTo(content).trim();
    if (text) push({ type: 'assistant.text', text });
    calls.forEach((c, i) => {
      const raw = str(c.name);
      if (!raw) return;
      const id = `${ctx.conversationId}:${step + 1 + i}`;
      const args = isRec(c.args) ? c.args : {};
      const { name, input } = mapTool(raw, args);
      ctx.calls.set(id, { name: raw, args });
      push({ type: 'tool.start', toolUseId: id, name, input });
      if (name === 'TodoWrite') push({ type: 'todos', todos: input.todos as TodoItem[] });
    });
    const usage = { input: num(rec.input_tokens), output: num(rec.output_tokens), cacheRead: num(rec.cache_read_tokens), cacheWrite: 0 };
    if (usage.input + usage.output + usage.cacheRead > 0) {
      push({ type: 'usage', messageId: `${ctx.conversationId}:${step}`, usage, ...(model ? { model } : {}) });
    }
    if (status === 'CANCELED' || status === 'INTERRUPTED') out.push(endTurn(ctx, 'interrupted'));
    else if (status === 'ERROR') out.push(endTurn(ctx, 'error', oneLine(str(rec.error) ?? 'error', 300)));
    else if (!calls.length) out.push(endTurn(ctx, 'end_turn'));
    return out;
  }

  if (type === 'ERROR_MESSAGE') {
    push({ type: 'heartbeat', signal: 'progress' });
    ctx.pendingEnd = { reason: 'error', error: oneLine(str(rec.error) ?? str(content) ?? 'error', 300) };
    return out;
  }

  if (type === 'CHECKPOINT') {
    push({ type: 'heartbeat', signal: 'progress' });
    return out;
  }

  if (type === 'SYSTEM_MESSAGE') {
    push({ type: 'heartbeat', signal: 'alive' });
    return out;
  }

  // everything else the model caused is the result of one of its calls
  if (rec.source === 'MODEL') {
    const id = `${ctx.conversationId}:${step}`;
    const completed = time(/^Completed At: (\S+)/m.exec(content.slice(0, 200))?.[1]);
    if (completed !== undefined) at = Math.max(at, completed);
    const call = ctx.calls.get(id);
    ctx.calls.delete(id);
    ctx.turnOpen = true;
    const error = str(rec.error);
    const stopped = status === 'CANCELED' || status === 'INTERRUPTED';
    const failed = status === 'ERROR' || (typeof rec.exit_code === 'number' && rec.exit_code !== 0);
    const preview = oneLine(error ?? resultText(content), PREVIEW_MAX);
    push({
      type: 'tool.end',
      toolUseId: id,
      isError: failed || stopped,
      ...(preview ? { preview } : {}),
      ...(stopped ? { interrupted: true } : status === 'ERROR' && error && DENIED.test(error) ? { denied: true } : {})
    });
    if (stopped) ctx.pendingEnd = { reason: 'interrupted' };
    if (call?.name === 'invoke_subagent' && !failed && !stopped) linkChildren(ctx, id, call.args, content);
    return out;
  }

  push({ type: 'heartbeat', signal: 'unknown' });
  return out;
}

function entrypoint(ctx: AgyContext): { entrypoint?: string } {
  if (ctx.sawEntrypoint) return {};
  ctx.sawEntrypoint = true;
  return { entrypoint: 'agy-cli' };
}

function linkChildren(ctx: AgyContext, toolUseId: string, args: Rec, content: string): void {
  const { input } = mapTool('invoke_subagent', args);
  for (const id of new Set(content.match(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi) ?? [])) {
    if (id === ctx.conversationId) continue;
    const link: ChildLink = { conversationId: id, toolUseId };
    if (typeof input.description === 'string') link.description = input.description;
    if (typeof input.subagent_type === 'string') link.subagentType = input.subagent_type;
    ctx.children.push(link);
  }
}
