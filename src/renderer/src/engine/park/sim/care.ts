/**
 * They care about me (pure; docs/tasks/V012.md, E4): two cups of coffee when I sit somewhere for a while,
 * a duck pointed out to me at the water, a wave when I am back, a look up when the pointer rests on
 * them, hands on the hips when they were lifted once too often. Each of these is rare on purpose: the
 * shortest time between two of a kind stands at its name. (Two who talk make room for me: pastimes.ts.
 * Two on a bench do: plays.ts.)
 */
import { hash01 } from '../../core/rng';
import { turn } from '../render/math';
import type { Spot } from '../world/map';
import { characterOf } from './character';
import { CUP_S, type Cup, type Cups, type Place } from './cups';
import type { Gestures, Point } from './gestures';
import { LEISURE_V, MAX_STROLLERS } from './life';
import type { Host } from './plays';
import { Pastimes, type Doing } from './pastimes';
import type { Actor } from './sim';

/** a coffee: I have sat there this long (ms), and up to so much longer; never again before that */
export const TREAT_AFTER_MS = 20_000;
const TREAT_LATER_MS = 25_000;
export const TREAT_EVERY_MS = 10 * 60_000;
/** they stay beside me for this long (ms), and are not the shy ones */
const STAY_MS: readonly [number, number] = [45_000, 75_000];
const SOCIABLE = 0.4;
/**
 * They stand so far in front of me with it, and so far to my side: hand to hand (m). Never right before me, so
 * that my face and the cup are to be seen; beside me when I sit on a blanket, where nobody walks
 */
const OFFER_AT: readonly (readonly [number, number])[] = [[0.62, 0.55], [0.72, 0.55], [0.85, 0.5]];
const OFFER_ON_BLANKET: readonly (readonly [number, number])[] = [[-0.11, 0.76], [-0.2, 0.85], [0, 0.9]];
/** in the picture they are at least so far to the side of me (m), or behind me */
const CLEAR = 0.42;
/** a duck is pointed out to me by somebody this near (m), and not again before that (ms) */
export const POINT_NEAR = 3.5;
export const POINT_EVERY_MS = 2 * 60_000;
/** a wave when I am back, for this long (s) */
const HELLO_S = 2.1;
export const HELLO_EVERY_MS = 10 * 60_000;
/** lifted this often within this time: they have something to say about it, for so long (s) */
export const LIFTS = 3;
export const LIFTS_MS = 60_000;
export const HUFF_S = 2;
/** the pointer rests on somebody: they look up for so long (s), and the same one not again before that (ms) */
const NOTICE_S = 1.7;
export const NOTICE_EVERY_MS = 20_000;
/** the top of a bench, and a blanket: there I leave my cup when I get up (m) */
const BENCH_Y = 0.43;
const BLANKET_Y = 0.035;
/** the way there would lead through somebody who walks: another look after this long (s) */
const LOOK_AGAIN_S = 0.5;
/** further than this nobody looks over their shoulder (rad) */
const BACK = 1.4;

/** where I sit, on something they can sit down on as well */
export interface MySeat {
  me: Actor;
  spot: Spot;
  /** since when (epoch ms) */
  since: number;
  /** places beside me */
  beside: readonly Spot[];
}
export interface CareGround {
  ready(a: Actor): boolean;
  idle(a: Actor): boolean;
  naps(a: Actor): boolean;
  taken(s: Spot, but: Actor): boolean;
  clearOf(x: number, z: number, but: Actor | null, r: number): boolean;
  mySeat(): MySeat | null;
  /** the way to whoever looks at the picture (yaw) */
  viewer(): number;
  readonly ducks: { readonly list: readonly { x: number; z: number }[] };
}

export class Care {
  /** who is on the way to me or beside me, with what, and where I sat */
  private guest: { a: Actor; d: Doing; mine: Cup; theirs: Cup; at: Spot; seat: Spot } | null = null;
  private treated = -Infinity;
  /** another look for somebody who brings it (epoch ms) */
  private retry = 0;
  private pointed = -Infinity;
  private greeted = -Infinity;
  private readonly noticed = new WeakMap<Actor, number>();
  private readonly lifts = new WeakMap<Actor, number[]>();
  /** what comes in a moment (sim time) */
  private readonly soon: { at: number; run: () => void }[] = [];

