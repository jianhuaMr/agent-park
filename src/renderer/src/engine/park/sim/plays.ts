/**
 * Everything the park plays on top of the states (pure): answers to the pointer, habits, and the
 * moments of the records. It gives a person a `play` for a while; sim.ts moves them and takes the
 * play away as soon as their state says something else.
 */
import type { AgentId } from '../../../../../shared/types';
import { hash01, hashString } from '../../core/rng';
import { FOLDER_H } from '../art/props';
import { P, type PoseName } from '../art/person';
import { clamp, turn } from '../render/math';
import { DROP, edge, GATE, LIDS, PILE, POND, TO_VIEWER, type ParkMap, type Pt, type Spot } from '../world/map';
import type { PathFinder } from '../world/path';
import { FolderPile, MAX_DRAWN } from './deliveries';
import { Ducks, pondLap } from './ducks';
import { FLAG_SCALE, FlagRows, POP_S } from './flags';
import { habitPose, JOIN_MS, MAX_STROLLERS, pauseMs, QUIET_MS, strollPoints } from './life';
import { PHOTO_MAX, photoSpots } from './photo';
import { detour, planeAt, planeSeconds, type PlaneAt } from './plane';
import { crownOf, Nature, onPond, Picnic, pop, PropList, Smoke, SMOKE_SLOW_MS } from './props';
import type { Actor } from './sim';
import type { Prop, Touch, TouchKind } from './stage';

/** I stand somewhere this long, then I go back to my place */
export const STAND_MS = 60_000;
/** a request open this long: they sit down next to me */
export const SIT_MS = 60_000;
export const WAVE_AGAIN_MS = 40_000;
export const WAVE_NEAR = 1.3;
const WAVE_S = 1.5;
const LAND_S = 0.35;
/** how high a lifted person hangs */
export const LIFT_Y = 0.55;
const DUST_S = 1.3;
/** the hands go up this long before the plane is there */
const CATCH_S = 0.35;
const UNFOLD_S = 1.25;
const PUT_S = 1.1;
/** … and the folder leaves the hands in the middle of it */
const PUT_AT = 0.6;
const EAT_MS = 14_000;
const FOLDER_DROP_S = 0.25;
const PHOTO_POSES = ['photoA', 'photoC', 'photoB', 'photoD', 'photoB', 'photoA', 'photoD', 'photoC'] as const;

export interface Play {
  kind: 'land' | 'dust' | 'catch' | 'deliver' | 'picnic' | 'stroll' | 'photo' | 'lap';
  /** where it takes them; null: right where they are */
  spot: Spot | null;
  /** sim time the current part began */
  at: number;
  part: number;
  /** end of the current part: epoch ms (picnic) or sim time (stroll) */
  until: number;
  /** stroll: the points still to come; land: from, to */
  pts: Pt[];
  /** picnic: the blanket; land: the height */
  k: number;
  pose: PoseName | null;
}
const play = (kind: Play['kind'], at: number, more: Partial<Play> = {}): Play => ({ kind, spot: null, at, part: 0, until: 0, pts: [], k: 0, pose: null, ...more });

interface Plane {
  a: Actor;
  at: number;
  dur: number;
  x: number;
  y: number;
  z: number;
  side: readonly [number, number];
  tint: number;
  caught: boolean;
}

/** what the plays need of the simulation */
export interface Host {
  readonly actors: Map<AgentId, Actor>;
  readonly map: ParkMap;
  readonly seed: number;
  readonly t: number;
  readonly paths: PathFinder;
  myself(): Actor | null;
  /** off to wherever the play, else the state, wants them */
  head(a: Actor): void;
  exit(a: Actor): void;
  /** the states' places must be looked at again */
  replan(): void;
}

