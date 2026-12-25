/**
 * What people do of their own accord while they are free (pure; docs/tasks/V012.md, E2 and E3): one by
 * one, or two or three together. Every now and then somebody finds something else to do; what it is
 * depends on what they are like (character.ts) and on what was done lately. A state always comes
 * first: whoever has something to say drops everything, and who is left behind goes home by themselves.
 *
 * All of it is one kind of play (`pastime`, plays.ts), which holds a `Doing`: on the way there, there,
 * and on the way home. Together they have a `Group`. A new thing to do: a name in `Thing`, how much
 * somebody is drawn to it (`drawn`), where it is (`begin`), and what they do there (`solo` or `beat`).
 */
import { hash01 } from '../../core/rng';
import { HAND_AT, MOMENT, ONCE, type PoseName } from '../art/person';
import { turn } from '../render/math';
import { BLANKETS, POND, ROUND, type Pt, type Spot } from '../world/map';
import { BESIDE, faceOn, FLOWER_SPOTS, HANDS_APART, meeting, MEETINGS, onlooker, PHOTO_SPOTS, SKY, WATER_SPOTS } from '../world/places';
import { characterOf } from './character';
import { Cups, type Cup } from './cups';
import type { Ducks } from './ducks';
import type { Point } from './gestures';
import { needsMe } from '../../../../../shared/attention';
import type { Meals } from './meals';
import { LEISURE_V, MAX_STROLLERS, pauseMs, quietMs, stillMs } from './life';
import type { Host, Play } from './plays';
import type { Nature, Picnic, PropList } from './props';
import type { Actor } from './sim';
import { Throws } from './throws';

export const ALONE = ['music', 'book', 'mug', 'stretch', 'sky', 'flowers', 'stones', 'feed', 'photos', 'sapling', 'stroll'] as const;
export const TOGETHER = ['chat', 'coffee', 'picnic', 'chess'] as const;
export type Alone = (typeof ALONE)[number];
export type Together = (typeof TOGETHER)[number];
/** `treat`: somebody brings me a coffee (care.ts); `errand`: something of the island leads them for a moment (chains.ts), which also says when it is over */
export type Thing = Alone | Together | 'treat' | 'errand';
/** what they do there is said by somebody else */
const led = (what: Thing): boolean => what === 'treat' || what === 'errand';
const shared = (what: Thing): what is Together => (TOGETHER as readonly string[]).includes(what);

/** nothing takes less or more than this once they are there (ms) */
export const LASTS_MS: readonly [number, number] = [45_000, 150_000];
const SPAN: Readonly<Record<Exclude<Thing, 'stroll' | 'treat' | 'errand'>, readonly [number, number]>> = {
  music: [60_000, 150_000], book: [70_000, 150_000], mug: [45_000, 90_000], stretch: [45_000, 70_000], sky: [60_000, 140_000], flowers: [45_000, 75_000],
  stones: [45_000, 80_000], feed: [45_000, 85_000], photos: [45_000, 75_000], sapling: [45_000, 70_000], chat: [45_000, 110_000], coffee: [70_000, 140_000], picnic: [75_000, 150_000], chess: [90_000, 150_000]
};
/** fewer free people than this are few */
const FEW = 4;
/** back at their place they stay there at least so long before the next thing (ms) */
export const REST_MS: readonly [number, number] = [6_000, 22_000];
/** … and for whoever naps then (nothing to do for long) */
export const NAP_MS: readonly [number, number] = [25_000, 80_000];
/** the friends are not all there after this long: it begins without them, or not at all (ms) */
const GATHER_MS = 40_000;
/** a chess board stays on its table so long for the next two (ms), and goes in this time (s) */
export const BOARD_MS = 180_000;
const BOARD_S = 0.4;
/** what was done lately is done less: half of it is forgotten after this long (ms) */
const FORGET_MS = 180_000;
/** from the middle of a round table to a cup that stands on it, and how far beside the middle of its owner (m) */
const CUP_AT = 0.52;
const CUP_SIDE = 0.17;
const TABLE_Y = 0.762;
/** two who talk move apart by so much when I come up to them (m), so fast (m/s) */
const ASIDE = 0.22;
const ASIDE_V = 0.32;
/** the way would lead through somebody who walks: another look after this long (s) */
const LOOK_AGAIN_S = 0.4;
/** hand against hand: to the side of straight at each other, both the same way, so that the right hands meet (rad); they turn to it for so long first (s) */
const HANDS = Math.atan2(-HAND_AT.highFive[0], HAND_AT.highFive[2]);
const HANDS_S = 0.6;

export interface Group {
  what: Together;
  /** the table, the blanket, the bench or the meeting point; a bench is -1 - its number */
  k: number;
  who: Actor[];
  /** a place for each of them; null: they stay where they are */
  seats: Map<Actor, Spot | null>;
  /** they have not set out yet */
  waits: Actor[];
  /** when it was thought of (epoch ms), since when they are all there (sim time; NaN: not yet), and its end (epoch ms) */
  born: number;
  begun: number;
  till: number;
  /** whose turn it is, and until when (sim time) */
  turn: number;
  next: number;
  n: number;
  /** stands beside the board and looks on */
  watcher: Actor | null;
  /** somebody had to go: the others look after them until then (sim time) */
  after: { a: Actor; till: number } | null;
  /** I stand near them since then (epoch ms; -Infinity: never did), and whether I still do */
  met: number;
  near: boolean;
  /** they have not seen each other for long: first of all hand against hand; how far that is (0: not begun, 3: done) */
  hands: number;
}

