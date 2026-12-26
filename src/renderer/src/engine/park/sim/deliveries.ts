/**
 * The pile of folders on my table (pure): one per person whose delivery nobody has looked at yet.
 * What a state shows as new while the park is watched is brought over by its person, with files or
 * without; what was there before, or is replayed, lies there at once. One that was looked at fades
 * away, and those above it sink.
 */
import { attentionOf } from '../../../../../shared/attention';
import { COLLAB_TIMING } from '../../../../../shared/collab';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { hash01, hashString } from '../../core/rng';
import { FOLDER_H } from '../art/props';
import { turn } from '../render/math';
import { PILE } from '../world/map';
import type { PropList } from './props';
import { pull, rest, spring, stands, type Spring } from './spring';

/** nobody waits longer than this for the way to be free */
export const QUEUE_MS = 90_000;
/** more are not drawn */
export const MAX_DRAWN = 6;
/** springs, per second */
const DOWN = 16;
const FADE = 12;
/** one that nobody puts down comes from this high */
const DROP_Y = 0.14;

/** where it is right now, and where on the pile it belongs */
interface Lying {
  x: Spring;
  y: Spring;
  z: Spring;
  yaw: Spring;
  fade: Spring;
  toX: number;
  toY: number;
  toZ: number;
  toYaw: number;
  /** 1: looked at, or below too many others */
  toFade: 0 | 1;
}
export interface Folder {
  id: AgentId;
  /** Delivery.at */
  at: number;
  /** it lies there; before that its person has it */
  placed: boolean;
  /** not placed: it lies there at this time (epoch ms) whatever happens */
  due: number;
  tint: number;
  /** null: not laid out yet, it will simply be there */
  lies: Lying | null;
}
/** the folder in somebody's hands */
export interface InHand {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class FolderPile {
  /** the oldest first, as they lie */
  readonly list: Folder[] = [];
  /** looked at: on their way out of the picture */
  private readonly old: Folder[] = [];
  /** what somebody was still to bring, and lies there since the last time this was emptied */
  readonly landed: AgentId[] = [];

