/**
 * The little queue: who stands where on the strip of ground, and who walks (pure, no drawing).
 *
 * Everything lies on one line. `x` is the distance in metres from the front end, the end at the
 * anchored screen edge, so nobody moves on the screen when the strip gets longer. From the front:
 * the line of people who need the user (most urgent first, the order of shared/attention.ts), then
 * the others, each in a part of the ground of their own, then the sign for the people who have no
 * place. Walking past others happens one step nearer to the viewer.
 */
import { ATTENTION_RANK, buildRoster, needsMe, type AttentionLevel, type RosterEntry } from '../../../../../shared/attention';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { mulberry32 } from '../../core/rng';
import { clamp, turn } from '../render/math';
import { poseOf, PROPS, type Doing } from './poses';

/** people drawn at most; with a sign for the others there is room for one less */
export const BODIES = 7;
/** metres between two people in line */
export const LINE_STEP = 0.92;
const FRONT = 0.62;
/** a person in the ground behind the line never gets less room than this */
export const CELL = 0.95;
const GAP = 0.3;
/** clear ground at the far end: people come and go there */
const FAR = 0.42;
export const SIGN_ROOM = 2.1;
/** the strip only has these lengths, so the window is hardly ever resized */
export const LENGTHS = [4.7, 6.4, 7.6, 8.4] as const;
/** a shorter strip waits this long (s): people often come back */
export const SHORTEN_AFTER = 45;
/** a wait older than this (ms) moves slowly */
const LONG_WAIT = 120_000;
const PASS_Z = 0.3;

const SPEED = { stroll: 0.62, walk: 0.95, brisk: 1.35, run: 2.3 } as const;

export interface Person {
  readonly id: AgentId;
  entry: RosterEntry;
  level: AttentionLevel;
  /** place in the line, -1 = not in it */
  slot: number;
  /** their part of the ground when not in line */
  lo: number;
  hi: number;
  x: number;
  z: number;
  /** where they walk to; null: they stand (or sit) */
  to: number | null;
  speed: number;
  doing: Doing;
  /** sim time (s) at which they do something else */
  until: number;
  /** +1: toward the front */
  face: 1 | -1;
  yaw: number;
  phase: number;
  /** runs to the line because they just started to need the user */
  called: boolean;
  leaving: boolean;
  readonly k: number;
  readonly pose: Float32Array;
  /** the pose is still changing until this sim time */
  settling: number;
  /** their own clock: stands still while they are not animated */
  clock: number;
}

/** the people with a place: whoever needs the user, then those who already have one, then in order */
export function castOf(entries: readonly RosterEntry[], had: ReadonlySet<AgentId>): RosterEntry[] {
  if (entries.length <= BODIES) return [...entries];
  const first = entries.filter((e) => inLine(e.level));
  const rest = entries.filter((e) => !inLine(e.level));
  return [...first, ...rest.filter((e) => had.has(e.agent.id)), ...rest.filter((e) => !had.has(e.agent.id))].slice(0, BODIES - 1);
}

/** who stands in line: everyone who needs the user, and whoever holds out a finished piece of work */
export function inLine(level: AttentionLevel): boolean {
  return ATTENTION_RANK[level] <= ATTENTION_RANK.delivered;
}

export class QueueSim {
  readonly people = new Map<AgentId, Person>();
  /** those without a place, in order of attention */
  folded: RosterEntry[] = [];
  /** metres of ground */
  length: number = LENGTHS[0];
  t = 0;
  private want: number = LENGTHS[0];
  private shortenAt = Infinity;
  private started = false;
  private readonly rnd: () => number;

  constructor(seed = 1) {
    this.rnd = mulberry32(seed);
  }

  /** the front person of the line */
  get front(): Person | null {
    for (const p of this.people.values()) if (p.slot === 0 && !p.leaving) return p;
    return null;
  }
  get moving(): boolean {
    for (const p of this.people.values()) if (p.to !== null || p.settling > this.t) return true;
    return false;
  }

