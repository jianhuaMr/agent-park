/**
 * The three tools whose sessions the park shows, side by side (docs/PARK.md, "接入"): Claude Code,
 * Codex and the Antigravity CLI. Each is a `SessionSource` of its own; this class starts them,
 * switches them on and off (Settings → Connections) and keeps them apart: one that fails, hangs
 * or finds nothing never affects the others.
 *
 * - The tool of a session is in its id (`providerOf`), so is the dialect the state core reads it with.
 * - A tool that is switched off is not read at all, and events still under way (also live signals
 *   from Claude Code's hooks) are dropped by the gate of `sink`.
 * - Demo people pass the gate always: they belong to no tool on this computer.
 * - Each time a tool is switched on it gets a reader of its own, which starts at once. The one
 *   before is out from the moment of the switch: whatever it still finds is dropped, and how long
 *   it takes to finish (a slow disk, a call that never answers) holds up nobody.
 */
import { existsSync } from 'node:fs';
import type { NormalizedEvent } from '@shared/events';
import { PROVIDERS, providerOf, type Provider } from '@shared/provider';
import type { SourceSettings } from '@shared/types';
import type { EventSink, SourceInfo } from '../../contracts';
import type { SessionSource, SourceDialect } from './sessionSource';

/** What a tool's source reports about its folder on this computer. */
export interface SourceFacts {
  path: string;
  exists: boolean;
  sessionCount: number;
}

export interface ToolSource extends SessionSource {
  info(): SourceFacts;
}

/** builds a fresh source that emits into `sink`; called again each time the tool is switched on */
export type SourceFactory = (sink: EventSink, windows: SourceWindows) => ToolSource;

export interface SourceWindows {
  historyHours: number;
  activeWindowMinutes: number;
}

export interface AllSourcesOptions {
  /** the state core's intake */
  sink: EventSink;
  factories: Record<Provider, SourceFactory>;
  dialects: Record<Provider, SourceDialect>;
  enabled: SourceSettings;
  windows: SourceWindows;
  /** a tool's people leave at once (it was switched off) */
  onRemoved: (provider: Provider) => void;
  onError?: (provider: Provider, err: unknown) => void;
  /** the first load waits at most this long for Codex or Antigravity (default 15 s); the tool goes on in the background */
  startTimeoutMs?: number;
}

export class AllSources {
  /** the gated intake: also where Claude Code's live signals (hooks) go in */
  readonly sink: EventSink;

  private readonly opts: AllSourcesOptions;
  private readonly windows: SourceWindows;
  private readonly on: Record<Provider, boolean>;
  private readonly sources = new Map<Provider, ToolSource>();
  /** the pass of each tool's current reader; a reader that was replaced or switched off has lost its own */
  private readonly passesOf = new Map<Provider, { valid: boolean }>();
  /** starts and stops still under way: the end of the app waits for them (within its limit) */
  private readonly pending = new Map<Provider, Set<Promise<void>>>(PROVIDERS.map((p) => [p, new Set()]));
  private started = false;
  private stopped = false;

  constructor(opts: AllSourcesOptions) {
    this.opts = opts;
    this.windows = { ...opts.windows };
    this.on = { ...opts.enabled };
    this.sink = this.gate((e) => this.passes(e));
    for (const p of PROVIDERS) this.build(p);
  }

  /** The words of the tool a session belongs to. */
  dialectFor = (sessionId: string): SourceDialect => this.opts.dialects[providerOf(sessionId)];

  /** Start every tool that is switched on. Never rejects; resolves when all have loaded (or given up waiting). */
  async start(): Promise<void> {
    this.started = true;
    await Promise.all(PROVIDERS.filter((p) => this.on[p]).map((p) => this.within(p, this.run(p, () => this.startOne(p)))));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await Promise.all(
      PROVIDERS.map((p) => {
        void this.run(p, () => this.stopOne(p));
        return this.within(p, Promise.all(this.pending.get(p)!).then(() => undefined));
      })
    );
  }

  setWindows(w: Partial<SourceWindows>): void {
    Object.assign(this.windows, w);
    for (const [p, s] of this.sources) this.guard(p, () => s.setWindows(w));
  }

  /** Switch tools on or off. Off: their people leave at once. On: their recent history is read again. */
  async setEnabled(next: SourceSettings): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const p of PROVIDERS) {
      if (next[p] === this.on[p]) continue;
      this.on[p] = next[p];
      const reading = this.started && !this.stopped;
      if (reading) this.revoke(p);
      if (!next[p]) this.opts.onRemoved(p);
      if (!reading) continue;
      if (next[p]) {
        this.build(p);
        jobs.push(this.run(p, () => this.startOne(p)));
      } else jobs.push(this.run(p, () => this.stopOne(p)));
    }
    await Promise.all(jobs);
  }

  info(): SourceInfo[] {
    return PROVIDERS.map((provider) => {
      const facts = this.guard(provider, () => this.sources.get(provider)?.info());
      return {
        provider,
        enabled: this.on[provider],
        // a tool that is switched off is not read: only look whether its folder is there
        exists: !!facts && (facts.exists || (!this.on[provider] && facts.path !== '' && existsSync(facts.path))),
        sessionCount: this.on[provider] ? (facts?.sessionCount ?? 0) : 0
      };
    });
  }

  /* ------------------------------------ internals ------------------------------------ */

  private passes(e: NormalizedEvent): boolean {
    return e.source === 'demo' || this.on[providerOf(e.ref.sessionId)];
  }

  private gate(open: (e: NormalizedEvent) => boolean): EventSink {
    const { sink } = this.opts;
    return {
      emit: (e) => {
        if (open(e)) sink.emit(e);
      },
      emitMany: (es) => {
        const kept = es.every(open) ? es : es.filter(open);
        if (kept.length) sink.emitMany(kept);
      }
    };
  }

  private revoke(p: Provider): void {
    const pass = this.passesOf.get(p);
    if (pass) pass.valid = false;
  }

  private build(p: Provider): void {
    this.revoke(p);
    this.sources.delete(p);
    const pass = { valid: true };
    this.passesOf.set(p, pass);
    const s = this.guard(p, () => this.opts.factories[p](this.gate((e) => pass.valid && this.passes(e)), { ...this.windows }));
    if (s) this.sources.set(p, s);
  }

  private async startOne(p: Provider): Promise<void> {
    if (this.on[p] && !this.stopped) await this.sources.get(p)?.start();
  }

  private async stopOne(p: Provider): Promise<void> {
    await this.sources.get(p)?.stop();
  }

  private run(p: Provider, job: () => Promise<void>): Promise<void> {
    const running = this.pending.get(p)!;
    const done: Promise<void> = job()
      .catch((err: unknown) => this.fail(p, err))
      .finally(() => running.delete(done));
    running.add(done);
    return done;
  }

  private within(p: Provider, job: Promise<void>): Promise<void> {
    // Claude Code's own replay is waited for, however long its history is
    if (p === 'claude') return job;
    const ms = this.opts.startTimeoutMs ?? 15_000;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        console.warn(`[core] ${p}: no answer after ${ms} ms, going on without waiting`);
        resolve();
      }, ms);
      timer.unref?.();
      void job.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private guard<T>(p: Provider, fn: () => T): T | undefined {
    try {
      return fn();
    } catch (err) {
      this.fail(p, err);
      return undefined;
    }
  }

  private fail(p: Provider, err: unknown): void {
    console.warn(`[core] ${p}: sessions could not be read`, err instanceof Error ? err.name : 'error');
    this.opts.onError?.(p, err);
  }
}
