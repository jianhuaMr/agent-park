/**
 * The pile of folders on my table (pure): one per person whose delivery nobody has looked at yet.
 * A delivery that just happened waits a moment for its walk (Stage.play); anything else lies there
 * at once.
 */
import { attentionOf } from '../../../../../shared/attention';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';

/** a fresh delivery waits this long for the live moment that brings it over */
export const GRACE_MS = 1200;
/** nobody waits longer than this for the way to be free */
export const QUEUE_MS = 45_000;
/** more are not drawn */
export const MAX_DRAWN = 6;

export interface Folder {
  id: AgentId;
  /** Delivery.at */
  at: number;
  placed: boolean;
  /** not placed: it lies there at this time (epoch ms) whatever happens */
  due: number;
  /** a person brings it (waiting for their turn, or on the way) */
  walked: boolean;
  /** sim time it was put down, for the little drop; -1: lies there since ever */
  put: number;
}

export class FolderPile {
  /** the oldest first, as they lie */
  readonly list: Folder[] = [];
  /** live moments that came before the snapshot that has the delivery */
  private readonly early = new Map<AgentId, number>();
  /** whose snapshot was seen without a delivery: only theirs can be fresh */
  private known = new Set<AgentId>();

  sync(agents: readonly AgentSnapshot[], now: number, live: boolean): void {
    const have = new Map<AgentId, number>();
    for (const a of agents) if (a.delivery && attentionOf(a) === 'delivered') have.set(a.id, a.delivery.at);
    for (let i = this.list.length - 1; i >= 0; i--) if (have.get(this.list[i]!.id) !== this.list[i]!.at) this.list.splice(i, 1);
    for (const [id, at] of have) {
      if (this.list.some((f) => f.id === id)) continue;
      const played = (this.early.get(id) ?? 0) >= now;
      this.early.delete(id);
      const fresh = live && this.known.has(id);
      this.list.push({ id, at, placed: !fresh, due: now + (played ? QUEUE_MS : GRACE_MS), walked: fresh && played, put: -1 });
    }
    this.list.sort((a, b) => a.at - b.at);
    this.known = new Set(agents.filter((a) => a.status !== 'offline').map((a) => a.id));
    for (const [id, until] of this.early) if (until < now) this.early.delete(id);
  }

  /** the live moment: this one is carried over */
  walk(id: AgentId, now: number): boolean {
    const f = this.list.find((q) => q.id === id);
    if (!f) {
      if (!this.known.has(id)) return false;
      this.early.set(id, now + 3000);
      return true;
    }
    if (f.placed) return false;
    f.walked = true;
    f.due = now + QUEUE_MS;
    return true;
  }
  /** who comes next */
  next(): Folder | null {
    for (const f of this.list) if (!f.placed && f.walked) return f;
    return null;
  }
  put(id: AgentId, t: number): void {
    const f = this.list.find((q) => q.id === id);
    if (!f || f.placed) return;
    f.placed = true;
    f.put = t;
  }
  putAll(): void {
    for (const f of this.list) {
      f.placed = true;
      f.put = -1;
    }
  }
  /** `by`: who carries theirs over right now; it lies there when they put it down, not before */
  tick(now: number, t: number, by: AgentId | null): void {
    for (const f of this.list) if (!f.placed && now >= f.due && f.id !== by) this.put(f.id, t);
  }
  /** nobody carries anything over now: all of them come down where they belong */
  landAll(t: number): void {
    for (const f of this.list) this.put(f.id, t);
  }
  /** the clock was set back by `ms` */
  shift(ms: number): void {
    for (const f of this.list) f.due -= ms;
    for (const [id, until] of this.early) this.early.set(id, until - ms);
  }
  has(id: AgentId): boolean {
    for (const f of this.list) if (f.id === id) return f.placed;
    return false;
  }
  /** something will change soon by itself */
  get busy(): boolean {
    for (const f of this.list) if (!f.placed) return true;
    return false;
  }
  get top(): AgentId | null {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.placed) return this.list[i]!.id;
    return null;
  }
}
