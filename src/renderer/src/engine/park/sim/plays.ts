/**
 * Everything the park plays on top of the states (pure): answers to the pointer, habits, and the
 * moments of the records. It gives a person a `play` for a while; sim.ts moves them and takes the
 * play away as soon as their state says something else.
 */
import type { AgentId } from '../../../../../shared/types';
import { needsMe } from '../../../../../shared/attention';
import { hash01, hashString } from '../../core/rng';
import { eatOf, ONCE, P, type Food, type Pose, type PoseName, type SeatKind } from '../art/person';
import { clamp, turn } from '../render/math';
import { ARCH, BANK, BLANKETS, DROP, edge, GATE, LIDS, PILE, POND, TO_VIEWER, type ParkMap, type Perch, type Pt, type Spot } from '../world/map';
import { KEEP, type PathFinder } from '../world/path';
import { Care, HUFF_S, type MySeat } from './care';
import { Chains } from './chains';
import { Cups } from './cups';
import { FolderPile } from './deliveries';
import { Ducks, pondLap } from './ducks';
import { PENNANTS, windy } from '../art/scenery';
import { Meals } from './meals';
import { faceOn } from '../world/places';
import { Rugs, type Use } from './rugs';
import { BLOWS, Wind } from './wind';
import { FlagRows, POP_S } from './flags';
import { Gestures } from './gestures';
import { habitPose, LEISURE_V, STROLL_V, strollPoints } from './life';
import { Flight } from './lift';
import { earned, MOOD_S, type Mood } from './moods';
import { Pastimes, type Doing } from './pastimes';
import { hiddenFaces, PHOTO_MAX, photoSpots, stepAside, type Shape } from './photo';
import { detour, planeAt, planeSeconds, type PlaneAt } from './plane';
import { crownOf, Nature, onPond, Picnic, pop, PropList, Smoke, SMOKE_SLOW_MS } from './props';
import { Reunions } from './reunion';
import type { Actor } from './sim';
import type { Prop, Touch, TouchKind } from './stage';

/** I stand somewhere this long, then I go back to my place; where I sat down, this long */
export const STAND_MS = 60_000;
export const SEAT_MS = 180_000;
/** as far as the head goes to one side while the body stays (rad) */
const HEAD_TURNS = 1.15;
/** … and as far as they see from there out of the corner of the eye: whoever is right beside them */
const EYES_REACH = HEAD_TURNS + 0.43;
/** under the arch: a look to both sides, longer for who is here for the first time (s) */
export const ARCH_S = 0.6;
export const ARCH_FIRST_S = 2;
/** on the way out: a wave to whoever is nearest, and at the way out a look back (s) */
const BYE_S = 1.3;
const BACK_LOOK_S = 0.9;
/** … if they are this near; who is free waves back after a moment */
const BYE_NEAR = 7;
const REPLY_S = 0.45;
/** two on a bench make room for me: so far each (m), so fast (m/s) */
const SCOOT = 0.14;
const SCOOT_V = 0.3;
/** two people do not sit closer than this */
const ELBOWS = 0.55;
/** put down beside somebody: so far from them that no head is in the other (m) */
const HEADS = 0.58;
/** a request open this long: they sit down next to me */
export const SIT_MS = 60_000;
export const WAVE_AGAIN_MS = 40_000;
export const WAVE_NEAR = 1.3;
const WAVE_S = 1.5;
const DUST_S = 1.3;
/** the hands go up this long before the plane is there; who walks has to stop first */
const CATCH_S = 0.35;
const HALT_S = 0.25;
const UNFOLD_S = 1.25;
/** before the small cheer they turn to whoever looks: so near to it is enough (rad), and no longer than this (s) */
const CHEER_FACES = 0.5;
const CHEER_TURN_S = 1.5;
const PUT_S = 1.1;
/** … and the folder leaves the hands in the middle of it */
const PUT_AT = 0.6;
/** they first look over to the basket, the second one a little later (s) */
const NOTICE_S = [0.45, 1.05] as const;
/** when all is eaten they stay for so long; and who is done early waits no longer than that for the others (ms) */
const AFTER_MS = 1600;
/** with less motion, or in focus mode, the park's own time all but stands still: then they go by the clock (ms) */
const CALM_MS = 14_000;
const WITH_MS = 9000;
/** as near as this to a rolled up blanket (m), and it rolls out for them */
const ROLLS_NEAR = 3.4;
/** a wind that makes somebody hold on to their hat */
const HATS = 0.42;
/** who walks by somebody asleep goes on tiptoe from so near on (m), until they are so far again; so much slower, and never faster than this (m/s) */
export const HUSH_NEAR = 1.6;
const HUSH_FAR = 1.9;
const HUSH = 0.68;
const HUSH_V = 0.95;
/** so many can wait beside me, as many as at my table; the others raise a hand at their seat */
const RING = 8;
/** more planes than this are not in the air at once: the others' work simply begins */
export const MAX_PLANES = 3;
/** I look at a point that was clicked for this long, unless I walk there or it was not meant (s) */
const LOOK_S = 1;
/** a walk can be taken back for this long: a second press comes within the time of a double click (s) */
const BACK_S = 2;
/** as far out as somebody comes down, as `edge` counts */
const RIM = 0.96;
/** nobody comes: this lies there for a while */
const LEFT: readonly Food[] = ['sandwich', 'melon', 'riceBall', 'apple', 'cookie'];
/** what they do with a hand to spare for the hat */
const HOLDS: ReadonlySet<PoseName> = new Set(['stand', 'walk', 'type', 'think', 'read', 'rest', 'listen', 'talk', 'sitBack']);
const PHOTO_POSES = ['photoA', 'photoC', 'photoB', 'photoD', 'photoB', 'photoA', 'photoD', 'photoC'] as const;

export interface Play {
  kind: 'dust' | 'catch' | 'deliver' | 'picnic' | 'stroll' | 'photo' | 'lap' | 'arrive' | 'leave' | 'scoot' | 'pastime' | 'huff';
  /** where it takes them; null: right where they are */
  spot: Spot | null;
  /** sim time the current part began */
  at: number;
  part: number;
  /** end of the current part (epoch ms; a picnic, a stop of a stroll) */
  until: number;
  /** stroll: the points still to come */
  pts: Pt[];
  /** picnic: the blanket */
  k: number;
  pose: PoseName | null;
  /** how long its timed part takes (s) */
  span: number;
  /** pastime: all about it (pastimes.ts) */
  doing: Doing | null;
}
/** how high the hips are on each kind of seat (art/person.ts) */
const HIPS: Readonly<Record<SeatKind, number>> = { stand: 0.6, bench: 0.52, table: 0.52, ground: 0.13 };
const shapeOf = (a: Actor): Shape => ({ x: a.x, z: a.z, hip: a.pose[P.hipY]!, scale: a.scale });
const play = (kind: Play['kind'], at: number, more: Partial<Play> = {}): Play => ({ kind, spot: null, at, part: 0, until: 0, pts: [], k: 0, pose: null, span: 0, doing: null, ...more });

interface Plane {
  a: Actor;
  /** the session whose task it is */
  id: AgentId;
  at: number;
  dur: number;
  x: number;
  y: number;
  z: number;
  side: readonly [number, number];
  tint: number;
  caught: boolean;
  /** changed its aim on the way: it is unfolded already */
  turned: boolean;
}

/** what I was up to before I was sent somewhere */
interface Before {
  /** when that was (sim time) */
  at: number;
  play: Play | null;
  /** the rest of a round about the pond */
  way: Pt[] | null;
  spot: Spot | null;
  perch: Perch | null;
  ring: Spot[];
  stood: boolean;
  stoodAt: number;
}

/** what the plays need of the simulation */
export interface Host {
  readonly actors: Map<AgentId, Actor>;
  readonly map: ParkMap;
  readonly seed: number;
  readonly t: number;
  readonly paths: PathFinder;
  /** somebody watches the park; and nobody does for a moment already: whoever walks stops */
  readonly watching: boolean;
  readonly halting: boolean;
  /** the pointer was over the picture a moment ago */
  attended(now: number): boolean;
  myself(): Actor | null;
  /** off to wherever the play, else the state, wants them */
  head(a: Actor): void;
  /** … and there along this way; false: they cannot get onto it from where they are */
  onto(a: Actor, way: readonly Pt[]): boolean;
  /** off to `to` now, at this speed, they would walk into somebody who is under way as well, or that cannot be told yet */
  meets(a: Actor, to: Spot, v: number): boolean;
  exit(a: Actor): void;
  /** how many wait outside the gate up to this one, itself included */
  queued(a: Actor): number;
  /** the states' places must be looked at again */
  replan(): void;
  /** they wear a hat the wind could take */
  hat(a: Actor): boolean;
  /** the place that stays theirs while they are somewhere else: a seat, or the lead's one on a blanket */
  own(a: Actor): Spot | null;
}

/** after a photo one more sets out every so often (s) */
const PART_S = 0.22;
const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);

