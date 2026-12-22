/**
 * Who is where in the park, and what they are doing (pure). The state always decides: people walk
 * to the place that belongs to their state and take the pose that belongs to it. Nothing here
 * invents activity: only `working` with fresh evidence types, thinks or reads.
 */
import { attentionOf, buildRoster, needsMe, type AttentionLevel, type RosterEntry } from '../../../../../shared/attention';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { hash01, hashString } from '../../core/rng';
import { newPose, P, poseAt, type Pose, type PoseName, type SeatKind } from '../art/person';
import { residentId, staffIdOfResident } from '../../sim/presence';
import { turn } from '../render/math';
import { TO_VIEWER, type ParkMap, type Pt, type Spot } from '../world/map';
import { PathFinder } from '../world/path';
import { habitOf, placesFor, type Habit } from './life';
import { Plays, type Host, type Play } from './plays';
import type { Prop, Stage, Touch, TouchKind } from './stage';

/** idle for this long: off for a stroll (before that they stay where they worked) */
export const IDLE_LEAVES_MS = 20_000;
/** a lead stays on the team blanket this long after the last helper left */
const TEAM_HOLD_MS = 15_000;
/** people who show up this soon after the start were here before: no walk in from the gate */
const OPENING_MS = 4000;
/** a request open for longer than this no longer needs a lively picture */
const LONG_WAIT_MS = 120_000;

export interface Actor {
  id: AgentId;
  kind: 'agent' | 'resident' | 'me';
  snap: AgentSnapshot;
  level: AttentionLevel;
  /** the snapshot the level comes from (a helper's, when it needs the user) */
  who: AgentSnapshot;
  helper: boolean;
  x: number;
  /** above the ground: only while somebody holds them up */
  y: number;
  z: number;
  yaw: number;
  way: Pt[];
  /** the place they are at; null: on the way, or carried */
  spot: Spot | null;
  home: Spot | null;
  /** where their state wants them */
  goal: Spot | null;
  /** where they are going or are: the place of what they play, else `goal` */
  to: Spot | null;
  leaving: boolean;
  phase: number;
  k: number;
  pose: Pose;
  settled: boolean;
  /** do-not-disturb etc. are looks, not poses */
  scale: number;
  /** nothing to do: at a place of their own liking */
  free: boolean;
  habit: Habit;
  /** what they do besides their state, for a while (plays.ts) */
  play: Play | null;
  /** last greeting (epoch ms), and until when it lasts (sim time) */
  waved: number;
  waveTill: number;
  /** next stroll (epoch ms; 0: not known yet), and how many there were */
  strollAt: number;
  rounds: number;
}

export interface Resident {
  id: AgentId;
  snap: AgentSnapshot;
}

/** the pose that says what the state says */
export function poseFor(a: Pick<Actor, 'level' | 'kind' | 'snap'>, seat: SeatKind): PoseName {
  // the user is at the computer; what they do there is never read, so it is never acted out
  if (a.kind === 'me') return 'still';
  switch (a.level) {
    case 'waiting':
    case 'maybeWaiting':
      return 'raise';
    case 'error':
      return 'error';
    case 'delivered':
      return 'hold';
    case 'unconfirmed':
      return 'still';
    case 'working': {
      const act = a.snap.activity;
      if (act === 'thinking' || act === 'planning' || act === 'none') return 'think';
      if (act === 'reading' || act === 'browsing' || act === 'searching') return 'read';
      return 'type';
    }
    default:
      if (a.snap.status === 'resting') return seat === 'stand' ? 'stand' : 'nap';
      return seat === 'stand' ? 'stand' : 'mug';
  }
}

