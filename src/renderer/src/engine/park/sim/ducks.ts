/**
 * The two ducks (pure). They swim their rounds; a touch on the pond calls them over, and three
 * quick touches on one of them make it climb out and waddle along behind me for one lap (around the
 * pond when I am not here), and then go home. They get out of the way of a stone, come to a leaf on the
 * water, and one that was fed may come ashore to ask for more (chains.ts).
 */
import { clamp, turn } from '../render/math';
import { DROP, POND, type ParkMap, type Pt } from '../world/map';
import type { PathFinder } from '../world/path';
import { onPond, type PropList } from './props';

const ROUNDS = [{ k: 0, r: 0.72, s: 1 }, { k: 2.1, r: 0.95, s: 0.85 }] as const;
const SWIM = 0.75;
const WADDLE = 1.25;
export const TAP_S = 2.5;
/** it does not follow for longer than this, whatever I do */
const FOLLOW_S = 45;
const BEHIND = 0.75;
const DIPS_S = 2.4;
/** a stone comes down this near (m): off to the side, so far (m) and so much quicker than they swim */
const SHY = 1.05;
const SHY_FAR = 0.8;
const SHY_FAST = 1.7;
const SHY_S = 14;
/** one that asks for more stands so far in front of who fed it (m); further than that from the shore place it does not come (m) */
const ASKS_AT = 0.72;
const ASKS_NEAR = 3.4;
/** … it has turned to them after so long (s): from then on it only stands there */
const ASKS_TURNS_S = 0.8;

/** where a duck gets out of the water and back in, and the dry place next to it */
const EDGE: Pt = [POND.x + 1.45, POND.z + 0.35];
export const SHORE: Pt = [POND.x + 2.2, POND.z + 0.5];

type Mode = 'round' | 'swim' | 'stay' | 'back' | 'toShore' | 'out' | 'wait' | 'follow' | 'lap' | 'home' | 'in' | 'come' | 'ask';
interface Duck {
  mode: Mode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  roll: number;
  tx: number;
  tz: number;
  /** sim time the mode began */
  at: number;
  taps: number[];
  way: Pt[];
  /** the way home has to be found yet */
  seek: boolean;
  phase: number;
  look: number;
  /** there is something for them: they stay there until then (epoch ms), and dip the head at that time (sim time) */
  till: number;
  dip: number;
  /** so much quicker than ever it swims to where it is going */
  hurry: number;
  /** whom it asks for something to eat, once it is ashore */
  asks: { x: number; z: number } | null;
  /** … and nobody wants it there any more: straight back */
  quits: boolean;
}

/** a round on dry land around the pond, from the shore place to the shore place; `r0` = how far from the middle; it gives way to people's places there */
export function pondLap(map: ParkMap, paths: PathFinder, r0: number): Pt[] {
  const out: Pt[] = [];
  const a0 = Math.atan2(SHORE[0] - POND.x, SHORE[1] - POND.z);
  for (let i = 0; i <= 12; i++) {
    const a = a0 + (i / 12) * Math.PI * 2;
    let r = r0;
    const at = (): Pt => [POND.x + Math.sin(a) * r, POND.z + Math.cos(a) * r];
    if ([...map.leisure, DROP].some((s) => Math.hypot(s.x - at()[0], s.z - at()[1]) < 0.62)) r = Math.max(r, 3.25);
    const p = paths.nearestOpen(...at());
    if (p) out.push(p);
  }
  return out;
}

export class Ducks {
  readonly list: Duck[] = ROUNDS.map(() => ({ mode: 'round', x: 0, y: 0, z: 0, yaw: 0, roll: 0, tx: 0, tz: 0, at: 0, taps: [], way: [], seek: false, phase: 0, look: 0, till: 0, dip: -Infinity, hurry: 1, asks: null, quits: false }));
  /** the clock of the rounds: stands still while everything is to be calm */
  private t = 0;
  private lapWay: Pt[] | null = null;
  /** the time of the last step, and the clock then (epoch ms): for waits, as in chains.ts */
  private at = 0;
  private now = 0;

