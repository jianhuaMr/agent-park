/**
 * Who is where in the park, and what they are doing (pure). The state always decides: people walk
 * to the place that belongs to their state and take the pose that belongs to it. Nothing here
 * invents activity: only `working` with fresh evidence types, thinks or reads.
 */
import { attentionOf, buildRoster, needsMe, type AttentionLevel, type RosterEntry } from '../../../../../shared/attention';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { hash01, hashString } from '../../core/rng';
import { newPose, poseAt, type Pose, type PoseName, type SeatKind } from '../art/person';
import { residentId, staffIdOfResident } from '../../sim/presence';
import { turn } from '../render/math';
import type { ParkMap, Pt, Spot } from '../world/map';
import { PathFinder } from '../world/path';

/** idle for this long: off for a stroll (before that they stay where they worked) */
export const IDLE_LEAVES_MS = 20_000;
/** a lead stays on the team blanket this long after the last helper left */
const TEAM_HOLD_MS = 15_000;
/** people who show up this soon after the start were here before: no walk in from the gate */
const OPENING_MS = 4000;
/** a request open for longer than this no longer needs a lively picture */
const LONG_WAIT_MS = 120_000;
const SPEED = 1.35;

export interface Actor {
  id: AgentId;
  kind: 'agent' | 'resident' | 'me';
  snap: AgentSnapshot;
  level: AttentionLevel;
  /** the snapshot the level comes from (a helper's, when it needs the user) */
  who: AgentSnapshot;
  helper: boolean;
  x: number;
  z: number;
  yaw: number;
  way: Pt[];
  spot: Spot | null;
  home: Spot | null;
  goal: Spot | null;
  leaving: boolean;
  phase: number;
  k: number;
  pose: Pose;
  settled: boolean;
  /** do-not-disturb etc. are looks, not poses */
  scale: number;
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

export class ParkSim {
  readonly actors = new Map<AgentId, Actor>();
  t = 0;
  roster: RosterEntry[] = [];
  /** widget: main people not shown */
  folded: RosterEntry[] = [];
  private readonly paths: PathFinder;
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

  constructor(readonly map: ParkMap, readonly seed: number) {
    this.paths = new PathFinder(map);
  }

