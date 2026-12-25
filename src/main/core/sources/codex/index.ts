/**
 * Codex sessions as a `SessionSource`: finds the rollout files of OpenAI Codex (CLI, `codex exec`,
 * desktop app) under `$CODEX_HOME` (default `~/.codex`) and follows them. Read-only.
 *
 *   sessions/YYYY/MM/DD/rollout-<time>-<thread id>.jsonl   one thread; resumed ones grow in place
 *   archived_sessions/rollout-….jsonl                      where a thread goes when it is archived
 *   session_index.jsonl                                    thread names, the last line of an id wins
 *
 * Polling, like the Claude Code source:
 *   fast tick (1 s)  : stat the files that moved recently and read what was appended; the newest
 *                      day folders are listed again when they changed, today's is looked for
 *   slow tick (10 s) : stat every followed file, thread names
 *   full scan (60 s) : walk the whole tree (an old thread that was resumed)
 * Only files changed within the history window are opened; Codex's internal threads (approval
 * reviewers, ...) are recognised by their first line and never read further.
 */
import { open, readdir, readFile, stat } from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { NormalizedEvent } from '@shared/events';
import { mayNeedPermission } from '@shared/tools';
import type { EventSink } from '../../../contracts';
import { watchesHomeDir } from '../../configDirs';
import { FileTailer } from '../../transcript/tailer';
import type { PermissionPolicy, SessionSource, SourceDialect } from '../sessionSource';
import { codexGrowthSignal, codexThread, createCodexContext, parseCodexLine, type CodexContext } from './parser';

export const CODEX_DIALECT: SourceDialect = {
  isEditTool: (name) => name === 'Edit' || name === 'Write',
  isDelegationTool: (name) => name === 'Agent',
  isQuestionTool: (name) => name === 'AskUserQuestion',
  mayAskPermission: (name) => mayNeedPermission(name),
  permissionPolicy(mode): PermissionPolicy {
    if (mode === 'never') return 'never';
    // every command that is not known to be safe is asked about
    if (mode === 'untrusted') return 'normal';
    // commands run in the sandbox without asking, or a reviewer decides first: only a long silence
    // may be a question (a call that asks to leave the sandbox is reported by the parser itself)
    return 'slow';
  }
};

export interface CodexSourceOptions {
  sink: EventSink;
  env: NodeJS.ProcessEnv;
  homeDir?: string;
  historyHours: number;
  activeWindowMinutes: number;
  now?: () => number;
}

interface Followed {
  path: string;
  tailer: FileTailer;
  ctx: CodexContext;
  size: number;
  mtimeMs: number;
  ino: number;
  grownAt: number;
  /** its session.meta was sent: with its first event, a thread that did nothing yet is nobody */
  announced: boolean;
  title?: string;
}

const FAST_MS = 1000;
const SLOW_MS = 10_000;
const FULL_SCAN_MS = 60_000;
/** events of a file found later are news only when they are this recent (longer than a full scan takes to find it) */
const FRESH_MS = 90_000;
/** the first line carries the base instructions: usually about 20 KB */
const FIRST_LINE_MAX = 2 * 1024 * 1024;
/** tool outputs with pictures make long lines: a bigger tail than for Claude Code */
const TAIL_BYTES = 2 * 1024 * 1024;
const DAY_DIRS = 3;
/** this many files are opened side by side: loading takes a few rounds of waiting for the disk, not a few per file */
const AT_ONCE = 32;

export class CodexSource implements SessionSource {
  readonly id = 'codex';
  readonly dialect: SourceDialect = CODEX_DIALECT;
  readonly sink: EventSink;

  /** the Codex folder; undefined: nothing to watch (tests keep away from the real home) */
  private readonly home: string | undefined;
  private readonly now: () => number;
  private historyMs: number;
  private activeMs: number;

  private readonly files = new Map<string, Followed>();
  /** files that are nobody's session */
  private readonly internal = new Set<string>();
  /** thread id -> session it belongs to (its own id for a session) */
  private readonly roots = new Map<string, string>();
  private titles = new Map<string, string>();
  private indexKey = '';
  /** the newest day folders -> mtime when listed */
  private readonly days = new Map<string, number>();
  private exists = false;
  private running = false;
  private fast: ReturnType<typeof setInterval> | undefined;
  private slow: ReturnType<typeof setInterval> | undefined;
  private lastFull = Number.NEGATIVE_INFINITY;
  private busy = false;
  private chain: Promise<void> = Promise.resolve();