  constructor(private readonly map: ParkMap, private readonly paths: PathFinder) {
    for (let i = 0; i < this.list.length; i++) this.round(i);
  }
  get busy(): boolean {
    // while they are fed, and while one asks for more, they stay where they are: nothing goes anywhere
    for (const d of this.list) if (d.mode !== 'round' && !(d.mode === 'stay' && d.till > this.now) && !(d.mode === 'ask' && this.at - d.at > ASKS_TURNS_S)) return true;
    return false;
  }
  /** one of them is on land */
  get walking(): boolean {
    for (const d of this.list) if (!this.afloat(d)) return true;
    return false;
  }
  private afloat(d: Duck): boolean {
    return d.mode === 'round' || d.mode === 'swim' || d.mode === 'stay' || d.mode === 'back';
  }
  private round(i: number): void {
    const d = this.list[i]!;
    const u = this.t * 0.11 + ROUNDS[i]!.k;
    d.x = POND.x + Math.sin(u) * ROUNDS[i]!.r;
    d.z = POND.z + Math.cos(u) * ROUNDS[i]!.r;
    d.y = -0.03 + Math.sin(this.t * 1.6 + ROUNDS[i]!.k) * 0.008;
    d.yaw = u + Math.PI / 2;
    d.roll = 0;
  }
  private set(d: Duck, mode: Mode, t: number): void {
    d.mode = mode;
    d.at = t;
    d.hurry = 1;
  }

  /** the nearest one on the water swims to a point of it and stays until `till` (epoch ms); when it is there it dips its head, if there is something. Its number; -1: none can */
  visit(x: number, z: number, t: number, till: number, dips: boolean): number {
    let best = -1;
    let near = Infinity;
    this.list.forEach((d, i) => {
      const l = Math.hypot(d.x - x, d.z - z);
      // who is fed stays with the crumbs
      if (!this.afloat(d) || (d.mode === 'stay' && d.till > this.now) || l >= near) return;
      [best, near] = [i, l];
    });
    const d = this.list[best];
    if (!d) return -1;
    // beside it, on the side it comes from
    const l = Math.max(near, 1e-3);
    const off = dips ? 0.2 : 0;
    [d.tx, d.tz] = onPond(x + ((d.x - x) / l) * off, z + ((d.z - z) / l) * off, 0.86);
    this.set(d, 'swim', t);
    d.till = till;
    d.dip = dips ? t + near / SWIM + 0.35 : -Infinity;
    return best;
  }
  /** something came down on the water at (x, z): whoever is near gets out of the way */
  shy(x: number, z: number, t: number): void {
    for (const d of this.list) {
      const l = Math.hypot(d.x - x, d.z - z);
      if (!this.afloat(d) || l > SHY) continue;
      const [ux, uz] = l > 1e-3 ? [(d.x - x) / l, (d.z - z) / l] : [1, 0];
      let to = onPond(x + ux * (l + SHY_FAR), z + uz * (l + SHY_FAR), 0.84);
      // the shore is behind it: along it
      if (Math.hypot(to[0] - x, to[1] - z) < l + SHY_FAR / 2) {
        const side = (k: number): Pt => onPond(d.x - uz * k * SHY_FAR, d.z + ux * k * SHY_FAR, 0.84);
        const far = (p: Pt): number => Math.hypot(p[0] - x, p[1] - z);
        to = far(side(1)) > far(side(-1)) ? side(1) : side(-1);
      }
      [d.tx, d.tz] = to;
      // it stays there for a while: one stone is often followed by another
      d.till = Math.max(d.till, this.now + SHY_S * 1000);
      this.set(d, 'swim', t);
      d.hurry = SHY_FAST;
    }
  }
  /** one of them comes ashore to `who`; its number, -1: not now, or that is too far for it */
  ask(who: { x: number; z: number }, t: number): number {
    if (this.walking || Math.hypot(who.x - SHORE[0], who.z - SHORE[1]) > ASKS_NEAR) return -1;
    const near = (d: Duck): number => Math.hypot(d.x - EDGE[0], d.z - EDGE[1]);
    const i = near(this.list[0]!) <= near(this.list[1]!) ? 0 : 1;
    const d = this.list[i]!;
    d.asks = who;
    d.till = 0;
    [d.tx, d.tz] = EDGE;
    this.set(d, 'toShore', t);
    return i;
  }
  /** it stands there and asks */
  asking(i: number): boolean {
    return this.list[i]?.mode === 'ask';
  }
  /** there is something for it on the ground */
  eat(i: number, t: number): void {
    const d = this.list[i];
    if (d?.mode === 'ask') d.dip = t;
  }
  /** nothing more to be had: back into the water */
  dismiss(t: number): void {
    for (const d of this.list) {
      if (!d.asks) continue;
      d.asks = null;
      if (d.mode === 'come' || d.mode === 'ask') this.goHome(d, t);
      else if (d.mode === 'toShore') this.set(d, 'back', t);
      // in the middle of its hop: it turns round once it is down
      else if (d.mode === 'out') d.quits = true;
    }
  }

