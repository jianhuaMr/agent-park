/**
 * Sessions of Google's Antigravity CLI ("agy") as a `SessionSource`. Read-only: files are read and
 * stat'ed, never written, locked or created (see ./catalog for the databases).
 *
 *   <home>/brain/<conversation>/.system_generated/logs/transcript_full.jsonl   the steps (./parser)
 *   the title, the workspace, …                                                (./catalog)
 *
 * <home> is `~/.gemini/antigravity-cli`, or $AGENT_PARK_AGY_HOME. Polling like the Claude Code
 * transcripts: every second the conversations in use and the list of conversations; every 10 s all
 * known ones and the catalog; every 30 s a look at the old ones (one may have been resumed).
 */
import type { Stats } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AgentRef, NormalizedEvent } from '@shared/events';
import type { EventSink } from '../../../contracts';
import { watchesHomeDir } from '../../configDirs';
import { FileTailer } from '../../transcript/tailer';
import type { SessionSource, SourceDialect } from '../sessionSource';
import { Catalog, type ConversationFacts } from './catalog';
import { ANTIGRAVITY_DIALECT } from './dialect';
import { AGY_PREFIX, agyEvent, createAgyContext, endTurn, parseJson, parseStep, stepTime, type AgyContext, type ChildLink } from './parser';

export { ANTIGRAVITY_DIALECT } from './dialect';

export interface AntigravitySourceOptions {
  sink: EventSink;
  env: NodeJS.ProcessEnv;
  homeDir?: string;
  historyHours: number;
  activeWindowMinutes: number;
  now?: () => number;
  /** tests */
  fastIntervalMs?: number;
  slowIntervalMs?: number;
}

const LOGS = join('.system_generated', 'logs');
/** the steps in full, else the version with shortened texts */
const FILES = [join(LOGS, 'transcript_full.jsonl'), join(LOGS, 'transcript.jsonl')];
/** events of a conversation found later that are older than this are history */
const FRESH_MS = 60_000;
/** an error (or a stopped call) as the last step ends the turn after this much silence */
const PENDING_END_MS = 10_000;
/** before agy's own "idle" is believed */
const IDLE_CHECK_MS = 15_000;
/** how long a conversation nobody typed in waits for its parent to be found */
const PARENT_WAIT_MS = 30_000;
/** a new folder without steps yet is looked at every second for this long */
const NEW_DIR_MS = 10 * 60_000;
const OLD_SCAN_EVERY = 3;
const MAX_ROUNDS = 8;

interface Tracked {
  id: string;
  path: string;
  tailer: FileTailer;
  ctx: AgyContext;
  mtimeMs: number;
  ino: number;
  /** clock time of the last growth */
  grewAt: number;
  firstAt?: number;
  title?: string;
  cwd?: string;
  subagentMeta?: string;
  /** a read that failed halfway: what it had found, to go on from there */
  begun?: { events: NormalizedEvent[]; mode: Mode };
}

type Mode = 'initial' | 'discovered' | 'live';

export class AntigravitySource implements SessionSource {
  readonly id = 'antigravity';
  readonly dialect: SourceDialect = ANTIGRAVITY_DIALECT;
  readonly sink: EventSink;

  /** undefined: nothing may be read (isolated test run) */
  private readonly root: string | undefined;
  private readonly clock: () => number;
  private readonly fastMs: number;
  private readonly slowMs: number;
  private historyMs: number;
  private activeMs: number;

  private readonly catalog: Catalog | undefined;
  private readonly files = new Map<string, Tracked>();
  /** conversations started by another one, as its steps say */
  private readonly parents = new Map<string, ChildLink & { parentId: string }>();
  /** folders without steps, or whose parent is not known yet: since when */
  private readonly waiting = new Map<string, number>();
  private exists = false;
  private brainMtime = -1;
  private slowTicks = 0;

  private running = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private chain: Promise<void> = Promise.resolve();
  private readonly queued = { fast: false, slow: false };