export interface Doing {
  what: Thing;
  /** how long it takes (ms), and when it is over (epoch ms; Infinity: not there yet, or the group says when) */
  span: number;
  till: number;
  pose: PoseName;
  /** the pose began, and the next one comes (sim time) */
  since: number;
  next: number;
  n: number;
  /** something is thrown, or they lie down: every picture counts until then (sim time) */
  quick: number;
  /** they sit or stand there as they should: what they do from now on is small */
  eased: boolean;
  /** on the way back to their own place */
  home: boolean;
  look: Point | null;
  group: Group | null;
  cup: Cup | null;
  /** there is something out of the basket for them (meals.ts) */
  eats: boolean;
  /** how far they stepped aside for me, 0 … 1, and which way that is (a unit vector) */
  aside: number;
  away: Point | null;
  /** not off home before this, somebody comes by (sim time) */
  wait: number;
  /** the way they face for a moment; null: as the place has it */
  body: number | null;
}

/** what the pastimes need besides the park itself */
export interface Ground {
  /** nothing to do, not asleep where they sit, and not in the middle of something */
  ready(a: Actor): boolean;
  idle(a: Actor): boolean;
  clearOf(x: number, z: number, but: Actor | null, r: number): boolean;
  /** somebody else has this seat or comes to it */
  taken(s: Spot, but: Actor): boolean;
  /** off for a walk with a few stops */
  stroll(a: Actor): boolean;
  readonly nature: Nature;
  readonly ducks: Ducks;
  readonly picnic: Picnic;
  readonly meals: Meals;
  /** this blanket is rolled out */
  lies(k: number): boolean;
  readonly cups: Cups;
  /** there are photos on the line */
  readonly photos: boolean;
  /** the ducks had something from them: one may come ashore for more */
  fed(a: Actor, d: Doing): void;
  /** the seats where somebody's things are, by id */
  kept(): readonly string[];
  /** beside the young tree; null: there is none yet */
  readonly sapling: Spot | null;
}

const lerp = ([a, b]: readonly [number, number], u: number): number => a + (b - a) * u;

export class Pastimes {
  readonly throws = new Throws();
  readonly groups: Group[] = [];
  /** the boards on the round tables: since when (sim time), until when nobody plays on (epoch ms), and since when it goes (sim time) */
  private readonly boards = new Map<number, { at: number; till: number; off: number | null }>();
  /** when somebody last found something to do (epoch ms), and how often that was */
  private last = -Infinity;
  /** the second screen: since when somebody is on a stroll (null: nobody), when the last one ended (epoch ms), and how long it took */
  private out: number | null = null;
  private ended = -Infinity;
  private took = 0;
  private n = 0;
  private draws = 0;
  /** how often each thing was done lately */
  private readonly lately = new Map<Thing, { n: number; at: number }>();
  private readonly mine = new WeakMap<Actor, Thing[]>();
  private now = 0;
  /** the playground: nothing but this */
  only: Thing | null = null;
  /** false: a stroll now and then is all there is (the second screen) */
  wide = true;
  /** nobody could begin anything: another look then (epoch ms) */
  private retry = 0;

  constructor(private readonly h: Host, private readonly g: Ground) {}

  private rnd(): number {
    return hash01(this.h.seed + 0x57a11, this.draws++);
  }

  // ------------------------------------------------------------------ who is where

  static of(a: Actor): Doing | null {
    return a.play?.kind === 'pastime' ? a.play.doing : null;
  }
  /** they are at the place of it */
  static there(a: Actor): Doing | null {
    const d = Pastimes.of(a);
    return d && a.spot && a.play!.part === 1 && !d.home ? d : null;
  }
  /** by themselves: whoever wants something of them may have it */
  static alone(a: Actor): boolean {
    const d = Pastimes.of(a);
    return d !== null && d.group === null && !led(d.what);
  }
  /** what they do costs no more pictures than work does */
  rests(a: Actor): boolean {
    const d = Pastimes.there(a);
    return d !== null && d.quick <= this.h.t;
  }
  eased(a: Actor): boolean {
    return this.rests(a) && Pastimes.of(a)!.eased;
  }
  /** how many are under way for their own pleasure */
  get walkers(): number {
    let n = 0;
    for (const a of this.h.actors.values()) if (a.play?.kind === 'stroll' || (a.play?.kind === 'pastime' && !a.spot)) n++;
    return n;
  }
  /** places that are taken for a while, and not by a state: a state may have them all the same */
  near(x: number, z: number, r: number, but: Actor | null): boolean {
    for (const a of this.h.actors.values()) {
      const s = a !== but && a.play?.kind === 'pastime' && !a.play.doing!.home ? a.play.spot : null;
      if (s && Math.hypot(s.x - x, s.z - z) < r) return true;
    }
    for (const g of this.groups)
      for (const a of g.waits) {
        const s = a === but ? null : g.seats.get(a);
        if (s && Math.hypot(s.x - x, s.z - z) < r) return true;
      }
    return false;
  }
  places(): Spot[] {
    const out: Spot[] = [];
    for (const a of this.h.actors.values()) if (a.play?.kind === 'pastime' && a.play.spot && !a.play.doing!.home) out.push(a.play.spot);
    for (const g of this.groups) for (const a of g.waits) if (g.seats.get(a)) out.push(g.seats.get(a)!);
    return out;
  }

  // ------------------------------------------------------------------ begin and end