  /** they come to a point of the pond */
  call(x: number, z: number, t: number): void {
    this.list.forEach((d, i) => {
      if (!this.afloat(d)) return;
      // side by side, not into each other
      const side = i ? -0.26 : 0.26;
      [d.tx, d.tz] = onPond(x + side * Math.SQRT1_2, z - side * Math.SQRT1_2, 0.8);
      d.till = 0;
      this.set(d, 'swim', t);
    });
  }
  /** crumbs come down there at `t`: who is on the water comes, eats, and stays near until `till` (epoch ms) */
  feed(x: number, z: number, t: number, till: number): void {
    this.list.forEach((d, i) => {
      if (!this.afloat(d)) return;
      const side = i ? -0.24 : 0.24;
      const [tx, tz] = onPond(x + side * Math.SQRT1_2, z - side * Math.SQRT1_2, 0.8);
      d.till = till;
      d.dip = t + 0.7 + i * 0.45;
      if (d.mode === 'stay' && Math.hypot(tx - d.x, tz - d.z) < 0.45) return;
      [d.tx, d.tz] = [tx, tz];
      if (d.mode !== 'swim') this.set(d, 'swim', this.at);
    });
  }
  /** a touch on duck `i`; true: that was the third quick one, and it is on its way out */
  tap(i: number, t: number): boolean {
    const d = this.list[i];
    if (!d) return false;
    d.taps = d.taps.filter((q) => t - q < TAP_S);
    d.taps.push(t);
    if (d.taps.length < 3 || this.walking) return false;
    d.taps = [];
    [d.tx, d.tz] = EDGE;
    this.set(d, 'toShore', t);
    return true;
  }
  /** nobody leads: once around the pond by itself */
  private alone(d: Duck, t: number): void {
    this.lapWay ??= pondLap(this.map, this.paths, 2.35);
    d.way = [...this.lapWay, SHORE];
    this.set(d, 'lap', t);
  }
  /** the lap is over */
  release(t: number): void {
    for (const d of this.list) if (d.mode === 'follow' || d.mode === 'wait') this.goHome(d, t);
  }
  private goHome(d: Duck, t: number): void {
    d.quits = false;
    d.way = [];
    d.seek = true;
    this.set(d, 'home', t);
  }
  /** the clock was set back */
  shift(ms: number): void {
    this.now -= ms;
    for (const d of this.list) d.till -= ms;
  }
  /** back on their rounds at once */
  reset(): void {
    this.list.forEach((d, i) => {
      d.mode = 'round';
      d.taps = [];
      d.way = [];
      d.seek = false;
      d.till = 0;
      d.asks = null;
      d.quits = false;
      d.dip = -Infinity;
      this.round(i);
    });
  }