  constructor(private readonly h: Host, private readonly g: CareGround, private readonly pastimes: Pastimes, private readonly gestures: Gestures, private readonly cups: Cups) {}

  // ------------------------------------------------------------------ the pointer

  /** they are in the hand once more */
  lifted(a: Actor, now: number): void {
    this.lifts.set(a, [...(this.lifts.get(a) ?? []).filter((t) => now - t < LIFTS_MS), now]);
  }
  /** they are down again: was that once too often? */
  fedUp(a: Actor): boolean {
    // counted from lift to lift, however long the last one took
    if ((this.lifts.get(a)?.length ?? 0) < LIFTS) return false;
    this.lifts.delete(a);
    return true;
  }
  /** free, at a place, awake, and in a pose somebody can look up from */
  private open(a: Actor): boolean {
    if (a.kind === 'me' || !this.g.idle(a) || !a.spot || a.air || a.waveTill > this.h.t || this.g.naps(a)) return false;
    if (!a.play) return true;
    const d = Pastimes.there(a);
    return d !== null && d.what !== 'treat' && d.pose !== 'sky' && d.pose !== 'toss';
  }
  notice(a: Actor, yaw: number, now: number): boolean {
    if (!this.open(a) || this.gestures.has(a) || now - (this.noticed.get(a) ?? -Infinity) < NOTICE_EVERY_MS) return false;
    this.noticed.set(a, now);
    // who stands with the back to me turns a little; who squats leans forward: their head has further to go
    const back = a.spot!.seat === 'stand' && Math.abs(turn(a.yaw, yaw)) > BACK;
    this.gestures.give(a, this.h.t, NOTICE_S, { body: back ? yaw : null, look: yaw, tilt: Pastimes.of(a)?.pose === 'crouch' ? -0.5 : -0.24 });
    a.settled = false;
    return true;
  }
  /** I am back after a long time: one or two wave */
  welcome(yaw: number, now: number): void {
    if (now - this.greeted < HELLO_EVERY_MS) return;
    const some = [...this.h.actors.values()]
      .filter((a) => this.open(a) && Pastimes.of(a)?.pose !== 'crouch')
      .sort((p, q) => characterOf(q.snap.staffId ?? q.id).social - characterOf(p.snap.staffId ?? p.id).social);
    if (!some.length) return;
    this.greeted = now;
    some.slice(0, some.length > 2 ? 2 : 1).forEach((a, i) => {
      const at = this.h.t + 0.5 + i * 0.55;
      this.gestures.give(a, at, HELLO_S, { pose: 'waveBig', body: a.spot!.seat === 'stand' ? yaw : null, look: yaw, tilt: -0.2 });
      this.wait(a, HELLO_S + 1.2 + i * 0.55);
    });
  }
  /** nothing new of what they do for so long (s) */
  private wait(a: Actor, s: number): void {
    const d = Pastimes.of(a);
    if (d && !d.group) d.next = Math.max(d.next, this.h.t + s);
  }

  // ------------------------------------------------------------------ at the water

  /** I stand at the edge of the pond now */
  atWater(me: Actor, now: number): void {
    if (now - this.pointed < POINT_EVERY_MS) return;
    let by: Actor | null = null;
    for (const a of this.h.actors.values()) {
      const d = Pastimes.of(a);
      // who watches the ducks, feeds them or skips stones
      if (!this.open(a) || !(d ? a.spot!.id.startsWith('water') || (d.group === null && a.spot!.id.startsWith('pond')) : a.spot!.id.startsWith('pond'))) continue;
      if (Math.hypot(a.x - me.x, a.z - me.z) <= POINT_NEAR && (!by || Math.hypot(a.x - me.x, a.z - me.z) < Math.hypot(by.x - me.x, by.z - me.z))) by = a;
    }
    if (!by) return;
    const a = by;
    const near = (p: Point): number => Math.hypot(p.x - a.x, p.z - a.z);
    const duck = [...this.g.ducks.list].sort((p, q) => near(p) - near(q))[0];
    if (!duck) return;
    this.pointed = now;
    const t = this.h.t;
    const still = (): boolean => this.open(a) && me.spot !== null;
    const to = (): number => Math.atan2(duck.x - a.x, duck.z - a.z);
    this.wait(a, 5);
    this.gestures.give(a, t + 0.3, 0.95, { look: me, tilt: -0.08 });
    this.soon.push(
      { at: t + 1.2, run: () => still() && this.gestures.give(a, t + 1.2, 1.7, { pose: 'point', body: to(), look: me, tilt: -0.08 }) },
      { at: t + 1.7, run: () => still() && this.gestures.give(me, t + 1.7, 2.6, { look: duck, tilt: 0.12 }) },
      { at: t + 2.85, run: () => still() && this.gestures.give(a, t + 2.85, 1.2, { pose: 'point', body: to(), look: duck, tilt: 0.05 }) }
    );
  }