  constructor(o: AntigravitySourceOptions) {
    this.sink = o.sink;
    this.clock = o.now ?? (() => Date.now());
    this.fastMs = o.fastIntervalMs ?? 1000;
    this.slowMs = o.slowIntervalMs ?? 10_000;
    this.historyMs = o.historyHours * 3_600_000;
    this.activeMs = o.activeWindowMinutes * 60_000;
    const set = o.env.AGENT_PARK_AGY_HOME?.trim();
    this.root = set ? resolve(set) : watchesHomeDir(o.env) ? join(o.homeDir ?? homedir(), '.gemini', 'antigravity-cli') : undefined;
    this.catalog = this.root ? new Catalog(this.root) : undefined;
  }

  async start(): Promise<void> {
    if (this.running || !this.root) return;
    this.running = true;
    await this.enqueue(async () => {
      const out: NormalizedEvent[] = [];
      await this.catalog!.refresh();
      await this.scan(out, 'initial');
      this.applyFacts(out);
      this.settle(out, true);
      this.emit(out);
    });
    if (!this.running) return;
    this.timers = [setInterval(() => void this.pollFast(), this.fastMs), setInterval(() => void this.pollSlow(), this.slowMs)];
    for (const t of this.timers) t.unref?.();
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    await this.chain;
  }

  setWindows(w: { historyHours?: number; activeWindowMinutes?: number }): void {
    if (typeof w.historyHours === 'number' && w.historyHours > 0) this.historyMs = w.historyHours * 3_600_000;
    if (typeof w.activeWindowMinutes === 'number' && w.activeWindowMinutes > 0) this.activeMs = w.activeWindowMinutes * 60_000;
  }

  info(): { path: string; exists: boolean; sessionCount: number } {
    let sessionCount = 0;
    for (const f of this.files.values()) if (!f.ctx.ref.subagentId) sessionCount++;
    return { path: this.root ?? '', exists: this.exists, sessionCount };
  }

  /* -------------------------------------- ticks -------------------------------------- */

  /** Conversations in use and new ones. Safe to call by hand (tests). */
  pollFast(): Promise<void> {
    return this.poll('fast', async (out) => {
      const now = this.clock();
      let mtime = -1;
      try {
        mtime = (await stat(join(this.root!, 'brain'))).mtimeMs;
        this.exists = true;
      } catch {
        // not there (yet)
      }
      const hot = [...this.files.values()].filter((f) => now - Math.max(f.grewAt, f.mtimeMs) <= this.activeMs);
      for (const f of hot) await this.pollFile(f, out);
      if (mtime !== this.brainMtime) await this.scan(out, 'discovered', true);
      else for (const id of [...this.waiting.keys()]) await this.discover(id, out, 'discovered');
      // a new conversation gets its folder and title as soon as agy has noted them
      if (hot.some((f) => !f.cwd && f.firstAt !== undefined && now - f.firstAt < 5 * 60_000) && (await this.catalog!.refresh())) this.applyFacts(out);
      this.settle(out, false);
    });
  }

  /** Everything known, the catalog and (every third time) old conversations. Safe to call by hand (tests). */
  pollSlow(): Promise<void> {
    return this.poll('slow', async (out) => {
      for (const f of [...this.files.values()]) if (this.running) await this.pollFile(f, out);
      if (this.slowTicks++ % OLD_SCAN_EVERY === 0) await this.scan(out, 'discovered');
      if (await this.catalog!.refresh()) this.applyFacts(out);
      this.settle(out, true);
    });
  }

  private poll(kind: 'fast' | 'slow', fn: (out: NormalizedEvent[]) => Promise<void>): Promise<void> {
    if (this.queued[kind] || !this.root) return this.chain;
    this.queued[kind] = true;
    return this.enqueue(async () => {
      this.queued[kind] = false;
      if (!this.running) return;
      const out: NormalizedEvent[] = [];
      await fn(out);
      this.emit(out);
    });
  }

