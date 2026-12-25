/**
 * Somebody is back after a week or more (pure; docs/tasks/V012.md, G5). Who was here with them most often
 * waves when they come in, and the first time they have nothing to do one of these friends meets them on
 * the lawn: hand against hand, and a chat. It never keeps anybody from their work: both have to be free.
 */
import { staffIdOfResident } from '../../sim/presence';
import type { Gestures } from './gestures';
import { MAX_STROLLERS } from './life';
import type { Host } from './plays';
import { Pastimes } from './pastimes';
import type { Actor } from './sim';

/** so many friends wave, one after the other, for so long (s) */
const WAVERS = 2;
const WAVE_S = 2;
const AFTER_S = 0.55;
/** … once whoever came in is under the arch, and no later than this after that (s) */
const LATEST_S = 6;
/** they meet on the same day, or not any more (ms) */
export const MEET_WITHIN_MS = 8 * 3_600_000;
/** another look for a friend after this long (s) */
const AGAIN_S = 1;

export interface Friends {
  idle(a: Actor): boolean;
  /** free, awake, and not in the middle of something */
  ready(a: Actor): boolean;
}
interface Back {
  a: Actor;
  /** who was here with them most often, by staff id, the most first */
  friends: readonly string[];
  /** when they came in, and another look for a friend (epoch ms) */
  since: number;
  greeted: boolean;
  /** a friend is on the way to them */
  met: boolean;
  next: number;
}
const who = (a: Actor): string | null | undefined => staffIdOfResident(a.id) ?? a.snap.staffId;

export class Reunions {
  private readonly list: Back[] = [];
  constructor(private readonly h: Host, private readonly g: Friends, private readonly pastimes: Pastimes, private readonly gestures: Gestures) {}

  add(a: Actor, friends: readonly string[], now: number): void {
    this.drop(a);
    if (friends.length) this.list.push({ a, friends, since: now, greeted: false, met: false, next: 0 });
  }
  drop(a: Actor): void {
    const i = this.list.findIndex((b) => b.a === a);
    if (i >= 0) this.list.splice(i, 1);
  }
  /** still to be met: who likes to nap does not fall asleep before that */
  expects(a: Actor): boolean {
    return this.list.some((b) => b.a === a);
  }
  /** those of them who are here and free, the best friend first */
  private here(b: Back): Actor[] {
    const out: { a: Actor; i: number }[] = [];
    for (const a of this.h.actors.values()) {
      const id = who(a);
      const i = id && a !== b.a ? b.friends.indexOf(id) : -1;
      if (i >= 0 && this.g.ready(a) && a.spot && this.stands(a)) out.push({ a, i });
    }
    return out.sort((p, q) => p.i - q.i).map((q) => q.a);
  }
  /** nobody counts on them, and they can look up from it */
  private stands(a: Actor): boolean {
    if (!a.play) return true;
    const d = Pastimes.there(a);
    return d !== null && Pastimes.alone(a) && d.pose !== 'sky' && d.pose !== 'crouch' && d.pose !== 'toss';
  }

  tick(now: number, may: boolean): void {
    const t = this.h.t;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i]!;
      const { a } = b;
      if (a.leaving || this.h.actors.get(a.id) !== a || now - b.since > MEET_WITHIN_MS) {
        this.list.splice(i, 1);
        continue;
      }
      if (b.met) {
        // until it is their turn to set out; or nothing came of it
        if (a.play || !this.pastimes.groups.some((g) => g.who.includes(a))) this.list.splice(i, 1);
        continue;
      }
      if (!may) continue;
      if (!b.greeted) {
        // under the arch they look around: then
        if (a.play?.kind === 'arrive' && !a.play.part) continue;
        b.greeted = true;
        if (now - b.since > LATEST_S * 1000) continue;
        this.here(b).slice(0, WAVERS).forEach((f, k) => {
          this.gestures.give(f, t + k * AFTER_S, WAVE_S, { pose: 'waveBig', body: f.spot!.seat === 'stand' ? Math.atan2(a.x - f.x, a.z - f.z) : null, look: a, tilt: -0.05 });
          f.settled = false;
          const d = Pastimes.of(f);
          if (d) d.next = Math.max(d.next, t + WAVE_S + 1);
        });
        continue;
      }
      // the first time they have nothing to do, at the place where they spend it
      if (now < b.next || !this.g.idle(a) || !a.spot || !this.g.ready(a) || !this.stands(a)) continue;
      b.next = now + AGAIN_S * 1000;
      if (this.pastimes.walkers > MAX_STROLLERS - 2) continue;
      const f = this.here(b)[0];
      if (f) b.met = this.pastimes.reunite(a, f);
    }
  }
  shift(ms: number): void {
    for (const b of this.list) {
      b.since -= ms;
      b.next -= ms;
    }
  }
  clear(): void {
    // whoever has been greeted by then may still be met
    for (const b of this.list) b.greeted = true;
  }
}