export class Plays {
  held: { a: Actor } | null = null;
  readonly pile = new FolderPile();
  readonly flags: FlagRows;
  readonly ducks: Ducks;
  private readonly nature: Nature;
  private readonly picnic = new Picnic();
  private readonly meals = new Meals(this.picnic);
  readonly rugs = new Rugs();
  readonly wind: Wind;
  /** what the wind moves: the flags of the bunting, and every other tuft of grass */
  private readonly grass: ReturnType<typeof windy>;
  /** a hand is at the hat because of it, or on its way back, until then (sim time) */
  private readonly hats = new Map<Actor, number>();
  private readonly smoke = new Smoke();
  private readonly planes: Plane[] = [];
  private courier: Actor | null = null;
  private photo: { who: Actor[]; yaw: number } | null = null;
  readonly cups = new Cups();
  readonly gestures = new Gestures();
  readonly pastimes: Pastimes;
  readonly care: Care;
  readonly chains: Chains;
  readonly reunions: Reunions;
  /** they walk by somebody who sleeps */
  private readonly hushed = new Set<Actor>();
  /** there are photos on the line; and where somebody crouches to look after the young tree (null: there is none) */
  photos = false;
  sapling: Spot | null = null;
  /** the seats where somebody's things are, by id */
  kept: readonly string[] = [];
  /** I am back after a long time, and look at them from there; null: no */
  private hello: number | null = null;
  /** the way to whoever looks at the picture, as far as it is known */
  viewer = TO_VIEWER;
  /** only people who need the user move, no moment is played */
  private calm = false;
  /** me: at my place, on my way, or standing where I was sent */
  meAt: 'seat' | 'walk' | 'stand' = 'seat';
  mySpot: Spot | null = null;
  /** what I sit on, or am on my way to; null: I stand, or am at my own place */
  private myPerch: Perch | null = null;
  /** whom somebody waves to, or looks back at, when it is not me */
  private readonly greets = new WeakMap<Actor, { x: number; z: number }>();
  /** who waves back in a moment: when (sim time), and to where */
  private readonly replies: { a: Actor; at: number; x: number; z: number }[] = [];
  /** the time of the last step (epoch ms) */
  private now = 0;
  /** places around me while I stand somewhere */
  ring: Spot[] = [];
  private stoodAt = 0;
  private stands = 0;
  /** I am on the way back to where I stood: the places around me are the ones from before */
  private again = false;
  /** the place I am sent to says which way I look there (the water) */
  private myTurn = false;
  private before: Before | null = null;
  /** the point I look at, and until when (sim time) */
  private look: { x: number; z: number; till: number } | null = null;
  /** the round about the pond: its points, and the way along them as far as it is worked out */
  private lap: Pt[] | null = null;
  private readonly lapLegs: Pt[] = [];
  private lapDone = 0;
  private readonly list = new PropList();
  private readonly fly: PlaneAt = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private readonly touchPool: Touch[] = [];
  private readonly park: boolean;

  constructor(private readonly h: Host) {
    this.park = h.map.kind === 'park';
    this.flags = new FlagRows(h.map);
    this.nature = new Nature(h.map, h.seed);
    this.wind = new Wind(h.seed);
    this.grass = this.park ? windy(h.map) : [];
    this.ducks = new Ducks(h.map, h.paths);
    const self = this;
    const ground = {
      nature: this.nature,
      ducks: this.ducks,
      picnic: this.picnic,
      meals: this.meals,
      lies: (k: number) => this.rugs.lies(k),
      cups: this.cups,
      get photos() {
        return self.photos;
      },
      get sapling() {
        return self.sapling;
      },
      idle: (a: Actor) => this.idle(a),
      naps: (a: Actor) => this.naps(a),
      ready: (a: Actor) => this.idle(a) && !a.air && a.waveTill <= h.t && !this.naps(a) && !this.gestures.has(a),
      clearOf: (x: number, z: number, but: Actor | null, r: number) => this.clearOf(x, z, but, r) && ![...this.ring, ...h.map.ask].some((s) => Math.hypot(s.x - x, s.z - z) < 0.6),
      taken: (s: Spot, but: Actor) => this.taken(s, but),
      stroll: (a: Actor) => this.stroll(a),
      mySeat: () => this.mySeat(),
      viewer: () => this.viewer,
      fed: (a: Actor, d: Doing) => this.chains.fed(a, d),
      kept: () => this.kept
    };
    this.pastimes = new Pastimes(h, ground);
    // who comes to me may stand where others come with a request: they are gone in a moment
    this.care = new Care(h, { ...ground, clearOf: (x, z, but, r) => this.clearOf(x, z, but, r) }, this.pastimes, this.gestures, this.cups);
    this.chains = new Chains(h, ground, this.pastimes, this.gestures);
    this.reunions = new Reunions(h, ground, this.pastimes, this.gestures);
  }

  // ------------------------------------------------------------------ people

  /** they do not take a step right now */
  frozen(a: Actor): boolean {
    const k = a.play?.kind;
    if (k === 'leave' && (a.play!.part === 0 || a.play!.part === 2)) return true;
    return a.air !== null || k === 'dust' || k === 'huff' || k === 'catch' || a.waveTill > this.h.t || this.h.halting;
  }
  /** what they play costs no pictures */
  rests(a: Actor): boolean {
    const p = a.play;
    // (a stop of a stroll: they stand and look, as anybody does who has nothing to do)
    return p?.kind === 'photo' || p?.kind === 'picnic' || (p?.kind === 'stroll' && p.part === 1 && a.spot !== null) || (p?.kind === 'scoot' && p.part === 1) || this.pastimes.rests(a);
  }
  /** they sit or stand where they play it: what they do there is small, and costs no more pictures than work */
  eased(a: Actor): boolean {
    if (this.gestures.has(a) || a.waveTill > this.h.t) return false;
    if (a.spot !== null && a.play?.kind === 'picnic' && a.play.part === 1) return this.h.t > a.play.at + 1;
    // (nothing of them moves but the hand at the hat)
    return this.pastimes.eased(a) || (a.spot !== null && !a.play && this.hats.has(a));
  }
  /** the state changed: does what they do still go with it? `used` = places the states need */
  fits(a: Actor, used: ReadonlySet<string>): boolean {
    const p = a.play;
    if (!p) return true;
    switch (p.kind) {
      case 'stroll':
        return a.free;
      case 'picnic':
        return a.kind === 'me' || (this.idle(a) && !used.has(p.spot!.id));
      case 'pastime':
        return this.idle(a) && !(p.spot && !p.doing!.home && used.has(p.spot.id));
      case 'arrive':
        // who waits for the user does not stop to look around
        return a.level !== 'waiting';
      case 'scoot':
        return this.idle(a);
      case 'deliver':
        return a.level === 'delivered';
      case 'catch':
        return this.reads(a);
      case 'leave':
        // back before they were gone: no more goodbye
        return a.leaving;
      default:
        return true;
    }
  }
  private reads(a: Actor): boolean {
    return !a.leaving && (a.level === 'working' || a.level === 'unconfirmed');
  }
  /** … and nobody else counts on them: whoever wants something of them may have it */
  private light(a: Actor): boolean {
    return !a.play || a.play.kind === 'stroll' || Pastimes.alone(a);
  }
  /** nothing to do for a while already, not in a team, and here */
  idle(a: Actor): boolean {
    return a.free && (a.level === 'calm' || this.handedOver(a)) && !a.leaving && !a.outside;
  }
  /** finished, and the folder lies on my table: there is nothing more for them to do */
  handedOver(a: Actor): boolean {
    return a.level === 'delivered' && this.pastimes.wide && this.pile.has(a.who.id);
  }
  end(a: Actor): void {
    if (a.play?.kind === 'deliver') this.pile.put(a.id);
    if (this.courier === a) this.courier = null;
    a.play = null;
  }
  /** their state has something else to say: a folder in the hand is brought when that is over */
  stop(a: Actor): void {
    if (this.courier === a) this.courier = null;
    a.play = null;
  }
  /** the same people under other ids */
  rename(ids: ReadonlyMap<AgentId, AgentId>): void {
    this.picnic.rename(ids);
  }
  /** the session a plane flies to turned out to be somebody who is somewhere else: it turns there */
  aim(): void {
    for (const p of this.planes) {
      const now = this.h.actors.get(p.id);
      if (!now || now === p.a) continue;
      this.locate(p);
      p.a = now;
      [p.x, p.y, p.z] = [this.fly.x, this.fly.y, this.fly.z];
      p.at = this.h.t;
      p.dur = planeSeconds(Math.hypot(now.x - p.x, now.z - p.z));
      p.side = detour(p.x, p.z, now.x, now.z);
      p.caught = false;
      p.turned = true;
    }
  }
  /** `old` was `now` all along: whoever is meant for the photo stays in it, and `old` has nothing more to do here */
  instead(old: Actor, now: Actor): void {
    const who = this.photo?.who;
    if (who?.includes(old) && !who.includes(now)) {
      this.end(now);
      now.waveTill = 0;
      now.play = old.play;
      now.play!.part = 0;
      who[who.indexOf(old)] = now;
    }
    this.stop(old);
    old.waveTill = 0;
    this.forget(old);
  }
  /** they are gone from the park */
  forget(a: Actor): void {
    this.reunions.drop(a);
    this.hushed.delete(a);
    if (this.held?.a === a) this.held = null;
    if (this.courier === a) this.courier = null;
    this.gestures.drop(a);
    if (this.photo) this.photo.who = this.photo.who.filter((o) => o !== a);
  }
  /** the session ended or the person went home */
  leaves(a: Actor): void {
    this.end(a);
    if (this.photo) this.photo.who = this.photo.who.filter((o) => o !== a);
    if (this.held?.a === a) this.drop();
    if (a.kind === 'me') {
      this.mySpot = this.myPerch = this.before = this.look = null;
      this.ring = [];
      this.meAt = 'seat';
      this.ducks.release(this.h.t);
    }
  }