  private enqueue(fn: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(fn).catch((err: unknown) => {
      console.warn(`[antigravity] poll failed: ${(err as { code?: string })?.code ?? (err instanceof Error ? err.name : 'error')}`);
    });
    return this.chain;
  }

  private emit(out: NormalizedEvent[]): void {
    // stopped meanwhile: what was found is nobody's news any more
    if (!this.running) return;
    // each conversation's events are in order of time already; the sort is stable
    if (out.length) this.sink.emitMany(out.sort((a, b) => a.at - b.at));
  }

  /* ------------------------------------ discovery ------------------------------------ */

  /** Look for conversations not followed yet. `isNew`: something was added just now. */
  private async scan(out: NormalizedEvent[], mode: Mode, isNew = false): Promise<void> {
    const brain = join(this.root!, 'brain');
    let ids: string[];
    try {
      const st = await stat(brain);
      this.exists = true;
      ids = (await readdir(brain, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
      // entries made in the same tick of the file system's clock would not change the time again
      this.brainMtime = Math.abs(this.clock() - st.mtimeMs) < 2000 ? -2 : st.mtimeMs;
    } catch {
      this.brainMtime = -1;
      this.exists = await stat(this.root!).then((s) => s.isDirectory(), () => false);
      return;
    }
    const todo = ids.filter((id) => !this.files.has(id));
    const found: { id: string; at: number }[] = [];
    for (let i = 0; i < todo.length && this.running; i += 32) {
      await Promise.all(
        todo.slice(i, i + 32).map(async (id) => {
          const f = await this.locate(id);
          if (f) {
            if (this.clock() - f.st.mtimeMs <= this.historyMs) found.push({ id, at: f.st.birthtimeMs || f.st.mtimeMs });
          } else if (isNew && !this.waiting.has(id)) {
            const dir = await stat(join(brain, id)).catch(() => undefined);
            if (dir && this.clock() - dir.mtimeMs < NEW_DIR_MS) this.waiting.set(id, this.clock());
          }
        })
      );
    }
    // parents before their children
    found.sort((a, b) => a.at - b.at);
    for (const { id } of found) await this.discover(id, out, mode);
    // children whose parent was read after them
    for (const id of [...this.waiting.keys()]) await this.discover(id, out, mode);
  }

  private async locate(id: string): Promise<{ path: string; st: Stats } | undefined> {
    for (const name of FILES) {
      const path = join(this.root!, 'brain', id, name);
      try {
        const st = await stat(path);
        if (st.isFile() && st.size > 0) return { path, st };
      } catch {
        // try the other one
      }
    }
    return undefined;
  }

  private async discover(id: string, out: NormalizedEvent[], mode: Mode): Promise<void> {
    if (!this.running) return; // switched off in the middle: no more files are read
    if (this.files.has(id)) {
      this.waiting.delete(id);
      return;
    }
    const now = this.clock();
    const since = this.waiting.get(id);
    const f = await this.locate(id);
    if (!f || now - f.st.mtimeMs > this.historyMs) {
      if (since !== undefined && now - since > NEW_DIR_MS) this.waiting.delete(id);
      return;
    }
    let ref: AgentRef = { sessionId: AGY_PREFIX + id };
    const facts = this.catalog!.facts([{ id }]).get(id);
    const parentId = this.parents.get(id)?.parentId ?? facts?.parentId;
    if (parentId && parentId !== id) ref = { sessionId: AGY_PREFIX + this.rootOf(parentId), subagentId: id };
    else if (!(await startsWithPrompt(f.path)) && now - Math.max(since ?? now, 0) < PARENT_WAIT_MS) {
      // nobody typed in it: another conversation started it, which one is not known yet
      if (since === undefined) this.waiting.set(id, now);
      return;
    }
    this.waiting.delete(id);
    const t: Tracked = {
      id,
      path: f.path,
      // one bounded read is enough for nearly every conversation
      tailer: new FileTailer(f.path, { tailBytes: 4 * 1024 * 1024 }),
      ctx: createAgyContext(id, { ref, configDir: this.root!, fallbackAt: f.st.mtimeMs }),
      mtimeMs: f.st.mtimeMs,
      ino: f.st.ino,
      grewAt: f.st.mtimeMs
    };
    this.files.set(id, t);
    await this.read(t, f.st, out, mode);
  }

  /** Its parent is known only now, and it was taken for a conversation of its own: read again as the helper it is. */
  private join(id: string, out: NormalizedEvent[]): void {
    const f = this.files.get(id);
    if (!f || f.ctx.ref.subagentId || this.rootOf(id) === id) return;
    this.files.delete(id);
    this.waiting.set(id, this.clock());
    out.push(agyEvent(f.ctx, { type: 'session.end', reason: 'helper' }, this.clock()));
  }

  /** The conversation a person started that `id` belongs to. */
  private rootOf(id: string): string {
    const seen = new Set<string>();
    let cur = id;
    while (!seen.has(cur)) {
      seen.add(cur);
      const up = this.parents.get(cur)?.parentId ?? this.catalog!.facts([{ id: cur }]).get(cur)?.parentId;
      if (!up) return cur;
      cur = up;
    }
    return id;
  }

  /* ------------------------------------- reading ------------------------------------- */

  private async pollFile(f: Tracked, out: NormalizedEvent[]): Promise<void> {
    if (this.files.get(f.id) !== f) return; // it joined its parent in this very tick
    let st: Stats;
    try {
      st = await stat(f.path);
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') this.files.delete(f.id);
      return;
    }
    if (st.size === f.tailer.offset && st.ino === f.ino && !f.begun) {
      if (this.clock() - st.mtimeMs > this.historyMs) this.files.delete(f.id);
      return;
    }
    await this.read(f, st, out, 'live');
  }

  private async read(f: Tracked, st: Stats, out: NormalizedEvent[], mode: Mode): Promise<void> {
    const events = f.begun?.events ?? [];
    mode = f.begun?.mode ?? mode;
    f.begun = undefined;
    try {
      for (let round = 0, more = true; more && round < MAX_ROUNDS; round++) {
        const r = await f.tailer.readNew(st);
        more = r.more;
        if (r.reset) {
          // replaced: read again from the start, what is old is history
          f.ctx = createAgyContext(f.id, { ref: f.ctx.ref, configDir: this.root!, fallbackAt: st.mtimeMs });
          f.title = f.cwd = f.subagentMeta = undefined;
          mode = 'discovered';
        }
        if (r.grew) f.grewAt = this.clock();
        f.ctx.historical = mode === 'initial';
        const recs = r.lines.map(parseJson);
        recs.forEach((rec, i) => {
          const last = i === recs.length - 1 && !more && f.tailer.pendingBytes === 0;
          const next = last ? st.mtimeMs : rec?.tool_calls ? stepTime(recs[i + 1]) : undefined;
          events.push(...parseStep(rec, f.ctx, next));
          f.firstAt ??= stepTime(rec);
        });
        if (more) st = await stat(f.path);
      }
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') this.files.delete(f.id);
      // else: the next tick goes on from here
      else f.begun = { events, mode };
      return;
    } finally {
      f.ctx.historical = false;
    }
    f.mtimeMs = st.mtimeMs;
    f.ino = st.ino;
    for (const c of f.ctx.children.splice(0)) {
      this.parents.set(c.conversationId, { ...c, parentId: f.id });
      this.join(c.conversationId, out);
    }

    // signs of life of the past mean nothing
    const kept = mode === 'live' ? events : events.filter((e) => e.type !== 'heartbeat');
    const first = kept[0];
    if (!first) return;
    if (mode !== 'live') {
      // who it is comes before what it did
      const facts = this.catalog!.facts([{ id: f.id, firstAt: f.firstAt }]).get(f.id);
      const meta = this.metaEvents(f, facts, first.at);
      if (mode === 'initial') for (const e of meta) e.historical = true;
      kept.unshift(...meta);
    }
    if (mode === 'discovered') {
      const cutoff = this.clock() - FRESH_MS;
      for (const e of kept) if (e.at < cutoff) e.historical = true;
    }
    for (const e of kept) out.push(e);
  }

  /* ---------------------------------- catalog facts ---------------------------------- */

  private applyFacts(out: NormalizedEvent[]): void {
    const list = [...this.files.values()].filter((f) => f.ctx.lastAt > 0);
    const facts = this.catalog!.facts(list.map((f) => ({ id: f.id, firstAt: f.firstAt })));
    for (const f of list) {
      if (facts.get(f.id)?.parentId) this.join(f.id, out);
      if (this.files.has(f.id)) out.push(...this.metaEvents(f, facts.get(f.id)));
    }
  }

  private metaEvents(f: Tracked, facts: ConversationFacts | undefined, at?: number): NormalizedEvent[] {
    const out: NormalizedEvent[] = [];
    const link = this.parents.get(f.id);
    if (f.ctx.ref.subagentId) {
      const description = link?.description ?? facts?.title;
      const subagentType = link?.subagentType ?? facts?.agentName;
      const key = JSON.stringify([description, subagentType, link?.toolUseId]);
      if (key !== f.subagentMeta) {
        f.subagentMeta = key;
        out.push(
          agyEvent(
            f.ctx,
            {
              type: 'subagent.meta',
              ...(description ? { description } : {}),
              ...(subagentType ? { subagentType } : {}),
              ...(link ? { parentToolUseId: link.toolUseId } : {})
            },
            at
          )
        );
      }
    }
    const title = f.ctx.ref.subagentId ? undefined : facts?.title;
    const cwd = facts?.cwd;
    if ((title && title !== f.title) || (cwd && cwd !== f.cwd)) {
      f.title = title ?? f.title;
      f.cwd = cwd ?? f.cwd;
      out.push(agyEvent(f.ctx, { type: 'session.meta', ...(title ? { title } : {}), ...(cwd ? { cwd } : {}) }, at));
    }
    return out;
  }

  /** Turns that are over although no last answer says so. `ask`: look into agy's own records too. */
  private settle(out: NormalizedEvent[], ask: boolean): void {
    const now = this.clock();
    for (const f of this.files.values()) {
      if (!f.ctx.turnOpen) continue;
      const quiet = now - Math.max(f.mtimeMs, f.ctx.lastAt);
      const old = now - f.ctx.lastAt > FRESH_MS;
      const push = (e: NormalizedEvent): void => {
        if (old) e.historical = true;
        out.push(e);
      };
      const p = f.ctx.pendingEnd;
      if (p) {
        if (quiet >= PENDING_END_MS) push(endTurn(f.ctx, p.reason, p.error));
        continue;
      }
      if (!ask || quiet < IDLE_CHECK_MS) continue;
      // agy itself noted that nothing runs any more, after this turn began …
      const facts = this.catalog!.facts([{ id: f.id }]).get(f.id);
      if (!facts?.idle || facts.modifiedAt === undefined || facts.modifiedAt < f.ctx.promptAt) continue;
      // … and its own list of steps is not older than what we read
      const last = this.catalog!.lastStep(f.id);
      if (!last || last.index < f.ctx.lastStep) continue;
      if (last.kind === 'error') push(endTurn(f.ctx, 'error', 'Antigravity stopped with an error'));
      else push(endTurn(f.ctx, 'interrupted'));
    }
  }
}

/** Does the conversation begin with a message of the person? (its first step says so) */
async function startsWithPrompt(path: string): Promise<boolean> {
  try {
    const fh = await open(path, 'r');
    try {
      const { bytesRead, buffer } = await fh.read(Buffer.alloc(512), 0, 512, 0);
      const type = /"type"\s*:\s*"([A-Z_]+)"/.exec(buffer.toString('utf8', 0, bytesRead))?.[1];
      return type === undefined || type === 'USER_INPUT';
    } finally {
      await fh.close();
    }
  } catch {
    return true;
  }
}
