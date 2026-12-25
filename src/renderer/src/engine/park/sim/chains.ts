/**
 * One thing leads to another (pure; docs/tasks/V012.md, F1 to F5). A leaf comes down on somebody who
 * naps, and a colleague takes it off; what is left of a picnic brings birds; who is put down at the
 * pond finds the ducks; one of the ducks comes ashore to ask for more. Each is an answer to the
 * pointer or happens among people who are free, now and then, and never the same way twice; no more
 * than `AT_ONCE` of them go on at a time. (Walking softly past a sleeper: plays.ts. Stones: throws.ts.)
 *
 * What only waits is timed by the clock (epoch ms): while nothing moves the park looks at it once a second, and its
 * own time (`h.t`, s) all but stands still. That one is for what is seen to move.
 */
import { hash01 } from '../../core/rng';
import { HAND_AT, MOMENT, ONCE } from '../art/person';
import { clamp, turn } from '../render/math';
import { BANK, BENCHES, BLANKETS, EXIT, GATE, LIDS, POND, TO_VIEWER, type Pt, type Spot } from '../world/map';
import type { Ducks } from './ducks';
import type { Gestures } from './gestures';
import { heldAt, type Held } from './hold';
import { MAX_STROLLERS } from './life';
import type { Host } from './plays';
import { Pastimes, type Doing } from './pastimes';
import { crownOf, onPond, type Nature, type Picnic, type PropList } from './props';
import type { Actor } from './sim';

/** no more of these stories go on at the same time */
export const AT_ONCE = 2;

/** F1: a touch of a tree somebody naps under lets a leaf come down on them this often; it falls for so long (s) */
export const LEAF_LANDS = 0.75;
const FALL_S = 2.3;
/** … out of the leaves over them, from so high (m), or from so much over their head */
const CROWN_Y = 2.55;
/** they wake up after so long (s); who rests does not */
export const WAKE_S: readonly [number, number] = [6, 14];
/** so often a colleague sees it, no further away than this (m), and is there within this time (s) */
export const SEEN = 0.85;
const COMES_FROM = 11;
const COMES_S = 13;
/** nobody took it: it falls off by itself after this long (s) */
export const LEAF_ON_S = 90;
/**
 * They stand this far from each other (m): there is air between the two heads. The arm (art/person.ts, HAND_AT.pluck)
 * is too short for the top of a head from there, so who has the leaf bows first, for so long (s) and so far (rad)
 */
export const REACH = 0.84;
const REACH_TURN = Math.atan2(-HAND_AT.pluck[0], HAND_AT.pluck[2]);
const BOWS_S = 0.55;
const BOW = 0.7;
/** from the hair into the fingers (s), and they open again so long after they took it (s) */
const PINCH_S = 0.14;
const LETS_GO_S = 0.8;
/** the water is this near (m): the wind takes the leaf there */
export const TO_WATER = 3.4;
const LIES_S = 3;
const LEAF_FADE_S = 0.9;
/** on the water it waits for a duck this long (s) */
const FLOATS_S = 16;

/** F2: crumbs lie on a blanket for so long (s); so often birds come for them, after this long (s), and stay (s) */
export const CRUMBS_S = 75;
export const BIRDS_COME = 0.85;
export const BIRDS_AFTER_S: readonly [number, number] = [5, 10];
export const BIRDS_STAY_S: readonly [number, number] = [18, 34];
/** somebody this near: off they go (m) */
export const SCARED = 1.3;
/** a single bird sits down somewhere for a while: so long after the last one, while somebody watches closely, and else (ms); it stays (s) */
export const PERCH_EVERY_MS: readonly [number, number] = [120_000, 280_000];
export const PERCH_EVERY_ALONE_MS: readonly [number, number] = [300_000, 600_000];
export const PERCH_STAYS_S: readonly [number, number] = [45, 110];
/** somebody this near to its post (m) */
const POST_NEAR = 0.8;
const LAND_S = 1.4;
const OFF_S = 1.9;
const HOP_S = 0.24;
const PECK_S = 0.36;
/** a single bird is in no hurry (s) */
const LOOKS_S = 0.6;
const FADE_S = 0.8;
/** no crumb and no bird this near to the middle of a basket (m) */
const BASKET_R = 0.44;

/** F3: so often, and not the same one again before this (ms); they watch for so long (s); so often a duck comes nearer */
export const FINDS = 0.85;
export const FINDS_AGAIN_MS = 60_000;
export const WATCH_S: readonly [number, number] = [5, 9];
const DUCK_COMES = 0.8;

/** F5: so often a duck that was fed comes ashore, and not again before this (ms); it asks for so long (s) */
export const ASKS = 0.3;
export const ASKS_AGAIN_MS = 240_000;
const ASK_S = 4.2;
const ASK_LATEST_S = 14;

export interface ChainGround {
  readonly nature: Nature;
  readonly ducks: Ducks;
  readonly picnic: Picnic;
  idle(a: Actor): boolean;
  ready(a: Actor): boolean;
  naps(a: Actor): boolean;
  stroll(a: Actor): boolean;
  viewer(): number;
}