  set(agents: readonly AgentSnapshot[], ready: boolean, quiet = false): void {
    const entries = buildRoster(agents);
    const had = new Set([...this.people.values()].filter((p) => !p.leaving).map((p) => p.id));
    const cast = castOf(entries, had);
    const shown = new Set(cast.map((e) => e.agent.id));
    this.folded = entries.filter((e) => !shown.has(e.agent.id));
    this.want = LENGTHS[this.folded.length ? 3 : cast.length <= 2 ? 0 : cast.length <= 5 ? 1 : 2];
    if (this.want >= this.length) {
      this.length = this.want;
      this.shortenAt = Infinity;
    } else if (this.shortenAt === Infinity) this.shortenAt = this.t + SHORTEN_AFTER;

    for (const p of this.people.values()) {
      if (shown.has(p.id) || p.leaving) continue;
      p.leaving = true;
      p.slot = -1;
      this.go(p, this.length + 0.4, SPEED.brisk);
    }
    for (const e of cast) {
      const id = e.agent.id;
      const was = this.people.get(id);
      const p = was ?? this.enter(e);
      const before = was && !was.leaving ? was.level : null;
      p.entry = e;
      p.level = e.level;
      p.leaving = false;
      if (before !== e.level && needsMe(e.level) && !(before !== null && inLine(before))) p.called = true;
      if (!needsMe(e.level)) p.called = false;
    }
    const line = cast.filter((e) => inLine(e.level)).map((e) => this.people.get(e.agent.id)!);
    line.forEach((p, i) => (p.slot = i));
    for (const e of cast) if (!inLine(e.level)) this.people.get(e.agent.id)!.slot = -1;
    this.place();
    if (!this.started || quiet) this.settle(!this.started);
    if (ready) this.started = true;
  }

  private enter(e: RosterEntry): Person {
    const h = (e.agent.avatarSeed * 0.6180339) % 1;
    const p: Person = {
      id: e.agent.id, entry: e, level: e.level, slot: -1, lo: 0, hi: 0, x: this.length + 0.35, z: PASS_Z, to: null, speed: 0, doing: 'stand',
      until: 0, face: 1, yaw: 1, phase: h * 6, called: false, leaving: false, k: Math.abs(h), pose: new Float32Array(PROPS.size), settling: 0, clock: Math.abs(h) * 40
    };
    this.people.set(p.id, p);
    poseOf(p.pose, 'carry', 0, p.phase, p.k);
    return p;
  }

  /** give everybody their place, and let those walk who are not there yet */
  private place(): void {
    const all = [...this.people.values()].filter((p) => !p.leaving);
    const line = all.filter((p) => p.slot >= 0);
    // calm people keep to the far end; otherwise nobody changes places without a reason
    const others = all.filter((p) => p.slot < 0).sort((a, b) => Number(a.level === 'calm') - Number(b.level === 'calm') || a.x - b.x || (a.id < b.id ? -1 : 1));
    const from = line.length ? FRONT + (line.length - 0.5) * LINE_STEP + GAP : 0.2;
    const end = this.length - FAR - (this.folded.length ? SIGN_ROOM - FAR : 0);
    const cell = (end - from) / Math.max(1, others.length);
    others.forEach((p, i) => {
      p.lo = from + i * cell + CELL / 2;
      p.hi = from + (i + 1) * cell - CELL / 2;
      if (p.to !== null ? p.to >= p.lo && p.to <= p.hi : p.x >= p.lo && p.x <= p.hi) {
        if (p.to === null) this.live(p, true);
        return;
      }
      const mid = clamp(p.x, p.lo, p.hi);
      const at = p.lo + (p.hi - p.lo) * this.rnd();
      this.go(p, Math.abs(mid - p.x) < 0.4 ? mid : at, p.x > this.length - 0.2 ? SPEED.walk : SPEED.brisk);
    });
    for (const p of line) {
      const x = FRONT + p.slot * LINE_STEP;
      if (Math.abs((p.to ?? p.x) - x) > 0.01) this.go(p, x, p.called ? SPEED.run : Math.abs(p.x - x) > 1.6 ? SPEED.brisk : SPEED.walk);
      else if (p.to === null) this.live(p, true);
    }
  }

  private go(p: Person, x: number, speed: number): void {
    p.to = x;
    p.speed = speed;
    const shuffle = p.slot >= 0 && Math.abs(x - p.x) < 1.2;
    p.face = shuffle || x < p.x ? 1 : -1;
    this.does(p, speed >= SPEED.run ? 'run' : 'carry');
  }

  private does(p: Person, d: Doing): void {
    if (p.doing === d) return;
    p.doing = d;
    p.settling = this.t + 0.7;
  }

  /** what somebody does who has arrived; `keep`: only change it when their state asks for it */
  private live(p: Person, keep = false): void {
    const { level } = p;
    if (p.slot >= 0) {
      p.face = 1;
      p.called = false;
      this.does(p, level === 'waiting' ? 'present' : level === 'error' ? 'error' : level === 'maybeWaiting' ? 'ask' : 'deliver');
      p.until = Infinity;
      return;
    }
    const want: readonly Doing[] = level === 'working' ? ['type'] : level === 'unconfirmed' ? ['still'] : p.entry.agent.status === 'resting' ? ['nap'] : ['mug', 'stand'];
    if (keep && want.includes(p.doing) && p.until !== Infinity) return;
    this.does(p, want[Math.floor(this.rnd() * want.length)]!);
    if (!keep && this.rnd() < 0.35) p.face = p.face > 0 ? -1 : 1;
    p.until = this.t + (p.doing === 'type' ? 9 + this.rnd() * 16 : p.doing === 'nap' || p.doing === 'still' ? 1e9 : 14 + this.rnd() * 20);
  }