  /** how long this is done. Few people, and somebody watches closely: nearer to the shortest, else nothing new begins for minutes */
  private takes(what: keyof typeof SPAN): number {
    let n = 0;
    for (const a of this.h.actors.values()) if (a.free) n++;
    return lerp(SPAN[what], this.rnd() * (this.h.attended(this.now) ? Math.min(1, n / FEW) : 1));
  }
  private doing(what: Thing, group: Group | null): Doing {
    const span = what === 'stroll' || what === 'treat' || what === 'errand' ? 0 : this.takes(what);
    return { what, span, till: Infinity, pose: 'stand', since: this.h.t, next: this.h.t, n: 0, quick: 0, eased: false, home: false, look: null, group, cup: null, eats: false, aside: 0, away: null, wait: 0, body: null };
  }
  /** off to do this at `spot`; null: right where they are */
  go(a: Actor, what: Thing, spot: Spot | null, group: Group | null = null): Doing {
    const d = this.doing(what, group);
    a.waveTill = 0;
    a.strollAt = 0;
    a.rounds++;
    // (stones and crumbs are thrown from the same places: they may be there already)
    const there = !spot || a.spot === spot;
    a.play = { kind: 'pastime', spot, at: this.h.t, part: there ? 1 : 0, until: 0, pts: [], k: 0, pose: null, span: 0, doing: d };
    if (there) this.begins(a, d);
    else this.h.head(a);
    return d;
  }
  /** a way of a pastime is over. False: they are home, that was all */
  arrived(a: Actor, p: Play): boolean {
    const d = p.doing!;
    if (d.home) {
      a.play = null;
      return false;
    }
    this.begins(a, d);
    return true;
  }
  private begins(a: Actor, d: Doing): void {
    // (the others are not there any more: that was all)
    // an errand that was called off on the way there stays called off
    if (d.what !== 'errand') d.till = d.group || led(d.what) ? Infinity : this.now + (shared(d.what) ? 0 : d.span);
    d.next = this.h.t;
    d.pose = a.spot?.seat === 'stand' ? 'stand' : d.cup ? 'mug' : 'rest';
  }
  /** something else was on: nobody begins anything right after it */
  pause(now: number): void {
    this.last = now;
  }
  /** a pose, for so long (s); `quick`: for so long every picture counts */
  act(d: Doing, pose: PoseName, s: number, quick = 0): void {
    d.pose = pose;
    d.since = this.h.t;
    d.next = this.h.t + s;
    d.quick = quick ? this.h.t + quick : 0;
  }
  /** that was it: home, when no more than one other is under way, and not into somebody's way. Who is under way turns round at once */
  leave(a: Actor): boolean {
    const p = a.play!;
    const d = p.doing!;
    // (a seat at the round table may be their own: they are home already)
    if (!p.spot || (a.spot !== null && a.spot === a.goal)) {
      a.play = null;
      return true;
    }
    if (!this.h.watching) return false;
    if (a.spot && (this.walkers >= MAX_STROLLERS || this.h.t < d.wait)) return false;
    if (a.spot && a.goal && this.h.meets(a, a.goal, LEISURE_V)) {
      d.wait = this.h.t + LOOK_AGAIN_S;
      return false;
    }
    d.home = true;
    d.group = null;
    d.quick = 0;
    p.spot = a.goal;
    p.part = 0;
    this.h.head(a);
    return true;
  }
  /** everybody drops what they do, at once: nothing is played any more */
  clear(walk: boolean): void {
    this.groups.length = 0;
    this.boards.clear();
    this.throws.clear();
    for (const a of this.h.actors.values()) {
      if (a.play?.kind !== 'pastime') continue;
      a.play = null;
      if (walk) this.h.head(a);
    }
  }
  shift(ms: number): void {
    this.last -= ms;
    if (this.out !== null) this.out -= ms;
    this.ended -= ms;
    this.retry -= ms;
    for (const g of this.groups) {
      g.born -= ms;
      g.till -= ms;
      g.met -= ms;
    }
    for (const b of this.boards.values()) b.till -= ms;
    for (const l of this.lately.values()) l.at -= ms;
    for (const a of this.h.actors.values()) if (a.play?.doing) a.play.doing.till -= ms;
  }

  // ------------------------------------------------------------------ time

  /** `may`: somebody may begin something new */
  tick(dt: number, now: number, may: boolean): void {
    this.now = now;
    const t = this.h.t;
    for (let i = this.groups.length - 1; i >= 0; i--) if (!this.party(this.groups[i]!, now)) this.over(this.groups[i]!, now);
    for (const a of this.h.actors.values()) {
      const p = a.play;
      const d = Pastimes.of(a);
      if (!p || !d) continue;
      // the place they come back to is another one by now
      if (d.home) {
        if (p.spot !== a.goal) {
          p.spot = a.goal;
          this.h.head(a);
        }
        continue;
      }
      if (!p.spot && a.spot !== a.goal) {
        a.play = null;
        continue;
      }
      if (this.h.halting) continue;
      if (!Pastimes.there(a)) {
        // it came to nothing while they were on the way
        if (shared(d.what) && !d.group) this.leave(a);
        continue;
      }
      if (a.settled) d.eased = true;
      this.stepAside(a, d, dt);
      if (!d.group && !led(d.what)) this.solo(a, d, now);
      else if (d.what === 'errand' && now >= d.till) this.leave(a);
    }
    this.throws.step(t, this.g.nature, this.g.ducks);
    for (const [k, b] of this.boards) {
      const played = this.groups.some((g) => g.what === 'chess' && g.k === k);
      if (b.off === null && !played && (now >= b.till || !this.tableFree(k, []))) b.off = t;
      if (b.off !== null && t - b.off >= BOARD_S) this.boards.delete(k);
    }
    if (may) this.start(now);
  }

