/**
 * The small things that come and go (pure): leaves and birds out of a touched tree, rings on the
 * pond, picnic baskets, smoke over a failed laptop. Everything follows from the seed and the time,
 * and is written into a reused list, so that a frame makes no garbage.
 */
import type { AgentId } from '../../../../../shared/types';
import { hash01 } from '../../core/rng';
import type { Food } from '../art/person';
import { clamp } from '../render/math';
import { BLANKETS, LIDS, POND, TREE, type ParkMap, type Pt } from '../world/map';
import type { Prop, PropKind } from './stage';

/** gives out Prop objects that live until the next frame */
export class PropList {
  private readonly pool: Prop[] = [];
  private n = 0;
  private out: Prop[] = [];
  begin(out: Prop[]): void {
    this.out = out;
    this.n = 0;
  }
  put(kind: PropKind, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, scale = 1, fade = 0, tint = 0, tall = 0): void {
    let p = this.pool[this.n];
    if (!p) this.pool.push((p = { kind, x, y, z, yaw, pitch, roll, scale, fade, tint, tall }));
    else {
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.z = z;
      p.yaw = yaw;
      p.pitch = pitch;
      p.roll = roll;
      p.scale = scale;
      p.fade = fade;
      p.tint = tint;
      p.tall = tall;
    }
    this.n++;
    this.out.push(p);
  }
}

const ease = (u: number): number => u * u * (3 - 2 * u);
/** 0 → 1 with a little too much in between */
export const pop = (u: number): number => (u >= 1 ? 1 : u <= 0 ? 0 : 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2);

interface Leaf {
  born: number;
  x: number;
  y: number;
  z: number;
  drift: number;
  k: number;
  tint: number;
}
interface Bird {
  born: number;
  x: number;
  y: number;
  z: number;
  dir: number;
  bend: number;
  /** m/s */
  climb: number;
  k: number;
}
interface Ring {
  born: number;
  x: number;
  z: number;
  size: number;
}
const LEAF_FALL = 2.6;
const LEAF_LIFE = 4.6;
const BIRD_LIFE = 4.2;
const RING_LIFE = 1.7;
const MAX_LEAVES = 40;
/** nobody taps that fast: a wave is whole, or not there */
const MAX_RINGS = 45;
/** birds climb (m/s) until about this height: out of the crown of the big tree they fly level, or the top of the window would cut them off */
const CLIMB = 0.75;
const HIGH = 4.8;
/** the birds of a tree are away for this long (s): until then it only loses leaves */
const AWAY_S = 9;

/** the middle and the size of a tree's crown */
export function crownOf(map: ParkMap, i: number): { x: number; y: number; z: number; r: number } | null {
  if (i === 0) return map.kind === 'park' ? { x: TREE.x, y: 3.9, z: TREE.z, r: 2.05 } : null;
  const t = map.trees[i - 1];
  if (!t) return null;
  const [y, r] = t.kind === 'pine' ? [1.5, 0.85] : t.kind === 'birch' ? [2.3, 0.7] : [1.95, 0.95];
  return { x: t.x, y: y * t.s, z: t.z, r: r * t.s };
}

export class Nature {
  private readonly leaves: Leaf[] = [];
  private readonly birds: Bird[] = [];
  private readonly rings: Ring[] = [];
  private readonly flown = new Map<number, number>();
  private n = 0;
  constructor(private readonly map: ParkMap, private readonly seed: number) {}

  private rnd(): number {
    return hash01(this.seed + 0x1eaf, this.n++);
  }
  get busy(): boolean {
    return this.leaves.length + this.birds.length + this.rings.length > 0;
  }