type Point3 = { x: number; y: number; z: number };
interface Leaf {
  /** whose head it is on, or falls on */
  a: Actor;
  /** who takes it off, and what they were sent for */
  b: Actor | null;
  d: Doing | null;
  part: 'falls' | 'on' | 'comes' | 'taken' | 'held' | 'flies' | 'lies' | 'floats';
  /** sim time the part began */
  at: number;
  /** the part is over (epoch ms): it falls off the head, or is gone from the ground or the water */
  till: number;
  /** when they wake up (epoch ms); whether anybody sees it, and another look for a colleague (epoch ms) */
  wakes: number;
  seen: boolean;
  next: number;
  from: Point3;
  to: Point3;
  wet: boolean;
  dur: number;
  k: number;
  tint: number;
  /** it fades from here on (sim time); Infinity: not yet */
  off: number;
  duck: number;
}
interface Bird extends Point3 {
  /** where it goes, comes from or is going to land: `out` = the way it flies, as an angle */
  tx: number;
  ty: number;
  tz: number;
  fx: number;
  fy: number;
  fz: number;
  out: number;
  yaw: number;
  mode: 'comes' | 'sits' | 'pecks' | 'hops' | 'off';
  at: number;
  /** the end of a movement (sim time), or of a rest (epoch ms) */
  next: number;
  till: number;
  n: number;
  tint: number;
  k: number;
}
interface Crumbs {
  k: number;
  at: number;
  spots: { x: number; z: number; yaw: number; scale: number }[];
  /** when birds come (epoch ms); Infinity: none do, or they are there */
  birds: number;
  /** so long they lie there (epoch ms); they fade from then on (sim time; Infinity: not yet) */
  till: number;
  off: number;
}
interface Flock {
  k: number;
  birds: Bird[];
  /** the crumbs they are after */
  spots: Crumbs['spots'];
  /** epoch ms */
  till: number;
}
/** where a single bird sits down: a bench has two ends */
export interface PerchPlace {
  kind: 'bench' | 'arch' | 'post';
  bench: number;
  ends: readonly Point3[];
  yaw: number;
}
interface Perched {
  p: PerchPlace;
  end: number;
  bird: Bird;
  /** epoch ms */
  till: number;
}

const lerp = ([a, b]: readonly [number, number], u: number): number => a + (b - a) * u;

/** the back rest of the benches, the leaves of the arch, the two posts at the way out (art/scenery.ts) */
export const PERCH_PLACES: readonly PerchPlace[] = [
  ...BENCHES.map((b, k): PerchPlace => ({
    kind: 'bench', bench: k, yaw: b.yaw,
    ends: [0.62, -0.62].map((x) => ({ x: b.x + Math.cos(b.yaw) * x - Math.sin(b.yaw) * 0.18, y: 0.857, z: b.z - Math.sin(b.yaw) * x - Math.cos(b.yaw) * 0.18 }))
  })),
  { kind: 'arch', bench: -1, yaw: TO_VIEWER, ends: [{ x: GATE.x + 0.36, y: 2.42, z: GATE.z }, { x: GATE.x - 0.5, y: 2.42, z: GATE.z }] },
  ...EXIT.posts.map((p): PerchPlace => ({ kind: 'post', bench: -1, yaw: TO_VIEWER - 0.5, ends: [{ x: p.x, y: p.h + 0.024, z: p.z }] }))
];
/** the number of the single bird among those that can be touched; the ones on a blanket count from 0 */
const LONE = 9;

/** how far out (x, z) is from the middle of the pond, 1 = the shore */
const shore = (x: number, z: number): number => Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);

/** a point of a blanket, or the nearest one to it that is not under its basket */
function offBasket(k: number, x: number, z: number): Pt {
  const l = LIDS[k]!;
  // (the lid is hinged at the back of it)
  const [bx, bz] = [l.x + Math.sin(l.yaw) * 0.14, l.z + Math.cos(l.yaw) * 0.14];
  const d = Math.hypot(x - bx, z - bz);
  if (d >= BASKET_R) return [x, z];
  return d < 1e-3 ? [bx + BASKET_R, bz] : [bx + ((x - bx) / d) * BASKET_R, bz + ((z - bz) / d) * BASKET_R];
}

export class Chains {
  private leaf: Leaf | null = null;
  private readonly crumbs: Crumbs[] = [];
  private flock: Flock | null = null;
  private lone: Perched | null = null;
  /** birds on their way out of the picture */
  private readonly away: Bird[] = [];
  private found: { a: Actor; d: Doing; part: number; till: number } | null = null;
  private beg: { a: Actor; d: Doing; duck: number; at: number; part: number } | null = null;
  /** what a duck was given ashore */
  private crumb: { x: number; z: number; at: number } | null = null;
  /** who sat on a blanket and ate there: where */
  private readonly ate: Pt[][] = BLANKETS.map(() => []);
  private readonly foundAt = new WeakMap<Actor, number>();
  private begged = -Infinity;
  private perchAt: number | null = null;
  private now = 0;
  private n = 0;

  constructor(private readonly h: Host, private readonly g: ChainGround, private readonly pastimes: Pastimes, private readonly gestures: Gestures) {}

  private rnd(): number {
    return hash01(this.h.seed + 0xc4a1, this.n++);
  }
  /** how many of the stories go on now */
  get playing(): number {
    return (this.leaf ? 1 : 0) + (this.flock ? 1 : 0) + (this.lone ? 1 : 0) + (this.found ? 1 : 0) + (this.beg ? 1 : 0);
  }
  /** there is room for one more: a bird that only sits somewhere makes it */
  private room(): boolean {
    if (this.playing < AT_ONCE) return true;
    if (!this.lone) return false;
    this.fly(this.lone.bird, this.rnd() * 6.28, 0);
    this.lone = null;
    return this.playing < AT_ONCE;
  }

  // ------------------------------------------------------------------ F1: a leaf