  /** now and then somebody finds something else to do */
  private start(now: number): void {
    let next: Actor | null = null;
    let alive = false;
    for (const a of this.h.actors.values()) {
      if (a.level === 'working' || needsMe(a.level)) alive = true;
      if (!a.free || a.play || a.spot === null || a.spot !== a.goal || a.air) {
        if (!a.play) a.strollAt = 0;
        continue;
      }
      // (their rest begins now, whether or not it is quiet enough for somebody to set out)
      if (!a.strollAt) a.strollAt = now + (this.wide ? lerp(a.snap.status === 'resting' ? NAP_MS : REST_MS, hash01(Math.floor(a.k * 1e6), a.rounds * 31 + 7)) : pauseMs(a.habit, a.k, a.rounds));
      if (now >= a.strollAt && (!next || a.strollAt < next.strollAt) && this.g.idle(a) && a.waveTill <= this.h.t && !this.groups.some((g) => g.waits.includes(a))) next = a;
    }
    if (this.wide) {
      if (this.walkers >= MAX_STROLLERS || now - this.last < quietMs(hash01(this.h.seed + 0x57a11, this.n), this.h.attended(now))) return;
    } else if (this.walkers) {
      this.out ??= now;
      return;
    } else {
      if (this.out !== null) this.took = now - this.out, (this.ended = now), (this.out = null);
      if (now - this.ended < stillMs(this.took, alive)) return;
    }
    if (now < this.retry) return;
    // everybody is busy: who has done the same for long enough goes on to something else right away
    if (!next) {
      let since = now - LASTS_MS[0];
      for (const a of this.h.actors.values()) {
        const d = Pastimes.there(a);
        if (!d || !Pastimes.alone(a) || d.pose === 'sky' || d.pose === 'crouch' || d.pose === 'toss' || !this.g.ready(a) || d.till - d.span > since) continue;
        next = a;
        since = d.till - d.span;
      }
    }
    if (!next) return;
    const likes = [...ALONE, ...TOGETHER].map((what) => ({ what, w: this.drawn(next!, what) })).filter((q) => (!this.wide ? q.what === 'stroll' : this.only ? q.what === this.only : q.w > 0));
    while (likes.length) {
      let u = this.rnd() * likes.reduce((s, q) => s + q.w, 0);
      let i = 0;
      while (i < likes.length - 1 && (u -= likes[i]!.w) > 0) i++;
      const q = likes.splice(i, 1)[0]!;
      if (this.begin(next, q.what)) return;
    }
    this.retry = now + LOOK_AGAIN_S * 1000;
  }
  /** how much somebody is drawn to something now */
  private drawn(a: Actor, what: Alone | Together): number {
    const c = characterOf(a.snap.staffId ?? a.id);
    const like: Readonly<Record<Alone | Together, number>> = {
      music: 0.35 + c.dreamy * 0.7,
      book: 0.15 + c.bookish + (c.favourite === 'book' ? 0.5 : 0),
      mug: 0.25 + c.social * 0.3 + (c.favourite === 'mug' ? 0.5 : 0),
      stretch: 0.25 + c.lively * 0.6,
      sky: 0.2 + c.dreamy * 1.1 + (c.favourite === 'nap' ? 0.3 : 0),
      flowers: 0.3 + c.dreamy * 0.5 + c.bookish * 0.3,
      stones: 0.2 + c.playful * 0.9,
      feed: 0.35 + c.playful * 0.4 + (c.favourite === 'ducks' ? 0.8 : 0),
      photos: this.g.photos ? 0.35 + c.dreamy * 0.4 : 0,
      sapling: this.g.sapling ? 0.35 + c.bookish * 0.3 : 0,
      stroll: 0.25 + c.lively * 0.8 + (c.favourite === 'stroll' ? 0.5 : 0),
      chat: 0.4 + c.social * 1.2,
      coffee: 0.3 + c.social * 0.9 + (c.favourite === 'mug' ? 0.3 : 0),
      picnic: 0.35 + c.social * 0.7 + c.playful * 0.3,
      chess: 0.3 + c.bookish * 0.5 + c.playful * 0.7 + (this.boards.size ? 0.6 : 0)
    };
    // what was done lately, by anybody or by them, can wait
    const l = this.lately.get(what);
    const often = l ? l.n * 0.5 ** ((this.now - l.at) / FORGET_MS) : 0;
    const again = this.mine.get(a)?.includes(what) ? 0.12 : 1;
    return (like[what] * again) / (1 + 2.5 * often) ** 1.5;
  }
  private did(who: readonly Actor[], what: Alone | Together): void {
    const l = this.lately.get(what);
    this.lately.set(what, { n: 1 + (l ? l.n * 0.5 ** ((this.now - l.at) / FORGET_MS) : 0), at: this.now });
    for (const a of who) this.mine.set(a, [what, ...(this.mine.get(a) ?? [])].slice(0, 2));
    this.last = this.now;
    this.n++;
  }