  constructor(opts: CodexSourceOptions) {
    this.sink = opts.sink;
    this.now = opts.now ?? (() => Date.now());
    this.historyMs = opts.historyHours * 3_600_000;
    this.activeMs = opts.activeWindowMinutes * 60_000;
    const own = opts.env.CODEX_HOME?.trim();
    if (own) this.home = resolve(own);
    else if (watchesHomeDir(opts.env)) this.home = join(opts.homeDir ?? homedir(), '.codex');
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.enqueue((out) => this.scan(out, true));
    if (!this.running) return;
    this.fast = setInterval(() => void this.tick(() => this.pollFast()), FAST_MS);
    this.slow = setInterval(() => void this.pollSlow(), SLOW_MS);
    this.fast.unref?.();
    this.slow.unref?.();
  }

  async stop(): Promise<void> {
    this.running = false;
    clearInterval(this.fast);
    clearInterval(this.slow);
    await this.chain;
  }

  setWindows(w: { historyHours?: number; activeWindowMinutes?: number }): void {
    if (w.historyHours && w.historyHours > 0) this.historyMs = w.historyHours * 3_600_000;
    if (w.activeWindowMinutes && w.activeWindowMinutes > 0) this.activeMs = w.activeWindowMinutes * 60_000;
  }

  /** for the self-check: the folder, whether it is there, the sessions (people) being followed */
  info(): { path: string; exists: boolean; sessionCount: number } {
    let sessionCount = 0;
    for (const f of this.files.values()) if (f.ctx.thread.kind === 'main') sessionCount++;
    return { path: this.home ?? '', exists: this.exists, sessionCount };
  }

  /* -------------------------------------- ticks --------------------------------------- */