  /** where people stand who are not at a place of the map: nobody is given a place on their feet */
  feet(): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = this.mySpot ? [this.mySpot, ...this.ring] : [];
    for (const a of this.h.actors.values()) {
      if (a.play?.spot && (a.play.kind === 'photo' || a.play.spot.id === 'stroll')) out.push(a.play.spot);
      // still where I stood before, or coming back there after the photo
      if (a.goal?.id.startsWith('askme')) out.push(a.goal);
    }
    return out;
  }

  /** … and where people spend a while for their own pleasure: nobody else goes there for that, but a state may need it */
  soft(): { x: number; z: number }[] {
    return this.pastimes.places();
  }

  speed(a: Actor): number {
    const v = this.pace(a);
    return this.hushed.has(a) ? Math.min(v * HUSH, HUSH_V) : v;
  }
  private pace(a: Actor): number {
    if (a.play?.kind === 'photo') return 2.3;
    if (a.kind === 'me') return a.play?.kind === 'lap' ? 1.35 : this.meAt === 'walk' ? 2.1 : 1.35;
    if (a.play?.kind === 'stroll') return STROLL_V;
    if (a.play?.kind === 'pastime') return LEISURE_V;
    if (a.play?.kind === 'deliver') return 1.6;
    return a.level === 'waiting' ? 1.7 : 1.35;
  }
  walkPose(a: Actor): PoseName {
    if (a.play?.kind === 'deliver') return 'carry';
    // who comes to me with a request has it in the hand
    return a.level === 'waiting' && !a.play && a.to?.id.startsWith('ask') ? 'bring' : this.hushed.has(a) ? 'tiptoe' : 'walk';
  }
  /** who walks by somebody asleep does it softly; not who comes with a request or a folder, or runs for the photo, and not on the second screen */
  private hush(): void {
    const all = this.h.actors;
    let sleepers: Actor[] | null = null;
    for (const a of all.values()) {
      const quiet = !this.calm && this.pastimes.wide && a.way.length > 0 && !a.outside && !a.air && !needsMe(a.level) && a.play?.kind !== 'photo' && a.play?.kind !== 'deliver';
      if (quiet) sleepers ??= [...all.values()].filter((o) => !o.outside && !o.air && this.sleeps(o));
      const r = this.hushed.has(a) ? HUSH_FAR : HUSH_NEAR;
      if (quiet && sleepers!.some((o) => o !== a && Math.hypot(o.x - a.x, o.z - a.z) < r)) this.hushed.add(a);
      else this.hushed.delete(a);
    }
  }
  /** they have their eyes closed: a nap of who is free, or a session at rest */
  private sleeps(a: Actor): boolean {
    if (this.naps(a)) return true;
    return a.kind === 'agent' && (a.level === 'calm' || this.idle(a)) && a.snap.status === 'resting' && !a.play && a.spot !== null && a.spot.seat !== 'stand';
  }
  /** the pose of what is played; null: the state's own */
  pose(a: Actor, now: number): PoseName | null {
    if (a.air) return this.held?.a === a ? 'lifted' : 'land';
    const p = a.play;
    if (p?.kind === 'dust') return 'dust';
    if (p?.kind === 'huff') return 'akimbo';
    if (p?.kind === 'catch') return p.part ? 'unfold' : 'catch';
    if (p?.kind === 'leave') return p.part === 0 ? 'waveBig' : 'stand';
    if (a.waveTill > this.h.t) return 'wave';
    const g = this.gestures.of(a, this.h.t);
    if (g?.pose) return g.pose;
    if (p?.kind === 'scoot') return p.part === 1 ? habitPose(a.habit, a.spot?.seat ?? 'bench') : 'scoot';
    // nobody watches: whoever was on the way stands
    if (this.h.halting && !a.spot) return 'stand';
    if (p?.kind === 'photo') return p.pose;
    if (p?.kind === 'deliver') return p.part === 3 ? (earned(a.snap) ? 'cheer' : 'nod') : p.part === 2 ? 'stand' : p.part ? 'putDown' : 'carry';
    // (they look over to the basket first, and are still where they were)
    if (p?.kind === 'picnic') return p.part === 1 ? 'eat' : a.spot && a.spot.seat !== 'stand' ? 'rest' : 'stand';
    if (p?.kind === 'pastime') return a.spot && p.part ? p.doing!.pose : 'stand';
    if (p) return 'stand';
    if (a.kind === 'me') return this.meAt === 'stand' && a.spot === this.mySpot && a.spot?.seat !== 'stand' ? (this.care.cup ? 'mug' : 'sitBack') : null;
    // the task is still in the air: they wait for it, no laptop is open yet
    if (a.level === 'working' && this.planes.some((q) => q.a === a)) return 'rest';
    if (this.sits(a, now)) return 'waitSit';
    if (a.level === 'waiting' && a.spot?.id.startsWith('ask')) return 'ask';
    if (a.free && a.spot && a.spot === a.goal) return this.own(a, a.spot.seat);
    if (a.level === 'delivered' && this.pile.has(a.who.id)) return 'rest';
    return null;
  }
  /** waits next to me for so long that they sit down */
  sits(a: Actor, now: number): boolean {
    return a.level === 'waiting' && a.spot !== null && a.spot.id.startsWith('ask') && now - a.since >= SIT_MS;
  }

  arrived(a: Actor, now: number): void {
    const p = a.play;
    const t = this.h.t;
    if (p) {
      p.part = 1;
      p.at = t;
      if (p.kind === 'pastime') this.pastimes.arrived(a, p);
      else if (p.kind === 'picnic') {
        p.until = now + (this.calm ? CALM_MS : AFTER_MS);
        this.meals.sit(a, t, this.calm);
      } else if (p.kind === 'stroll' && a.spot === a.goal) a.play = null;
      // (by the clock: when nothing else moves the park's own time all but stands still)
      else if (p.kind === 'stroll') p.until = now + 1800 + hash01(Math.floor(a.k * 1e6), p.pts.length + a.rounds) * 1800;
      else if (p.kind === 'lap') {
        a.play = null;
        this.ducks.release(t);
        this.h.head(a);
      } else if (p.kind === 'arrive' && p.span <= 0) {
        a.play = null;
        this.h.head(a);
      }
      return;
    }
    if (a.kind === 'me') {
      if (this.mySpot && a.spot === this.mySpot) {
        this.meAt = 'stand';
        if (!this.again) {
          // on open ground I look the way I came, unless the place has its own
          if (!this.myPerch && !this.myTurn) this.mySpot.yaw = a.yaw;
          this.stoodAt = now;
          this.ring = this.around(a);
        }
        this.again = false;
        this.h.replan();
        if (this.myTurn && !this.myPerch && !this.calm && this.h.watching) this.care.atWater(a, now);
      } else if (this.meAt !== 'seat') {
        this.meAt = 'seat';
        this.ring = [];
        this.h.replan();
      }
    }
  }

  /** the timed parts of what a standing person plays */
  progress(a: Actor, now: number): void {
    const p = a.play;
    if (!p || this.held?.a === a) return;
    const s = this.h.t - p.at;
    switch (p.kind) {
      case 'dust':
      case 'huff':
        if (s < (p.kind === 'huff' ? HUFF_S : DUST_S)) break;
        a.play = null;
        if (a.leaving) this.h.exit(a);
        // at the pond they have found something to look at
        else if (p.kind === 'huff' || !this.stories || !this.chains.down(a)) this.h.head(a);
        break;
      case 'catch':
        if (s < (p.part ? UNFOLD_S : CATCH_S + 0.4)) break;
        a.play = null;
        // (caught under the arch: on from there)
        this.h.head(a);
        break;
      case 'deliver':
        if (!p.part) break;
        if (p.part === 1) {
          if (s >= PUT_AT && !this.pile.has(a.id)) this.handOver(a);
          if (s < PUT_S) break;
          // here you are; and a small fist, if it was a long piece of work
          p.part = 2;
          p.at = this.h.t;
          break;
        } else if (p.part === 2) {
          // with the back to whoever looks nobody would see it: first they turn round
          if (Math.abs(turn(a.yaw, this.viewer)) > CHEER_FACES && s < CHEER_TURN_S) break;
          p.part = 3;
          p.at = this.h.t;
          break;
        } else if (s < (earned(a.snap) ? ONCE.cheer : ONCE.nod)) break;
        this.end(a);
        this.h.head(a);
        break;
      case 'picnic':
        if (p.part < 0) {
          if (this.h.t < p.at + p.span) break;
          p.part = 0;
          this.h.head(a);
          break;
        }
        if (!p.part) break;
        if (this.calm) {
          if (now < p.until) break;
          a.play = null;
          this.h.head(a);
          break;
        }
        if (!this.meals.done(a, this.h.t)) {
          p.until = now + AFTER_MS;
          break;
        }
        if (now < p.until || (now < p.until + WITH_MS && this.meals.goesOn(p.k, this.h.t))) break;
        a.play = null;
        this.h.head(a);
        break;
      case 'stroll':
        if (!p.part || now < p.until) break;
        if (!this.nextPoint(a, p)) p.until = now + 400;
        break;
      case 'arrive':
        if (!p.part || s < p.span) break;
        a.play = null;
        this.h.head(a);
        break;
      case 'leave':
        if (p.part === 0 ? s < BYE_S : p.part !== 2 || s < BACK_LOOK_S) break;
        p.part++;
        p.at = this.h.t;
        this.h.exit(a);
        break;
      case 'photo':
      case 'lap':
      case 'scoot':
      case 'pastime':
        break;
    }
  }

  // ------------------------------------------------------------------ in and out

  /** through the gate: to under the arch, a look to both sides, then on. Not me, no helpers, nobody who is asked for */
  arrive(a: Actor, first: boolean): void {
    if (!this.park || a.kind === 'me' || a.helper || a.play) return;
    const { gate } = this.h.map;
    if (!gate) return;
    const quick = this.calm || a.level === 'waiting';
    const into = Math.atan2(gate.inside[0] - gate.outside[0], gate.inside[1] - gate.outside[1]);
    a.play = play('arrive', this.h.t, { spot: { id: 'arch', x: ARCH[0], z: ARCH[1], yaw: into, seat: 'stand' }, span: quick ? 0 : first ? ARCH_FIRST_S : ARCH_S });
    this.h.head(a);
  }
  /**
   * Somebody goes home: they get up and wave to whoever is nearest, walk to the way out, look back once and
   * are gone. False: they just go (helpers, me, whoever turned out to be nobody, and when nothing is played)
   */
  farewell(a: Actor): boolean {
    if (!this.park || !this.h.map.exit || this.calm || !this.h.watching || a.kind !== 'agent' && a.kind !== 'resident' || a.helper || a.outside || a.id.startsWith('gone:')) return false;
    let to: Actor | null = null;
    for (const o of this.h.actors.values()) {
      if (o === a || o.leaving || o.outside || o.air) continue;
      if (!to || Math.hypot(o.x - a.x, o.z - a.z) < Math.hypot(to.x - a.x, to.z - a.z)) to = o;
    }
    const p = (a.play = play('leave', this.h.t));
    a.waveTill = 0;
    a.settled = false;
    if (!to) {
      // nobody is there to wave to: off they go
      this.greets.delete(a);
      p.part = 1;
      this.h.exit(a);
      return true;
    }
    this.greets.set(a, { x: to.x, z: to.z });
    // who is free and near enough to see it waves back; I never act anything out, and who sleeps sleeps
    if (to.kind !== 'me' && Math.hypot(to.x - a.x, to.z - a.z) < BYE_NEAR && this.idle(to) && this.waves(to) && !this.naps(to)) this.replies.push({ a: to, at: this.h.t + REPLY_S, x: a.x, z: a.z });
    return true;
  }
  /** at the way out: they stop for a last look back; false: they are through */
  looksBack(a: Actor): boolean {
    const p = a.play;
    // the way they were on ended while they still wave: they have not set out yet
    if (p?.kind === 'leave' && p.part === 0) return true;
    if (p?.kind !== 'leave' || p.part !== 1) return false;
    p.part = 2;
    p.at = this.h.t;
    return true;
  }
  /** nothing keeps them from lifting a hand */
  private waves(a: Actor): boolean {
    if (!a.play || a.play.kind === 'stroll') return true;
    if (!Pastimes.alone(a)) return false;
    const d = Pastimes.there(a);
    // on the way there or home they do it as on a stroll
    return d === null || (d.pose !== 'sky' && d.pose !== 'crouch' && d.pose !== 'toss');
  }
  /** what a free person does at their place; who has had nothing to do for long naps there, unless they stand */
  private own(a: Actor, seat: SeatKind): PoseName {
    if (a.snap.status === 'resting' && seat !== 'stand') return 'nap';
    const pose = habitPose(a.habit, seat);
    return pose === 'nap' && this.reunions.expects(a) ? 'rest' : pose;
  }
  private naps(a: Actor): boolean {
    return a.free && !a.play && a.spot !== null && this.own(a, a.spot.seat) === 'nap';
  }
  private answer(): void {
    const t = this.h.t;
    for (let i = this.replies.length - 1; i >= 0; i--) {
      const r = this.replies[i]!;
      if (t < r.at) continue;
      this.replies.splice(i, 1);
      const a = r.a;
      if (!this.idle(a) || a.air || !this.waves(a) || this.h.actors.get(a.id) !== a) continue;
      this.greets.set(a, r);
      a.waveTill = t + WAVE_S;
      a.settled = false;
    }
  }

  /** the folder leaves the hands, and from there it sinks onto the pile */
  private handOver(a: Actor): void {
    const p = a.pose;
    const f = ((p[P.hlz]! + p[P.hrz]!) / 2 + 0.025) * a.scale;
    this.pile.put(a.id, { x: a.x + Math.sin(a.yaw) * f, y: ((p[P.hly]! + p[P.hry]!) / 2 + 0.035) * a.scale, z: a.z + Math.cos(a.yaw) * f, yaw: a.yaw });
    p[P.folder] = 0;
  }
  /** they still bend over the table, but the folder is out of their hands */
  empty(a: Actor): boolean {
    return a.play?.kind === 'deliver' && a.play.part >= 1 && this.pile.has(a.id);
  }

  // ------------------------------------------------------------------ time

  tick(dt: number, now: number, calm: boolean): void {
    const t = this.h.t;
    this.calm = calm;
    this.now = now;
    this.smoke.begin();
    if (this.park) {
      this.pile.tick(dt, now, this.courier?.id ?? null, this.asked);
      this.sendCourier();
      for (let i = this.planes.length - 1; i >= 0; i--) this.flyOn(i);
      for (const a of this.h.actors.values()) if (a.air) this.float(a, a.air, dt);
      if (this.look && this.look.till <= t) this.look = null;
      this.meTick(now);
      this.answer();
      this.slide(dt);
      this.gestures.step(t, (a, g) => (g.mood ? !needsMe(a.level) && !a.leaving : a.kind === 'me' || this.idle(a)));
      this.free(now, calm);
      this.hush();
      if (!calm) {
        const may = this.photo === null && this.h.watching;
        this.reunions.tick(now, may);
        this.pastimes.tick(dt, now, may);
        this.chains.tick(now, may && this.pastimes.wide);
        this.care.tick(now, may);
        if (may && this.hello !== null) this.care.welcome(this.hello, now);
      }
      this.hello = null;
      this.cups.step(t, (c) => this.care.has(c) || Pastimes.of(c.owner)?.cup === c);
      this.meals.step(t, this.eats);
      this.picnic.step(t, this.wants);
      this.rugs.step(dt, now, (k) => this.useOf(k));
      const near = this.h.attended(now);
      // where nobody looks closely it only comes while the picture is alive anyway: then it costs nothing
      const alive = near || [...this.h.actors.values()].some((a) => a.level === 'working' && !a.outside);
      this.wind.step(t, now, !calm && alive && this.photo === null && this.h.watching && this.pastimes.wide, near);
      if (calm) {
        this.wind.still();
        this.hats.clear();
      }
      for (const [a, till] of this.hats) if (t >= till) this.hats.delete(a);
      this.nature.step(t);
      const me = this.h.myself();
      this.ducks.step(dt, t, now, calm, me && !me.leaving && !me.outside && me.play?.kind !== 'photo' && (me.play?.kind === 'lap' || me.way.length) ? me : null);
    }
    for (const a of this.h.actors.values()) {
      if (!this.smokes(a) || a.way.length || !a.spot || a.air || a.play) continue;
      const f = a.pose[P.laptopZ]! * a.scale;
      this.smoke.feed(a.id, a.x + Math.sin(a.yaw) * f, (a.pose[P.laptopY]! + 0.12) * a.scale, a.z + Math.cos(a.yaw) * f, a.yaw, t, now - a.since >= SMOKE_SLOW_MS);
    }
    this.smoke.step(t);
  }
  /** they are at that basket's blanket for it, or on the way */
  private readonly eats = (a: Actor, k: number): boolean => (a.play?.kind === 'picnic' && a.play.k === k) || this.pastimes.guest(a, k);
  private readonly wants = (k: number, id: AgentId): boolean => {
    const a = this.h.actors.get(id);
    return a !== undefined && this.meals.has(a, k) && !this.meals.done(a, this.h.t);
  };
  /** everybody is where they belong by now, without a step: so are the baskets and the blankets */
  tidy(): void {
    if (!this.park) return;
    this.meals.step(this.h.t, this.eats);
    this.picnic.sweep(this.wants);
    this.rugs.step(0, this.now, (k) => this.useOf(k));
    this.rugs.still();
  }
  /** who is on this blanket, or on the way there */
  private useOf(k: number): Use {
    const b = BLANKETS[k]!;
    let use: Use = this.picnic.isOpen(k) || this.chains.leftOn(k) ? 'here' : 'none';
    for (const a of this.h.actors.values()) {
      if (a.leaving || a.outside || use === 'here') continue;
      for (const s of [a.spot, a.to, a.goal, a.play?.spot, this.h.own(a)]) {
        if (!s || s.seat !== 'ground' || Math.hypot(s.x - b.x, s.z - b.z) > b.r) continue;
        use = Math.hypot(a.x - b.x, a.z - b.z) < ROLLS_NEAR ? 'here' : 'far';
        break;
      }
    }
    return use;
  }
  /** their own last call failed (a lead shows the trouble of a helper only where the helper is not seen) */
  private readonly smokes = (a: Actor | undefined): boolean => a !== undefined && a.level === 'error' && !a.leaving && (!this.park || a.who === a.snap);

  /** something small goes on among the things of the park */
  get small(): 'work' | 'slow' | null {
    return this.chains.small || this.wind.blows || this.picnic.waits ? 'work' : this.chains.tiny ? 'slow' : null;
  }
  /** one thing may lead to another now (chains.ts) */
  private get stories(): boolean {
    return !this.calm && !this.photo && this.pastimes.wide;
  }

  /** the pointer's or the records' moments are over: everybody and everything where it belongs, at once */
  finish(): void {
    this.planes.length = 0;
    this.look = null;
    this.replies.length = 0;
    this.ownTime(false);
    this.chains.clear();
    this.hushed.clear();
    this.nature.clear();
    this.ducks.reset();
    this.picnic.still(this.h.t);
    this.rugs.still();
    this.wind.still();
    this.hats.clear();
    this.smoke.still(this.h.t);
    this.flags.still();
    for (const a of this.h.actors.values()) {
      a.waveTill = 0;
      if (a.air) {
        a.air.land();
        this.take(a, a.air);
      }
      // the hand still has them
      if (this.held?.a === a) continue;
      a.air = null;
      if (a.play && a.play.kind !== 'photo' && a.play.kind !== 'picnic') this.end(a);
    }
    this.pile.putAll();
  }

  /** something of this moves or will in a moment; people who walk are not counted here */
  get busy(): boolean {
    if (this.smoke.busyWithout((id) => this.smokes(this.h.actors.get(id)))) return true;
    if (!this.park) return false;
    const t = this.h.t;
    if (this.held || this.look || this.planes.length || this.nature.busy || this.ducks.busy || this.picnic.busy(t) || (this.calm && this.picnic.waits) || this.rugs.busy || this.pile.busyWithout(this.asked) || this.flags.missing || this.hello !== null || this.gestures.busy || this.cups.busy || this.pastimes.busy || this.care.busy || this.chains.busy) return true;
    for (const f of this.flags.sets.values()) if (f.pop >= 0 && t - f.pop < POP_S) return true;
    return false;
  }

  /** I am greeted when I walk by. With less motion nobody does anything of their own accord (else: pastimes.ts) */
  private free(now: number, calm: boolean): void {
    if (calm) {
      for (const a of this.h.actors.values()) {
        if (a.play?.kind !== 'stroll') continue;
        a.play = null;
        this.h.head(a);
      }
      this.ownTime(true);
      return;
    }
    const me = this.h.myself();
    const walks = me !== null && me.way.length > 0 && me.play?.kind !== 'photo';
    if (!walks || !this.h.watching) return;
    for (const a of this.h.actors.values()) {
      if (!this.idle(a) || now - a.waved < WAVE_AGAIN_MS || a.air || !this.waves(a) || Math.hypot(a.x - me.x, a.z - me.z) >= WAVE_NEAR || this.naps(a)) continue;
      // who sits turns only the head: they wave when I am where they can see me, not behind their back
      if (a.spot && a.spot.seat !== 'stand' && Math.abs(turn(a.yaw, Math.atan2(me.x - a.x, me.z - a.z))) > EYES_REACH) continue;
      a.waved = now;
      a.waveTill = this.h.t + WAVE_S;
      a.settled = false;
      this.greets.delete(a);
    }
  }
  /** off for a walk with a few stops */
  private stroll(a: Actor): boolean {
    const p = play('stroll', this.h.t, { pts: strollPoints(a.habit, a.k, a.rounds + 1, [a.x, a.z]) });
    if (!this.nextPoint(a, p)) return false;
    a.rounds++;
    a.strollAt = 0;
    return true;
  }
  /** on to the next of its points; false: not now, that would be through somebody who walks */
  private nextPoint(a: Actor, p: Play): boolean {
    const q = p.pts[0];
    // the way back is still part of it
    let to = a.goal;
    if (q) {
      // also not where somebody with a request may come and stand
      const asks = [...this.ring, ...this.h.map.ask];
      const [x, z] = this.h.paths.nearestOpen(q[0], q[1], (px, pz) => this.clearOf(px, pz, a, 0.6) && !asks.some((s) => Math.hypot(s.x - px, s.z - pz) < 0.6)) ?? q;
      // looks out over the park from there
      to = { id: 'stroll', x, z, yaw: Math.atan2(-x, -z) + (a.k - 0.5) * 1.6, seat: 'stand' };
    }
    if (to && this.h.meets(a, to, STROLL_V)) return false;
    p.pts.shift();
    p.part = 0;
    p.spot = to;
    a.play = p;
    this.h.head(a);
    return true;
  }
  /** a row of flags is there, or will be when somebody at their seat makes a list */
  private inFlags(x: number, z: number): boolean {
    for (const a of this.h.actors.values()) {
      const seat = this.flagSeat(a);
      if (seat && this.flags.crosses(seat, x, z)) return true;
    }
    return false;
  }
  private flagSeat(a: Actor): Spot | null {
    return a.kind === 'agent' && !a.leaving ? this.h.own(a) : null;
  }
  /** nobody is there or on the way there, and nothing is put down there */
  private clearOf(x: number, z: number, but: Actor | null, r: number): boolean {
    const near = (s: { x: number; z: number } | null): boolean => s !== null && Math.hypot(s.x - x, s.z - z) < r;
    if (near(DROP) || this.inFlags(x, z) || this.pastimes.near(x, z, r, but)) return false;
    for (const o of this.h.actors.values()) {
      if (o === but || o.leaving) continue;
      // also not on the places somebody comes back to
      if (near(o.to ?? o) || near(this.h.own(o)) || near(o.goal) || (o.air?.to && near({ x: o.air.to[0], z: o.air.to[1] }))) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ me

  /** me, when I can be sent somewhere */
  private ready(): Actor | null {
    const me = this.h.myself();
    return me && !me.outside && !this.photo && this.park ? me : null;
  }
  lookMe(x: number, z: number): boolean {
    // a new press: the walk before it was meant
    this.before = null;
    if (!this.ready()) return false;
    this.look = { x, z, till: this.h.t + LOOK_S };
    return true;
  }
  /** the way to the point I look at, as an angle from where I face; null: nothing particular */
  gaze(a: Actor): number | null {
    const p = a.play;
    // under the arch: to one side, then to the other
    if (p?.kind === 'arrive' && p.part === 1 && p.span > 0) return (p.span > ARCH_S ? 0.95 : 0.75) * Math.sin(((this.h.t - p.at) / p.span) * 2 * Math.PI);
    if (p?.kind === 'leave' && p.part === 2) {
      const to = this.greets.get(a) ?? { x: 0, z: 0 };
      return turn(a.yaw, Math.atan2(to.x - a.x, to.z - a.z));
    }
    const q = a.kind === 'me' ? this.look : null;
    if (q) return Math.hypot(q.x - a.x, q.z - a.z) < 0.25 ? null : turn(a.yaw, Math.atan2(q.x - a.x, q.z - a.z));
    const g = this.gestures.of(a, this.h.t);
    if (g) return g.look === null ? null : turn(a.yaw, typeof g.look === 'number' ? g.look : Math.atan2(g.look.x - a.x, g.look.z - a.z));
    if (p?.kind === 'picnic' && p.part < 0) {
      const l = LIDS[p.k]!;
      return turn(a.yaw, Math.atan2(l.x - a.x, l.z - a.z));
    }
    const at = (p?.kind === 'picnic' && p.part === 1) || p?.kind === 'pastime' ? this.meals.gaze(a, this.h.t) : null;
    if (at) return turn(a.yaw, Math.atan2(at.x - a.x, at.z - a.z));
    return this.pastimes.gaze(a);
  }
  /** how far the head goes up or down for that; null: as the pose has it */
  tilt(a: Actor): number | null {
    if (a.kind !== 'me' || !this.look) {
      const g = this.gestures.of(a, this.h.t);
      if (g) return g.tilt;
      if (a.play?.kind === 'pastime' || a.play?.kind === 'picnic') return null;
    }
    return -0.1;
  }
  /** the way the body faces, when what they do says so; null: as ever */
  body(a: Actor): number | null {
    if (a.play?.kind === 'huff' || (a.play?.kind === 'deliver' && a.play.part >= 2)) return this.viewer;
    if (!a.spot || a.waveTill > this.h.t || (a.kind === 'me' && this.look)) return null;
    const g = this.gestures.of(a, this.h.t);
    if (g) return g.body ?? a.spot.yaw;
    return a.play?.kind === 'pastime' ? (a.play.doing!.body ?? a.spot.yaw) : null;
  }
  /** since when they do what is played only once (s; `ONCE`, art/person.ts); null: nothing like that */
  since(a: Actor): number | null {
    const t = this.h.t;
    const g = this.gestures.of(a, t);
    if (g?.pose) return t - g.at;
    if (a.play?.kind === 'scoot' || (a.play?.kind === 'deliver' && a.play.part === 3)) return t - a.play.at;
    const d = Pastimes.there(a);
    return d ? t - d.since : null;
  }
  /** what they have in their hands besides what the pose gives them */
  adjust(a: Actor, want: Pose, name: PoseName): void {
    this.cups.hold(a, want, name === 'walk' || name === 'tiptoe');
    if (name === 'eat') {
      const food = this.meals.pose(a, want, this.h.t);
      if (food) eatOf(want, food);
      else want[P.food] = 0;
    } else this.holdHat(a, want, name);
    // a feeling at work: the laptop stays open meanwhile, unless their task is still in the air
    const g = this.gestures.of(a, this.h.t);
    if (g?.mood && this.reads(a) && a.spot!.seat !== 'stand' && !this.planes.some((q) => q.a === a)) want[P.laptop] = 1;
  }
  /** a gust, and they wear something it could take: a hand goes up to it, if there is nothing in that hand */
  private holdHat(a: Actor, want: Pose, name: PoseName): void {
    const t = this.h.t;
    if (!this.wind.blows || !HOLDS.has(name) || a.air || want[P.mug]! || want[P.paper]! || want[P.folder]! || want[P.book]! || needsMe(a.level) || this.gestures.of(a, t) || !this.h.hat(a)) return;
    // each of them is a little quicker or slower to do it, and keeps the hand there until it is quite over
    const on = this.hats.has(a);
    if (this.wind.at(a.x, a.z, t - a.k * 0.25) < (on ? 0.1 : HATS)) return;
    this.hats.set(a, t + 0.7);
    [want[P.hrx], want[P.hry], want[P.hrz]] = [-0.25, want[P.hipY]! + 0.76, 0.24];
    want[P.headX]! += 0.1;
  }
  /** they lie down or get up: no faster than somebody does that */
  slow(a: Actor): boolean {
    const d = Pastimes.there(a);
    return d !== null && d.quick > this.h.t && d.pose !== 'toss' && !a.air;
  }
  /** a feeling something real gave them: right where they are, unless something else is on */
  feel(a: Actor, mood: Mood): void {
    if (!this.park || this.calm || !this.h.watching || this.photo || !a.spot || a.play || a.air || needsMe(a.level)) return;
    this.gestures.give(a, this.h.t, MOOD_S[mood], { pose: mood, mood: true });
    a.settled = false;
  }
  notice(id: AgentId, yaw: number): boolean {
    const a = this.h.actors.get(id);
    return a !== undefined && this.park && !this.calm && !this.photo && this.h.watching && this.care.notice(a, yaw, this.now);
  }
  welcome(yaw: number): void {
    // in the next step: what time it is now is known only then
    if (this.park) this.hello = yaw;
  }
  /** I sit on a bench, under the tree or on a blanket: there somebody can sit down beside me. (Not at my own place: around it people work) */
  private mySeat(): MySeat | null {
    const me = this.ready();
    const perch = this.myPerch;
    if (!me || !perch || perch.kind === 'seat' || this.meAt !== 'stand' || me.play || !this.mySpot || me.spot !== this.mySpot || me.spot.seat === 'stand') return null;
    const { x, z } = me.spot;
    // on a blanket they sit in a ring, a little further apart
    const far = perch.kind === 'blanket' ? 1.25 : 1.1;
    return { me, spot: me.spot, since: this.stoodAt, beside: perch.seats.filter((s) => Math.hypot(s.x - x, s.z - z) > 0.62 && Math.hypot(s.x - x, s.z - z) < far) };
  }
  /** nobody does anything of their own accord any more; `walk`: they go back to their places on foot */
  private ownTime(walk: boolean): void {
    this.chains.quiet(this.now);
    this.pastimes.clear(walk);
    this.care.clear();
    this.reunions.clear();
    this.gestures.clear();
    this.cups.clear();
  }
  walkMe(x: number, z: number): boolean {
    const me = this.ready();
    if (!me) return false;
    this.before = null;
    // on the bank of the pond: to the water's edge, and I look out over it
    const shore = this.shore(x, z, me);
    const p = shore ?? this.h.paths.nearestOpen(x, z, (px, pz) => this.clearOf(px, pz, me, 0.55));
    if (!p) return false;
    this.send(me, { id: 'mine', x: p[0], z: p[1], yaw: shore ? Math.atan2(POND.x - p[0], POND.z - p[1]) : me.yaw, seat: 'stand' }, null, shore !== null);
    return true;
  }
  /** the free point at the water's edge nearest to a point of the bank; null: that is not on the bank */
  private shore(x: number, z: number, me: Actor): Pt | null {
    const [u, v] = [(x - POND.x) / POND.rx, (z - POND.z) / POND.rz];
    const l = Math.hypot(u, v);
    if (l <= 1 || l > BANK) return null;
    for (let k = 1.06; k <= BANK + 0.2; k += 0.04) {
      const [px, pz] = [POND.x + (u / l) * k * POND.rx, POND.z + (v / l) * k * POND.rz];
      if (this.h.paths.isOpen(px, pz) && this.clearOf(px, pz, me, 0.55)) return [px, pz];
    }
    return null;
  }
  /** I set out for a place: to stand there, or to sit on `perch`. What I was up to can be taken back for a moment */
  private send(me: Actor, spot: Spot, perch: Perch | null, turned = false): void {
    const lap = me.play?.kind === 'lap';
    this.before = { at: this.h.t, play: lap ? me.play : null, way: lap && !me.seek ? [[me.x, me.z], ...me.way] : null, spot: this.mySpot, perch: this.myPerch, ring: this.ring, stood: this.meAt === 'stand' || this.again, stoodAt: this.stoodAt };
    this.look = null;
    this.again = false;
    me.play = null;
    this.mySpot = spot;
    this.myPerch = perch;
    this.myTurn = turned;
    this.meAt = 'walk';
    me.goal = spot;
    this.h.head(me);
    this.h.replan();
  }
  /**
   * I sit down on something that was clicked: on the seat of it nearest to the click that nobody has or is
   * coming to. A bench with two awake people on it: they move apart, and I sit between them. No room: I stand
   * beside it. My own place: back there
   */
  private sit(index: number, x: number, z: number): boolean {
    const me = this.ready();
    const perch = this.h.map.perches[index];
    if (!me || !perch) return false;
    if (perch.kind === 'seat') return this.home(me);
    const seat = this.seatOn(perch, x, z, me);
    if (!seat) return this.myPerch === perch ? false : this.walkMe(x, z);
    // there already, or on the way
    if (this.myPerch === perch && this.mySpot && Math.hypot(this.mySpot.x - seat.x, this.mySpot.z - seat.z) < 0.05) return false;
    this.send(me, { ...seat, id: 'mine' }, perch);
    if (seat === perch.seats[2] && perch.kind === 'bench') this.makeRoom(perch);
    return true;
  }
  /** back to my own place, at once */
  private home(me: Actor): boolean {
    if (this.meAt === 'seat' && !me.play) return false;
    if (me.play?.kind === 'lap') this.ducks.release(this.h.t);
    me.play = null;
    this.mySpot = this.myPerch = this.before = this.look = null;
    this.again = false;
    this.meAt = 'walk';
    this.h.replan();
    return true;
  }
  /** somebody else has this place, is on the way to it, or comes back to it */
  private taken(s: Spot, me: Actor): boolean {
    for (const o of this.h.actors.values()) {
      if (o === me || o.leaving) continue;
      for (const q of [o.spot, o.to, o.goal, this.h.own(o), o.play?.spot]) if (q && Math.hypot(q.x - s.x, q.z - s.z) < ELBOWS) return true;
    }
    return this.pastimes.near(s.x, s.z, ELBOWS, me);
  }
  private seatOn(perch: Perch, x: number, z: number, me: Actor): Spot | null {
    const near = (a: Spot, b: Spot): number => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z);
    if (perch.kind !== 'bench') return perch.seats.filter((q) => !this.taken(q, me)).sort(near)[0] ?? null;
    const sides = perch.seats.slice(0, 2);
    const free = sides.filter((q) => !this.taken(q, me)).sort(near)[0];
    if (free) return free;
    // both sit there, awake, with nothing else on: they make room. Who sleeps is left alone, and so is who is only coming
    const both = sides.map((q) => [...this.h.actors.values()].find((o) => o.spot === q && !o.leaving));
    return both.every((o) => o && this.idle(o) && !o.air && (!o.play || o.play.kind === 'scoot') && !this.naps(o)) ? perch.seats[2]! : null;
  }
  /** the two on a bench move apart */
  private makeRoom(perch: Perch): void {
    const mid = perch.seats[2]!;
    for (const q of perch.seats.slice(0, 2)) {
      const o = [...this.h.actors.values()].find((c) => c.spot === q && !c.leaving);
      if (!o) continue;
      const d = Math.hypot(q.x - mid.x, q.z - mid.z);
      o.play = play('scoot', this.h.t, { k: perch.k, pts: [[q.x + ((q.x - mid.x) / d) * SCOOT, q.z + ((q.z - mid.z) / d) * SCOOT]] });
      o.settled = false;
    }
  }
  /** who made room slides there, stays while I sit between them, and slides back */
  private slide(dt: number): void {
    const mine = this.myPerch?.kind === 'bench' && this.mySpot !== null && this.mySpot.seat === 'bench' ? this.myPerch : null;
    const between = mine !== null && Math.hypot(this.mySpot!.x - mine.seats[2]!.x, this.mySpot!.z - mine.seats[2]!.z) < 0.05;
    for (const a of this.h.actors.values()) {
      const p = a.play;
      if (p?.kind !== 'scoot') continue;
      if (!a.spot) {
        a.play = null;
        continue;
      }
      if (p.part < 2 && !(between && mine!.k === p.k)) {
        p.part = 2;
        p.at = this.h.t;
        p.pts = [[a.spot.x, a.spot.z]];
      }
      if (p.part === 1) continue;
      const [tx, tz] = p.pts[0]!;
      const d = Math.hypot(tx - a.x, tz - a.z);
      const step = SCOOT_V * dt;
      if (d > step) {
        a.x += ((tx - a.x) / d) * step;
        a.z += ((tz - a.z) / d) * step;
        a.settled = false;
        continue;
      }
      a.x = tx;
      a.z = tz;
      if (p.part === 0) p.part = 1;
      else a.play = null;
    }
  }
  recallMe(): boolean {
    const looked = this.look !== null;
    this.look = null;
    const me = this.ready();
    const b = this.before;
    this.before = null;
    if (!me || !b || this.h.t - b.at > BACK_S) return looked;
    me.play = b.play;
    this.mySpot = b.spot;
    this.myPerch = b.perch;
    this.ring = b.ring;
    this.stoodAt = b.stoodAt;
    this.again = b.stood && b.spot !== null;
    this.meAt = 'walk';
    me.goal = b.spot ?? this.h.map.me;
    // not on another way yet: they just go on
    const on = me.seek && me.way.length > 0;
    this.h.head(me);
    if (b.play && b.way && (on || this.h.onto(me, b.way))) me.seek = false;
    this.h.replan();
    return true;
  }
  private meTick(now: number): void {
    if (this.meAt !== 'stand' || this.photo || now - this.stoodAt < (this.myPerch ? SEAT_MS : STAND_MS)) return;
    const me = this.h.myself();
    if (!me || me.play) return;
    this.mySpot = this.myPerch = this.before = null;
    this.meAt = 'walk';
    this.h.replan();
  }
  /** free places around me, the ones beside me first; everybody there looks at me */
  private around(me: Actor): Spot[] {
    const out: Spot[] = [];
    this.stands++;
    // where I sit there is something to sit on: they stand where they can get to, on my side of it
    const open = this.h.paths.isOpen(me.x, me.z);
    // the way I look once I have sat down, or turned to the water: I may still be turning
    const yaw = (this.myPerch || this.myTurn) && this.mySpot ? this.mySpot.yaw : me.yaw;
    const ahead: Pt = [me.x + Math.sin(yaw) * 0.6, me.z + Math.cos(yaw) * 0.6];
    const from: Pt | null = open ? [me.x, me.z] : this.h.paths.isOpen(...ahead) ? ahead : null;
    // a second time in between, for those who found no room
    for (const turned of [0, 0.4]) for (const r of [0.95, 1.35, 1.8]) {
      for (const d of [0.95, -0.95, 1.75, -1.75, 0.15, 2.5, -2.5, Math.PI]) {
        const a = yaw + d + turned;
        const x = me.x + Math.sin(a) * r;
        const z = me.z + Math.cos(a) * r;
        if (out.length >= RING || !this.h.paths.isOpen(x, z) || (from && !this.h.paths.clear([x, z], from)) || out.some((s) => Math.hypot(s.x - x, s.z - z) < 0.66)) continue;
        const near = (s: { x: number; z: number }): boolean => Math.hypot(s.x - x, s.z - z) < KEEP;
        // everybody has a place, or one they come back to; only those beside me before are given up
        const theirs = (s: Spot | null): boolean => s !== null && !s.id.startsWith('ask') && near(s);
        let ok = !near(DROP) && !this.inFlags(x, z);
        for (const o of this.h.actors.values()) if (o !== me && !o.leaving && (theirs(this.h.own(o)) || theirs(o.spot) || theirs(o.to) || theirs(o.goal) || (!o.spot && o.level !== 'waiting' && near(o)))) ok = false;
        if (ok) out.push({ id: `askme${this.stands}_${out.length}`, x, z, yaw: Math.atan2(me.x - x, me.z - z), seat: 'stand' });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ the pointer

  lift(id: AgentId): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.kind === 'me' || a.leaving || a.outside || !this.park || this.photo) return false;
    if (this.held) this.drop();
    this.care.lifted(a, this.now);
    this.end(a);
    a.waveTill = 0;
    a.way = [];
    a.seek = false;
    a.v = a.w = 0;
    a.spot = null;
    a.to = null;
    a.settled = false;
    // caught again on the way down: height and speed stay what they are
    if (a.air) a.air.hold();
    else a.air = new Flight(a.x, a.y, a.z);
    this.held = { a };
    return true;
  }
  carry(x: number, z: number, out: boolean): void {
    const a = this.held?.a;
    if (!a?.air || !Number.isFinite(x + z)) return;
    const e = edge(this.h.map, x, z);
    const s = !out && e > RIM ? RIM / e : 1;
    a.air.carry(x * s, z * s);
    this.take(a, a.air);
  }
  private take(a: Actor, f: Flight): void {
    a.x = f.x.at;
    a.y = f.y.at;
    a.z = f.z.at;
  }
  private float(a: Actor, f: Flight, dt: number): void {
    const down = f.step(dt);
    this.take(a, f);
    if (!down) return;
    a.air = null;
    // whatever waits for them on the ground goes on; else they pat their clothes first
    if (a.play) this.h.head(a);
    else a.play = play(!this.calm && this.care.fedUp(a) ? 'huff' : 'dust', this.h.t);
  }
  /** `yaw`: the way to whoever looks */
  drop(yaw = TO_VIEWER): void {
    this.viewer = yaw;
    const a = this.held?.a;
    this.held = null;
    if (!a?.air) return;
    const [x, z] = a.air.letGo();
    // the way in through the gate begins outside: nobody comes down there
    const onIsland = (px: number, pz: number): boolean => edge(this.h.map, px, pz) < RIM;
    a.air.to = this.h.paths.nearestOpen(x, z, (px, pz) => onIsland(px, pz) && this.clearOf(px, pz, a, HEADS)) ?? this.h.paths.nearestOpen(x, z, onIsland) ?? [a.x, a.z];
    a.settled = false;
  }

  touch(kind: TouchKind, index: number, x: number, z: number): boolean {
    if (!this.park) return false;
    const t = this.h.t;
    switch (kind) {
      case 'tree':
        if (!this.nature.tree(index, t)) return false;
        if (this.stories) this.chains.tree(index);
        return true;
      case 'birds':
        return this.chains.touch(index);
      case 'pond': {
        const [px, pz] = onPond(x, z, 0.86);
        this.nature.wave(px, pz, t);
        this.ducks.call(px, pz, t);
        return true;
      }
      case 'duck': {
        const d = this.ducks.list[index];
        if (!d) return false;
        if (d.mode === 'round' || d.mode === 'swim' || d.mode === 'stay' || d.mode === 'back') this.nature.wave(d.x, d.z, t, 1, 0.7);
        if (this.ducks.tap(index, t)) this.startLap();
        return true;
      }
      case 'basket':
        return this.openBasket(index);
      case 'folders':
        return this.pile.top !== null;
      case 'perch':
        return this.sit(index, x, z);
      default:
        // (a photo: sim.ts; the others are not made yet)
        return false;
    }
  }
  private get lapPoints(): Pt[] {
    return (this.lap ??= pondLap(this.h.map, this.h.paths, 2.85));
  }
  /** the way around the pond, always the same one; null: not all of it could be worked out in this step */
  private lapWay(): Pt[] | null {
    const at = this.lapPoints;
    while (this.lapDone < at.length - 1) {
      if (this.h.paths.left <= 0) return null;
      this.lapLegs.push(...this.h.paths.find(at[this.lapDone]!, at[this.lapDone + 1]!));
      this.lapDone++;
    }
    return this.lapLegs;
  }
  /** from there to the pond and once around it; null: in the next step */
  lapFrom(at: Pt, people: readonly { x: number; z: number }[]): Pt[] | null {
    const legs = this.lapWay();
    if (!legs || this.h.paths.left <= 0) return null;
    return [...this.h.paths.find(at, this.lapPoints[0]!, people), ...legs];
  }
  /** work for later, a little at a time while nothing else goes on */
  prepare(): void {
    if (!this.park || this.lapDone >= this.lapPoints.length - 1) return;
    this.lapLegs.push(...this.h.paths.find(this.lapPoints[this.lapDone]!, this.lapPoints[this.lapDone + 1]!));
    this.lapDone++;
  }
  /** I go and fetch the duck for a round */
  private startLap(): void {
    const me = this.h.myself();
    if (!me || me.leaving || me.outside || this.photo || me.play) return;
    const end = this.lapPoints[this.lapPoints.length - 1]!;
    this.before = null;
    this.again = false;
    me.play = play('lap', this.h.t, { spot: { id: 'lap', x: end[0], z: end[1], yaw: me.yaw, seat: 'stand' } });
    this.meAt = 'walk';
    this.h.head(me);
    this.h.replan();
  }
  private openBasket(k: number): boolean {
    const seats = this.h.map.teams[k];
    if (!seats || this.picnic.isOpen(k)) return false;
    if (this.pastimes.basket(k)) return true;
    const used = new Set<string>();
    // also the places somebody comes back to: the lead of this blanket may stand beside me with a request
    for (const a of this.h.actors.values()) for (const s of [this.h.own(a), a.goal, a.to]) if (s) used.add(s.id);
    const feet = [...this.feet(), ...this.soft()];
    const free = faceOn(seats).filter((s) => !used.has(s.id) && !feet.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5));
    const at = LIDS[k]!;
    const near: { a: Actor; d: number }[] = [];
    if (!this.photo)
      for (const a of this.h.actors.values())
        if (this.idle(a) && !a.air && this.light(a)) near.push({ a, d: Math.hypot(a.x - at.x, a.z - at.z) });
    near.sort((p, q) => p.d - q.d);
    const guests = near.slice(0, Math.min(2, free.length));
    // I sit on this blanket: one is for me
    const me = this.h.myself();
    const mine = me && !me.play && this.meAt === 'stand' && this.myPerch?.kind === 'blanket' && this.myPerch.k === k && this.mySpot && me.spot === this.mySpot ? this.mySpot : null;
    const t = this.h.t;
    const eaters = guests.map((g, i) => ({ a: g.a, spot: free[i]! }));
    if (mine) eaters.push({ a: me!, spot: mine });
    if (eaters.length) this.meals.lay(k, t, eaters, this.calm);
    else this.picnic.start(k, t, free.slice(0, 2).map((s, i) => ({ x: s.x + Math.sin(s.yaw) * 0.4, z: s.z + Math.cos(s.yaw) * 0.4, guest: null, food: LEFT[(Math.floor(t) + i) % LEFT.length]! })));
    guests.forEach((g, i) => {
      const { a } = g;
      a.waveTill = 0;
      // on a stroll they just turn off; from a seat they look over first, then get up one after the other
      const looks = a.spot !== null && !a.way.length;
      a.play = play('picnic', t, { spot: free[i]!, k, part: looks ? -1 : 0, span: NOTICE_S[i]! });
      if (!looks) this.h.head(a);
      a.settled = false;
    });
    if (mine) {
      me!.play = play('picnic', t, { spot: mine, k, part: 1, until: this.now + (this.calm ? CALM_MS : AFTER_MS) });
      me!.settled = false;
      this.meals.sit(me!, t, this.calm);
      // that was something I did: I stay
      this.stoodAt = this.now;
    }
    return true;
  }

  // ------------------------------------------------------------------ the records

  handover(id: AgentId): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.kind !== 'agent' || a.leaving || !this.park || this.photo || this.calm || this.held?.a === a || this.planes.length >= MAX_PLANES) return false;
    if (a.level === 'waiting' || a.level === 'maybeWaiting' || a.level === 'error' || this.planes.some((p) => p.a === a)) return false;
    // a newcomer with others before them is not here yet when it arrives
    if (a.outside && this.h.queued(a) > 1) return false;
    const me = this.h.myself();
    const from = me && !me.leaving && !me.outside
      ? { x: me.x + Math.sin(me.yaw) * 0.3, y: me.pose[P.hipY]! + 0.55, z: me.z + Math.cos(me.yaw) * 0.3 }
      : { x: GATE.x, y: 1.55, z: GATE.z + 0.2 };
    const d = Math.hypot(a.x - from.x, a.z - from.z);
    this.planes.push({ a, id, at: this.h.t, dur: planeSeconds(d), ...from, side: detour(from.x, from.z, a.x, a.z), tint: hashString(id) % 3, caught: false, turned: false });
    return true;
  }
  private flyOn(i: number): void {
    const p = this.planes[i]!;
    const t = this.h.t;
    const left = p.at + p.dur - t;
    const a = p.a;
    if (!p.caught && !a.outside && left <= CATCH_S + (a.way.length ? HALT_S : 0) && this.reads(a) && !a.air && (!a.play || a.play.kind === 'stroll' || a.play.kind === 'picnic' || a.play.kind === 'arrive' || a.play.kind === 'pastime') && this.h.actors.get(a.id) === a) {
      p.caught = true;
      a.play = play('catch', t);
      a.settled = false;
    }
    if (left > 0) return;
    this.planes.splice(i, 1);
    if (p.caught && a.play?.kind === 'catch') {
      a.play.part = 1;
      a.play.at = t;
    }
  }
  /** the live moment of a delivery. The state alone sends them (sendCourier): this only tells whether it does */
  delivery(id: AgentId): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.leaving || !this.park || this.photo || this.held?.a === a) return false;
    return this.pile.comes(id);
  }
  /** their state, or that of a helper, has something else to say: the folder is brought after that */
  private readonly asked = (id: AgentId): boolean => {
    const a = this.h.actors.get(id);
    return a !== undefined && !a.leaving && a.level !== 'delivered';
  };
  private sendCourier(): void {
    // nobody leaves the group, and the picture is to become still
    if (this.photo) this.pile.landAll();
    if (this.courier || this.photo) return;
    const f = this.pile.next((id) => {
      const a = this.h.actors.get(id);
      return !a || a.leaving || (!this.asked(id) && !a.play && !a.outside && !a.air && !this.gestures.has(a));
    });
    if (!f) return;
    const a = this.h.actors.get(f.id);
    if (!a || a.leaving) {
      this.pile.put(f.id);
      return;
    }
    this.courier = a;
    a.play = play('deliver', this.h.t, { spot: DROP });
    this.h.head(a);
  }

  // ------------------------------------------------------------------ the photo

  gather(on: boolean, yaw: number, people: readonly Actor[]): void {
    if (!this.park) return;
    if (!on) {
      const who = this.photo?.who ?? [];
      if (this.photo) this.pastimes.pause(this.now);
      this.photo = null;
      // one after the other, from the outside in: all at once they would walk through each other
      const [x, z] = [mean(who.map((a) => a.x)), mean(who.map((a) => a.z))];
      const order = [...who].sort((a, b) => Math.hypot(b.x - x, b.z - z) - Math.hypot(a.x - x, a.z - z));
      order.forEach((a, i) => {
        a.play = null;
        if (this.held?.a === a || a.leaving) return;
        a.hold = this.h.t + i * PART_S;
        this.h.head(a);
      });
      return;
    }
    if (this.photo?.yaw === yaw) {
      this.lookTo(yaw);
      return;
    }
    if (!this.photo) this.assemble(people);
    const photo = this.photo!;
    photo.yaw = yaw;
    const { who } = photo;
    // not into somebody who stays where they are, nor onto a place somebody comes back to meanwhile
    const others = [...this.h.actors.values()].filter((o) => !o.leaving && !who.includes(o));
    const theirs = others.flatMap((o) => [o.to, o.goal, this.h.own(o)]).filter((s) => s !== null);
    const taken = (x: number, z: number): boolean => theirs.some((s) => Math.hypot(s.x - x, s.z - z) < 0.52);
    // who is on the way is where they go by the time the picture is taken
    const stay = others.map((o): Shape => (o.spot || !o.to ? shapeOf(o) : { x: o.to.x, z: o.to.z, hip: HIPS[o.to.seat], scale: o.scale }));
    const stand = (free: (x: number, z: number) => boolean): { spots: Spot[]; hidden: number } => {
      const spots = photoSpots(who.length, yaw, this.h.paths, free);
      return { spots, hidden: stepAside(spots, stay, yaw, this.h.paths, free) };
    };
    // also not in a row of flags, unless somebody's face is hidden because of that: the faces come first
    const rows = [...this.h.actors.values()].map((a) => this.flagSeat(a)).filter((q) => q !== null);
    let best = stand((x, z) => !taken(x, z) && !rows.some((s) => this.flags.crosses(s, x, z)));
    if (best.hidden) {
      const plain = stand((x, z) => !taken(x, z));
      if (plain.hidden < best.hidden) best = plain;
    }
    const { spots } = best;
    // me in the middle, and everybody else where they have the shortest way
    const left = [...who];
    for (const spot of spots) {
      let k = 0;
      if (left[0]!.kind !== 'me') for (let i = 1; i < left.length; i++) if (Math.hypot(left[i]!.x - spot.x, left[i]!.z - spot.z) < Math.hypot(left[k]!.x - spot.x, left[k]!.z - spot.z)) k = i;
      const a = left.splice(k, 1)[0]!;
      a.play!.spot = spot;
      a.play!.part = 0;
      this.h.head(a);
    }
  }
  /** who is in it: up to 16, and no helpers. Whatever they were doing ends */
  private assemble(people: readonly Actor[]): void {
    this.drop();
    this.ownTime(true);
    this.planes.length = 0;
    const who = people.filter((a) => !a.leaving && !a.outside && !a.helper).slice(0, PHOTO_MAX);
    who.sort((a, b) => Number(b.kind === 'me') - Number(a.kind === 'me'));
    this.photo = { who, yaw: NaN };
    this.mySpot = this.myPerch = this.before = this.look = null;
    this.again = false;
    this.ring = [];
    who.forEach((a, i) => {
      this.end(a);
      a.waveTill = 0;
      a.play = play('photo', this.h.t, { pose: PHOTO_POSES[(i + this.h.seed) % PHOTO_POSES.length]! });
    });
    // a folder does not wait until it is over, also not that of somebody who is not in it
    const by = this.courier;
    if (by) {
      this.end(by);
      this.h.head(by);
    }
    this.pile.landAll();
    if (this.meAt !== 'seat') this.meAt = 'walk';
    this.ducks.release(this.h.t);
    this.h.replan();
  }
  /** they look there from where they stand */
  lookTo(yaw: number): void {
    for (const a of this.photo?.who ?? []) {
      if (!a.play?.spot || a.play.spot.yaw === yaw) continue;
      a.play.spot.yaw = yaw;
      a.settled = false;
    }
  }
  hiddenFaces(yaw: number, pitch: number): number {
    const who = this.photo?.who ?? [];
    return hiddenFaces(who.map(shapeOf), [...this.h.actors.values()].filter((a) => !a.outside && !who.includes(a)).map(shapeOf), yaw, pitch);
  }
  /** the clock was set back by `ms`: what was to happen in a minute still happens in a minute */
  shift(ms: number): void {
    this.stoodAt -= ms;
    this.pile.shift(ms);
    for (const a of this.h.actors.values()) {
      a.waved -= ms;
      if (a.strollAt) a.strollAt -= ms;
      if (a.play?.kind === 'picnic' || a.play?.kind === 'stroll') a.play.until -= ms;
    }
    this.pastimes.shift(ms);
    this.rugs.shift(ms);
    this.wind.shift(ms);
    this.care.shift(ms);
    this.chains.shift(ms);
    this.ducks.shift(ms);
    this.reunions.shift(ms);
  }
  get taking(): boolean {
    return this.photo !== null;
  }
  get gathered(): boolean {
    return this.photo !== null && this.photo.who.every((a) => a.spot !== null && a.spot === a.play?.spot && a.settled);
  }

  // ------------------------------------------------------------------ the picture

  /** where a plane is now (in `fly`); how far along, 0 … 1 */
  private locate(p: Plane): number {
    const a = p.a;
    const u = clamp((this.h.t - p.at) / p.dur, 0, 1);
    const f = 0.2 * a.scale;
    planeAt(this.fly, u, p.x, p.y, p.z, a.x + Math.sin(a.yaw) * f, (a.pose[P.hipY]! + 0.68) * a.scale, a.z + Math.cos(a.yaw) * f, p.side);
    return u;
  }

  /** the bunting and the grass, as the wind has them */
  private blown(t: number, l: PropList): void {
    for (const p of PENNANTS) {
      const w = this.wind.at(p.x, p.z, t);
      // it swings out to where the wind goes, and flutters a little
      const push = Math.sin(p.yaw) * BLOWS[0] + Math.cos(p.yaw) * BLOWS[1];
      l.put('pennant', p.x, p.y, p.z, p.yaw, -Math.sign(push) * w * (0.95 + 0.18 * Math.sin(t * 11 + p.x * 5)), p.roll, 1, 0, p.tint);
    }
    for (const g of this.grass) {
      const w = this.wind.at(g.x, g.z, t) * 0.62;
      const [c, s] = [Math.cos(g.yaw), Math.sin(g.yaw)];
      l.put('tuft', g.x, 0, g.z, g.yaw, w * (BLOWS[0] * s + BLOWS[1] * c), -w * (BLOWS[0] * c - BLOWS[1] * s), g.scale, 0, g.tint);
    }
  }
  props(out: Prop[]): void {
    const t = this.h.t;
    const l = this.list;
    l.begin(out);
    this.smoke.draw(t, l);
    if (!this.park) return;
    this.ducks.draw(l);
    this.rugs.draw(l);
    this.picnic.draw(t, l, (k) => this.rugs.basket(k));
    this.blown(t, l);
    this.nature.draw(t, l);
    this.pastimes.draw(t, l);
    this.chains.draw(l);
    this.cups.draw(t, l);
    for (const p of this.planes) {
      const u = this.locate(p);
      l.put('plane', this.fly.x, this.fly.y, this.fly.z, this.fly.yaw, this.fly.pitch, this.fly.roll, p.turned ? 1 : Math.min(1, 0.5 + u * 5), !p.caught && u > 0.86 ? (u - 0.86) / 0.14 : 0, p.tint);
    }
    this.pile.draw(l);
    for (const [id, s] of this.flags.sets) {
      if (s.stale || !s.row) continue;
      const tint = hashString(id) % 4;
      for (let j = 0; j < s.total; j++) {
        const [x, z] = this.flags.place(s.row, s.total, j);
        const up = j < s.done;
        const u = up && j === s.done - 1 && s.pop >= 0 ? pop((t - s.pop) / POP_S) : 1;
        // one wind for all of them
        l.put(up ? 'flag' : 'stick', x, s.row.y, z, TO_VIEWER, 0, 0, FlagRows.size(s.row) * (up ? 0.55 + 0.45 * u : 0.55), 0, up ? tint : 0);
      }
    }
  }

  /** `more`: what else can be touched */
  touches(out: Touch[], more?: (put: (kind: TouchKind, index: number, x: number, y: number, z: number, r: number) => void) => void): void {
    if (!this.park) return;
    let n = 0;
    const put = (kind: TouchKind, index: number, x: number, y: number, z: number, r: number): void => {
      let q = this.touchPool[n++];
      if (!q) this.touchPool.push((q = { kind, index, x, y, z, r }));
      else Object.assign(q, { kind, index, x, y, z, r });
      out.push(q);
    };
    if (this.pile.top) put('folders', 0, PILE.x, PILE.y + 0.08, PILE.z, 0.3);
    // where I can sit down, while I can be sent somewhere
    if (this.ready()) this.h.map.perches.forEach((p, i) => {
      // a rolled up blanket is no larger than that
      if (p.kind === 'blanket' && !this.rugs.basket(p.k)) {
        const b = BLANKETS[p.k]!;
        for (const d of [-0.7, 0, 0.7]) put('perch', i, b.x + Math.sin(b.turn) * d, 0.1, b.z + Math.cos(b.turn) * d, 0.4);
      } else p.balls.forEach((b) => put('perch', i, b[0], b[1], b[2], b[3]));
    });
    this.chains.touches((i, x, y, z, r) => put('birds', i, x, y, z, r));
    more?.(put);
    this.ducks.list.forEach((d, i) => put('duck', i, d.x, d.y + 0.17, d.z, 0.32));
    LIDS.forEach((l, k) => this.rugs.basket(k) === 1 && put('basket', k, l.x + Math.sin(l.yaw) * 0.14, 0.16, l.z + Math.cos(l.yaw) * 0.14, 0.34));
    put('pond', 0, POND.x, 0, POND.z, 1.8);
    for (let i = 0; i <= this.h.map.trees.length; i++) {
      const c = crownOf(this.h.map, i)!;
      put('tree', i, c.x, c.y, c.z, c.r);
    }
  }

  /** which way the head goes to look at me while waving, from the body's own direction */
  toMe(a: Actor): number {
    const to = this.greets.get(a) ?? this.h.myself();
    return to ? clamp(turn(a.yaw, Math.atan2(to.x - a.x, to.z - a.z)), -HEAD_TURNS, HEAD_TURNS) : 0;
  }
}