export class ParkSim implements Stage, Host {
  readonly actors = new Map<AgentId, Actor>();
  t = 0;
  roster: RosterEntry[] = [];
  /** widget: main people not shown */
  folded: RosterEntry[] = [];
  readonly paths: PathFinder;
  private readonly plays: Plays;
  private readonly liked = new Map<Habit, Spot[]>();
  private readonly everyLeisure: Spot[];
  private readonly lawnUsed = new Map<AgentId, number>();
  private readonly teamOf = new Map<AgentId, { k: number; until: number }>();
  private seeded = false;
  private openedAt: number | null = null;
  private meSeen = false;
  private readonly want = newPose();
  /** goals must be looked at again at this time (idle people leave) */
  private replanAt = Infinity;
  private agents: readonly AgentSnapshot[] = [];
  /** everybody who is here now */
  private current: ReadonlySet<AgentId> = new Set();
  private residents: readonly Resident[] = [];
  private me: Resident | null = null;
  private now = 0;

  constructor(readonly map: ParkMap, readonly seed: number) {
    this.paths = new PathFinder(map);
    this.plays = new Plays(this);
    this.everyLeisure = [...map.leisure];
  }

  /** `ready`: the agents are known (the staff list can come first) */
  set(agents: readonly AgentSnapshot[], residents: readonly Resident[], me: Resident | null, now: number, ready = true): void {
    this.agents = agents;
    this.residents = residents;
    this.me = me;
    this.now = now;
    if (this.map.kind === 'park') this.plays.pile.sync(agents, now, this.seeded);
    this.plan(now);
    if (me) this.meSeen = true;
    if (!ready) return;
    this.openedAt ??= now;
    if (agents.length || now - this.openedAt > OPENING_MS) this.seeded = true;
  }

  /** a session starts or ends: the same person stays where they are, under the other id */
  private adopt(id: AgentId, staffId: string | null | undefined, current: ReadonlySet<AgentId>): Actor | undefined {
    if (!staffId) return undefined;
    const from = this.actors.get(residentId(staffId)) ?? [...this.actors.values()].find((o) => o.snap.staffId === staffId && !o.helper && !current.has(o.id));
    if (!from || current.has(from.id)) return undefined;
    this.actors.delete(from.id);
    this.lawnUsed.delete(from.id);
    this.teamOf.delete(from.id);
    from.id = id;
    from.home = null;
    from.helper = false;
    if (from.leaving) {
      from.way = [];
      from.to = null;
    }
    from.leaving = false;
    this.actors.set(id, from);
    return from;
  }

  private actor(id: AgentId, kind: Actor['kind'], snap: AgentSnapshot): Actor {
    let a = this.actors.get(id) ?? this.adopt(id, staffIdOfResident(id) ?? snap.staffId, this.current);
    if (!a) {
      const g = this.map.gate;
      const k = hash01(hashString(id), this.seed);
      a = {
        id, kind, snap, level: 'calm', who: snap, helper: false, x: g ? g.outside[0] : 0, y: 0, z: g ? g.outside[1] : 0, yaw: g ? Math.PI : Math.PI / 4,
        way: [], spot: null, home: null, goal: null, to: null, leaving: false, phase: 0, k, pose: newPose(), settled: false, scale: 1,
        free: false, habit: habitOf(snap.staffId ?? id), play: null, waved: -Infinity, waveTill: 0, strollAt: 0, rounds: 0
      };
      this.actors.set(id, a);
    }
    if (snap.staffId !== a.snap.staffId) a.habit = habitOf(snap.staffId ?? id);
    a.snap = snap;
    a.kind = kind;
    return a;
  }

  /** a free place out of a list, never one that belongs to somebody else */
  private keep(a: Actor, list: readonly Spot[], used: Set<string>, held: Set<Actor>): void {
    if (!a.goal || used.has(a.goal.id) || !list.includes(a.goal)) return;
    used.add(a.goal.id);
    held.add(a);
  }
  private take(list: readonly Spot[], used: Set<string>): Spot | null {
    for (const s of list) {
      if (used.has(s.id)) continue;
      used.add(s.id);
      return s;
    }
    return null;
  }
  private lawn(id: AgentId, used: Set<string>): Spot {
    const had = this.lawnUsed.get(id);
    if (had !== undefined && !used.has(`lawn${had}`)) {
      used.add(`lawn${had}`);
      return this.map.lawn(had);
    }
    let i = 0;
    while (used.has(`lawn${i}`) || [...this.lawnUsed].some(([o, n]) => o !== id && n === i && this.actors.has(o))) i++;
    this.lawnUsed.set(id, i);
    used.add(`lawn${i}`);
    return this.map.lawn(i);
  }