  /** a tick that comes while the previous one still runs is skipped */
  private async tick(fn: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await fn();
    } finally {
      this.busy = false;
    }
  }

  /** Recently active files and the newest folders (also called by tests). */
  pollFast(): Promise<void> {
    return this.enqueue(async (out) => {
      // the first session of a day makes today's folder: not left to the slow tick
      const today = this.todayDir();
      if (!this.days.has(today) && (await statOf(today))) this.days.set(today, 0);
      for (const [dir, seen] of [...this.days]) {
        const st = await statOf(dir);
        if (!st) this.days.delete(dir);
        // a folder written to within the clock's resolution may have changed again since
        else if (st.mtimeMs !== seen || this.now() - st.mtimeMs < 2000) {
          this.days.set(dir, st.mtimeMs);
          await this.scanDays([dir], out, false);
        }
      }
      const now = this.now();
      for (const f of [...this.files.values()]) {
        if (now - Math.max(f.mtimeMs, f.grownAt) <= this.activeMs) await this.poll(f, out);
      }
    });
  }

  /** Every followed file, new day folders, thread names; now and then the whole tree. */
  pollSlow(): Promise<void> {
    return this.enqueue(async (out) => {
      if (this.now() - this.lastFull >= FULL_SCAN_MS) await this.scan(out, false);
      else {
        for (const dir of await this.dayDirs(DAY_DIRS)) {
          if (this.days.has(dir)) continue;
          this.days.set(dir, (await statOf(dir))?.mtimeMs ?? 0);
          await this.scanDays([dir], out, false);
        }
      }
      for (const f of [...this.files.values()]) if (this.running) await this.poll(f, out);
      await this.readTitles(out);
    });
  }

  private enqueue(fn: (out: NormalizedEvent[][]) => Promise<void>): Promise<void> {
    this.chain = this.chain.then(async () => {
      if (!this.home || !this.running) return;
      const out: NormalizedEvent[][] = [];
      try {
        await fn(out);
      } catch (err) {
        // the code only: a message would carry a path
        console.warn(`[codex] poll failed: ${(err as { code?: string }).code ?? (err instanceof Error ? err.name : 'error')}`);
      }
      // stopped meanwhile: what was found is nobody's news any more
      const all = this.running ? merge(out) : [];
      if (all.length) this.sink.emitMany(all);
    });
    return this.chain;
  }

  /* ------------------------------------ discovery ------------------------------------- */

  private async scan(out: NormalizedEvent[][], initial: boolean): Promise<void> {
    if (!this.home) return;
    const [st, dirs] = await Promise.all([statOf(this.home), this.dayDirs(), initial ? this.readTitles(out) : undefined]);
    this.exists = st?.isDirectory() ?? false;
    if (!this.exists) return; // not installed (yet): looked for again at every slow tick
    this.lastFull = this.now();
    const newest = dirs.slice(0, DAY_DIRS);
    for (const dir of [...this.days.keys()]) if (!newest.includes(dir)) this.days.delete(dir);
    // dated before they are listed: a file that comes in between is found at the next fast tick
    const added = newest.filter((dir) => !this.days.has(dir));
    const dates = await Promise.all(added.map(statOf));
    added.forEach((dir, i) => this.days.set(dir, dates[i]?.mtimeMs ?? 0));
    await this.scanDays(dirs, out, initial);
  }

  /** where Codex puts a thread started now (local date) */
  private todayDir(): string {
    const d = new Date(this.now());
    const two = (n: number): string => String(n).padStart(2, '0');
    return join(this.home ?? '', 'sessions', String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate()));
  }

  /** The day folders, newest first (at most `limit`). */
  private async dayDirs(limit = Number.POSITIVE_INFINITY): Promise<string[]> {
    const walk = async (dir: string, depth: number): Promise<string[]> => {
      if (depth === 3) return [dir];
      const names = (await list(dir)).filter((e) => e.isDirectory() && /^\d+$/.test(e.name)).map((e) => e.name);
      const inside = names.sort().reverse().map((n) => join(dir, n));
      // all of them: side by side; only the newest: no further than needed
      if (limit === Number.POSITIVE_INFINITY) return (await Promise.all(inside.map((d) => walk(d, depth + 1)))).flat();
      const found: string[] = [];
      for (const d of inside) {
        if (found.length >= limit) break;
        found.push(...(await walk(d, depth + 1)));
      }
      return found.slice(0, limit);
    };
    return walk(join(this.home ?? '', 'sessions'), 0);
  }

  /** New files of these days, the oldest first: a thread comes before the helpers it started later, also on another day. */
  private async scanDays(dirs: string[], out: NormalizedEvent[][], initial: boolean): Promise<void> {
    const names = await Promise.all(dirs.map(list));
    const fresh = dirs.flatMap((dir, i) =>
      names[i]!
        .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
        .map((e) => ({ dir, path: join(dir, e.name) }))
        .filter(({ path }) => !this.files.has(path) && !this.internal.has(path))
    );
    const stats = await Promise.all(fresh.map((c) => statOf(c.path)));
    const recent = fresh.flatMap((c, i) => {
      const st = stats[i];
      return st && this.now() - st.mtimeMs <= this.historyMs ? [{ ...c, st }] : [];
    });
    recent.sort((a, b) => (a.path < b.path ? -1 : 1));
    for (let i = 0; i < recent.length && this.running; i += AT_ONCE) {
      const part = recent.slice(i, i + AT_ONCE);
      const lines = await Promise.all(part.map((c) => firstLine(c.path)));
      if (!this.running) return;
      const found = part.flatMap((c, k) => {
        const f = this.follow(c, lines[k]);
        return f ? [{ f, st: c.st, events: [] as NormalizedEvent[][] }] : [];
      });
      await Promise.all(found.map(({ f, st, events }) => this.read(f, st, events, initial ? 'initial' : 'found')));
      for (const { events } of found) out.push(...events);
    }
  }

  /** Follow a new file from now on; undefined when it is nobody's session, or not known yet. */
  private follow({ dir, path, st }: { dir: string; path: string; st: Stats }, line: string | undefined): Followed | undefined {
    const thread = line === undefined ? undefined : codexThread(line, (id) => this.roots.get(id));
    if (!thread) {
      // still being written (that does not change the folder): look again at the next tick
      if (this.now() - st.mtimeMs < FRESH_MS && this.days.has(dir)) this.days.set(dir, 0);
      return undefined;
    }
    if (thread.kind === 'internal') {
      this.internal.add(path);
      return undefined;
    }
    this.roots.set(thread.id, thread.kind === 'main' ? thread.id : thread.ref.sessionId.slice('codex:'.length));
    const f: Followed = {
      path,
      tailer: new FileTailer(path, { tailBytes: TAIL_BYTES }),
      ctx: createCodexContext(thread, { at: st.mtimeMs }),
      size: 0,
      mtimeMs: st.mtimeMs,
      ino: st.ino,
      grownAt: st.mtimeMs,
      announced: false
    };
    this.files.set(path, f);
    return f;
  }

  private async readTitles(out: NormalizedEvent[][]): Promise<void> {
    const path = join(this.home ?? '', 'session_index.jsonl');
    const st = await statOf(path);
    const key = st ? `${st.size}:${st.mtimeMs}` : '';
    if (!st || key === this.indexKey) return;
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch {
      return;
    }
    this.indexKey = key;
    const titles = new Map<string, string>();
    for (const line of text.split('\n')) {
      try {
        const r = JSON.parse(line) as { id?: unknown; thread_name?: unknown };
        if (typeof r.id === 'string' && typeof r.thread_name === 'string' && r.thread_name.trim()) titles.set(r.id, r.thread_name.trim());
      } catch {
        // empty or half-written line
      }
    }
    this.titles = titles;
    for (const f of this.files.values()) {
      if (!f.announced) continue;
      const e = this.titleOf(f, f.mtimeMs);
      if (e) out.push([e]);
    }
  }

  private titleOf(f: Followed, at: number): NormalizedEvent | undefined {
    const { thread } = f.ctx;
    const title = thread.kind === 'main' ? this.titles.get(thread.id) : undefined;
    if (!title || title === f.title) return undefined;
    f.title = title;
    return { type: 'session.meta', title: title.slice(0, 200), ref: { ...thread.ref }, at, source: 'transcript', historical: true };
  }

  /* ------------------------------------- reading -------------------------------------- */

  private async poll(f: Followed, out: NormalizedEvent[][]): Promise<void> {
    const st = await statOf(f.path);
    if (!st) {
      this.files.delete(f.path);
      // archived by the person: they are finished with it
      if (f.ctx.thread.kind === 'main' && (await statOf(join(this.home ?? '', 'archived_sessions', basename(f.path))))) {
        out.push([{ type: 'session.end', reason: 'archived', ref: { ...f.ctx.thread.ref }, at: this.now(), source: 'transcript' }]);
      }
      return;
    }
    if (st.size !== f.size || st.ino !== f.ino) await this.read(f, st, out, 'live');
    else if (this.now() - st.mtimeMs > this.historyMs) this.files.delete(f.path);
  }

  private async read(f: Followed, st: Stats, out: NormalizedEvent[][], mode: 'initial' | 'found' | 'live'): Promise<void> {
    const events: NormalizedEvent[] = [];
    const now = this.now();
    const before = { lines: f.ctx.lines, unreadable: f.ctx.unreadable };
    let grew = false;
    try {
      let more = true;
      while (more) {
        const r = f.tailer.hasStarted ? await f.tailer.readNew(st) : await f.tailer.initialRead(st);
        if (r.reset) {
          // truncated or replaced: read again from the start, old records are history
          f.ctx = createCodexContext(f.ctx.thread, { at: st.mtimeMs });
          mode = 'found';
        }
        f.ctx.historical = mode === 'initial';
        for (const line of r.lines) for (const e of parseCodexLine(line, f.ctx)) events.push(e);
        grew ||= r.grew;
        more = r.more && r.grew;
      }
      f.size = st.size;
      f.mtimeMs = st.mtimeMs;
      f.ino = st.ino;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== 'ENOENT') console.warn(`[codex] read failed: ${code ?? 'error'}`); // tried again next time
    }
    if (grew) f.grownAt = mode === 'live' ? now : st.mtimeMs;
    const { thread } = f.ctx;
    const base = { ref: { ...thread.ref }, source: 'transcript' as const };
    if (mode === 'live' && grew && !events.length) events.push({ type: 'heartbeat', signal: codexGrowthSignal(f.ctx, before), ...base, at: now });
    const at = events.find((e) => e.type !== 'heartbeat' || e.signal === 'progress')?.at;
    if (!f.announced && at !== undefined) {
      f.announced = true;
      const own: NormalizedEvent[] = [{ ...thread.meta, ...base, at }];
      if (thread.helper) own.push({ ...thread.helper, ...base, at });
      const title = this.titleOf(f, at);
      if (title) own.push(title);
      events.unshift(...own);
    }
    if (mode !== 'live') for (const e of events) if (mode === 'initial' || e.at < now - FRESH_MS) e.historical = true;
    if (events.length) out.push(events);
  }
}