  /** `a` begins this now, if there is a place for it and company */
  begin(a: Actor, what: Alone | Together): boolean {
    const ok = shared(what) ? this.invite(a, what) : this.alone(a, what);
    if (ok && !this.groups.some((g) => g.who[0] === a)) this.did([a], what);
    return ok;
  }
  private alone(a: Actor, what: Alone): boolean {
    const seat = a.spot?.seat ?? 'stand';
    // some things are done where they are at home
    if (a.spot !== a.goal && (what === 'music' || what === 'stretch' || what === 'mug' || what === 'book')) return false;
    switch (what) {
      case 'music':
      case 'stretch':
        return this.go(a, what, null) !== null;
      case 'mug':
        // that is what they do anyway
        if (a.habit === 'mug' && seat !== 'stand') return false;
        return this.go(a, what, null) !== null;
      case 'book':
        if (seat === 'stand' || a.habit === 'book') return false;
        return this.go(a, what, null) !== null;
      case 'stroll':
        return this.g.stroll(a);
      case 'sky':
        return this.off(a, what, SKY, 0.95);
      case 'flowers':
        return this.off(a, what, FLOWER_SPOTS, 0.6);
      case 'photos':
        return this.g.photos && this.off(a, what, PHOTO_SPOTS, 0.55);
      case 'sapling':
        return this.g.sapling !== null && this.off(a, what, [this.g.sapling], 0.6);
      case 'stones':
      case 'feed':
        // who stands at the water already does it there
        if (a.spot === a.goal && a.spot?.id.startsWith('pond')) return this.go(a, what, null) !== null;
        return this.off(a, what, WATER_SPOTS, 0.55);
    }
  }
  /** the nearest free one of these places, or the next: not always the same */
  private off(a: Actor, what: Alone, list: readonly Spot[], r: number): boolean {
    const free = list.filter((s) => this.free(s, a, r)).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z));
    const s = free[Math.floor(this.rnd() * Math.min(2, free.length))];
    if (!s || this.h.meets(a, s, LEISURE_V)) return false;
    this.go(a, what, s);
    return true;
  }
  private free(s: Spot, a: Actor, r: number): boolean {
    return this.h.paths.isOpen(s.x, s.z) && this.g.clearOf(s.x, s.z, a, r);
  }

  // ------------------------------------------------------------------ alone

  private solo(a: Actor, d: Doing, now: number): void {
    const t = this.h.t;
    const over = now >= d.till;
    if (t < d.next) return;
    switch (d.what) {
      case 'stretch':
        if (d.n++ === 0) return this.act(d, 'stretch', ONCE.stretch, ONCE.stretch);
        if (d.n === 2) this.act(d, a.spot!.seat === 'stand' ? 'lookUp' : 'sitBack', 1);
        break;
      case 'music':
        d.pose = 'music';
        break;
      case 'book':
        d.pose = 'bookRead';
        break;
      case 'mug':
        d.pose = 'mug';
        break;
      case 'photos':
        d.pose = 'lookUp';
        break;
      case 'sky':
        // down on the grass first, and up again the same way
        if (d.n === 0 || (d.n === 2 && over)) {
          d.n++;
          return this.act(d, 'sitBack', 1.1, 1.1);
        }
        if (d.n === 1) {
          d.n++;
          return this.act(d, 'sky', 1.5, 1.5);
        }
        break;
      case 'flowers':
      case 'sapling':
        if (d.n === 0 || (d.n === 1 && over)) return this.act(d, d.n++ ? 'stand' : 'crouch', 0.8, 0.8);
        break;
      case 'stones':
        if (d.pose === 'toss') return this.act(d, 'stand', over ? 0.8 : 6 + 6 * this.rnd());
        if (over) break;
        if (d.n++ === 0) return this.act(d, 'stand', 1.4);
        if (this.throws.stone({ x: a.x, z: a.z, yaw: a.yaw, scale: a.scale }, t, (this.rnd() - 0.5) * 0.5, 2 + Math.floor(this.rnd() * 3), this.g.ducks.list)) this.act(d, 'toss', ONCE.toss, ONCE.toss);
        else d.next = t + 1.5;
        return;
      case 'feed': {
        if (d.pose === 'toss') return this.act(d, 'stand', over ? 1 : 7 + 6 * this.rnd());
        if (over) break;
        if (d.n++ === 0) return this.act(d, 'stand', 1);
        const [x, z] = this.throws.feed({ x: a.x, z: a.z, yaw: a.yaw, scale: a.scale }, t, (this.rnd() - 0.5) * 0.3);
        this.g.ducks.feed(x, z, t + MOMENT.toss, now + 14_000);
        // they know now that there is something to eat here
        if (d.n > 2) this.g.fed(a, d);
        return this.act(d, 'toss', ONCE.toss, ONCE.toss);
      }
      default:
        break;
    }
    if (over) this.leave(a);
  }

  // ------------------------------------------------------------------ together

  /** nobody works at this round table, or comes back to it for that */
  private tableFree(k: number, but: readonly Actor[]): boolean {
    const at = `round${k}`;
    for (const a of this.h.actors.values()) if (!a.free && !a.leaving && a.kind !== 'me' && !but.includes(a) && (this.h.own(a)?.id.startsWith(at) || a.goal?.id.startsWith(at))) return false;
    return true;
  }
  private blanketFree(k: number): boolean {
    const at = `team${k}`;
    for (const a of this.h.actors.values()) {
      if (a.leaving) continue;
      if (this.h.own(a)?.id.startsWith(at) || a.goal?.id.startsWith(at)) return false;
      if (a.kind === 'me' && a.to && Math.hypot(a.to.x - BLANKETS[k]!.x, a.to.z - BLANKETS[k]!.z) < BLANKETS[k]!.r) return false;
    }
    return true;
  }
  /** who else may like to come: free for a moment already, the sociable and the near ones first */
  private company(a: Actor, x: number, z: number): Actor[] {
    const out: { a: Actor; d: number }[] = [];
    for (const o of this.h.actors.values())
      if (o !== a && this.g.ready(o) && !o.play && o.spot !== null && o.spot === o.goal && !this.groups.some((g) => g.waits.includes(o))) out.push({ a: o, d: Math.hypot(o.x - x, o.z - z) - characterOf(o.snap.staffId ?? o.id).social * 9 - (this.mine.get(o)?.length ? 0 : 3) });
    return out.sort((p, q) => p.d - q.d).map((q) => q.a);
  }
  private invite(a: Actor, what: Together): boolean {
    const seat = (id: string): Spot | undefined => [...this.h.map.leisure, ...this.h.map.zones.flatMap((z) => z.seats)].find((s) => s.id === id);
    const near = (x: number, z: number): number => Math.hypot(x - a.x, z - a.z);
    let k = 0;
    let seats: (Spot | null)[] = [];
    let who: Actor[] = [];
    if (what === 'chat') {
      // on a bench there is a place beside them: the other one comes
      const pair = a.spot === a.goal ? BESIDE.findIndex((ids) => ids.includes(a.spot!.id)) : -1;
      const other = pair < 0 ? undefined : seat(BESIDE[pair]!.find((id) => id !== a.spot!.id)!);
      const beside = other && [...this.h.actors.values()].find((o) => o.spot === other && o.goal === other && !o.play && this.g.ready(o));
      if (beside) {
        // two who sit there anyway
        who = [beside];
        [k, seats] = [-1 - pair, [null, null]];
      } else if (other && !this.g.taken(other, a)) {
        who = this.company(a, a.x, a.z).slice(0, 1);
        [k, seats] = [-1 - pair, [null, other]];
      } else {
        const order = MEETINGS.map((m, i) => ({ i, d: near(m[0], m[1]) + this.rnd() * 5 })).sort((p, q) => p.d - q.d);
        const at = order.find(({ i }) => meeting(i).every((s) => this.free(s, a, 0.62) && !this.near(s.x, s.z, 1.2, null)));
        if (!at) return false;
        const [p, q] = meeting(at.i);
        who = this.company(a, p.x, p.z).slice(0, 1);
        [k, seats] = [at.i, near(p.x, p.z) < near(q.x, q.z) ? [p, q] : [q, p]];
      }
    } else if (what === 'picnic') {
      const order = BLANKETS.map((b, i) => ({ i, d: near(b.x, b.z) + this.rnd() * 6 + (this.g.lies(i) ? 0 : 5) })).sort((p, q) => p.d - q.d);
      const at = order.find(({ i }) => this.blanketFree(i) && !this.g.picnic.isOpen(i) && faceOn(this.h.map.teams[i]!).slice(0, 3).every((s) => !this.g.taken(s, a)));
      if (!at) return false;
      k = at.i;
      who = this.company(a, BLANKETS[k]!.x, BLANKETS[k]!.z).slice(0, this.rnd() < 0.55 ? 2 : 1);
      seats = faceOn(this.h.map.teams[k]!).slice(0, 3);
    } else {
      const places = what === 'chess' ? [0, 3] : [0, 1, 2];
      const order = ROUND.map((c, i) => {
        const owned = [...this.h.actors.values()].some((o) => this.h.own(o)?.id.startsWith(`round${i}`)) || this.g.kept().some((id) => id.startsWith(`round${i}`));
        // rather where nobody has a place of their own, and to a board that is still there
        return { i, d: near(c.x, c.z) + (owned ? 20 : 0) - (what === 'chess' && this.boards.has(i) ? 30 : 0) + (what === 'coffee' && this.boards.has(i) ? 10 : 0) };
      }).sort((p, q) => p.d - q.d);
      const at = order.find(({ i }) => this.tableFree(i, []) && places.every((j) => !this.g.taken(seat(`round${i}${j}`)!, a)));
      if (!at) return false;
      k = at.i;
      who = this.company(a, ROUND[k]!.x, ROUND[k]!.z).slice(0, what === 'coffee' && this.rnd() < 0.5 ? 2 : 1);
      seats = places.map((j) => seat(`round${k}${j}`)!);
    }
    if (!who.length) return false;
    who.unshift(a);
    const g: Group = {
      what, k, who, seats: new Map(who.map((o, i) => [o, seats[i]!])), waits: [...who], born: this.now, begun: NaN, till: Infinity, turn: 0, next: this.h.t, n: 0, watcher: null, after: null, met: -Infinity, near: false, hands: 3
    };
    this.groups.push(g);
    this.did(who, what);
    this.send(g);
    return true;
  }
  /** two who have not seen each other for long: they meet on the lawn. False: not now */
  reunite(a: Actor, b: Actor): boolean {
    const near = ([x, z]: Pt): number => Math.hypot(x - a.x, z - a.z) + Math.hypot(x - b.x, z - b.z) * 0.5;
    const i = MEETINGS.map((_, k) => k).sort((p, q) => near(MEETINGS[p]!) - near(MEETINGS[q]!)).find((k) => meeting(k, HANDS_APART).every((s) => this.free(s, a, 0.55) && !this.near(s.x, s.z, 1.2, null)));
    if (i === undefined) return false;
    const [p, q] = meeting(i, HANDS_APART);
    const far = (o: Actor, s: Spot): number => Math.hypot(o.x - s.x, o.z - s.z);
    const [mine, theirs] = far(a, p) + far(b, q) <= far(a, q) + far(b, p) ? [p, q] : [q, p];
    // the friend goes first: they come up to who is back
    const who = [b, a];
    const g: Group = {
      what: 'chat', k: i, who, seats: new Map([[a, mine], [b, theirs]]), waits: [b, a], born: this.now, begun: NaN, till: Infinity, turn: 0, next: this.h.t, n: 0, watcher: null, after: null, met: -Infinity, near: false, hands: 0
    };
    this.groups.push(g);
    this.did(who, 'chat');
    this.send(g);
    return true;
  }
  /** the next of them sets out, one after the other, and not on somebody's heels */
  private send(g: Group): void {
    const a = g.waits[0]!;
    const s = g.seats.get(a) ?? null;
    if (s && this.h.meets(a, s, LEISURE_V)) {
      g.next = this.h.t + LOOK_AGAIN_S;
      return;
    }
    g.waits.shift();
    const d = this.go(a, g.what, s, g);
    if (g.what === 'coffee') d.cup = this.g.cups.give(a, 'right', this.h.t, 0);
    g.next = this.h.t + 1 + this.rnd() * 1.5;
  }

  /** a step of what they do together. False: it is over */
  private party(g: Group, now: number): boolean {
    const t = this.h.t;
    for (const a of [...g.who, ...(g.watcher ? [g.watcher] : [])]) {
      const waits = g.waits.includes(a);
      if (waits ? this.g.ready(a) && (!a.play || Pastimes.alone(a)) : Pastimes.of(a)?.group === g) continue;
      // something came up for one of them
      if (waits) g.waits.splice(g.waits.indexOf(a), 1);
      if (a === g.watcher) g.watcher = null;
      else g.who.splice(g.who.indexOf(a), 1);
      if (!waits) g.after = { a, till: t + 2.6 };
    }
    // who still has something to eat finishes it, also alone
    const least = g.what === 'picnic' && g.who.some((a) => Pastimes.there(a)?.eats) ? 1 : 2;
    if (g.who.length < least || (g.what === 'picnic' ? !this.blanketFree(g.k) : g.what !== 'chat' && !this.tableFree(g.k, g.who))) return false;
    if (this.h.halting) return true;
    if (Number.isNaN(g.begun)) {
      if (g.waits.length) {
        if (t >= g.next && this.walkers < MAX_STROLLERS) this.send(g);
      }
      // (who is still at something of their own somewhere else is not)
      const here = g.who.filter((a) => Pastimes.there(a)?.group === g);
      if (g.what === 'chess' && here.length) this.board(g.k);
      if (here.length < g.who.length) {
        for (const a of here) this.await(g, a);
        if (now - g.born < GATHER_MS) return true;
        // the others are late: without them
        if (here.length < 2) return false;
        for (const a of [...g.who]) if (!here.includes(a)) {
          g.who.splice(g.who.indexOf(a), 1);
          const d = Pastimes.of(a);
          if (d) d.group = null;
        }
        g.waits.length = 0;
      }
      g.begun = t;
      g.till = now + this.takes(g.what);
      g.next = t + 0.4;
    }
    if (now >= g.till) return false;
    this.beat(g, now);
    this.look(g, now);
    return true;
  }
  /** the first one there waits for the others */
  private await(g: Group, a: Actor): void {
    const d = Pastimes.of(a)!;
    const next = g.who.find((o) => o !== a && Pastimes.of(o) && !Pastimes.there(o));
    d.look = next ?? null;
    if (g.what !== 'coffee') d.pose = a.spot!.seat === 'stand' ? 'stand' : 'rest';
  }
  /** they get up one after the other */
  private over(g: Group, now: number): void {
    this.groups.splice(this.groups.indexOf(g), 1);
    const b = this.boards.get(g.k);
    if (g.what === 'chess' && b) b.till = now + BOARD_MS;
    let i = 0;
    for (const a of [...g.who, ...(g.watcher ? [g.watcher] : [])]) {
      const d = Pastimes.of(a);
      if (!d || d.group !== g) continue;
      d.group = null;
      d.body = null;
      d.n = 0;
      d.till = now + 400 + 1300 * i++;
      d.look = g.after?.a ?? null;
      if (Pastimes.there(a)) this.act(d, a.spot!.seat === 'stand' ? 'stand' : d.cup ? 'mug' : 'rest', 0);
      if (d.cup) this.toHand(d, a);
    }
  }

  private toHand(d: Doing, a: Actor): void {
    if (d.cup && !('a' in d.cup.at)) this.g.cups.move(d.cup, { a, hand: 'right' }, this.h.t);
  }
  private toTable(d: Doing, a: Actor, k: number): void {
    if (!d.cup || !('a' in d.cup.at)) return;
    const c = ROUND[k]!;
    const y = Math.atan2(a.x - c.x, a.z - c.z);
    // on their right, clear of the hands
    this.g.cups.move(d.cup, { x: c.x + Math.sin(y) * CUP_AT + Math.cos(y) * CUP_SIDE, y: TABLE_Y, z: c.z + Math.cos(y) * CUP_AT - Math.sin(y) * CUP_SIDE }, this.h.t);
  }

  /** what comes next between them */
  private beat(g: Group, now: number): void {
    const t = this.h.t;
    const { who } = g;
    if (g.what === 'picnic') {
      // twice something out of the basket
      if (who.length > 1 && (g.n === 0 || (g.n === 1 && now > g.till - 45_000)) && !this.g.picnic.isOpen(g.k)) this.serve(g);
      for (const a of who) {
        const d = Pastimes.of(a)!;
        if (d.eats && d.pose !== 'eat') this.act(d, 'eat', 0);
        if (d.pose === 'eat' && this.g.meals.done(a, t)) {
          this.g.meals.leave(a);
          d.eats = false;
          this.act(d, 'listen', 0);
        }
      }
    }
    if (t < g.next) return;
    if (g.hands < 3) return this.meetHands(g);
    if (g.what === 'chess') {
      const [mover, other] = [Pastimes.of(who[g.turn % 2]!)!, Pastimes.of(who[(g.turn + 1) % 2]!)!];
      if (mover.pose !== 'chessMove') {
        if (g.n++ && mover.pose === 'ponder') {
          this.act(mover, 'chessMove', ONCE.chessMove);
          g.next = t + ONCE.chessMove;
          return;
        }
      } else g.turn++;
      // the other one thinks now, and who has moved leans back a little and waits
      const [thinks, waits] = mover.pose === 'chessMove' ? [other, mover] : [mover, other];
      if (thinks.pose !== 'ponder') this.act(thinks, 'ponder', 0);
      this.act(waits, this.rnd() < 0.5 ? 'rest' : 'listen', 0);
      g.next = t + 5 + this.rnd() * 9;
      this.fetch(g, now);
      return;
    }
    // one says something, the others listen, or have a sip or a bite
    const free = who.filter((a) => Pastimes.of(a)!.pose !== 'eat' && !Pastimes.of(a)!.eats);
    const last = who[g.turn % who.length];
    const speaker = free.length ? (free.find((a) => a !== last && (who.indexOf(a) > g.turn % who.length || free.every((o) => o === last || who.indexOf(o) <= g.turn % who.length))) ?? free[0]!) : null;
    if (speaker) g.turn = who.indexOf(speaker);
    for (const a of who) {
      const d = Pastimes.of(a)!;
      if (a === speaker) {
        if (g.what === 'coffee') this.toTable(d, a, g.k);
        this.act(d, 'talk', 0);
      } else if (free.includes(a)) {
        const sips = g.what === 'coffee' && this.rnd() < 0.6;
        if (sips) this.toHand(d, a);
        else if (g.what === 'coffee') this.toTable(d, a, g.k);
        const pose = sips ? 'mug' : 'listen';
        if (d.pose !== pose) this.act(d, pose, 0);
      }
    }
    g.next = t + 4 + this.rnd() * 5;
  }
  /** they turn to each other, and hand meets hand */
  private meetHands(g: Group): void {
    for (const a of g.who) {
      const d = Pastimes.of(a)!;
      const o = g.who.find((q) => q !== a)!;
      d.body = g.hands < 2 ? Math.atan2(o.x - a.x, o.z - a.z) + HANDS : null;
      if (g.hands === 0) this.act(d, 'stand', HANDS_S, HANDS_S);
      else if (g.hands === 1) this.act(d, 'highFive', ONCE.highFive, ONCE.highFive);
      else this.act(d, 'listen', 0, 0.3);
    }
    g.next = this.h.t + (g.hands === 0 ? HANDS_S : g.hands === 1 ? ONCE.highFive : 0.2);
    g.hands++;
  }
  /** something for each of them out of the basket, never the same for two */
  private serve(g: Group): boolean {
    const t = this.h.t;
    // (one of them may have been called away since the last step)
    const who = g.who.filter((a) => Pastimes.there(a)?.group === g);
    if (!who.length) return false;
    this.g.meals.lay(g.k, t, who.map((a) => ({ a, spot: a.spot! })));
    for (const a of who) {
      Pastimes.of(a)!.eats = true;
      this.g.meals.sit(a, t);
    }
    g.n++;
    return true;
  }
  /** a touch on a basket they sit around: once more something for everybody. False: nobody of them is there */
  basket(k: number): boolean {
    const g = this.groups.find((q) => q.what === 'picnic' && q.k === k && !Number.isNaN(q.begun));
    if (!g || this.g.picnic.isOpen(k) || !this.serve(g)) return false;
    g.till = Math.max(g.till, this.now + 25_000);
    return true;
  }
  /** something out of the basket is still theirs, on the blanket or in the hand */
  guest(a: Actor, k: number): boolean {
    const d = Pastimes.of(a);
    return d?.group?.what === 'picnic' && d.group.k === k && d.eats;
  }
  /** now and then a third one comes and looks on */
  private fetch(g: Group, now: number): void {
    if (g.watcher || g.n < 3 || g.till - now < 45_000 || this.walkers >= MAX_STROLLERS || !this.h.watching || this.rnd() > 0.3) return;
    const s = onlooker(g.k);
    const a = this.company(g.who[0]!, s.x, s.z)[0];
    if (!a || !this.free(s, a, 0.5) || this.h.meets(a, s, LEISURE_V)) return;
    g.watcher = a;
    this.go(a, 'chess', s, g);
  }
  private board(k: number): void {
    const b = this.boards.get(k);
    if (!b) this.boards.set(k, { at: this.h.t, till: Infinity, off: null });
    else b.till = Infinity;
  }

  /** who looks at whom */
  private look(g: Group, now: number): void {
    const t = this.h.t;
    const me = this.h.myself();
    // I come up to two who talk: they turn to me and make room
    if (g.what === 'chat' && me && !me.outside) {
      const d = Math.min(...g.who.map((a) => Math.hypot(a.x - me.x, a.z - me.z)));
      if (!g.near && d < COME && now - g.met >= COME_AGAIN_MS && me.play?.kind !== 'lap') {
        g.near = true;
        g.met = now;
      } else if (g.near && d > GO) g.near = false;
    } else g.near = false;
    const greets = g.near && now - g.met < LOOK_MS;
    const speaker = g.what === 'chess' ? null : g.who[g.turn % g.who.length]!;
    if (g.after && t > g.after.till) g.after = null;
    for (const a of g.who) {
      const d = Pastimes.of(a)!;
      if (g.after) d.look = g.after.a;
      else if (greets) d.look = me;
      else if (d.pose === 'ponder' || d.pose === 'chessMove' || d.pose === 'eat') d.look = null;
      else if (g.what === 'chess') d.look = g.who.find((o) => o !== a)!;
      else d.look = a === speaker ? g.who[(g.who.indexOf(a) + 1) % g.who.length]! : speaker;
    }
    if (g.watcher && Pastimes.there(g.watcher)) {
      const d = Pastimes.of(g.watcher)!;
      if (d.pose === 'stand') this.act(d, 'ponder', 0);
      d.look = null;
    }
  }
  /** two who stand and talk move apart when I am there, and together again */
  private stepAside(a: Actor, d: Doing, dt: number): void {
    const near = d.group?.what === 'chat' && d.group.near;
    if ((!near && !d.aside) || a.spot!.seat !== 'stand') return;
    const me = this.h.myself();
    const want = near && me ? 1 : 0;
    if (d.aside === want) return;
    const s = a.spot!;
    if (!d.away) {
      // away from the other one: a gap, as wide as one more. The same way back, also when the other one is gone by then
      const o = d.group?.who.find((q) => q !== a)?.spot;
      const [dx, dz] = o ? [s.x - o.x, s.z - o.z] : [Math.sin(s.yaw + Math.PI), Math.cos(s.yaw + Math.PI)];
      const l = Math.hypot(dx, dz) || 1;
      d.away = { x: dx / l, z: dz / l };
    }
    const next = want > d.aside ? Math.min(1, d.aside + (ASIDE_V * dt) / ASIDE) : Math.max(0, d.aside - (ASIDE_V * dt) / ASIDE);
    const [x, z] = [s.x + d.away.x * ASIDE * next, s.z + d.away.z * ASIDE * next];
    if (want && !this.h.paths.isOpen(x, z)) return;
    d.aside = next;
    a.x = x;
    a.z = z;
    d.quick = this.h.t + 0.3;
  }

  // ------------------------------------------------------------------ the picture

  /** how far the head turns to what they look at, from where the body faces; null: at nothing particular */
  gaze(a: Actor): number | null {
    const d = Pastimes.there(a);
    if (!d?.look || Math.hypot(d.look.x - a.x, d.look.z - a.z) < 0.3) return null;
    const g = turn(a.yaw, Math.atan2(d.look.x - a.x, d.look.z - a.z));
    // side by side on a bench: they turn to each other, but not all the way
    return a.spot!.seat === 'bench' ? g * 0.72 : g;
  }
  get busy(): boolean {
    if (this.throws.busy) return true;
    for (const b of this.boards.values()) if (b.off !== null || this.h.t - b.at < BOARD_S) return true;
    return false;
  }
  draw(t: number, out: PropList): void {
    this.throws.draw(t, out);
    for (const [k, b] of this.boards) {
      const c = ROUND[k]!;
      out.put('board', c.x, TABLE_Y, c.z, 0.8, 0, 0, 1, b.off !== null ? Math.min(1, (t - b.off) / BOARD_S) : Math.max(0, 1 - (t - b.at) / BOARD_S), 0);
    }
  }
}
/** I am this near to two who talk (m): they turn to me; and so far away they go on */
const COME = 1.5;
const GO = 2.1;
/** … not again for this long (ms), and they look at me for so long at most (ms) */
export const COME_AGAIN_MS = 60_000;
const LOOK_MS = 4500;