  /** the leisure places as this person likes them */
  private likes(a: Actor): readonly Spot[] {
    let l = this.liked.get(a.habit);
    if (!l) this.liked.set(a.habit, (l = placesFor(a.habit, this.map.leisure)));
    return l;
  }

  private plan(now: number): void {
    const widget = this.map.kind === 'widget';
    this.replanAt = Infinity;
    this.roster = buildRoster(this.agents);
    this.current = new Set([...this.roster.flatMap((e) => [e.agent.id, ...e.children.map((c) => c.id)]), ...this.residents.map((r) => r.id)]);
    const seen = new Set<AgentId>();
    const used = new Set<string>();
    const goals = new Map<Actor, Spot>();
    const shown = widget ? this.roster.slice(0, this.map.desks.length) : this.roster;
    this.folded = widget ? this.roster.slice(this.map.desks.length) : [];

    const people: { a: Actor; e: RosterEntry }[] = [];
    for (const e of shown) {
      const a = this.actor(e.agent.id, 'agent', e.agent);
      a.level = e.level;
      a.who = e.urgentChild ?? e.agent;
      a.helper = e.agent.kind === 'subagent';
      a.leaving = false;
      seen.add(a.id);
      people.push({ a, e });
    }
    if (widget) {
      // the few places are given by urgency; whoever is already there keeps the place
      for (const { a } of people) if (a.home && !used.has(a.home.id)) used.add(a.home.id);
      for (const { a } of people) {
        a.home ??= this.take(this.map.desks, used);
        if (a.home) goals.set(a, a.home);
      }
    } else {
      const meHere = this.me !== null && this.map.me !== null;
      const meWalks = this.plays.meAt === 'walk';
      const ask = this.plays.meAt === 'stand' ? this.plays.ring : meWalks ? [] : this.map.ask;
      if (this.me && this.map.me) {
        const a = this.actor(this.me.id, 'me', this.me.snap);
        a.level = 'calm';
        a.who = a.snap;
        a.leaving = false;
        a.home = this.map.me;
        used.add(this.map.me.id);
        goals.set(a, this.plays.mySpot ?? this.map.me);
        seen.add(a.id);
      }
      // while I stand somewhere, nobody sits down on my feet or on those of who waits there
      if (meHere && this.plays.mySpot) for (const s of this.everyLeisure) if ([this.plays.mySpot, ...this.plays.ring].some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5)) used.add(s.id);
      // teams: a person with helpers sits with them on a blanket
      const teamUsed = new Set<number>();
      for (const [id, t] of this.teamOf) {
        const p = people.find((q) => q.a.id === id);
        if (p?.e.children.length) t.until = now + TEAM_HOLD_MS;
        if (!p || t.until <= now) this.teamOf.delete(id);
        else {
          teamUsed.add(t.k);
          if (!p.e.children.length) this.replanAt = Math.min(this.replanAt, t.until);
        }
      }
      for (const { a, e } of people) {
        if (!e.children.length || this.teamOf.has(a.id)) continue;
        const k = this.map.teams.findIndex((_, i) => !teamUsed.has(i));
        if (k < 0) continue;
        teamUsed.add(k);
        this.teamOf.set(a.id, { k, until: now + TEAM_HOLD_MS });
        // the desk is free for somebody else meanwhile
        a.home = null;
      }
      // everybody else keeps the desk they have
      for (const { a } of people) if (a.home && !this.teamOf.has(a.id)) used.add(a.home.id);
      // whoever has a place that still fits their state keeps it: nobody moves because of others
      const held = new Set<Actor>();
      const away = (e: RosterEntry): boolean => now - e.agent.statusSince >= IDLE_LEAVES_MS;
      for (const { a, e } of people) {
        if (a.level === 'waiting' && meHere) {
          // nobody runs after me: they come when I stand still again
          if (meWalks && a.goal?.id.startsWith('ask') && !used.has(a.goal.id)) {
            used.add(a.goal.id);
            held.add(a);
          } else this.keep(a, ask, used, held);
        }
        else if (a.level === 'calm' && !this.teamOf.has(a.id)) {
          if (e.agent.status === 'resting') this.keep(a, this.map.naps, used, held);
          else if (away(e)) this.keep(a, this.everyLeisure, used, held);
        }
      }
      for (const r of this.residents) {
        const a = this.actors.get(r.id);
        if (a) this.keep(a, this.everyLeisure, used, held);
      }
      for (const { a, e } of people) {
        const team = this.teamOf.get(a.id);
        const team0 = team ? this.map.teams[team.k]![0]! : null;
        if (!team0) {
          a.home ??= this.take(this.map.desks, used) ?? this.lawn(a.id, used);
          if (a.home.id.startsWith('lawn')) used.add(a.home.id);
        }
        const place = team0 ?? a.home!;
        let goal = place;
        if (held.has(a)) goal = a.goal!;
        else if (a.level === 'waiting' && meHere) goal = this.take(ask, used) ?? place;
        else if (a.level === 'calm' && !team0) {
          if (e.agent.status === 'resting') goal = this.take(this.map.naps, used) ?? place;
          else if (away(e)) goal = this.take(this.likes(a), used) ?? place;
          else this.replanAt = Math.min(this.replanAt, e.agent.statusSince + IDLE_LEAVES_MS);
        }
        a.free = a.level === 'calm' && !team0 && e.agent.status !== 'resting' && away(e);
        goals.set(a, goal);
        this.plays.flags.sync(a.id, a.snap, a.level === 'calm' ? null : place, this.t);
        const places = team ? this.map.teams[team.k]!.slice(1) : [];
        for (const c of e.children) {
          const h = this.actors.get(c.id);
          if (h) this.keep(h, places, used, held);
        }
        for (const c of e.children) {
          const h = this.actor(c.id, 'agent', c);
          h.level = attentionOf(c);
          h.who = c;
          h.helper = true;
          h.free = false;
          h.leaving = false;
          h.home = null;
          seen.add(h.id);
          goals.set(h, held.has(h) ? h.goal! : (this.take(places, used) ?? this.lawn(h.id, used)));
        }
      }
      for (const r of this.residents) {
        if (seen.has(r.id)) continue;
        const a = this.actor(r.id, 'resident', r.snap);
        a.level = 'calm';
        a.who = r.snap;
        a.leaving = false;
        seen.add(a.id);
        goals.set(a, held.has(a) ? a.goal! : (this.take(this.likes(a), used) ?? this.lawn(a.id, used)));
        a.free = true;
      }
      this.plays.flags.drop((id) => !people.some((p) => p.a.id === id));
    }
    for (const a of this.actors.values()) {
      if (seen.has(a.id)) continue;
      if (widget || !this.map.gate || !this.seeded) {
        this.actors.delete(a.id);
        this.plays.forget(a);
      }
      else if (!a.leaving) {
        a.leaving = true;
        a.goal = null;
        a.spot = null;
        a.home = null;
        a.to = null;
        a.free = false;
        a.way = [];
        this.lawnUsed.delete(a.id);
        // held in the air: they come down first
        this.plays.leaves(a);
        if (!a.play) this.exit(a);
      }
    }
    for (const [a, goal] of goals) {
      a.scale = (a.helper ? 0.86 : 1) * (widget ? 1.18 : 1);
      a.goal = goal;
      if (a.play && !this.plays.fits(a, used)) this.plays.end(a);
      this.head(a);
    }
  }

  // ------------------------------------------------------------------ moving

  myself(): Actor | null {
    const a = this.me && this.actors.get(this.me.id);
    return a && !a.leaving ? a : null;
  }
  replan(): void {
    this.replanAt = 0;
  }
  head(a: Actor): void {
    const to = a.play?.spot ?? a.goal;
    if (!to || a.leaving || this.plays.held?.a === a || a.play?.kind === 'land' || a.play?.kind === 'dust') return;
    if (a.to === to) return;
    a.to = to;
    a.spot = null;
    a.settled = false;
    if (!this.seeded || this.map.kind === 'widget' || (a.kind === 'me' && !this.meSeen)) this.place(a);
    else a.way = this.paths.find([a.x, a.z], [to.x, to.z]);
  }
  exit(a: Actor): void {
    const g = this.map.gate!;
    a.way = [...this.paths.find([a.x, a.z], g.inside), g.outside];
  }

  private place(a: Actor): void {
    const g = a.to!;
    a.x = g.x;
    a.z = g.z;
    a.yaw = g.yaw;
    a.way = [];
    a.spot = g;
    this.plays.arrived(a, this.now);
    if (a.to !== g) return;
    const [name, seat] = this.poseNow(a);
    poseAt(a.pose, name, seat, this.t, 0, a.k);
    a.settled = true;
  }

  /** everyone where they belong, at once (reduced motion, after a long pause) */
  settle(): void {
    this.plays.finish();
    for (let round = 0; round < 3; round++) {
      let again = false;
      for (const a of this.actors.values()) {
        if (this.plays.held?.a === a) continue;
        if (a.leaving) {
          this.actors.delete(a.id);
          this.plays.forget(a);
          continue;
        }
        this.head(a);
        if (!a.to || a.spot) continue;
        this.place(a);
        again = true;
      }
      // I am there: who waits for me comes along
      if (this.replanAt === 0) this.plan(this.now);
      else if (!again) break;
    }
  }

  /** what a standing or sitting person does now */
  private poseNow(a: Actor): [PoseName, SeatKind] {
    const seat = this.plays.held?.a === a ? 'stand' : (a.spot?.seat ?? 'stand');
    const own = this.plays.pose(a, this.now);
    return [own ?? poseFor(a, seat), own === 'waitSit' ? 'ground' : seat];
  }

  /** whether somebody walks or changes pose right now */
  get moving(): boolean {
    if (this.plays.busy) return true;
    for (const a of this.actors.values()) if (a.way.length || !a.settled || a.waveTill > this.t || (a.play && a.play.kind !== 'photo' && a.play.kind !== 'picnic')) return true;
    return false;
  }
  /** how much moves in place: rest costs no frames, and a request nobody answers for long only a few */
  life(now: number): 'work' | 'slow' | 'none' {
    let life: 'slow' | 'none' = 'none';
    for (const a of this.actors.values()) {
      if (a.play?.kind === 'photo') continue;
      if (a.level === 'working' || a.play?.kind === 'picnic' || (needsMe(a.level) && now - a.who.statusSince < LONG_WAIT_MS && !this.plays.sits(a, now))) return 'work';
      if (needsMe(a.level)) life = 'slow';
    }
    return life;
  }

  /** `calm`: only people who need the user keep moving (focus mode, reduced motion) */
  step(dt: number, now: number, calm: boolean): void {
    this.now = now;
    if (!this.seeded && this.openedAt !== null && now - this.openedAt > OPENING_MS) this.seeded = true;
    if (now >= this.replanAt) this.plan(now);
    this.t += dt;
    this.plays.tick(dt, now, calm);
    for (const a of this.actors.values()) {
      let seat: SeatKind;
      let name: PoseName;
      const frozen = this.plays.frozen(a);
      if (!frozen && a.way.length) {
        let left = this.plays.speed(a) * dt;
        a.phase += Math.min(left, 0.2) * (left > 2 * dt ? 5 : 6.1);
        let want = a.yaw;
        while (left > 0 && a.way.length) {
          const [tx, tz] = a.way[0]!;
          const dx = tx - a.x;
          const dz = tz - a.z;
          const d = Math.hypot(dx, dz);
          if (d > 1e-3) want = Math.atan2(dx, dz);
          if (d <= left) {
            a.x = tx;
            a.z = tz;
            left -= d;
            a.way.shift();
          } else {
            a.x += (dx / d) * left;
            a.z += (dz / d) * left;
            left = 0;
          }
        }
        a.yaw += turn(a.yaw, want) * Math.min(1, dt * 9);
        name = this.plays.walkPose(a);
        seat = 'stand';
        if (!a.way.length) {
          if (a.leaving) {
            this.actors.delete(a.id);
            this.plays.forget(a);
            continue;
          }
          a.spot = a.to;
          this.plays.arrived(a, now);
        }
      } else {
        this.plays.progress(a, now);
        [name, seat] = this.poseNow(a);
        if (name === 'wave' && seat === 'stand') a.yaw += this.plays.look(a) * Math.min(1, dt * 7);
        else if (a.spot && !frozen) a.yaw += turn(a.yaw, a.spot.yaw) * Math.min(1, dt * 7);
      }
      const still = calm && !needsMe(a.level) && !a.way.length && !frozen && !a.play;
      poseAt(this.want, name, seat, still ? a.k * 10 : this.t, a.phase, a.k);
      if (name === 'wave') this.want[P.headY] = this.plays.look(a);
      const f = Math.min(1, dt * (name === 'walk' || name === 'carry' || name === 'lifted' || name === 'land' ? 14 : 8));
      let far = 0;
      for (let i = 0; i < a.pose.length; i++) {
        const d = this.want[i]! - a.pose[i]!;
        a.pose[i] = i === P.blink ? this.want[i]! : a.pose[i]! + d * f;
        if (i !== P.blink) far = Math.max(far, Math.abs(d));
      }
      a.settled = !a.way.length && far < 0.12 && (!a.spot || Math.abs(turn(a.yaw, a.spot.yaw)) < 0.03);
    }
  }

  // ------------------------------------------------------------------ Stage (stage.ts)

  props(out: Prop[]): void {
    this.plays.props(out);
  }
  touches(out: Touch[]): void {
    this.plays.touches(out);
  }
  /** the user is already playing: from now on people walk instead of being there */
  private touched(): void {
    if (this.openedAt !== null) this.seeded = true;
  }
  touch(kind: TouchKind, index: number, x: number, z: number): boolean {
    this.touched();
    return this.plays.touch(kind, index, x, z);
  }
  walkMe(x: number, z: number): boolean {
    this.touched();
    return this.plays.walkMe(x, z);
  }
  lift(id: AgentId): boolean {
    return this.plays.lift(id);
  }
  carry(x: number, z: number): void {
    this.plays.carry(x, z);
  }
  drop(): void {
    this.plays.drop();
  }
  play(kind: 'handover' | 'delivery', id: AgentId): boolean {
    return kind === 'handover' ? this.plays.handover(id) : this.plays.delivery(id, this.now);
  }
  gather(on: boolean, yaw = TO_VIEWER): void {
    this.touched();
    // the people of the roster first, then who is here without a session
    const me = this.myself();
    const main = this.roster.map((e) => this.actors.get(e.agent.id));
    const kids = this.roster.flatMap((e) => e.children.map((c) => this.actors.get(c.id)));
    const rest = this.residents.map((r) => this.actors.get(r.id));
    this.plays.gather(on, yaw, [me, ...main, ...kids, ...rest].filter((a): a is Actor => !!a));
  }
  get gathered(): boolean {
    return this.plays.gathered;
  }
  get topFolder(): AgentId | null {
    return this.plays.pile.top;
  }
}