  /** `since`: a delivery from after this time is news; null: none is (the park opens, or nobody watches) */
  sync(agents: readonly AgentSnapshot[], now: number, since: number | null): void {
    const have = new Map<AgentId, number>();
    for (const a of agents) if (a.delivery && attentionOf(a) === 'delivered') have.set(a.id, a.delivery.at);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]!;
      if (have.get(f.id) === f.at) continue;
      this.list.splice(i, 1);
      if (!f.lies) continue;
      f.lies.toFade = 1;
      this.old.push(f);
    }
    for (const [id, at] of have) {
      if (this.list.some((f) => f.id === id)) continue;
      const fresh = since !== null && at >= since && now - at <= COLLAB_TIMING.playableMs;
      this.list.push({ id, at, placed: !fresh, due: now + QUEUE_MS, tint: fresh ? 0 : hashString(id) % 3, lies: null });
    }
    this.list.sort((a, b) => a.at - b.at);
    this.layOut();
  }

  /** where on the pile each one belongs now; what was not there yet lies there at once */
  private layOut(): void {
    let n = 0;
    for (const f of this.list) if (f.placed) n++;
    let level = Math.min(n, MAX_DRAWN) - n;
    for (const f of this.list) {
      if (!f.placed) continue;
      // the oldest of too many sink into the table
      const toY = PILE.y + Math.max(-1, level) * FOLDER_H;
      const toFade = level++ < 0 ? 1 : 0;
      if (f.lies) {
        f.lies.toY = toY;
        f.lies.toFade = toFade;
        continue;
      }
      const h = hashString(f.id);
      const [toX, toZ, toYaw] = [PILE.x + (hash01(h, 1) - 0.5) * 0.03, PILE.z + (hash01(h, 2) - 0.5) * 0.04, Math.PI + (hash01(h, 3) - 0.5) * 0.5];
      f.lies = { x: spring(toX), y: spring(toY), z: spring(toZ), yaw: spring(toYaw), fade: spring(toFade), toX, toY, toZ, toYaw, toFade };
    }
  }

  /** the live moment came: true while somebody brings it, also when the state is not here yet */
  comes(id: AgentId): boolean {
    for (const f of this.list) if (f.id === id) return !f.placed;
    return true;
  }
  /** who comes next */
  next(can: (id: AgentId) => boolean): Folder | null {
    for (const f of this.list) if (!f.placed && can(f.id)) return f;
    return null;
  }
  /** `from`: out of these hands; else it comes down by itself */
  put(id: AgentId, from?: InHand): void {
    const f = this.list.find((q) => q.id === id);
    if (!f || f.placed) return;
    f.placed = true;
    this.landed.push(id);
    this.layOut();
    const l = f.lies!;
    if (from) {
      l.x.at = from.x;
      l.y.at = from.y;
      l.z.at = from.z;
      l.yaw.at = l.toYaw + turn(l.toYaw, from.yaw);
    } else {
      l.y.at += DROP_Y;
      l.fade.at = 0.98;
    }
  }
  /** all of them lie where they belong, at once */
  putAll(): void {
    for (const f of this.list) {
      if (!f.placed) this.landed.push(f.id);
      f.placed = true;
      f.lies = null;
    }
    this.old.length = 0;
    this.layOut();
  }
  /** nobody carries anything over now: all of them come down where they belong */
  landAll(): void {
    for (const f of this.list) if (!f.placed) this.put(f.id);
  }
  /**
   * `by`: who carries theirs over right now; it lies there when they put it down, not before.
   * `asked`: who is not free to bring it, however long that takes: their time begins after that
   */
  tick(dt: number, now: number, by: AgentId | null, asked: (id: AgentId) => boolean): void {
    for (const f of this.list) {
      if (f.placed || f.id === by) continue;
      if (asked(f.id)) f.due = now + QUEUE_MS;
      else if (now >= f.due) this.put(f.id);
    }
    for (const f of this.list) if (f.lies) this.move(f.lies, dt);
    for (let i = this.old.length - 1; i >= 0; i--) if (this.move(this.old[i]!.lies!, dt)) this.old.splice(i, 1);
  }
  /** true: it lies still */
  private move(l: Lying, dt: number): boolean {
    if (this.still(l)) return true;
    pull(l.x, l.toX, DOWN, dt);
    pull(l.y, l.toY, DOWN, dt);
    pull(l.z, l.toZ, DOWN, dt);
    pull(l.yaw, l.toYaw, DOWN, dt);
    pull(l.fade, l.toFade, FADE, dt);
    if (!stands(l.x, l.toX, 0.001) || !stands(l.y, l.toY, 0.001) || !stands(l.z, l.toZ, 0.001) || !stands(l.yaw, l.toYaw, 0.01) || !stands(l.fade, l.toFade, 0.01)) return false;
    rest(l.x, l.toX);
    rest(l.y, l.toY);
    rest(l.z, l.toZ);
    rest(l.yaw, l.toYaw);
    rest(l.fade, l.toFade);
    return true;
  }
  private still(l: Lying): boolean {
    return l.x.at === l.toX && l.y.at === l.toY && l.z.at === l.toZ && l.yaw.at === l.toYaw && l.fade.at === l.toFade;
  }
  /** the clock was set back by `ms` */
  shift(ms: number): void {
    for (const f of this.list) f.due -= ms;
  }
  has(id: AgentId): boolean {
    for (const f of this.list) if (f.id === id) return f.placed;
    return false;
  }
  /** something will change soon by itself; those whose person is not free yet have to wait for them */
  busyWithout(asked: (id: AgentId) => boolean): boolean {
    if (this.old.length) return true;
    for (const f of this.list) if (f.placed ? f.lies && !this.still(f.lies) : !asked(f.id)) return true;
    return false;
  }
  get top(): AgentId | null {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i]!.placed) return this.list[i]!.id;
    return null;
  }
  draw(out: PropList): void {
    for (const some of [this.old, this.list])
      for (const f of some) {
        const l = f.lies;
        if (l && l.fade.at < 1) out.put('folder', l.x.at, l.y.at, l.z.at, l.yaw.at, 0, 0, 1, Math.max(0, l.fade.at), f.tint);
      }
  }
}