  tree(i: number, t: number): boolean {
    const c = crownOf(this.map, i);
    if (!c) return false;
    const kind = i === 0 ? 'round' : this.map.trees[i - 1]!.kind;
    const tint = kind === 'blossom' ? 2 : kind === 'birch' ? 1 : 0;
    const many = (i === 0 ? 12 : 6) + Math.floor(this.rnd() * 3);
    for (let k = 0; k < many && this.leaves.length < MAX_LEAVES; k++) {
      const a = this.rnd() * Math.PI * 2;
      // from the outside of the crown: they show at once
      const r = c.r * (1.02 + this.rnd() * 0.12);
      this.leaves.push({ born: t + Math.max(0, this.rnd() - 0.35), x: c.x + Math.sin(a) * r, y: c.y + c.r * (0.3 - this.rnd() * 0.8), z: c.z + Math.cos(a) * r, drift: 0.3 + this.rnd() * 0.5, k: this.rnd(), tint });
    }
    if (t - (this.flown.get(i) ?? -99) >= AWAY_S) {
      this.flown.set(i, t);
      const two = this.rnd() < 0.55 ? 2 : 1;
      // along the edge of the island and over it: straight away the crown would hide them, or they would be out of
      // the window at once (the big tree stands at the top of the opening view)
      const out = Math.atan2(c.x || 0.1, c.z || 0.1);
      const [up, side] = i === 0 ? [0.45, 1.5] : [0.6, 1.15];
      const y = c.y + c.r * up;
      const climb = CLIMB * clamp((HIGH - y) / 2, 0, 1);
      for (let k = 0; k < two; k++) {
        const dir = out + (k ? -1 : 1) * (side + this.rnd() * 0.25);
        this.birds.push({ born: t + k * 0.28, x: c.x + Math.sin(dir) * c.r * 0.95, y, z: c.z + Math.cos(dir) * c.r * 0.95, dir, bend: (this.rnd() - 0.5) * 0.24, climb, k: this.rnd() });
      }
    }
    return true;
  }
  /** one touch of the water, one wave: `rings` rings, one after the other from the same point */
  wave(x: number, z: number, t: number, rings = 3, size = 1): void {
    if (this.rings.length + rings > MAX_RINGS) return;
    for (let i = 0; i < rings; i++) this.rings.push({ born: t + i * 0.28, x, z, size: size * (1 - i * 0.22) });
  }

  step(t: number): void {
    const old = <T extends { born: number }>(list: T[], life: number): void => {
      for (let i = list.length - 1; i >= 0; i--) if (t - list[i]!.born >= life) list.splice(i, 1);
    };
    if (!this.busy) return;
    old(this.leaves, LEAF_LIFE);
    old(this.birds, BIRD_LIFE);
    old(this.rings, RING_LIFE);
  }
  clear(): void {
    this.leaves.length = this.birds.length = this.rings.length = 0;
  }

  draw(t: number, out: PropList): void {
    for (const l of this.leaves) {
      const s = t - l.born;
      if (s < 0) continue;
      const fall = Math.min(1, s / (LEAF_FALL * (0.8 + l.k * 0.4)));
      const air = 1 - fall;
      const sway = Math.sin(s * 3.4 + l.k * 20);
      const y = 0.03 + (l.y - 0.03) * (1 - fall * (0.55 + 0.45 * fall));
      out.put('leaf', l.x + (fall * l.drift + sway * 0.13 * Math.min(1, air * 4)), y, l.z - fall * l.drift * 0.5 + Math.cos(s * 2.7 + l.k * 9) * 0.1 * Math.min(1, air * 4),
        l.k * 6.28 + s * 0.8 * Math.min(1, air * 3), Math.cos(s * 3.4 + l.k * 20) * 0.7 * Math.min(1, air * 5), sway * 0.6 * Math.min(1, air * 5), Math.min(1, s * 6), clamp((s - LEAF_LIFE + 0.9) / 0.9, 0, 1), l.tint);
    }
    for (const b of this.birds) {
      const s = t - b.born;
      if (s < 0) continue;
      const u = s / BIRD_LIFE;
      const far = 1.2 * s + 0.38 * s * s;
      const dir = b.dir + b.bend * u * 2;
      // in little hops, as small birds do
      const y = b.y + b.climb * s + Math.sin(s * 5 + b.k * 6) * 0.1;
      out.put('bird', b.x + Math.sin(dir) * far, y, b.z + Math.cos(dir) * far, dir + b.bend * 0.5, -0.08 - 0.19 * b.climb + Math.cos(s * 5 + b.k * 6) * 0.12, Math.sin(s * 22 + b.k * 6) * 0.3, Math.min(1, 0.4 + s * 4), clamp((u - 0.72) / 0.28, 0, 1), b.k < 0.5 ? 0 : 1);
    }
    for (const r of this.rings) {
      const s = t - r.born;
      if (s < 0) continue;
      const u = s / RING_LIFE;
      out.put('ripple', r.x, 0.02, r.z, 0, 0, 0, r.size * (0.25 + 0.95 * (1 - (1 - u) ** 2)), clamp((u - 0.25) / 0.75, 0, 1), 0);
    }
  }
}

/** the nearest point of the water to (x, z), `k` = how far out (1 = the shore) */
export function onPond(x: number, z: number, k = 0.78): Pt {
  const u = (x - POND.x) / POND.rx;
  const v = (z - POND.z) / POND.rz;
  const l = Math.hypot(u, v);
  const s = l > k ? k / l : 1;
  return [POND.x + u * s * POND.rx, POND.z + v * s * POND.rz];
}