export class Plays {
  held: { a: Actor; x: number; z: number } | null = null;
  readonly pile = new FolderPile();
  readonly flags: FlagRows;
  readonly ducks: Ducks;
  private readonly nature: Nature;
  private readonly picnic = new Picnic();
  private readonly smoke = new Smoke();
  private readonly planes: Plane[] = [];
  private courier: Actor | null = null;
  private photo: { who: Actor[] } | null = null;
  private quietTill = 0;
  private lastStroll = -Infinity;
  private strolling = false;
  /** me: at my place, on my way, or standing where I was sent */
  meAt: 'seat' | 'walk' | 'stand' = 'seat';
  mySpot: Spot | null = null;
  /** places around me while I stand somewhere */
  ring: Spot[] = [];
  private stoodAt = 0;
  private stands = 0;
  private lap: Pt[] | null = null;
  private readonly list = new PropList();
  private readonly fly: PlaneAt = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private readonly touchPool: Touch[] = [];
  private readonly park: boolean;

  constructor(private readonly h: Host) {
    this.park = h.map.kind === 'park';
    this.flags = new FlagRows(h.map);
    this.nature = new Nature(h.map, h.seed);
    this.ducks = new Ducks(h.map, h.paths);
  }

  // ------------------------------------------------------------------ people

  /** they do not take a step right now */
  frozen(a: Actor): boolean {
    const k = a.play?.kind;
    return this.held?.a === a || k === 'land' || k === 'dust' || k === 'catch' || a.waveTill > this.h.t;
  }
  /** the state changed: does what they do still go with it? `used` = places the states need */
  fits(a: Actor, used: ReadonlySet<string>): boolean {
    const p = a.play;
    if (!p) return true;
    switch (p.kind) {
      case 'stroll':
        return a.free;
      case 'picnic':
        return this.idle(a) && !used.has(p.spot!.id);
      case 'deliver':
        return a.level === 'delivered';
      case 'catch':
        return this.reads(a);
      default:
        return true;
    }
  }
  private reads(a: Actor): boolean {
    return !a.leaving && (a.level === 'working' || a.level === 'unconfirmed');
  }
  private idle(a: Actor): boolean {
    return a.level === 'calm' && a.kind !== 'me' && !a.helper && !a.leaving && a.snap.status !== 'resting';
  }
  end(a: Actor): void {
    if (a.play?.kind === 'deliver') this.pile.put(a.id, this.h.t);
    if (this.courier === a) this.courier = null;
    a.play = null;
  }
  /** they are gone from the park */
  forget(a: Actor): void {
    if (this.held?.a === a) this.held = null;
    if (this.courier === a) this.courier = null;
    if (this.photo) this.photo.who = this.photo.who.filter((o) => o !== a);
  }
  /** the session ended or the person went home */
  leaves(a: Actor): void {
    this.end(a);
    if (this.photo) this.photo.who = this.photo.who.filter((o) => o !== a);
    if (this.held?.a === a) this.drop();
    if (a.kind === 'me') {
      this.mySpot = null;
      this.ring = [];
      this.meAt = 'seat';
      this.ducks.release(this.h.t);
    }
  }