  /** `ready`: the agents are known (the staff list can come first) */
  set(agents: readonly AgentSnapshot[], residents: readonly Resident[], me: Resident | null, now: number, ready = true): void {
    this.agents = agents;
    this.residents = residents;
    this.me = me;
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
    if (from.leaving) from.way = [];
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
        id, kind, snap, level: 'calm', who: snap, helper: false, x: g ? g.outside[0] : 0, z: g ? g.outside[1] : 0, yaw: g ? Math.PI : Math.PI / 4,
        way: [], spot: null, home: null, goal: null, leaving: false, phase: 0, k, pose: newPose(), settled: false, scale: 1
      };
      this.actors.set(id, a);
    }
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
      if (this.me && this.map.me) {
        const a = this.actor(this.me.id, 'me', this.me.snap);
        a.level = 'calm';
        a.who = a.snap;
        a.leaving = false;
        a.home = this.map.me;
        used.add(this.map.me.id);
        goals.set(a, this.map.me);
        seen.add(a.id);
      }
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
        if (a.level === 'waiting' && meHere) this.keep(a, this.map.ask, used, held);
        else if (a.level === 'calm' && !this.teamOf.has(a.id)) {
          if (e.agent.status === 'resting') this.keep(a, this.map.naps, used, held);
          else if (away(e)) this.keep(a, this.map.leisure, used, held);
        }
      }
      for (const r of this.residents) {
        const a = this.actors.get(r.id);
        if (a) this.keep(a, this.map.leisure, used, held);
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
        else if (a.level === 'waiting' && meHere) goal = this.take(this.map.ask, used) ?? place;
        else if (a.level === 'calm' && !team0) {
          if (e.agent.status === 'resting') goal = this.take(this.map.naps, used) ?? place;
          else if (away(e)) goal = this.take(this.map.leisure, used) ?? place;
          else this.replanAt = Math.min(this.replanAt, e.agent.statusSince + IDLE_LEAVES_MS);
        }
        goals.set(a, goal);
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
        goals.set(a, held.has(a) ? a.goal! : (this.take(this.map.leisure, used) ?? this.lawn(a.id, used)));
      }
    }
    for (const a of this.actors.values()) {
      if (seen.has(a.id)) continue;
      if (widget || !this.map.gate || !this.seeded) this.actors.delete(a.id);
      else if (!a.leaving) {
        a.leaving = true;
        a.goal = null;
        a.spot = null;
        a.home = null;
        this.lawnUsed.delete(a.id);
        a.way = [...this.paths.find([a.x, a.z], this.map.gate.inside), this.map.gate.outside];
      }
    }
    for (const [a, goal] of goals) {
      a.scale = (a.helper ? 0.86 : 1) * (widget ? 1.18 : 1);
      if (a.goal === goal) continue;
      a.goal = goal;
      if (!this.seeded || widget || (a.kind === 'me' && !this.meSeen)) this.place(a);
      else {
        a.spot = null;
        a.way = this.paths.find([a.x, a.z], [goal.x, goal.z]);
      }
    }
  }

  private place(a: Actor): void {
    const g = a.goal!;
    a.x = g.x;
    a.z = g.z;
    a.yaw = g.yaw;
    a.way = [];
    a.spot = g;
    poseAt(a.pose, poseFor(a, g.seat), g.seat, this.t, 0, a.k);
    a.settled = true;
  }

  /** everyone where they belong, at once (reduced motion, after a long pause) */
  settle(): void {
    for (const a of [...this.actors.values()]) {
      if (a.leaving) this.actors.delete(a.id);
      else if (a.goal && !a.spot) this.place(a);
    }
  }

  /** whether somebody walks or changes pose right now */
  get moving(): boolean {
    for (const a of this.actors.values()) if (a.way.length || !a.settled) return true;
    return false;
  }
  /** how much moves in place: rest costs no frames, and a request nobody answers for long only a few */
  life(now: number): 'work' | 'slow' | 'none' {
    let life: 'slow' | 'none' = 'none';
    for (const a of this.actors.values()) {
      if (a.level === 'working' || (needsMe(a.level) && now - a.who.statusSince < LONG_WAIT_MS)) return 'work';
      if (needsMe(a.level)) life = 'slow';
    }
    return life;
  }

  /** `calm`: only people who need the user keep moving (focus mode, reduced motion) */
  step(dt: number, now: number, calm: boolean): void {
    if (now >= this.replanAt) this.plan(now);
    this.t += dt;
    for (const a of [...this.actors.values()]) {
      let seat: SeatKind = a.spot?.seat ?? 'stand';
      let name: PoseName;
      if (a.way.length) {
        let left = SPEED * (a.level === 'waiting' ? 1.25 : 1) * dt;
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
        a.phase += dt * 8.2;
        name = 'walk';
        seat = 'stand';
        if (!a.way.length) {
          if (a.leaving) {
            this.actors.delete(a.id);
            continue;
          }
          a.spot = a.goal;
        }
      } else {
        name = poseFor(a, seat);
        if (a.spot) a.yaw += turn(a.yaw, a.spot.yaw) * Math.min(1, dt * 7);
      }
      const still = calm && !needsMe(a.level) && !a.way.length;
      poseAt(this.want, name, seat, still ? a.k * 10 : this.t, a.phase, a.k);
      const f = name === 'walk' ? Math.min(1, dt * 14) : Math.min(1, dt * 8);
      let far = 0;
      for (let i = 0; i < a.pose.length; i++) {
        const d = this.want[i]! - a.pose[i]!;
        a.pose[i] = i === 21 ? this.want[i]! : a.pose[i]! + d * f;
        if (i !== 21) far = Math.max(far, Math.abs(d));
      }
      a.settled = !a.way.length && far < 0.12 && (!a.spot || Math.abs(turn(a.yaw, a.spot.yaw)) < 0.03);
    }
  }
}