// ------------------------------------------------------------------ picnic

interface Sandwich {
  x: number;
  z: number;
  /** who comes for it; null: nobody was free */
  guest: AgentId | null;
  food?: Food;
  /** sim time it is taken or goes away; Infinity: lies there */
  gone: number;
  /** it is drawn over to there (from, until; sim time) */
  drawn?: { x: number; z: number; from: number; till: number };
  /** it comes out of the basket only then (sim time); else one after the other as the lid opens */
  late?: number;
}
interface Basket {
  at: number;
  /** the lid closes from here on (sim time) */
  shut: number;
  bread: Sandwich[];
}
const LID_S = 0.4;
const HOP_S = 0.55;
const OPEN = -1.9;
/** nobody came: this long it stays open */
const ALONE_S = 6;

export class Picnic {
  private readonly open = new Map<number, Basket>();
  /** something moves; while the guests eat nothing here does */
  busy(t: number): boolean {
    for (const b of this.open.values()) {
      if (t - b.at < 1.6 || b.shut < Infinity) return true;
      for (const s of b.bread) if ((s.late !== undefined && t >= s.late && t - s.late < HOP_S + 0.1) || (t >= s.gone && t - s.gone < 0.3)) return true;
    }
    return false;
  }
  /** it lies there for nobody, and will be put away: time has to go on for that, but nothing moves */
  get waits(): boolean {
    for (const b of this.open.values()) if (b.shut === Infinity && b.bread.every((s) => s.guest === null)) return true;
    return false;
  }
  isOpen(k: number): boolean {
    return this.open.has(k);
  }
  start(k: number, t: number, places: readonly { x: number; z: number; guest: AgentId | null; food?: Food; late?: number }[]): void {
    this.open.set(k, { at: t, shut: Infinity, bread: places.map((p) => ({ ...p, gone: Infinity })) });
  }
  /** what comes later for this guest comes out of the basket at `t` */
  late(k: number, id: AgentId, t: number): void {
    for (const b of this.open.get(k)?.bread ?? []) if (b.guest === id) b.late = t;
  }
  /** they draw it over to them first */
  draws(k: number, id: AgentId, x: number, z: number, from: number, till: number): void {
    for (const b of this.open.get(k)?.bread ?? []) if (b.guest === id) b.drawn = { x, z, from, till };
  }
  /** the guest has it in hand now (or does not come any more) */
  take(k: number, id: AgentId, t: number): void {
    for (const b of this.open.get(k)?.bread ?? []) if (b.guest === id && b.gone > t) b.gone = t;
  }
  /** the same guests under other ids */
  rename(ids: ReadonlyMap<AgentId, AgentId>): void {
    for (const b of this.open.values()) for (const s of b.bread) if (s.guest !== null) s.guest = ids.get(s.guest) ?? s.guest;
  }
  step(t: number, comes: (k: number, id: AgentId) => boolean): void {
    for (const [k, b] of this.open) {
      if (b.shut === Infinity) {
        let wait = false;
        for (const s of b.bread) {
          if (s.guest === null) {
            if (t - b.at > ALONE_S && s.gone === Infinity) s.gone = t;
          } else if (comes(k, s.guest)) wait = true;
          else if (s.gone > t) s.gone = t;
          if (s.gone === Infinity) wait = true;
        }
        if (!wait && t - b.at > 1.2) b.shut = t + 0.3;
      } else if (t > b.shut + LID_S) this.open.delete(k);
    }
  }
  /** what nobody comes for any more is not there, and a basket nobody has anything of is closed, at once */
  sweep(comes: (k: number, id: AgentId) => boolean): void {
    for (const [k, b] of this.open) {
      b.bread = b.bread.filter((s) => (s.guest === null ? s.gone === Infinity : comes(k, s.guest)));
      if (!b.bread.length) this.open.delete(k);
    }
  }
  /** nothing swings or hops: baskets are open or closed, and what is on the blanket lies there */
  still(t: number): void {
    for (const [k, b] of this.open) {
      if (b.shut < Infinity) this.open.delete(k);
      else b.at = Math.min(b.at, t - 1.6);
    }
  }
  /** `size`: how much of the basket on blanket k is there, 0 … 1 */
  draw(t: number, out: PropList, size: (k: number) => number = () => 1): void {
    for (let k = 0; k < LIDS.length; k++) {
      const l = LIDS[k]!;
      const there = size(k);
      if (!there) continue;
      const b = this.open.get(k);
      const u = b ? clamp((t - b.at) / LID_S, 0, 1) - clamp((t - b.shut) / LID_S, 0, 1) : 0;
      const swing = b && t - b.at < 1.4 ? Math.sin((t - b.at) * 13) * 0.14 * Math.max(0, 1 - (t - b.at) / 1.4) * u : 0;
      const [mx, mz] = [BLANKETS[k]!.x, BLANKETS[k]!.z];
      out.put('lid', mx + (l.x - mx) * there, l.y * there, mz + (l.z - mz) * there, l.yaw, OPEN * ease(u) + swing, 0, there);
      if (!b) continue;
      b.bread.forEach((s, i) => {
        const h = clamp((t - (s.late ?? b.at + 0.25 + i * 0.16)) / HOP_S, 0, 1);
        const fade = clamp((t - s.gone) / 0.25, 0, 1);
        if (h <= 0 || fade >= 1) return;
        const [bx, bz] = [l.x + Math.sin(l.yaw) * 0.14, l.z + Math.cos(l.yaw) * 0.14];
        const d = s.drawn;
        const v = d ? ease(clamp((t - d.from) / (d.till - d.from), 0, 1)) : 0;
        const [sx, sz] = d ? [s.x + (d.x - s.x) * v, s.z + (d.z - s.z) * v] : [s.x, s.z];
        out.put(s.food ?? 'sandwich', bx + (sx - bx) * h, 0.2 * (1 - h) + 0.035 + 0.75 * 4 * h * (1 - h), bz + (sz - bz) * h, l.yaw + i * 1.3 + h * 6.28, 0, 0, 0.4 + 0.4 * h, fade, s.food && s.food !== 'sandwich' ? 0 : i);
      });
    }
  }
}