  speed(a: Actor): number {
    if (a.play?.kind === 'photo') return 2.3;
    if (a.kind === 'me') return a.play?.kind === 'lap' ? 1.35 : this.meAt === 'walk' ? 2.1 : 1.35;
    if (a.play?.kind === 'stroll') return 0.95;
    if (a.play?.kind === 'deliver') return 1.6;
    return a.level === 'waiting' ? 1.7 : 1.35;
  }
  walkPose(a: Actor): PoseName {
    if (a.play?.kind === 'deliver') return 'carry';
    // who comes to me with a request has it in the hand
    return a.level === 'waiting' && !a.play && a.to?.id.startsWith('ask') ? 'bring' : 'walk';
  }
  /** the pose of what is played; null: the state's own */
  pose(a: Actor, now: number): PoseName | null {
    if (this.held?.a === a) return 'lifted';
    const p = a.play;
    if (p?.kind === 'land') return 'land';
    if (p?.kind === 'dust') return 'dust';
    if (p?.kind === 'catch') return p.part ? 'unfold' : 'catch';
    if (a.waveTill > this.h.t) return 'wave';
    if (p?.kind === 'photo') return p.pose;
    if (p?.kind === 'deliver') return p.part ? 'putDown' : 'carry';
    if (p?.kind === 'picnic') return 'eat';
    if (p) return 'stand';
    if (this.sits(a, now)) return 'waitSit';
    if (a.level === 'waiting' && a.spot?.id.startsWith('ask')) return 'ask';
    if (a.free && a.spot && a.spot === a.goal) return habitPose(a.habit, a.spot.seat);
    if (a.level === 'delivered' && this.pile.has(a.id)) return 'rest';
    return null;
  }
  /** waits next to me for so long that they sit down */
  sits(a: Actor, now: number): boolean {
    return a.level === 'waiting' && a.spot !== null && a.spot.id.startsWith('ask') && now - a.who.statusSince >= SIT_MS;
  }

