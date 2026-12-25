/**
 * Who eats what on which blanket, and since when (pure): the same for those who came because the
 * basket was touched and for those who had the idea themselves. How each of them does it: eating.ts.
 * Two with the same favourite reach for it at the same moment, look at each other, and one lets go;
 * the next time it is the other one's turn to.
 */
import { P, type Food, type Pose } from '../art/person';
import type { Spot } from '../world/map';
import { answers, doneAt, eaterOf, eatPose, glances, picks, TAKE_S, type Eater } from './eating';
import type { Point } from './gestures';
import type { Picnic } from './props';
import type { Actor } from './sim';

/** from standing before it to sitting there (s) */
const DOWN_S = 0.75;
/** both hands are over the same thing until then; the one takes it then, and what the other has instead comes out of the basket (s) */
const STARE_S = 1.5;
const GETS_S = 1.95;
const INSTEAD_S = 2.05;
/** with less motion nobody is seen to reach for it: they have it in the hand (s after they sit) */
const HAS_S = 1.3;
/** the other one does not come: no longer than this (s) */
const PATIENCE_S = 12;
/** two are near enough to reach for the same thing (m) */
const REACH = 1.25;

interface Duel {
  x: number;
  z: number;
  gets: Actor;
  gives: Actor;
  /** both sit there since then (sim time) */
  at: number | null;
  /** those two (`times`) */
  pair: string;
  /** where the one who gets it draws it to */
  to: readonly [number, number];
}
interface Meal {
  k: number;
  e: Eater;
  food: Food;
  /** they sit since then, and reach for it from then on (sim time) */
  sits: number;
  from: number;
  duel: Duel | null;
}
const nameOf = (a: Actor): string => a.snap.staffId ?? a.id;
const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export class Meals {
  private readonly of_ = new Map<Actor, Meal>();
  private readonly laid = new Map<number, number>();
  /** how often those two wanted the same */
  private readonly times = new Map<string, number>();
  constructor(private readonly picnic: Picnic) {}

  /** they like the same thing best */
  private static alike(a: Actor | undefined, b: Actor | undefined): boolean {
    return a !== undefined && b !== undefined && eaterOf(nameOf(a)).likes[0] === eaterOf(nameOf(b)).likes[0];
  }
  /** the basket opens for these, each at their place; `calm`: nobody wants what somebody else has */
  lay(k: number, t: number, who: readonly { a: Actor; spot: Spot }[], calm = false): void {
    this.laid.set(k, t);
    const gone: Food[] = [];
    let duel: Duel | null = null;
    for (let i = 0; i < who.length && !duel && !calm; i++) for (let j = i + 1; j < who.length && !duel; j++) {
      const [p, q] = [who[i]!, who[j]!];
      if (!Meals.alike(p.a, q.a) || p.a.kind === 'me' || q.a.kind === 'me' || Math.hypot(p.spot.x - q.spot.x, p.spot.z - q.spot.z) > REACH) continue;
      const key = [nameOf(p.a), nameOf(q.a)].sort().join(' ');
      const n = this.times.get(key) ?? 0;
      const first = (nameOf(p.a) < nameOf(q.a)) === (n % 2 === 0);
      const mine = (first ? p : q).spot;
      const mid = (f: (s: Spot) => number): number => (f(p.spot) + f(q.spot)) / 2;
      duel = { x: mid((s) => s.x + Math.sin(s.yaw) * 0.38), z: mid((s) => s.z + Math.cos(s.yaw) * 0.38), gets: first ? p.a : q.a, gives: first ? q.a : p.a, at: null, pair: key, to: [mine.x + Math.sin(mine.yaw) * 0.4, mine.z + Math.cos(mine.yaw) * 0.4] };
    }
    // who has it before their eyes already does not lose it to a third one
    const order = duel ? [...who].sort((p, q) => Number(q.a === duel.gets) - Number(p.a === duel.gets)) : who;
    for (const { a } of order) {
      const e = eaterOf(nameOf(a));
      const food = picks(e, gone);
      gone.push(food);
      this.of_.set(a, { k, e, food, sits: Infinity, from: Infinity, duel: duel && (a === duel.gets || a === duel.gives) ? duel : null });
    }
    this.picnic.start(k, t, who.map(({ a, spot }) => {
      const [x, z] = duel?.gets === a ? [duel.x, duel.z] : [spot.x + Math.sin(spot.yaw) * 0.4, spot.z + Math.cos(spot.yaw) * 0.4];
      return { x, z, guest: a.id, food: this.of_.get(a)!.food, ...(duel?.gives === a && { late: Infinity }) };
    }));
  }
  /** they are at their place */
  sit(a: Actor, t: number, calm = false): void {
    const m = this.of_.get(a);
    if (!m || m.sits < Infinity) return;
    if (calm) {
      m.sits = m.from = t - HAS_S;
      this.picnic.take(m.k, a.id, t);
      return;
    }
    m.sits = Math.max(t + DOWN_S, (this.laid.get(m.k) ?? t) + 1.3);
    if (!m.duel) this.begins(a, m, m.sits);
  }
  private begins(a: Actor, m: Meal, at: number): void {
    m.from = at;
    this.picnic.take(m.k, a.id, at + TAKE_S);
  }
  /** `comes`: they are still there for it, or on the way */
  step(t: number, comes: (a: Actor, k: number) => boolean): void {
    for (const [a, m] of this.of_) if (!comes(a, m.k)) this.of_.delete(a);
    for (const [a, m] of this.of_) {
      const d = m.duel;
      if (!d) continue;
      const [gets, gives] = [this.of_.get(d.gets), this.of_.get(d.gives)];
      if (d.at === null) {
        if (gets && gives && t < Math.min(gets.sits, gives.sits) + PATIENCE_S) {
          if (t >= gets.sits && t >= gives.sits) {
            d.at = t;
            // only what was seen counts for whose turn it is
            this.times.set(d.pair, (this.times.get(d.pair) ?? 0) + 1);
          }
          continue;
        }
        // nobody else wants it any more
        m.duel = null;
        if (a === d.gives) this.picnic.late(m.k, a.id, t);
        if (m.sits < Infinity) this.begins(a, m, Math.max(m.sits, t + (a === d.gives ? 0.9 : 0)));
        continue;
      }
      if (m.from < Infinity) continue;
      if (a === d.gets) {
        if (t >= d.at + STARE_S) {
          this.picnic.draws(m.k, a.id, d.to[0], d.to[1], d.at + STARE_S, d.at + GETS_S);
          this.begins(a, m, d.at + GETS_S - TAKE_S);
        }
      } else if (t >= d.at + STARE_S || !gets) {
        const at = Math.max(t, d.at + INSTEAD_S);
        this.picnic.late(m.k, a.id, at);
        this.begins(a, m, at + 0.9);
      }
    }
  }
  has(a: Actor, k: number): boolean {
    return this.of_.get(a)?.k === k;
  }
  /** they have eaten it all, or there is nothing for them */
  done(a: Actor, t: number): boolean {
    const m = this.of_.get(a);
    return !m || t >= m.from + doneAt(m.e);
  }
  /** somebody on that blanket still eats */
  goesOn(k: number, t: number): boolean {
    for (const [a, m] of this.of_) if (m.k === k && !this.done(a, t)) return true;
    return false;
  }
  leave(a: Actor): void {
    this.of_.delete(a);
  }
  clear(): void {
    this.of_.clear();
  }

  /** what the head turns to meanwhile; null: to nothing but the food */
  gaze(a: Actor, t: number): Point | null {
    const m = this.of_.get(a);
    if (!m) return null;
    const d = m.duel;
    if (d) {
      const other = d.gets === a ? d.gives : d.gets;
      if (d.at === null) return other;
      const s = t - d.at;
      if (s < 0.5) return null;
      if (s < (a === d.gets ? GETS_S - 0.1 : INSTEAD_S)) return other;
      // … and a look of thanks with the first of it in the hand
      if (a === d.gets && s > GETS_S + 0.35 && s < GETS_S + 1) return other;
    }
    if (m.from === Infinity) return null;
    const s = t - m.from;
    let near: Actor | null = null;
    let far = Infinity;
    for (const [o, q] of this.of_) {
      if (o === a || q.k !== m.k || q.from === Infinity) continue;
      const l = Math.hypot(o.x - a.x, o.z - a.z);
      if (l < far && l < 2.4) [near, far] = [o, l];
    }
    if (!near) return null;
    if (glances(m.e, s)) return near;
    const q = this.of_.get(near)!;
    return answers(m.e, s) && glances(q.e, t - q.from - 0.35) ? near : null;
  }
  /** over the pose of somebody who sits on the ground. False: they have nothing to eat */
  pose(a: Actor, p: Pose, t: number): Food | null {
    const m = this.of_.get(a);
    if (!m) return null;
    const d = m.duel;
    if (!d || d.at === null || t >= m.from + (a === d.gets ? TAKE_S : 0)) {
      eatPose(p, m.e, m.from === Infinity ? -1 : t - m.from, t);
      return m.food;
    }
    // both reach for it: the hands stop over it, then one goes back
    eatPose(p, m.e, -1, t);
    const s = t - d.at;
    const gets = a === d.gets;
    const out = ease(s / 0.5) * (gets ? 1 : 1 - ease((s - STARE_S) / 0.4));
    const hy = p[P.hipY]!;
    const [sin, cos] = [Math.sin(a.yaw), Math.cos(a.yaw)];
    // from the front of them: to the left, and ahead
    const local = (x: number, z: number): readonly [number, number] => {
      const [dx, dz] = [(x - a.x) / a.scale, (z - a.z) / a.scale];
      return [dx * cos - dz * sin, dx * sin + dz * cos];
    };
    const [px, pz] = local(d.x, d.z);
    // the hand it is nearer to; the other arm would have to cross the body
    const left = px > 0;
    const [near, other] = left ? [[P.hlx, P.hly, P.hlz], [P.hrx, P.hry, P.hrz]] : [[P.hrx, P.hry, P.hrz], [P.hlx, P.hly, P.hlz]];
    const side = left ? 1 : -1;
    // who gets it draws it over to them, and has the right hand there to take it
    const over = gets ? ease((s - STARE_S) / (GETS_S - STARE_S)) : 0;
    const [ox, oz] = local(d.to[0], d.to[1]);
    const to = [px + (ox - px) * over, s < STARE_S ? 0.2 : gets ? 0.1 : 0.2, pz + (oz - pz) * over - 0.04];
    const lap = [0.1 * side, hy + 0.1, 0.24];
    for (const i of [0, 1, 2]) p[near[i]!] = lap[i]! + (to[i]! - lap[i]!) * out;
    if (left && over) for (const [i, v] of [ox, 0.1, oz - 0.04].entries()) p[other[i]!] = p[other[i]!]! + (v - p[other[i]!]!) * over;
    p[P.torsoX] = 0.04 + 0.5 * out;
    p[P.headX] = -0.22 * out;
    if (!gets && s > STARE_S) {
      // "after you": the other hand, open, towards it, and a small nod
      const u = Math.sin(Math.min(1, (s - STARE_S) / 0.9) * Math.PI);
      for (const [i, v] of [-side * (0.16 + 0.04 * u), hy + 0.1 + 0.12 * u, 0.24 + 0.14 * u].entries()) p[other[i]!] = v;
      p[P.headX] = 0.2 * u;
    }
    return m.food;
  }
}