/* ---------------------------------------------------------------------------------------- */

/** One batch in time order, each file's own order kept. */
function merge(files: NormalizedEvent[][]): NormalizedEvent[] {
  if (files.length <= 1) return files[0] ?? [];
  const keyed: { e: NormalizedEvent; at: number }[] = [];
  for (const events of files) {
    let at = Number.NEGATIVE_INFINITY;
    for (const e of events) keyed.push({ e, at: (at = Math.max(at, e.at)) });
  }
  return keyed.sort((a, b) => a.at - b.at).map((k) => k.e);
}

/** The complete first line of a file; undefined when it is not there (yet). */
async function firstLine(path: string): Promise<string | undefined> {
  try {
    const fh = await open(path, 'r');
    try {
      const parts: Buffer[] = [];
      for (let pos = 0; pos < FIRST_LINE_MAX; ) {
        const { bytesRead, buffer } = await fh.read(Buffer.alloc(64 * 1024), 0, 64 * 1024, pos);
        if (!bytesRead) return undefined;
        const nl = buffer.subarray(0, bytesRead).indexOf(0x0a);
        parts.push(buffer.subarray(0, nl >= 0 ? nl : bytesRead));
        if (nl >= 0) return Buffer.concat(parts).toString('utf8');
        pos += bytesRead;
      }
      return undefined;
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
}

async function statOf(path: string): Promise<Stats | undefined> {
  try {
    return await stat(path);
  } catch {
    return undefined;
  }
}

async function list(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}