  /** a tree was touched: a leaf for somebody who naps under it */
  tree(i: number): void {
    const c = crownOf(this.h.map, i);
    if (!c || this.leaf || !this.h.watching) return;
    const sleepers = [...this.h.actors.values()].filter((a) => (this.g.naps(a) || this.rests(a)) && Math.hypot(a.x - c.x, a.z - c.z) < c.r);
    if (!sleepers.length || this.rnd() >= LEAF_LANDS || !this.room()) return;
    const a = sleepers[Math.floor(this.rnd() * sleepers.length)]!;
    const t = this.h.t;
    const kind = i === 0 ? 'round' : this.h.map.trees[i - 1]!.kind;
    const w = this.rnd() * 6.28;
    this.leaf = {
      a, b: null, d: null, part: 'falls', at: t + 0.25, till: Infinity, wakes: 0, seen: this.rnd() < SEEN, next: 0,
      from: { x: a.x + Math.sin(w) * 0.35, y: Math.max(CROWN_Y, a.y + 1.6), z: a.z + Math.cos(w) * 0.35 }, to: { x: 0, y: 0, z: 0 }, wet: false, dur: FALL_S, k: this.rnd(),
      tint: kind === 'blossom' ? 2 : kind === 'birch' ? 1 : 0, off: Infinity, duck: -1
    };
  }
  /** really asleep: nothing wakes them */
  private rests(a: Actor): boolean {
    return a.kind === 'agent' && (a.level === 'calm' || this.g.idle(a)) && a.snap.status === 'resting' && a.spot !== null && a.spot.seat !== 'stand' && !a.play;
  }
  private readonly on: Held = { x: 0, y: 0, z: 0, yaw: 0 };
  private head(a: Actor): Held {
    return heldAt(a, 'head', -0.012, 0.0, this.on);
  }
  /** they stand at their place, and are not in the hand */
  private here(a: Actor): boolean {
    return this.h.actors.get(a.id) === a && a.spot !== null && a.air === null;
  }
  /** between the fingers of who took it off, and on the way there */
  private inHand(l: Leaf): Held {
    const p = heldAt(l.b!, 'right', 0.03, 0.05, this.on);
    const u = clamp((this.h.t - l.at) / PINCH_S, 0, 1);
    return { x: l.from.x + (p.x - l.from.x) * u, y: l.from.y + (p.y - l.from.y) * u, z: l.from.z + (p.z - l.from.z) * u, yaw: p.yaw };
  }
  /** off it goes, from where it is: onto the water if that is near, else to the ground */
  private release(l: Leaf, p: Point3, dry = false): void {
    const t = this.h.t;
    l.from = { x: p.x, y: p.y, z: p.z };
    l.part = 'flies';
    l.at = t;
    l.off = Infinity;
    const [wx, wz] = onPond(p.x, p.z, 0.74);
    const d = Math.hypot(wx - p.x, wz - p.z);
    l.wet = !dry && d < TO_WATER && shore(p.x, p.z) > 0.74;
    if (l.wet) l.to = { x: wx, y: 0.015, z: wz };
    else {
      // aside, not onto anybody's feet
      const w = this.g.viewer() + (l.k < 0.5 ? 1 : -1) * (0.9 + l.k * 0.6);
      l.to = { x: p.x + Math.sin(w) * 0.6, y: 0.03, z: p.z + Math.cos(w) * 0.6 };
    }
    l.dur = 1.3 + (l.wet ? d * 0.45 : 0.2);
    if (l.d) l.d.till = this.now + 1500;
    l.b = l.d = null;
  }
  private leafOn(l: Leaf): void {
    const t = this.h.t;
    const { a } = l;
    if (this.h.actors.get(a.id) !== a || a.outside) {
      if (l.d) l.d.till = this.now;
      this.leaf = null;
      return;
    }
    // the hand has them, or their state has something to say: nobody works or waits with a leaf in their hair
    if (a.air || (a.level !== 'calm' && !this.g.idle(a)) || a.leaving || this.now >= l.till) {
      this.release(l, this.head(a));
      return;
    }
    if (l.part === 'on') {
      if (this.g.naps(a) && !this.rests(a) && this.now >= l.wakes && this.pastimes.walkers < MAX_STROLLERS && !this.g.stroll(a)) l.wakes = this.now + 500;
      if (l.seen && this.now >= l.next && !this.g.naps(a)) {
        l.next = this.now + 500;
        this.call(l);
      }
      return;
    }
    // a colleague is on the way
    const { b, d } = l;
    if (!b || !d || Pastimes.of(b) !== d || !this.still(a) || t - l.at > COMES_S) {
      if (d) d.till = this.now;
      l.b = l.d = null;
      l.part = 'on';
      l.seen = false;
      return;
    }
    this.wait(a);
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1.8 && !this.gestures.has(a)) this.gestures.give(a, t, 0.8, { look: b, tilt: -0.05 });
    if (!Pastimes.there(b) || Math.abs(turn(b.yaw, b.spot!.yaw)) > 0.12) return;
    this.gestures.give(b, t + BOWS_S, ONCE.pluck, { pose: 'pluck', look: a, tilt: -0.12 });
    d.look = a;
    // they turn to them and bow
    this.gestures.give(a, t, BOWS_S + ONCE.pluck, { body: Math.atan2(b.x - a.x, b.z - a.z), look: b, tilt: BOW });
    a.settled = false;
    b.settled = false;
    l.part = 'taken';
    l.at = t + BOWS_S;
  }
  /** they stand somewhere for a moment, so that somebody can come up to them */
  private still(a: Actor): boolean {
    return this.g.idle(a) && a.spot !== null && a.spot.seat === 'stand' && a.air === null && (a.play === null || a.play.kind === 'stroll');
  }
  private wait(a: Actor): void {
    if (a.play?.kind === 'stroll') a.play.until = Math.max(a.play.until, this.now + 1200);
    else a.strollAt = Math.max(a.strollAt, this.now + 1500);
  }
  private call(l: Leaf): void {
    const { a } = l;
    if (!this.still(a) || this.pastimes.walkers >= MAX_STROLLERS) return;
    const near = [...this.h.actors.values()]
      .filter((o) => o !== a && o.kind !== 'me' && this.g.ready(o) && !o.play && o.spot !== null && Math.hypot(o.x - a.x, o.z - a.z) < COMES_FROM)
      .sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z));
    // beside them, as the picture has it, or a little behind: both faces are to be seen, and rather on the left, where the hand is not hidden
    const v = this.g.viewer();
    const spots = [-1.45, -1.8, -1.1, 1.45, 1.9, 1.0, -2.5, 2.5].map((q): Spot => {
      const [s, c] = [Math.sin(v + q), Math.cos(v + q)];
      return { id: 'leaf', x: a.x + s * REACH, z: a.z + c * REACH, yaw: Math.atan2(-s, -c) + REACH_TURN, seat: 'stand' };
    });
    for (const b of near.slice(0, 2)) {
      const s = spots.find((p) => this.h.paths.isOpen(p.x, p.z) && [...this.h.actors.values()].every((o) => o === a || o === b || o.outside || Math.hypot(o.x - p.x, o.z - p.z) > 0.6));
      if (!s) continue;
      l.b = b;
      l.d = this.pastimes.go(b, 'errand', s);
      l.part = 'comes';
      l.at = this.h.t;
      this.wait(a);
      return;
    }
  }
  private leafStep(): void {
    const l = this.leaf;
    if (!l) return;
    const t = this.h.t;
    switch (l.part) {
      case 'falls':
        if (this.h.actors.get(l.a.id) !== l.a || !l.a.spot || l.a.air) {
          // they are gone from under it
          const p = this.where(l);
          this.release(l, p);
          break;
        }
        if (t - l.at < l.dur) break;
        l.part = 'on';
        l.till = this.now + LEAF_ON_S * 1000;
        l.wakes = this.now + lerp(WAKE_S, this.rnd()) * 1000;
        break;
      case 'on':
      case 'comes':
        this.leafOn(l);
        break;
      case 'taken': {
        // the hand is on its way to the hair, unless one of them is called away
        const { a } = l;
        const b = l.b!;
        const still = this.h.actors.get(a.id) === a && (a.level === 'calm' || this.g.idle(a)) && a.spot !== null && a.air === null;
        if (!still || !this.here(b) || (t >= l.at && this.gestures.of(b, t)?.pose !== 'pluck')) {
          this.release(l, this.head(a));
          break;
        }
        this.wait(a);
        if (t - l.at < MOMENT.pluck) break;
        l.from = { ...this.head(a) };
        l.part = 'held';
        l.at = t;
        // that was it: they look up again
        this.gestures.give(a, t, 1.2, { body: Math.atan2(b.x - a.x, b.z - a.z), look: b, tilt: -0.05 });
        break;
      }
      case 'held': {
        const { a } = l;
        const b = l.b!;
        if (this.here(b)) {
          this.wait(a);
          if (t - l.at < LETS_GO_S) break;
        }
        this.release(l, this.inHand(l));
        // both look after it
        for (const o of [b, a]) if (this.here(o) && this.g.idle(o)) this.gestures.give(o, t, l.wet ? 1.8 : 1.1, { look: l.to, tilt: 0.12 });
        break;
      }
      case 'flies':
        if (t - l.at < l.dur) break;
        l.at = t;
        if (!l.wet) {
          l.part = 'lies';
          l.till = this.now + LIES_S * 1000;
          break;
        }
        l.part = 'floats';
        l.till = this.now + FLOATS_S * 1000;
        this.g.nature.wave(l.to.x, l.to.z, t, 1, 0.42);
        l.duck = this.g.ducks.visit(l.to.x, l.to.z, t, this.now + FLOATS_S * 600, true);
        break;
      case 'floats': {
        // the duck has it
        const d = l.duck < 0 ? null : this.g.ducks.list[l.duck]!;
        if (l.off === Infinity && d && t > d.dip + 0.25 && Math.hypot(d.x - l.to.x, d.z - l.to.z) < 0.36) {
          l.off = t;
          d.till = this.now + 1600;
        }
        if (this.now >= l.till) l.off = Math.min(l.off, t);
        if (t > l.off + (d ? 0.3 : LEAF_FADE_S)) this.leaf = null;
        break;
      }
      case 'lies':
        if (this.now >= l.till) l.off = Math.min(l.off, t);
        if (t > l.off + LEAF_FADE_S) this.leaf = null;
        break;
    }
  }
  private readonly at3 = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  /** where it is while it falls or flies */
  private where(l: Leaf): Point3 & { yaw: number; pitch: number; roll: number } {
    const s = Math.max(0, this.h.t - l.at);
    const u = clamp(s / l.dur, 0, 1);
    const p = this.at3;
    const to = l.part === 'falls' ? this.head(l.a) : l.to;
    // from side to side, less and less: it ends exactly where it is to lie
    const w = Math.sin(s * 3.3 + l.k * 6) * Math.min(1, u * 5) * Math.min(1, (1 - u) * 3);
    const away = l.part === 'falls' ? u : 1 - (1 - u) ** 1.6;
    p.x = l.from.x + (to.x - l.from.x) * away + w * 0.16;
    p.z = l.from.z + (to.z - l.from.z) * away - w * 0.16;
    p.y = l.from.y + (to.y - l.from.y) * (l.part === 'falls' ? u * (0.8 + 0.2 * u) : u * u * (0.4 + 0.6 * u)) + Math.abs(w) * 0.05 + (l.part === 'flies' ? Math.sin(u * Math.PI) * 0.14 : 0);
    p.yaw = l.k * 6 + s * 0.9 * (1 - u);
    p.pitch = Math.cos(s * 3.3 + l.k * 6) * 0.5 * (1 - u);
    p.roll = w * 0.7;
    return p;
  }

  // ------------------------------------------------------------------ F2: crumbs and birds

  /** something is left there: a blanket with that on it stays where it is */
  leftOn(k: number): boolean {
    return this.flock?.k === k || this.crumbs.some((c) => c.k === k);
  }
  private onBlanket(k: number): boolean {
    const b = BLANKETS[k]!;
    for (const a of this.h.actors.values()) {
      if (a.leaving || a.outside) continue;
      if (a.to?.id.startsWith(`team${k}`) || (!a.way.length && !a.air && Math.hypot(a.x - b.x, a.z - b.z) < b.r)) return true;
      if (a.to && Math.hypot(a.to.x - b.x, a.to.z - b.z) < b.r) return true;
    }
    return false;
  }
  private picnics(): void {
    const t = this.h.t;
    for (const a of this.h.actors.values()) {
      const p = a.play;
      const k = p?.kind === 'picnic' && p.part === 1 ? p.k : Pastimes.there(a)?.pose === 'eat' && Pastimes.of(a)!.group ? Pastimes.of(a)!.group!.k : -1;
      const list = this.ate[k];
      const s = a.spot;
      if (!list || !s || list.some((q) => Math.hypot(q[0] - s.x, q[1] - s.z) < 0.7)) continue;
      // in front of who sat there
      list.push([s.x + Math.sin(s.yaw) * 0.42, s.z + Math.cos(s.yaw) * 0.42]);
    }
    this.ate.forEach((list, k) => {
      if (!list.length || this.onBlanket(k) || this.g.picnic.isOpen(k)) return;
      const old = this.crumbs.find((c) => c.k === k);
      if (old) old.off = Math.min(old.off, t);
      const spots = list.slice(0, 4).flatMap(([px, pz]) => [0, 1].map((j) => {
        const [x, z] = offBasket(k, px + (this.rnd() - 0.5) * 0.3 + j * 0.12, pz + (this.rnd() - 0.5) * 0.3 - j * 0.1);
        return { x, z, yaw: this.rnd() * 6.28, scale: j ? 0.6 : 0.95 };
      }));
      this.crumbs.push({ k, at: t, spots, birds: this.rnd() < BIRDS_COME ? this.now + lerp(BIRDS_AFTER_S, this.rnd()) * 1000 : Infinity, till: this.now + CRUMBS_S * 1000, off: Infinity });
      list.length = 0;
    });
  }
  /** somebody is or comes near this point: where they are; null: nobody */
  private near(x: number, z: number, r: number): Actor | null {
    for (const a of this.h.actors.values()) if (!a.outside && Math.hypot(a.x - x, a.z - z) < r) return a;
    return null;
  }
  private bird(to: Point3, t: number, from: number): Bird {
    const far = 3.4;
    return {
      x: to.x, y: to.y, z: to.z, tx: to.x, ty: to.y, tz: to.z, fx: to.x + Math.sin(from) * far, fy: to.y + 2.3, fz: to.z + Math.cos(from) * far,
      out: from, yaw: from + Math.PI, mode: 'comes', at: t, next: 0, till: 0, n: 0, tint: this.rnd() < 0.5 ? 0 : 1, k: this.rnd()
    };
  }
  /** off it goes, that way */
  private fly(b: Bird, dir: number, after: number): void {
    b.mode = 'off';
    b.out = dir;
    b.at = this.h.t + after;
    [b.fx, b.fy, b.fz] = [b.x, b.y, b.z];
    this.away.push(b);
  }
  private scare(f: Flock, from: { x: number; z: number } | null): void {
    f.birds.forEach((b, i) => {
      const dir = from && Math.hypot(b.x - from.x, b.z - from.z) > 0.05 ? Math.atan2(b.x - from.x, b.z - from.z) : this.rnd() * 6.28;
      this.fly(b, dir + (this.rnd() - 0.5) * 0.9, i * 0.09 + this.rnd() * 0.08);
    });
    this.flock = null;
  }
  private birds(may: boolean): void {
    const t = this.h.t;
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i]!;
      const here = this.flock?.k === c.k;
      if (c.off === Infinity && !here && (this.now >= c.till || this.onBlanket(c.k))) c.off = t;
      if (t > c.off + FADE_S) {
        this.crumbs.splice(i, 1);
        continue;
      }
      if (this.now < c.birds || t >= c.off) continue;
      // not where somebody is about: who reads beside the blanket has the other side of it to themselves
      const spots = c.spots.filter((s) => !this.near(s.x, s.z, SCARED + 0.45));
      if (!may || this.flock || !spots.length || !this.room()) {
        c.birds = this.now + 3000;
        continue;
      }
      c.birds = Infinity;
      const many = 1 + Math.floor(this.rnd() * 3);
      const dir = this.g.viewer() + Math.PI + (this.rnd() - 0.5) * 2.2;
      const birds = Array.from({ length: many }, (_, j) => {
        const s = spots[(j * 2) % spots.length]!;
        const w = this.rnd() * 6.28;
        const [x, z] = offBasket(c.k, s.x + Math.sin(w) * 0.17 + (j > 1 ? 0.12 : 0), s.z + Math.cos(w) * 0.17);
        return this.bird({ x, y: 0.031, z }, t + j * 0.35 + this.rnd() * 0.3, dir + (this.rnd() - 0.5) * 0.5);
      });
      this.flock = { k: c.k, birds, spots, till: this.now + lerp(BIRDS_STAY_S, this.rnd()) * 1000 };
      c.till = this.flock.till + 400;
    }
    const f = this.flock;
    if (!f) return;
    const c = this.crumbs.find((q) => q.k === f.k);
    let by: Actor | null = null;
    for (const b of f.birds) by ??= this.near(b.x, b.z, SCARED);
    if (by || this.now > f.till || !c) {
      this.scare(f, by);
      return;
    }
    for (const b of f.birds) this.pecks(b, f.spots);
  }
  /** what a bird does on a blanket: it looks up, pecks, and hops on to the next crumb */
  private pecks(b: Bird, spots: Crumbs['spots']): void {
    const t = this.h.t;
    if (b.mode === 'comes') {
      if (t - b.at >= LAND_S) this.lands(b, 0.3 + this.rnd() * 0.5);
      return;
    }
    if (this.resting(b)) return;
    if (b.mode === 'pecks' || b.mode === 'hops') {
      if (b.mode === 'hops') [b.x, b.y, b.z] = [b.tx, b.ty, b.tz];
      this.lands(b, b.n > 0 ? 0.08 + this.rnd() * 0.15 : 0.7 + this.rnd() * 1.7);
      return;
    }
    b.at = t;
    if (b.n-- > 0) {
      b.mode = 'pecks';
      b.next = t + PECK_S;
      return;
    }
    b.n = 1 + Math.floor(this.rnd() * 3);
    const s = spots[Math.floor(this.rnd() * spots.length)]!;
    const d = Math.hypot(s.x - b.x, s.z - b.z);
    const step = Math.min(0.3, Math.max(0, d - 0.13));
    const others = this.flock?.birds.some((o) => o !== b && Math.hypot(o.tx - s.x, o.tz - s.z) < 0.2) ?? false;
    if (step < 0.06 || others) {
      b.till = this.now + 50;
      return;
    }
    b.mode = 'hops';
    b.next = t + HOP_S;
    b.n++;
    [b.fx, b.fy, b.fz] = [b.x, b.y, b.z];
    [b.tx, b.tz] = offBasket(this.flock!.k, b.x + ((s.x - b.x) / d) * step, b.z + ((s.z - b.z) / d) * step);
    b.yaw = Math.atan2(s.x - b.x, s.z - b.z);
  }
  private lands(b: Bird, rest: number): void {
    b.mode = 'sits';
    b.at = this.h.t;
    b.till = this.now + rest * 1000;
  }
  /** what it does is not over yet */
  private resting(b: Bird): boolean {
    return b.mode === 'sits' ? this.now < b.till : this.h.t < b.next;
  }

  /** the ends of a bench somebody sits at, or is about to; null: it is not one */
  private sat(p: PerchPlace): boolean[] | null {
    if (p.kind !== 'bench') return null;
    const b = BENCHES[p.bench]!;
    const out = [false, false];
    for (const a of this.h.actors.values()) {
      const s = a.to;
      if (!s || s.seat !== 'bench' || a.leaving || a.outside || a.air || Math.hypot(s.x - b.x, s.z - b.z) > 0.7) continue;
      // on the way there only once they are near
      if (!a.spot && Math.hypot(a.x - b.x, a.z - b.z) > 1.7) continue;
      const side = (s.x - b.x) * Math.cos(b.yaw) - (s.z - b.z) * Math.sin(b.yaw);
      if (side > -0.2) out[0] = true;
      if (side < 0.2) out[1] = true;
    }
    return out;
  }
  private perch(may: boolean): void {
    const t = this.h.t;
    const l = this.lone;
    if (!l) {
      const every = (): number => this.now + lerp(this.h.attended(this.now) ? PERCH_EVERY_MS : PERCH_EVERY_ALONE_MS, this.rnd());
      this.perchAt ??= every();
      // somebody watches closely again: not as long as that any more
      if (this.h.attended(this.now)) this.perchAt = Math.min(this.perchAt, this.now + PERCH_EVERY_MS[1]);
      if (!may || this.now < this.perchAt) return;
      this.perchAt = every();
      if (this.playing >= AT_ONCE) return;
      const free = PERCH_PLACES.filter((p) => (p.kind === 'arch' ? true : p.ends.every((q) => !this.near(q.x, q.z, 1.6))) && !this.sat(p)?.some((s) => s));
      const p = free[Math.floor(this.rnd() * free.length)];
      if (!p) return;
      const end = Math.floor(this.rnd() * p.ends.length);
      const bird = this.bird(p.ends[end]!, t, this.g.viewer() + Math.PI + (this.rnd() - 0.5) * 2);
      this.lone = { p, end, bird, till: this.now + lerp(PERCH_STAYS_S, this.rnd()) * 1000 };
      return;
    }
    const { p, bird: b } = l;
    const sat = this.sat(p);
    const by = p.kind === 'post' ? this.near(b.x, b.z, POST_NEAR) : null;
    if (this.now > l.till || by || (sat && sat[0] && sat[1])) {
      const from = by ?? BENCHES[p.bench];
      this.lone = null;
      this.fly(b, from ? Math.atan2(b.x - from.x, b.z - from.z) + (this.rnd() - 0.5) : this.rnd() * 6.28, 0);
      return;
    }
    if (b.mode === 'comes') {
      if (t - b.at < LAND_S) return;
      this.lands(b, 2);
      b.yaw = p.yaw + (this.rnd() - 0.5) * 0.8;
      return;
    }
    if (sat?.[l.end] && b.mode !== 'hops') {
      // to the other end
      l.end = 1 - l.end;
      const to = p.ends[l.end]!;
      b.mode = 'hops';
      b.at = t;
      b.next = t + 0.55;
      [b.fx, b.fy, b.fz] = [b.x, b.y, b.z];
      [b.tx, b.ty, b.tz] = [to.x, to.y, to.z];
      b.yaw = Math.atan2(to.x - b.x, to.z - b.z);
      return;
    }
    if (this.resting(b)) return;
    if (b.mode === 'hops') {
      [b.x, b.y, b.z] = [b.tx, b.ty, b.tz];
      b.yaw = p.yaw + (this.rnd() - 0.5) * 0.8;
      this.lands(b, 3 + this.rnd() * 4);
    } else if (b.mode === 'pecks') this.lands(b, 7 + this.rnd() * 9);
    else {
      // it looks the other way, and now and then at what is under its feet
      b.at = t;
      b.yaw = p.yaw + (this.rnd() - 0.5) * 1.5;
      b.mode = 'pecks';
      b.n = this.rnd() < 0.4 ? 1 : 0;
      b.next = t + LOOKS_S;
    }
  }
  /** a touch on a bird: it flies, and the others with it */
  touch(index: number): boolean {
    if (index === LONE) {
      const l = this.lone;
      if (!l) return false;
      this.lone = null;
      this.fly(l.bird, this.rnd() * 6.28, 0);
      return true;
    }
    if (!this.flock) return false;
    this.scare(this.flock, null);
    return true;
  }
  touches(put: (index: number, x: number, y: number, z: number, r: number) => void): void {
    this.flock?.birds.forEach((b, i) => b.mode !== 'comes' && put(i, b.x, b.y + 0.12, b.z, 0.2));
    if (this.lone && this.lone.bird.mode !== 'comes') put(LONE, this.lone.bird.x, this.lone.bird.y + 0.12, this.lone.bird.z, 0.2);
  }

  // ------------------------------------------------------------------ F3: put down at the pond

  /** somebody has patted their clothes after they were put down. True: they have found something to look at */
  down(a: Actor): boolean {
    const k = shore(a.x, a.z);
    if (!this.h.watching || !this.g.idle(a) || k <= 1 || k > BANK || this.found || this.now - (this.foundAt.get(a) ?? -Infinity) < FINDS_AGAIN_MS || this.rnd() >= FINDS || !this.room()) return false;
    this.foundAt.set(a, this.now);
    const duck = this.duckNear(a);
    // to the water, and as far as that goes to the duck
    const mid = Math.atan2(POND.x - a.x, POND.z - a.z);
    const yaw = mid + clamp(turn(mid, Math.atan2(duck.x - a.x, duck.z - a.z)), -0.6, 0.6);
    const d = this.pastimes.go(a, 'errand', { id: 'bank', x: a.x, z: a.z, yaw, seat: 'stand' });
    this.found = { a, d, part: 0, till: 0 };
    return true;
  }
  private duckNear(a: { x: number; z: number }): { x: number; z: number } {
    return this.g.ducks.list.reduce((p, q) => (Math.hypot(q.x - a.x, q.z - a.z) < Math.hypot(p.x - a.x, p.z - a.z) ? q : p));
  }
  private bank(): void {
    const f = this.found;
    if (!f) return;
    const { a, d } = f;
    const t = this.h.t;
    if (Pastimes.of(a) !== d || d.home) {
      this.found = null;
      return;
    }
    if (!Pastimes.there(a)) return;
    if (f.part) d.look = this.duckNear(a);
    if (t < f.till) return;
    switch (f.part++) {
      case 0:
        // there is somebody
        d.look = this.duckNear(a);
        this.pastimes.act(d, 'stand', 1.1, 1.1);
        f.till = t + 1.1;
        break;
      case 1: {
        this.pastimes.act(d, 'crouch', 0.8, 0.8);
        f.till = t + lerp(WATCH_S, this.rnd());
        if (this.rnd() < DUCK_COMES) {
          const [x, z] = onPond(a.x, a.z, 0.8);
          this.g.ducks.visit(x, z, t, this.now + (f.till - t + 1.5) * 1000, false);
        }
        break;
      }
      case 2:
        this.pastimes.act(d, 'stand', 0.9, 0.9);
        f.till = t + 0.9;
        break;
      default:
        d.look = null;
        d.till = this.now;
    }
  }

  // ------------------------------------------------------------------ F5: more, please

  /** the ducks had something from `a`: one of them may come ashore */
  fed(a: Actor, d: Doing): void {
    if (this.beg || this.now - this.begged < ASKS_AGAIN_MS || d.till - this.now < 15_000 || this.rnd() >= ASKS || !this.room()) return;
    const duck = this.g.ducks.ask(a, this.h.t + 0.1);
    if (duck < 0) return;
    this.begged = this.now;
    this.beg = { a, d, duck, at: this.h.t, part: 0 };
  }
  private asks(): void {
    const q = this.beg;
    if (!q) return;
    const { a, d } = q;
    const t = this.h.t;
    const duck = this.g.ducks.list[q.duck]!;
    if (Pastimes.there(a) !== d || (q.part === 0 && t - q.at > ASK_LATEST_S)) {
      this.g.ducks.dismiss(t);
      if (Pastimes.of(a) === d) d.look = d.body = null;
      this.beg = null;
      return;
    }
    // they look at it, and throw nothing meanwhile
    if (d.pose !== 'toss') {
      d.next = Math.max(d.next, t + 1);
      d.look = duck;
    }
    if (q.part === 0) {
      if (!this.g.ducks.asking(q.duck) || d.pose === 'toss') return;
      q.part = 1;
      q.at = t;
      this.pastimes.act(d, 'crouch', 9, 0.8);
      d.body = Math.atan2(duck.x - a.x, duck.z - a.z);
      return;
    }
    if (q.part === 1 && t - q.at > 0.9) {
      q.part = 2;
      this.crumb = { x: duck.x + (a.x - duck.x) * 0.36, z: duck.z + (a.z - duck.z) * 0.36, at: t };
      this.g.ducks.eat(q.duck, t + 0.3);
    } else if (q.part === 2 && t - q.at > ASK_S) {
      this.g.ducks.dismiss(t);
      this.pastimes.act(d, 'stand', 2.5, 0.9);
      d.look = d.body = null;
      this.beg = null;
    }
  }

  // ------------------------------------------------------------------ time

  /** `may`: something new may begin */
  tick(now: number, may: boolean): void {
    this.now = now;
    const t = this.h.t;
    this.leafStep();
    this.picnics();
    this.birds(may);
    this.perch(may);
    this.bank();
    this.asks();
    if (this.crumb && t - this.crumb.at > 3.4) this.crumb = null;
    this.gone();
  }
  private gone(): void {
    for (let i = this.away.length - 1; i >= 0; i--) if (this.h.t - this.away[i]!.at > OFF_S) this.away.splice(i, 1);
  }
  /** nothing is played any more: birds that are there fly off, a leaf comes down, all else is over */
  quiet(now: number): void {
    this.now = now;
    const l = this.leaf;
    if (l && l.part !== 'flies' && l.part !== 'lies' && l.part !== 'floats') this.release(l, l.part === 'falls' ? this.where(l) : l.part === 'held' ? this.inHand(l) : this.head(l.a), true);
    this.end();
    this.leaf = l;
    this.leafStep();
    if (this.flock) this.scare(this.flock, null);
    if (this.lone) {
      this.fly(this.lone.bird, this.rnd() * 6.28, 0);
      this.lone = null;
    }
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i]!;
      c.off = Math.min(c.off, this.h.t);
      if (this.h.t > c.off + FADE_S) this.crumbs.splice(i, 1);
    }
    this.gone();
  }
  private end(): void {
    if (this.beg) this.g.ducks.dismiss(this.h.t);
    this.leaf = null;
    this.found = null;
    this.beg = null;
    this.crumb = null;
    this.perchAt = null;
    for (const l of this.ate) l.length = 0;
  }
  /** … at once */
  clear(): void {
    this.end();
    this.crumbs.length = this.away.length = 0;
    this.flock = this.lone = null;
  }
  shift(ms: number): void {
    this.now -= ms;
    this.begged -= ms;
    if (this.perchAt !== null) this.perchAt -= ms;
    if (this.leaf) for (const k of ['till', 'wakes', 'next'] as const) this.leaf[k] -= ms;
    for (const c of this.crumbs) {
      c.birds -= ms;
      c.till -= ms;
    }
    for (const b of [...(this.flock?.birds ?? []), ...(this.lone ? [this.lone.bird] : [])]) b.till -= ms;
    if (this.flock) this.flock.till -= ms;
    if (this.lone) this.lone.till -= ms;
    for (const a of this.h.actors.values()) {
      const at = this.foundAt.get(a);
      if (at !== undefined) this.foundAt.set(a, at - ms);
    }
  }
  get busy(): boolean {
    const t = this.h.t;
    const l = this.leaf;
    if (this.away.length || (l && l.part !== 'on' && !((l.part === 'lies' || l.part === 'floats') && l.off === Infinity))) return true;
    for (const c of this.crumbs) if (t >= c.off || t - c.at < FADE_S) return true;
    const flies = (b: Bird): boolean => b.mode === 'comes' || (b.mode === 'hops' && b === this.lone?.bird);
    return (this.flock?.birds.some(flies) ?? false) || (this.lone !== null && flies(this.lone.bird)) || (this.found !== null && this.found.part < 1);
  }

  /** birds are at the crumbs, a leaf bobs on the water, a duck begs: no more pictures than work costs */
  get small(): boolean {
    return this.flock !== null || this.leaf?.part === 'floats' || this.beg !== null || this.crumb !== null;
  }
  /** a single bird looks around: that costs hardly any */
  get tiny(): boolean {
    return this.lone !== null && this.lone.bird.mode !== 'sits';
  }

  // ------------------------------------------------------------------ the picture

  private drawBird(b: Bird, t: number, out: PropList): void {
    const s = t - b.at;
    if (b.mode === 'comes') {
      if (s < 0) return;
      const u = clamp(s / LAND_S, 0, 1);
      const w = (1 - u) ** 1.5;
      const y = b.ty + (b.fy - b.ty) * (1 - u) ** 2;
      out.put('bird', b.tx + (b.fx - b.tx) * w, y, b.tz + (b.fz - b.tz) * w, b.out + Math.PI, -0.1 - u * 0.35, Math.sin(s * 22 + b.k * 6) * 0.3, 1, clamp(1 - s * 3, 0, 1), b.tint);
      return;
    }
    if (b.mode === 'off') {
      if (s < 0) {
        out.put('birdSit', b.fx, b.fy, b.fz, b.yaw, 0, 0, 1, 0, b.tint);
        return;
      }
      const far = 1.1 * s + 0.5 * s * s;
      out.put('bird', b.fx + Math.sin(b.out) * far, b.fy + 0.08 + 0.95 * s + Math.sin(s * 5 + b.k * 6) * 0.05, b.fz + Math.cos(b.out) * far, b.out, -0.28 + Math.cos(s * 5) * 0.1, Math.sin(s * 22 + b.k * 6) * 0.3, 1, clamp((s / OFF_S - 0.6) / 0.4, 0, 1), b.tint);
      return;
    }
    let [x, y, z] = [b.x, b.y, b.z];
    let pitch = 0;
    if (b.mode === 'hops') {
      const u = clamp(s / (b.next - b.at), 0, 1);
      const long = Math.hypot(b.tx - b.fx, b.tz - b.fz);
      [x, z] = [b.fx + (b.tx - b.fx) * u, b.fz + (b.tz - b.fz) * u];
      y = b.fy + (b.ty - b.fy) * u + (0.03 + long * 0.13) * 4 * u * (1 - u);
      if (long > 0.6) {
        // too far for its legs
        out.put('bird', x, y + 0.1, z, b.yaw, 0, Math.sin(s * 22) * 0.3, 1, 0, b.tint);
        return;
      }
    } else if (b.mode === 'pecks') pitch = Math.sin(clamp(s / (b.next - b.at), 0, 1) * Math.PI) * (this.lone?.bird === b ? b.n * 0.5 : 0.95);
    out.put('birdSit', x, y, z, b.yaw, pitch, 0, 1, 0, b.tint);
  }
  draw(out: PropList): void {
    const t = this.h.t;
    const l = this.leaf;
    if (l) {
      if (l.part === 'falls' || l.part === 'flies') {
        const p = this.where(l);
        if (t >= l.at) out.put('leaf', p.x, p.y, p.z, p.yaw, p.pitch, p.roll, 1, 0, l.tint);
      } else if (l.part === 'on' || l.part === 'comes' || l.part === 'taken') {
        const p = this.head(l.a);
        out.put('leaf', p.x, p.y, p.z, p.yaw + l.k * 2 - 1 + 0.8, 0, (l.k - 0.5) * 0.3, 1, 0, l.tint);
      } else if (l.part === 'held') {
        const p = this.inHand(l);
        out.put('leaf', p.x, p.y, p.z, p.yaw + 0.6, -0.5, 0.2, 1, 0, l.tint);
      } else {
        const wet = l.part === 'floats';
        const bob = wet ? Math.sin(t * 1.7) * 0.004 : 0;
        out.put('leaf', l.to.x, l.to.y + bob, l.to.z, l.k * 6, 0, 0, 1, clamp((t - l.off) / (wet && l.duck >= 0 ? 0.3 : LEAF_FADE_S), 0, 1), l.tint);
      }
    }
    for (const c of this.crumbs) {
      const fade = Math.max(1 - (t - c.at) / FADE_S, clamp((t - c.off) / FADE_S, 0, 1), 0);
      // fewer and fewer while they peck
      const eaten = this.flock?.k === c.k ? clamp(1 - (this.flock.till - this.now) / 1000 / BIRDS_STAY_S[1], 0, 1) : 0;
      c.spots.forEach((s, i) => (i + 1) / (c.spots.length + 1) > eaten && out.put('crumbs', s.x, 0.031, s.z, s.yaw, 0, 0, s.scale, fade));
    }
    if (this.crumb) out.put('crumbs', this.crumb.x, 0.006, this.crumb.z, 1, 0, 0, 0.8, clamp((t - this.crumb.at - 2.4) / 1, 0, 1));
    this.flock?.birds.forEach((b) => this.drawBird(b, t, out));
    if (this.lone) this.drawBird(this.lone.bird, t, out);
    for (const b of this.away) this.drawBird(b, t, out);
  }
}