// ------------------------------------------------------------------ smoke

const PUFF_S = 1.2;
const PUFF_LIFE = 3;
/** nobody came for this long: one slow puff now and then */
export const SMOKE_SLOW_MS = 120_000;
const SLOW_S = 6;

interface Trail {
  x: number;
  y: number;
  z: number;
  yaw: number;
  next: number;
  n: number;
  born: [number, number, number];
  /** the laptop still smokes (told in every step) */
  on: boolean;
}
export class Smoke {
  private readonly trails = new Map<AgentId, Trail>();
  /** called every step for everybody whose own laptop failed and who sits at it */
  feed(id: AgentId, x: number, y: number, z: number, yaw: number, t: number, slow: boolean): void {
    let s = this.trails.get(id);
    if (!s) this.trails.set(id, (s = { x, y, z, yaw, next: t, n: 0, born: [-99, -99, -99], on: true }));
    s.on = true;
    if (Math.hypot(s.x - x, s.z - z) > 0.3) s.born.fill(-99);
    s.x = x;
    s.y = y;
    s.yaw = yaw;
    s.z = z;
    if (t < s.next) return;
    s.born[s.n++ % 3] = t;
    s.next = t + (slow ? SLOW_S : PUFF_S);
  }
  /** before a step: who smokes says so again */
  begin(): void {
    for (const s of this.trails.values()) s.on = false;
  }
  step(t: number): void {
    for (const [id, s] of this.trails) if (!s.on && !s.born.some((b) => t - b < PUFF_LIFE)) this.trails.delete(id);
  }
  /** three puffs that stand in the air, and none over a laptop that works again */
  still(t: number): void {
    for (const [id, s] of this.trails) {
      if (!s.on) this.trails.delete(id);
      else [s.born[0], s.born[1], s.born[2]] = [t - 0.3, t - 1.2, t - 2.1];
    }
  }
  /** puffs of trouble that is over are still in the air */
  busyWithout(on: (id: AgentId) => boolean): boolean {
    for (const id of this.trails.keys()) if (!on(id)) return true;
    return false;
  }
  draw(t: number, out: PropList): void {
    for (const s of this.trails.values()) {
      for (let i = 0; i < 3; i++) {
        const a = t - s.born[i]!;
        if (a < 0 || a >= PUFF_LIFE) continue;
        const u = a / PUFF_LIFE;
        // off to one side: the face stays free
        const w = 0.16 + u * 0.34 + Math.sin(a * 1.7 + i * 2.1) * 0.04;
        out.put('smoke', s.x - Math.cos(s.yaw) * w, s.y + 0.06 + u * 0.72, s.z + Math.sin(s.yaw) * w, i * 2.1 + u * 0.7, 0, 0, 0.45 + 0.75 * Math.sqrt(u), clamp((u - 0.35) / 0.65, 0, 1), i);
      }
    }
  }
}