  // ------------------------------------------------------------------ a coffee

  /** I hold the cup I was given */
  get cup(): boolean {
    const g = this.guest;
    return g !== null && 'a' in g.mine.at && g.mine.at.a.kind === 'me';
  }
  /** this cup is still somebody's */
  has(c: Cup): boolean {
    const g = this.guest;
    return g !== null && (c === g.mine || c === g.theirs);
  }

  /**
   * Where they stand to hand it to me, and where they sit down afterwards: a little to my side, on the one of
   * their place when that can be, so that they do not walk across me; never between me and whoever looks
   */
  private offer({ me, spot }: MySeat, free: readonly Spot[]): { at: readonly [number, number]; beside: Spot } | null {
    const [s, c] = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
    const v = this.g.viewer();
    const list = [1, -1].flatMap((over) =>
      free.flatMap((beside) => {
        const k = over * (Math.sign((beside.x - spot.x) * c - (beside.z - spot.z) * s) || 1);
        return (spot.seat === 'ground' ? OFFER_ON_BLANKET : OFFER_AT).map(([far, by]) => ({ beside, x: s * far + c * by * k, z: c * far - s * by * k }));
      })
    );
    /** how far beside me they are in the picture; behind me nobody hides me */
    const seen = ({ x, z }: Point): number => (x * Math.sin(v) + z * Math.cos(v) < 0 ? CLEAR : Math.min(CLEAR, Math.abs(x * Math.cos(v) - z * Math.sin(v))));
    const q = list.filter(({ x, z }) => this.h.paths.isOpen(spot.x + x, spot.z + z) && this.g.clearOf(spot.x + x, spot.z + z, me, 0.4)).sort((p, o) => seen(o) - seen(p))[0];
    return q ? { at: [spot.x + q.x, spot.z + q.z], beside: q.beside } : null;
  }
  private look(seat: MySeat, now: number): void {
    if (now < this.retry || now - this.treated < TREAT_EVERY_MS || now - seat.since < TREAT_AFTER_MS + TREAT_LATER_MS * hash01(this.h.seed + 0xc0ff, Math.floor(seat.since / 1000)) || this.pastimes.walkers >= MAX_STROLLERS) return;
    const { me, spot } = seat;
    const found = this.offer(seat, seat.beside.filter((s) => !this.g.taken(s, me)));
    if (!found) return;
    const { at, beside } = found;
    const social = (a: Actor): number => characterOf(a.snap.staffId ?? a.id).social;
    const a = [...this.h.actors.values()]
      .filter((o) => this.g.ready(o) && !o.play && o.spot !== null && o.spot === o.goal && social(o) >= SOCIABLE)
      .sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - social(p) * 6 - Math.hypot(q.x - me.x, q.z - me.z) + social(q) * 6)[0];
    if (!a) return;
    const to: Spot = { id: 'offer', x: at[0], z: at[1], yaw: Math.atan2(spot.x - at[0], spot.z - at[1]), seat: 'stand' };
    if (this.h.meets(a, to, LEISURE_V)) {
      this.retry = now + LOOK_AGAIN_S * 1000;
      return;
    }
    this.treated = now;
    const d = this.pastimes.go(a, 'treat', to);
    const [mine, theirs] = [this.cups.give(a, 'right', this.h.t), this.cups.give(a, 'left', this.h.t)];
    d.cup = theirs;
    this.guest = { a, d, mine, theirs, at: spot, seat: beside };
  }
  /** where my cup is left. On a blanket beside me: I may still sit there, with something to eat in the hand */
  private down({ x, z, yaw, seat }: Spot): Place {
    if (seat !== 'ground') return { x, y: BENCH_Y, z };
    return { x: x + Math.sin(yaw) * 0.3 - Math.cos(yaw) * 0.32, y: BLANKET_Y, z: z + Math.cos(yaw) * 0.3 + Math.sin(yaw) * 0.32 };
  }
  private bring(now: number): void {
    const g = this.guest!;
    const { a, d } = g;
    const t = this.h.t;
    // something came up for them, or they are home again
    if (Pastimes.of(a) !== d) {
      this.guest = null;
      return;
    }
    const seat = this.g.mySeat();
    const gone = !seat || seat.spot !== g.at;
    if (d.home) return;
    // I got up: my cup stays where I sat
    if (gone && 'a' in g.mine.at && g.mine.at.a.kind === 'me') this.cups.move(g.mine, this.down(g.at), t);
    if (!Pastimes.there(a)) {
      // I am off before they are there
      if (gone && d.n === 0) this.pastimes.leave(a);
      return;
    }
    if (gone && d.till > now + 1500) d.till = now + 1500;
    if (now >= d.till) {
      // they take both cups along
      const [mine, theirs] = [g.mine.at, g.theirs.at];
      if (!('a' in mine) || mine.a !== a) {
        // one in each hand: theirs has to be out of the left one first
        if ('a' in theirs && theirs.hand === 'left') this.cups.move(g.theirs, { a, hand: 'right' }, t);
        else this.cups.move(g.mine, { a, hand: 'left' }, t);
        d.quick = t + CUP_S;
        d.till = now + CUP_S * 1000 + 100;
      } else this.pastimes.leave(a);
      return;
    }
    if (gone || t < d.next) return;
    const { me } = seat;
    d.look = me;
    const act = (pose: Doing['pose'], s: number): void => {
      d.pose = pose;
      d.since = t;
      d.next = t + s;
      d.quick = t + s;
      d.n++;
    };
    switch (d.n) {
      case 0:
        this.gestures.give(me, t, 3.2, { look: a, tilt: -0.16 });
        return act('offer', 1.1);
      case 1:
        this.cups.move(g.mine, { a: me, hand: 'right' }, t);
        return act('offer', CUP_S + 0.45);
      case 2:
        this.cups.move(g.theirs, { a, hand: 'right' }, t);
        return act('stand', CUP_S + 0.3);
      case 3:
        // on the way round to the place beside me, when there is still room
        if (this.g.taken(g.seat, a) && !this.g.mySeat()?.beside.some((s) => !this.g.taken(s, a) && (g.seat = s))) {
          d.till = now;
          return;
        }
        if (this.pastimes.walkers >= MAX_STROLLERS) return;
        d.n++;
        d.quick = 0;
        d.eased = false;
        a.play!.spot = g.seat;
        a.play!.part = 0;
        this.h.head(a);
        return;
      default:
        if (d.till === Infinity) d.till = now + STAY_MS[0] + (STAY_MS[1] - STAY_MS[0]) * hash01(this.h.seed + 0xc0ff, Math.floor(now / 1000));
        d.pose = 'mug';
        // now and then a look at me, else into the park
        d.look = d.n++ % 2 ? null : me;
        d.next = t + (d.look ? 4 : 9);
    }
  }

  tick(now: number, may: boolean): void {
    const t = this.h.t;
    for (let i = this.soon.length - 1; i >= 0; i--) if (t >= this.soon[i]!.at) this.soon.splice(i, 1)[0]!.run();
    if (this.guest) this.bring(now);
    else if (may) {
      const seat = this.g.mySeat();
      if (seat) this.look(seat, now);
    }
  }
  clear(): void {
    this.guest = null;
    this.soon.length = 0;
  }
  shift(ms: number): void {
    this.treated -= ms;
    this.retry -= ms;
    this.pointed -= ms;
    this.greeted -= ms;
    for (const a of this.h.actors.values()) {
      const l = this.lifts.get(a);
      const n = this.noticed.get(a);
      if (n !== undefined) this.noticed.set(a, n - ms);
      if (l) this.lifts.set(a, l.map((x) => x - ms));
    }
  }
  get busy(): boolean {
    return this.soon.length > 0;
  }
}