  /** moves toward (x, z); true: there */
  private go(d: Duck, x: number, z: number, speed: number, dt: number, near = 0.03): boolean {
    const dx = x - d.x;
    const dz = z - d.z;
    const l = Math.hypot(dx, dz);
    if (l > 0.02) d.yaw += turn(d.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
    const s = Math.min(speed * dt, Math.max(0, l - near * 0.5));
    if (l > 1e-4) {
      d.x += (dx / l) * s;
      d.z += (dz / l) * s;
    }
    return l - s <= near;
  }
  private along(d: Duck, speed: number, dt: number): boolean {
    const p = d.way[0];
    if (!p) return true;
    if (this.go(d, p[0], p[1], speed, dt, 0.06)) d.way.shift();
    d.phase += dt * speed * 9;
    return !d.way.length;
  }

  /** `lead`: me, while I walk the lap; null: I am not here */
  step(dt: number, t: number, now: number, calm: boolean, lead: { x: number; z: number } | null): void {
    this.at = t;
    this.now = now;
    if (!calm) this.t += dt;
    for (let i = 0; i < this.list.length; i++) {
      const d = this.list[i]!;
      const s = t - d.at;
      const waddles = d.mode === 'follow' || d.mode === 'lap' || d.mode === 'home' || d.mode === 'come';
      if (!waddles) d.roll *= Math.max(0, 1 - dt * 8);
      if (d.mode !== 'round' && d.mode !== 'out' && d.mode !== 'in' && !waddles && d.mode !== 'wait' && d.mode !== 'ask') d.y = -0.03 + Math.sin(t * 2.2 + i) * 0.008;
      switch (d.mode) {
        case 'round':
          this.round(i);
          break;
        case 'swim':
          if (this.go(d, d.tx, d.tz, SWIM * d.hurry, dt)) this.set(d, 'stay', t);
          break;
        case 'stay':
          if (s > 2.6 && now >= d.till) this.set(d, 'back', t);
          break;
        case 'back': {
          const u = this.t * 0.11 + ROUNDS[i]!.k;
          const x = POND.x + Math.sin(u) * ROUNDS[i]!.r;
          const z = POND.z + Math.cos(u) * ROUNDS[i]!.r;
          if (Math.hypot(x - d.x, z - d.z) > 0.08) this.go(d, x, z, 0.5, dt, 0.02);
          else {
            const q = turn(d.yaw, u + Math.PI / 2);
            d.yaw += q * Math.min(1, dt * 5);
            d.x += (x - d.x) * Math.min(1, dt * 5);
            d.z += (z - d.z) * Math.min(1, dt * 5);
            if (Math.abs(q) < 0.04) this.set(d, 'round', t);
          }
          break;
        }
        case 'toShore':
          if (this.go(d, d.tx, d.tz, SWIM * 1.3, dt)) this.set(d, 'out', t);
          break;
        case 'out':
        case 'in': {
          // one hop over the stones
          const u = clamp(s / 0.55, 0, 1);
          const [a, b] = d.mode === 'out' ? [EDGE, SHORE] : [SHORE, EDGE];
          d.x = a[0] + (b[0] - a[0]) * u;
          d.z = a[1] + (b[1] - a[1]) * u;
          d.y = (d.mode === 'out' ? -0.03 * (1 - u) : -0.03 * u) + 0.34 * 4 * u * (1 - u);
          d.yaw += turn(d.yaw, Math.atan2(b[0] - a[0], b[1] - a[1])) * Math.min(1, dt * 12);
          if (u >= 1) {
            if (d.mode === 'in') this.set(d, 'back', t);
            else if (d.asks) this.set(d, 'come', t);
            else if (d.quits) this.goHome(d, t);
            else if (lead) this.set(d, 'wait', t);
            else this.alone(d, t);
          }
          break;
        }
        case 'wait':
          if (!lead) this.alone(d, t);
          else {
            d.yaw += turn(d.yaw, Math.atan2(lead.x - d.x, lead.z - d.z)) * Math.min(1, dt * 5);
            // shakes the water off
            d.roll = s < 0.9 ? Math.sin(s * 30) * 0.16 * (1 - s / 0.9) : 0;
            if (Math.hypot(lead.x - d.x, lead.z - d.z) < 1.15) this.set(d, 'follow', t);
            else if (s > FOLLOW_S / 2) this.goHome(d, t);
          }
          break;
        case 'follow': {
          if (!lead || s > FOLLOW_S) {
            this.goHome(d, t);
            break;
          }
          const l = Math.hypot(lead.x - d.x, lead.z - d.z);
          if (l <= BEHIND) {
            d.y *= Math.max(0, 1 - dt * 10);
            break;
          }
          const v = WADDLE * clamp((l - BEHIND) * 2.2, 0.25, 1.75);
          if (this.paths.clear([d.x, d.z], [lead.x, lead.z])) {
            d.way.length = 0;
            this.go(d, lead.x, lead.z, v, dt, BEHIND);
            d.phase += dt * v * 9;
          } else {
            if (this.paths.left > 0 && (!d.way.length || t - d.look > 0.6)) {
              d.look = t;
              d.way = this.paths.find([d.x, d.z], [lead.x, lead.z]);
            }
            this.along(d, v, dt);
          }
          break;
        }
        case 'come': {
          const { asks } = d;
          if (!asks) break;
          if (!d.way.length) {
            if (this.paths.left <= 0) break;
            const l = Math.hypot(d.x - asks.x, d.z - asks.z);
            const [ux, uz] = [(d.x - asks.x) / l, (d.z - asks.z) / l];
            d.way = this.paths.find([d.x, d.z], [asks.x + ux * ASKS_AT, asks.z + uz * ASKS_AT]);
          }
          if (this.along(d, WADDLE, dt) || Math.hypot(d.x - asks.x, d.z - asks.z) < ASKS_AT) {
            d.way = [];
            this.set(d, 'ask', t);
          }
          break;
        }
        case 'ask':
          d.y *= Math.max(0, 1 - dt * 10);
          if (d.asks) d.yaw += turn(d.yaw, Math.atan2(d.asks.x - d.x, d.asks.z - d.z)) * Math.min(1, dt * 6);
          break;
        case 'lap':
          if (this.along(d, WADDLE, dt)) this.set(d, 'in', t);
          break;
        case 'home':
          if (d.seek) {
            if (this.paths.left <= 0) break;
            d.way = this.paths.find([d.x, d.z], SHORE);
            d.seek = false;
          }
          if (this.along(d, WADDLE * 1.2, dt)) this.set(d, 'in', t);
          break;
      }
      if (waddles && (d.mode === 'follow' || d.mode === 'lap' || d.mode === 'home' || d.mode === 'come')) {
        d.roll = Math.sin(d.phase) * 0.17;
        d.y = Math.abs(Math.sin(d.phase)) * 0.025;
      }
    }
  }
  /** the bill goes down to the crumbs, three times */
  private dips(d: Duck): number {
    const s = this.at - d.dip;
    return s < 0 || s > DIPS_S ? 0 : 0.34 * Math.abs(Math.sin((s / DIPS_S) * Math.PI * 3));
  }
  draw(out: PropList): void {
    for (let i = 0; i < this.list.length; i++) {
      const d = this.list[i]!;
      const land = d.mode === 'out' || d.mode === 'wait' || d.mode === 'follow' || d.mode === 'lap' || d.mode === 'home' || d.mode === 'in' || d.mode === 'come' || d.mode === 'ask';
      out.put(land ? 'duckWalk' : 'duck', d.x, d.y, d.z, d.yaw, d.mode === 'stay' || d.mode === 'swim' || d.mode === 'ask' ? this.dips(d) : 0, d.roll, ROUNDS[i]!.s);
    }
  }
}