  arrived(a: Actor, now: number): void {
    const p = a.play;
    const t = this.h.t;
    if (p) {
      p.part = 1;
      p.at = t;
      if (p.kind === 'picnic') {
        p.until = now + EAT_MS;
        this.picnic.take(p.k, a.id, t + 0.25);
      } else if (p.kind === 'stroll' && a.spot === a.goal) a.play = null;
      else if (p.kind === 'stroll') p.until = t + 1.8 + hash01(Math.floor(a.k * 1e6), p.pts.length + a.rounds) * 1.8;
      else if (p.kind === 'lap') {
        a.play = null;
        this.ducks.release(t);
        this.h.head(a);
      }
      return;
    }
    if (a.kind === 'me') {
      if (this.mySpot && a.spot === this.mySpot) {
        this.mySpot.yaw = a.yaw;
        this.meAt = 'stand';
        this.stoodAt = now;
        this.ring = this.around(a);
        this.h.replan();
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
      case 'land': {
        const u = clamp(s / LAND_S, 0, 1);
        a.x = p.pts[0]![0] + (p.pts[1]![0] - p.pts[0]![0]) * u;
        a.z = p.pts[0]![1] + (p.pts[1]![1] - p.pts[0]![1]) * u;
        a.y = p.k * (1 - u * u);
        if (u >= 1) a.play = play('dust', this.h.t);
        break;
      }
      case 'dust':
        if (s < DUST_S) break;
        a.play = null;
        if (a.leaving) this.h.exit(a);
        else this.h.head(a);
        break;
      case 'catch':
        if (s >= (p.part ? UNFOLD_S : CATCH_S + 0.4)) a.play = null;
        break;
      case 'deliver':
        if (!p.part) break;
        if (s >= PUT_AT) this.pile.put(a.id, this.h.t);
        if (s < PUT_S) break;
        this.end(a);
        this.h.head(a);
        break;
      case 'picnic':
        if (!p.part || now < p.until) break;
        a.play = null;
        this.h.head(a);
        break;
      case 'stroll':
        if (!p.part || this.h.t < p.until) break;
        this.nextPoint(a, p);
        break;
      case 'photo':
      case 'lap':
        break;
    }
  }

  // ------------------------------------------------------------------ time

  tick(dt: number, now: number, calm: boolean): void {
    const t = this.h.t;
    if (this.park) {
      this.pile.tick(now, t);
      this.sendCourier();
      for (let i = this.planes.length - 1; i >= 0; i--) this.flyOn(i);
      if (this.held) this.dangle(dt);
      this.meTick(now);
      this.free(now, calm);
      this.picnic.step(t, (k, id) => {
        const p = this.h.actors.get(id)?.play;
        return p?.kind === 'picnic' && p.k === k;
      });
      this.nature.step(t);
      const me = this.h.myself();
      this.ducks.step(dt, t, calm, me && !me.leaving && me.play?.kind !== 'photo' && (me.play?.kind === 'lap' || me.way.length) ? me : null);
    }
    for (const a of this.h.actors.values()) {
      if (!this.smokes(a) || a.way.length || !a.spot || this.held?.a === a || a.play) continue;
      const f = a.pose[P.laptopZ]! * a.scale;
      this.smoke.feed(a.id, a.x + Math.sin(a.yaw) * f, (a.pose[P.laptopY]! + 0.12) * a.scale, a.z + Math.cos(a.yaw) * f, a.yaw, t, now - a.who.statusSince >= SMOKE_SLOW_MS);
    }
    this.smoke.step(t);
  }
  /** their own last call failed (a lead shows the trouble of a helper only where the helper is not seen) */
  private readonly smokes = (a: Actor | undefined): boolean => a !== undefined && a.level === 'error' && !a.leaving && (!this.park || a.who === a.snap);

  /** the pointer's or the records' moments are over: everybody and everything where it belongs */
  finish(): void {
    this.planes.length = 0;
    this.nature.clear();
    this.ducks.reset();
    for (const a of this.h.actors.values()) {
      a.waveTill = 0;
      if (this.held?.a !== a) a.y = 0;
      if (a.play && a.play.kind !== 'photo' && a.play.kind !== 'picnic' && this.held?.a !== a) this.end(a);
    }
    this.pile.putAll();
  }

  get busy(): boolean {
    if (this.smoke.busyWithout((id) => this.smokes(this.h.actors.get(id)))) return true;
    if (!this.park) return false;
    const t = this.h.t;
    if (this.held || this.planes.length || this.nature.busy || this.ducks.busy || this.picnic.busy(t) || this.pile.busy) return true;
    for (const f of this.pile.list) if (f.put >= 0 && t - f.put < FOLDER_DROP_S) return true;
    for (const f of this.flags.sets.values()) if (f.pop >= 0 && t - f.pop < POP_S) return true;
    return false;
  }

  /** habits: now and then somebody takes a stroll; I am greeted when I walk by */
  private free(now: number, calm: boolean): void {
    const me = this.h.myself();
    const t = this.h.t;
    const walks = !calm && me !== null && me.way.length > 0 && me.play?.kind !== 'photo';
    let n = 0;
    let next: Actor | null = null;
    for (const a of this.h.actors.values()) {
      if (a.play?.kind === 'stroll') {
        if (calm) {
          a.play = null;
          this.h.head(a);
        } else n++;
      }
      if (walks && this.idle(a) && now - a.waved >= WAVE_AGAIN_MS && this.held?.a !== a && (!a.play || a.play.kind === 'stroll') && Math.hypot(a.x - me.x, a.z - me.z) < WAVE_NEAR && !(a.free && !a.play && a.spot && habitPose(a.habit, a.spot.seat) === 'nap')) {
        a.waved = now;
        a.waveTill = t + WAVE_S;
        a.settled = false;
      }
      if (!a.free || a.play || a.spot === null || a.spot !== a.goal || this.held?.a === a) {
        if (!a.play) a.strollAt = 0;
        continue;
      }
      if (!a.strollAt) a.strollAt = now + pauseMs(a.habit, a.k, a.rounds);
      if (now >= a.strollAt && (!next || a.strollAt < next.strollAt)) next = a;
    }
    if (n) this.strolling = true;
    else if (this.strolling) {
      this.strolling = false;
      this.quietTill = now + QUIET_MS;
    }
    if (!next || calm || this.photo || !(n ? n < MAX_STROLLERS && now - this.lastStroll < JOIN_MS : now >= this.quietTill)) return;
    if (!n) this.lastStroll = now;
    next.rounds++;
    next.strollAt = 0;
    next.play = play('stroll', t, { pts: strollPoints(next.habit, next.k, next.rounds, [next.x, next.z]) });
    this.nextPoint(next, next.play);
  }
  private nextPoint(a: Actor, p: Play): void {
    const q = p.pts.shift();
    p.part = 0;
    // the way back is still part of it
    if (!q) p.spot = a.goal;
    else {
      const [x, z] = this.h.paths.nearestOpen(q[0], q[1], (px, pz) => this.clearOf(px, pz, a, 0.6)) ?? q;
      // looks out over the park from there
      p.spot = { id: 'stroll', x, z, yaw: Math.atan2(-x, -z) + (a.k - 0.5) * 1.6, seat: 'stand' };
    }
    this.h.head(a);
  }
  /** nobody is there or on the way there */
  private clearOf(x: number, z: number, but: Actor | null, r: number): boolean {
    for (const o of this.h.actors.values()) {
      if (o === but || o.leaving) continue;
      const s = o.to;
      if (s ? Math.hypot(s.x - x, s.z - z) < r : Math.hypot(o.x - x, o.z - z) < r) return false;
      // also not on the seat somebody comes back to
      if (o.home && Math.hypot(o.home.x - x, o.home.z - z) < r) return false;
    }
    return true;
  }

  // ------------------------------------------------------------------ me

  walkMe(x: number, z: number): boolean {
    const me = this.h.myself();
    if (!me || me.leaving || this.photo || !this.park) return false;
    const p = this.h.paths.nearestOpen(x, z, (px, pz) => this.clearOf(px, pz, me, 0.55));
    if (!p) return false;
    me.play = null;
    this.mySpot = { id: 'mine', x: p[0], z: p[1], yaw: me.yaw, seat: 'stand' };
    this.meAt = 'walk';
    me.goal = this.mySpot;
    this.h.head(me);
    this.h.replan();
    return true;
  }
  private meTick(now: number): void {
    if (this.meAt !== 'stand' || this.photo || now - this.stoodAt < STAND_MS) return;
    const me = this.h.myself();
    if (!me || me.play) return;
    this.mySpot = null;
    this.meAt = 'walk';
    this.h.replan();
  }
  /** free places around me, the ones beside me first; everybody there looks at me */
  private around(me: Actor): Spot[] {
    const out: Spot[] = [];
    this.stands++;
    for (const r of [0.95, 1.35, 1.8]) {
      for (const d of [0.95, -0.95, 1.75, -1.75, 0.15, 2.5, -2.5, Math.PI]) {
        const a = me.yaw + d;
        const x = me.x + Math.sin(a) * r;
        const z = me.z + Math.cos(a) * r;
        if (out.length >= 10 || !this.h.paths.isOpen(x, z) || !this.h.paths.clear([x, z], [me.x, me.z]) || out.some((s) => Math.hypot(s.x - x, s.z - z) < 0.66)) continue;
        // who waits already comes along; everybody else keeps their place
        let ok = true;
        for (const o of this.h.actors.values()) if (o !== me && o.level !== 'waiting' && Math.hypot((o.spot ?? o).x - x, (o.spot ?? o).z - z) < 0.55) ok = false;
        if (ok) out.push({ id: `askme${this.stands}_${out.length}`, x, z, yaw: Math.atan2(me.x - x, me.z - z), seat: 'stand' });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ the pointer

  lift(id: AgentId): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.kind === 'me' || a.leaving || !this.park || this.photo) return false;
    if (this.held) this.drop();
    this.end(a);
    a.waveTill = 0;
    a.way = [];
    a.spot = null;
    a.to = null;
    a.settled = false;
    this.held = { a, x: a.x, z: a.z };
    return true;
  }
  carry(x: number, z: number): void {
    if (!this.held) return;
    const e = edge(this.h.map, x, z);
    const s = e > 0.96 ? 0.96 / e : 1;
    this.held.x = x * s;
    this.held.z = z * s;
  }
  private dangle(dt: number): void {
    const { a, x, z } = this.held!;
    const f = Math.min(1, dt * 16);
    a.x += (x - a.x) * f;
    a.z += (z - a.z) * f;
    a.y += (LIFT_Y - a.y) * Math.min(1, dt * 12);
  }
  drop(): void {
    const h = this.held;
    if (!h) return;
    this.held = null;
    const a = h.a;
    const to = this.h.paths.nearestOpen(h.x, h.z, (x, z) => this.clearOf(x, z, a, 0.4)) ?? [a.x, a.z];
    // `k` = from how high
    a.play = play('land', this.h.t, { pts: [[a.x, a.z], to], k: a.y });
    a.settled = false;
  }

  touch(kind: TouchKind, index: number, x: number, z: number): boolean {
    if (!this.park) return false;
    const t = this.h.t;
    switch (kind) {
      case 'tree':
        return this.nature.tree(index, t);
      case 'pond': {
        const [px, pz] = onPond(x, z, 0.86);
        this.ripple(px, pz);
        this.ducks.call(px, pz, t);
        return true;
      }
      case 'duck': {
        const d = this.ducks.list[index];
        if (!d) return false;
        if (d.mode === 'round' || d.mode === 'swim' || d.mode === 'stay' || d.mode === 'back') this.nature.ring(d.x, d.z, t, 0.7);
        if (this.ducks.tap(index, t)) this.startLap();
        return true;
      }
      case 'basket':
        return this.openBasket(index);
      case 'folders':
        return this.pile.top !== null;
    }
  }
  private ripple(x: number, z: number): void {
    for (let i = 0; i < 3; i++) this.nature.ring(x, z, this.h.t + i * 0.28, 1 - i * 0.22);
  }
  /** I go and fetch the duck for a round */
  private startLap(): void {
    const me = this.h.myself();
    if (!me || me.leaving || this.photo || me.play) return;
    this.lap ??= pondLap(this.h.map, this.h.paths, 2.85);
    const end = this.lap[this.lap.length - 1]!;
    me.play = play('lap', this.h.t, { spot: { id: 'lap', x: end[0], z: end[1], yaw: me.yaw, seat: 'stand' } });
    this.meAt = 'walk';
    me.to = me.play.spot;
    me.spot = null;
    me.way = [];
    let at: Pt = [me.x, me.z];
    for (const p of this.lap) {
      me.way.push(...this.h.paths.find(at, p));
      at = p;
    }
    this.h.replan();
  }
  private openBasket(k: number): boolean {
    const seats = this.h.map.teams[k];
    if (!seats || this.picnic.isOpen(k)) return false;
    const used = new Set<string>();
    for (const a of this.h.actors.values()) {
      if (a.goal) used.add(a.goal.id);
      if (a.to) used.add(a.to.id);
    }
    const free = [0, 2, 1, 4, 3, 5].map((i) => seats[i]!).filter((s) => s && !used.has(s.id));
    const at = LIDS[k]!;
    const near: { a: Actor; d: number }[] = [];
    if (!this.photo)
      for (const a of this.h.actors.values())
        if (this.idle(a) && this.held?.a !== a && (!a.play || a.play.kind === 'stroll')) near.push({ a, d: Math.hypot(a.x - at.x, a.z - at.z) });
    near.sort((p, q) => p.d - q.d);
    const guests = near.slice(0, Math.min(2, free.length));
    const bread = (s: Spot, guest: AgentId | null): { x: number; z: number; guest: AgentId | null } => ({ x: s.x + Math.sin(s.yaw) * 0.4, z: s.z + Math.cos(s.yaw) * 0.4, guest });
    this.picnic.start(k, this.h.t, guests.length ? guests.map((g, i) => bread(free[i]!, g.a.id)) : free.slice(0, 2).map((s) => bread(s, null)));
    guests.forEach((g, i) => {
      g.a.waveTill = 0;
      g.a.play = play('picnic', this.h.t, { spot: free[i]!, k });
      this.h.head(g.a);
    });
    return true;
  }

  // ------------------------------------------------------------------ the records

  handover(id: AgentId): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.kind !== 'agent' || a.leaving || !this.park || this.photo || this.held?.a === a) return false;
    if (a.level === 'waiting' || a.level === 'maybeWaiting' || a.level === 'error' || this.planes.some((p) => p.a === a)) return false;
    const me = this.h.myself();
    const from = me && !me.leaving
      ? { x: me.x + Math.sin(me.yaw) * 0.3, y: me.pose[P.hipY]! + 0.55, z: me.z + Math.cos(me.yaw) * 0.3 }
      : { x: GATE.x, y: 1.55, z: GATE.z + 0.2 };
    const d = Math.hypot(a.x - from.x, a.z - from.z);
    this.planes.push({ a, at: this.h.t, dur: planeSeconds(d), ...from, side: detour(from.x, from.z, a.x, a.z), tint: hashString(id) % 3, caught: false });
    return true;
  }
  private flyOn(i: number): void {
    const p = this.planes[i]!;
    const t = this.h.t;
    const left = p.at + p.dur - t;
    const a = p.a;
    if (!p.caught && left <= CATCH_S && this.reads(a) && this.held?.a !== a && (!a.play || a.play.kind === 'stroll' || a.play.kind === 'picnic') && this.h.actors.get(a.id) === a) {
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
  delivery(id: AgentId, now: number): boolean {
    const a = this.h.actors.get(id);
    if (!a || a.leaving || !this.park || this.photo || this.held?.a === a) return false;
    return this.pile.walk(id, now);
  }
  private sendCourier(): void {
    if (this.courier || this.photo) return;
    const f = this.pile.next();
    if (!f) return;
    const a = this.h.actors.get(f.id);
    if (!a || a.leaving || this.held?.a === a || a.level !== 'delivered') {
      this.pile.put(f.id, this.h.t);
      return;
    }
    if (a.play) return;
    this.courier = a;
    a.play = play('deliver', this.h.t, { spot: DROP });
    this.h.head(a);
  }

  // ------------------------------------------------------------------ the photo

  gather(on: boolean, yaw: number, people: readonly Actor[]): void {
    if (!this.park) return;
    if (!on) {
      const who = this.photo?.who ?? [];
      this.photo = null;
      for (const a of who) {
        a.play = null;
        if (this.held?.a !== a && !a.leaving) this.h.head(a);
      }
      return;
    }
    if (this.photo) {
      for (const a of this.photo.who) {
        if (!a.play?.spot || a.play.spot.yaw === yaw) continue;
        a.play.spot.yaw = yaw;
        a.settled = false;
      }
      return;
    }
    this.drop();
    this.planes.length = 0;
    const who = people.filter((a) => !a.leaving).slice(0, PHOTO_MAX);
    // me in the middle; helpers are smaller, they stand in front
    const rank = (a: Actor): number => (a.kind === 'me' ? 0 : a.helper ? 1 : 2);
    who.sort((a, b) => rank(a) - rank(b));
    const spots = photoSpots(who.length, yaw, this.h.paths);
    this.photo = { who };
    this.mySpot = null;
    this.ring = [];
    who.forEach((a, i) => {
      this.end(a);
      a.waveTill = 0;
      a.play = play('photo', this.h.t, { spot: spots[i]!, pose: PHOTO_POSES[(i + this.h.seed) % PHOTO_POSES.length]! });
      this.h.head(a);
    });
    if (this.meAt !== 'seat') this.meAt = 'walk';
    this.ducks.release(this.h.t);
    this.h.replan();
  }
  get taking(): boolean {
    return this.photo !== null;
  }
  get gathered(): boolean {
    return this.photo !== null && this.photo.who.every((a) => a.spot !== null && a.spot === a.play?.spot && a.settled);
  }

  // ------------------------------------------------------------------ the picture

  props(out: Prop[]): void {
    const t = this.h.t;
    const l = this.list;
    l.begin(out);
    this.smoke.draw(t, l);
    if (!this.park) return;
    this.ducks.draw(l);
    this.picnic.draw(t, l);
    this.nature.draw(t, l);
    for (const p of this.planes) {
      const u = clamp((t - p.at) / p.dur, 0, 1);
      const a = p.a;
      const f = 0.2 * a.scale;
      planeAt(this.fly, u, p.x, p.y, p.z, a.x + Math.sin(a.yaw) * f, (a.pose[P.hipY]! + 0.68) * a.scale, a.z + Math.cos(a.yaw) * f, p.side);
      l.put('plane', this.fly.x, this.fly.y, this.fly.z, this.fly.yaw, this.fly.pitch, this.fly.roll, Math.min(1, 0.5 + u * 5), !p.caught && u > 0.86 ? (u - 0.86) / 0.14 : 0, p.tint);
    }
    let hidden = -MAX_DRAWN;
    for (const f of this.pile.list) if (f.placed) hidden++;
    let level = 0;
    for (const f of this.pile.list) {
      // the newest ones lie on top
      if (!f.placed || hidden-- > 0) continue;
      const u = f.put < 0 ? 1 : clamp((t - f.put) / FOLDER_DROP_S, 0, 1);
      const h = hashString(f.id);
      l.put('folder', PILE.x + (hash01(h, 1) - 0.5) * 0.03, PILE.y + level++ * FOLDER_H + 0.14 * (1 - u) * (1 - u), PILE.z + (hash01(h, 2) - 0.5) * 0.04, Math.PI + (hash01(h, 3) - 0.5) * 0.5, 0, 0, 1, 0, f.put < 0 ? h % 3 : 0);
    }
    for (const [id, s] of this.flags.sets) {
      if (s.stale) continue;
      const tint = hashString(id) % 4;
      for (let j = 0; j < s.total; j++) {
        const [x, z] = this.flags.place(s, j);
        const up = j < s.done;
        const u = up && j === s.done - 1 && s.pop >= 0 ? pop((t - s.pop) / POP_S) : 1;
        // one wind for all of them
        l.put(up ? 'flag' : 'stick', x, 0, z, TO_VIEWER, 0, 0, FLAG_SCALE * (up ? 0.55 + 0.45 * u : 0.55), 0, up ? tint : 0);
      }
    }
  }

  touches(out: Touch[]): void {
    if (!this.park) return;
    let n = 0;
    const put = (kind: TouchKind, index: number, x: number, y: number, z: number, r: number): void => {
      let q = this.touchPool[n++];
      if (!q) this.touchPool.push((q = { kind, index, x, y, z, r }));
      else Object.assign(q, { kind, index, x, y, z, r });
      out.push(q);
    };
    if (this.pile.top) put('folders', 0, PILE.x, PILE.y + 0.08, PILE.z, 0.3);
    this.ducks.list.forEach((d, i) => put('duck', i, d.x, d.y + 0.17, d.z, 0.32));
    LIDS.forEach((l, k) => put('basket', k, l.x + Math.sin(l.yaw) * 0.14, 0.16, l.z + Math.cos(l.yaw) * 0.14, 0.34));
    put('pond', 0, POND.x, 0, POND.z, 1.8);
    for (let i = 0; i <= this.h.map.trees.length; i++) {
      const c = crownOf(this.h.map, i)!;
      put('tree', i, c.x, c.y, c.z, c.r);
    }
  }

  /** which way the head goes to look at me while waving, from the body's own direction */
  look(a: Actor): number {
    const me = this.h.myself();
    return me ? clamp(turn(a.yaw, Math.atan2(me.x - a.x, me.z - a.z)), -1.15, 1.15) : 0;
  }
}