  /** everybody is where they belong at once; `all` = false: whoever was just called still comes running */
  settle(all = true): void {
    for (const p of [...this.people.values()]) {
      if (!all && p.called && p.to !== null) continue;
      if (p.leaving) {
        this.people.delete(p.id);
        continue;
      }
      if (p.to !== null) {
        p.x = p.to;
        p.to = null;
        this.live(p);
      }
      p.z = 0;
      p.yaw = this.yawOf(p);
      p.settling = 0;
      poseOf(p.pose, p.doing, p.clock, p.phase, p.k);
    }
  }

  private yawOf(p: Person): number {
    if (p.to !== null) return p.face * (p.slot >= 0 && p.speed <= SPEED.walk ? 0.7 : 1.12);
    if (p.slot >= 0) return 0.34;
    return p.face * (p.doing === 'nap' ? 0.35 : p.doing === 'type' ? 0.6 : 0.3);
  }

  /** `quiet`: reduced motion or focus mode, only whoever needs the user moves */
  step(dt: number, now: number, quiet: boolean): void {
    this.t += dt;
    const mv = Math.min(dt, 0.1);
    if (this.t >= this.shortenAt) {
      this.shortenAt = Infinity;
      if (this.want < this.length) {
        this.length = this.want;
        this.place();
        if (quiet) this.settle(false);
      }
    }
    let strolling = 0;
    for (const p of this.people.values()) if (p.to !== null && p.speed === SPEED.stroll) strolling++;
    for (const p of [...this.people.values()]) {
      if (p.to !== null) {
        const d = p.to - p.x;
        const s = p.speed * mv;
        p.phase += (s / (p.doing === 'run' ? 0.62 : 0.42)) * Math.PI;
        if (Math.abs(d) <= s) {
          p.x = p.to;
          p.to = null;
          if (p.leaving) {
            this.people.delete(p.id);
            continue;
          }
          this.live(p);
        } else p.x += Math.sign(d) * s;
      } else if (this.t >= p.until && !quiet) {
        if (p.hi - p.lo > 0.5 && strolling < 1) {
          strolling++;
          let at = p.lo + (p.hi - p.lo) * this.rnd();
          if (Math.abs(at - p.x) < 0.5) at = p.x - p.lo > p.hi - p.x ? Math.max(p.lo, p.x - 0.8) : Math.min(p.hi, p.x + 0.8);
          this.go(p, at, SPEED.stroll);
        } else {
          p.until = 0;
          this.live(p);
        }
      }
      if (!quiet || needsMe(p.level) || p.to !== null) p.clock += dt;
      const f = 1 - Math.exp(-mv * 11);
      p.yaw += turn(p.yaw, this.yawOf(p)) * f;
      // walking past somebody is done in front of them; a walk within one's own ground stays in line
      const pass = p.to !== null && p.speed !== SPEED.stroll && Math.abs(p.to - p.x) > 0.75;
      p.z += ((pass ? PASS_Z : 0) - p.z) * Math.min(1, mv * 7);
      if (Math.abs(p.z) < 0.004) p.z = 0;
      const want = poseOf(TMP, p.doing, p.clock, p.phase, p.k);
      if (p.settling > this.t) for (let i = 0; i < PROPS.size; i++) p.pose[i]! += (want[i]! - p.pose[i]!) * f;
      else p.pose.set(want);
    }
  }

  /** frames per second this moment is worth; 0 = nothing moves */
  pace(now: number, quiet: boolean, cap: number): number {
    if (this.moving) return cap;
    let fps = 0;
    for (const p of this.people.values()) {
      if (needsMe(p.level)) fps = Math.max(fps, now - p.entry.since > LONG_WAIT ? 2 : 6);
      else if (!quiet && p.doing === 'type') fps = Math.max(fps, 5);
    }
    return Math.min(cap, fps);
  }
  /** seconds until somebody wants to do something else (Infinity: never) */
  next(quiet: boolean): number {
    let at = this.shortenAt;
    if (!quiet) for (const p of this.people.values()) if (p.to === null) at = Math.min(at, p.until);
    return at > 1e8 ? Infinity : Math.max(0, at - this.t);
  }
}

const TMP = new Float32Array(PROPS.size);
