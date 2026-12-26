/**
 * Who is where in the park, and what they are doing (pure). The state always decides: people walk
 * to the place that belongs to their state and take the pose that belongs to it. Nothing here
 * invents activity: only `working` with fresh evidence types, thinks or reads.
 */
import { attentionOf, buildRoster, needsMe, type AttentionLevel, type RosterEntry } from '../../../../../shared/attention';
import type { CollabBeatKind } from '../../../../../shared/collab';
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { hash01, hashString } from '../../core/rng';
import { newPose, P, poseAt, type Pose, type PoseName, type SeatKind } from '../art/person';
import { signFace, signTint } from '../art/props';
import { residentId, staffIdOfResident } from '../../sim/presence';
import { clamp, turn } from '../render/math';
import { BLANKETS, FADES, GLADE, GLADES, SAPLING_SPOT, signTurn, TO_VIEWER, type ParkMap, type Pt, type Spot } from '../world/map';
import { PathFinder, WAYS_A_STEP } from '../world/path';
import { Feet } from './feet';
import { bend, face, halted, lengthen, pace, TIPTOE, until } from './gait';
import { habitOf, placesFor, type Habit } from './life';
import type { Flight } from './lift';
import { aside, EASY, ROOM, type Body } from './aside';
import { meet } from './meet';
import { moodAfter, type Mood } from './moods';
import { Plays, type Host, type Play } from './plays';
import type { MemoryNote, ParkMemory, PhotoMemory } from '../../../../../shared/parkMemory';
import { PropList } from './props';
import { Recall, type Known } from './recall';
import type { Prop, Sign, Stage, Touch, TouchKind } from './stage';
import { boardEms, boardText, seating, ZONE_HOLD_MS, type Claim, type Member } from './zones';

/** idle for this long: off for a stroll (before that they stay where they worked) */
export const IDLE_LEAVES_MS = 20_000;
/** the same for who has brought their work and waits for nobody to do more: a little longer, one sees who it was */
export const DONE_LEAVES_MS = 60_000;
/** their folder is not on my table yet: looked at again after */
const BRINGS_MS = 5000;
/** a lead stays on the team blanket this long after the last helper left */
const TEAM_HOLD_MS = 15_000;
/** people who show up this soon after the start were here before: no walk in from the gate */
const OPENING_MS = 4000;
/** what the island remembers may come so long after the start (ms): nobody has settled in yet */
const RECALL_MS = 1500;
/** who is here is written down this often (ms) */
const TELL_MS = 1000;
/** a request open for longer than this no longer needs a lively picture */
const LONG_WAIT_MS = 120_000;
/** people come in through the gate one after the other, this far apart (s) */
const GATE_S = 0.6;
/** a session whose person is not known yet waits this long outside: they may be in the park already */
const UNKNOWN_S = 1;
/** … and a helper while others are inside, at work or on the way out: it takes a moment longer until it is known who that is */
const UNKNOWN_HELPER_S = 2.5;
/** the park opens: so long at most (ms) the colleagues are not shown while it is not known who of them is at work … */
const WHO_MS = 2500;
/** … and while there is no session at all: they come a moment after the staff list, or not */
const NOBODY_MS = 500;
/** nobody is given a place this close to where somebody stands */
const FEET = 0.5;
/** no step for this long: nobody watches, and what happens meanwhile is not played afterwards */
const AWAY_MS = 3000;
/** how far a head turns, and the shoulders with it */
const NECK = 1.15;
const WAIST = 0.45;
/** how quickly somebody looks at something, and how quickly they go over into another pose, on the way and in the air faster (1/s) */
const SOFT = 8.6;
const POSE = 17;
const POSE_FAST = 23;
/** … and down onto the grass, and up from it */
const POSE_SLOW = 7;
/** a way turns off as sharply as it does within this far (m) */
const TURNS = 0.3;
/** nobody goes back this far to be on their way again (m) */
const CLOSE = 0.6;
/** so long somebody lets others pass (s), and on the way to a photo everybody waits for */
const PATIENCE_S = 2.5;
const PATIENCE_PHOTO_S = 0.25;
/** whoever walks looks ahead this often (s) */
const LOOKS_S = 0.1;
/** who comes in is there after this long (s) */
const WASH_IN_S = 0.7;
/** a project's board comes and goes in this time (s) */
const SIGN_S = 0.35;
/** who calls for the user moves a hand by this much (m), and is where they belong all the same: no more pictures for it than for work */
const CALLS = 0.5;
/** nobody watches any more: after so long (s) everybody stops where they are, and after so long nothing moves at all */
const HALT_S = 1.6;
export const REST_S = 2.8;
/** … nor after this long by the clock: at rest hardly any sim time passes */
const REST_MS = 3000;
/** … where a picture comes only once a second: sooner by so much, or the last ones would be late (s) */
const RARE_S = 1.2;
/** the pointer moved over the picture within this time: somebody watches closely */
export const ATTENDED_MS = 30_000;

/** how far somebody still has to go (m) */
function length(a: Actor): number {
  let [far, x, z] = [0, a.x, a.z];
  for (const p of a.way) {
    far += Math.hypot(p[0] - x, p[1] - z);
    [x, z] = p;
  }
  return far;
}

/** a project's board: the foot of its post */
interface Board {
  x: number;
  y: number;
  z: number;
  scale: number;
  text: string;
  /** sim time it came, and since when it goes; null: it stays */
  at: number;
  off: number | null;
  /** where it stands again once it is gone; null: nowhere */
  to: Place | null;
}
type Place = Pick<Board, 'x' | 'y' | 'z' | 'scale' | 'text'>;

/** the live moments that are played, by the record's own kind (src/shared/collab.ts) */
const MOMENTS: Readonly<Partial<Record<CollabBeatKind, (p: Plays, id: AgentId) => boolean>>> = {
  handover: (p, id) => p.handover(id),
  delivery: (p, id) => p.delivery(id)
};
/** which person this is, when that is known */
const personOf = (a: Actor): string | null | undefined => staffIdOfResident(a.id) ?? a.snap.staffId;

export interface Actor {
  id: AgentId;
  kind: 'agent' | 'resident' | 'me';
  snap: AgentSnapshot;
  level: AttentionLevel;
  /** the snapshot the level comes from (a helper's, when it needs the user) */
  who: AgentSnapshot;
  /**
   * since when that is so (epoch ms): `who.statusSince`, unless the clock was set back since then.
   * `began` is the time as the snapshot has it
   */
  since: number;
  began: number;
  helper: boolean;
  /** not through the gate yet, or the park just opens: not drawn, named or picked */
  outside: boolean;
  /** outside since this sim time */
  from: number;
  x: number;
  /** above the ground: only while `air` */
  y: number;
  z: number;
  yaw: number;
  way: Pt[];
  /** the points of it where it goes sharply elsewhere, because they were sent there meanwhile, and how fast they are there at most */
  bends: { at: Pt; v: number }[];
  /** they do not set out before this (sim time) */
  hold: number;
  /** they let somebody pass: until then (sim time), and for how long already on this way (s) */
  easy: number;
  /** they look ahead again then (sim time) */
  minds: number;
  waited: number;
  /** the way has to be found yet (a few people at a time): until then they go on along the one they are on */
  seek: boolean;
  /** how fast they walk (m/s) and turn (rad/s) right now */
  v: number;
  w: number;
  /** they took a step in the simulation step before: the walking pose goes on from there */
  gait: boolean;
  feet: Feet;
  /** how fast each part of the pose changes, on top of what the pose itself does with time (per second) */
  drift: Float32Array;
  /** how far they look at a point, on top of the pose: head up and down, head and shoulders to the side */
  look: Float32Array;
  /** the place they are at; null: on the way, or carried */
  spot: Spot | null;
  home: Spot | null;
  /** where their state wants them */
  goal: Spot | null;
  /** where they are going or are: the place of what they play, else `goal` */
  to: Spot | null;
  /** in the hand, or on the way down from it */
  air: Flight | null;
  leaving: boolean;
  phase: number;
  k: number;
  pose: Pose;
  settled: boolean;
  /** do-not-disturb etc. are looks, not poses */
  scale: number;
  /** (v0.1.2) 0 = there … 1 = washed out to the paper: on the way in and out */
  wash: number;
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
      return 'raise';
    // nobody knows for certain: a hand is up, but nobody calls
    case 'maybeWaiting':
      return 'mayAsk';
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
  readonly plays: Plays;
  private readonly recall: Recall;
  /** who is here was written down then (epoch ms) */
  private toldAt = -Infinity;
  /** the user has done something here already */
  private hands = false;
  private readonly liked = new Map<Habit, Spot[]>();
  private readonly everyLeisure: Spot[];
  private readonly lawnUsed = new Map<AgentId, number>();
  private readonly teamOf = new Map<AgentId, { k: number; until: number }>();
  /** the last place at a table of everybody, by person (`staffId`), else by session: it stays theirs while it is free */
  private readonly desks = new Map<string, Spot>();
  /** … and the place of the project it was given under (zones.ts) */
  private readonly under = new Map<string, number>();
  /** which project works where */
  private claims = new Map<string, Claim>();
  /** the place a project had before it gave it up */
  private readonly formerly = new Map<string, number>();
  private readonly zoneSeats: string[][];
  private readonly seatOf = new Map<string, Spot>();
  private readonly boards = new Map<string, Board>();
  private readonly boardList = new PropList();
  private readonly signPool: Sign[] = [];
  /** the place a project had the last time, by its key: the id of a `Zone` (the island remembers: recall.ts) */
  preferZone: (project: string) => string | undefined = (project) => this.recall.zoneOf(project);
  /** whether somebody is here for the first time: they look around for longer under the arch (the island remembers) */
  newcomer: (id: AgentId, staffId: string | null | undefined) => boolean = (_, staffId) => this.recall.newcomer(staffId);
  /** nobody comes through the gate before this sim time */
  private gateAt = 0;
  /** where people stand for a while besides the places of the map (while planning) */
  private feet: readonly { x: number; z: number }[] = [];
  /** … and where somebody is for their own pleasure: only who is free keeps off */
  private soft: readonly { x: number; z: number }[] = [];
  private seeded = false;
  /** the colleagues without a session have not been shown yet */
  private early: boolean;
  /** … since when there are any (epoch ms) */
  private earlyAt: number | null = null;
  /** they are kept back, or are in place from now on */
  private colleagues: 'back' | 'now' | null = null;
  /** how many have walked out who turned out to be nobody */
  private strangers = 0;
  private openedAt: number | null = null;
  /** when the last step was (epoch ms) */
  private steppedAt: number | null = null;
  private meSeen = false;
  private readonly want = newPose();
  /** the walking pose wanted now, as it was one step ago */
  private readonly from = newPose();
  /** goals must be looked at again at this time (idle people leave) */
  private replanAt = Infinity;
  private agents: readonly AgentSnapshot[] = [];
  private residents: readonly Resident[] = [];
  private me: Resident | null = null;
  private now = 0;

  constructor(readonly map: ParkMap, readonly seed: number) {
    this.paths = new PathFinder(map);
    this.plays = new Plays(this);
    this.everyLeisure = [...map.leisure];
    this.zoneSeats = map.zones.map((z) => z.seats.map((q) => q.id));
    for (const z of map.zones) for (const q of z.seats) this.seatOf.set(q.id, q);
    this.early = map.kind === 'park';
    this.recall = new Recall([...this.seatOf.values()].filter((s) => s.seat === 'table'), map.kind === 'park');
  }

  /** `ready`: the agents are known (the staff list can come first) */
  set(agents: readonly AgentSnapshot[], residents: readonly Resident[], me: Resident | null, now: number, ready = true): void {
    this.agents = agents;
    this.residents = residents;
    this.me = me;
    this.clock(now);
    if (this.map.kind === 'park') this.plays.pile.sync(agents, now, this.watched(now) ? this.openedAt : null);
    if (ready) this.openedAt ??= now;
    this.plan(now);
    // nobody watches: what the states say now is there at once, as after a long pause
    if (this.asleep) this.settle();
    this.plays.flags.work(false);
    if (me) this.meSeen = true;
    if (ready && (agents.length || now - this.openedAt! > OPENING_MS)) this.seeded = true;
  }

  /**
   * The park opens: a colleague at rest on a bench may be the one who sits at work, only that is not
   * known yet. So they are shown when it is, in place and all at once, and nobody is seen twice.
   */
  private opening(now: number): 'back' | 'now' | null {
    if (!this.early) return null;
    // colleagues who come this late were not here when it opened
    if (this.earlyAt === null && this.openedAt !== null && now - this.openedAt > OPENING_MS) this.early = false;
    if (!this.early || !this.residents.length) return null;
    this.earlyAt ??= now;
    const some = this.openedAt === null || this.agents.some((a) => a.kind !== 'subagent' && a.status !== 'offline' && !a.staffId);
    const till = this.earlyAt + (some ? WHO_MS : this.agents.length ? 0 : NOBODY_MS);
    if (now < till) {
      this.replanAt = Math.min(this.replanAt, till);
      return 'back';
    }
    this.early = false;
    return 'now';
  }
  /** a colleague who is not shown yet, because the park just opens */
  private kept(a: Actor): boolean {
    return this.colleagues === 'back' && a.kind === 'resident' && a.outside;
  }

  /** the park is open, and somebody looks at it */
  private watched(now: number): boolean {
    return this.seeded && now - (this.steppedAt ?? now) <= AWAY_MS;
  }
  /** the clock of the computer was set back: whatever was to happen in a minute still happens in a minute */
  private clock(now: number): void {
    const back = this.now - now;
    if (back > 0) {
      this.plays.shift(back);
      this.replanAt -= back;
      if (this.openedAt !== null) this.openedAt -= back;
      if (this.steppedAt !== null) this.steppedAt -= back;
      if (this.earlyAt !== null) this.earlyAt -= back;
      for (const t of this.teamOf.values()) t.until -= back;
      for (const c of this.claims.values()) if (c.emptyAt !== null) c.emptyAt -= back;
      this.attendedAt -= back;
      this.toldAt -= back;
      this.recall.shift(back);
      if (this.watchedAt !== null) this.watchedAt -= back;
      for (const a of this.actors.values()) a.since -= back;
    }
    this.now = now;
    this.watchedAt ??= now;
  }

  /**
   * One person is one actor, whatever their sessions do. `here` = the ids of everybody who is to be in
   * the park, and which person each is. Who is there already under another id, or on the way out, goes on
   * from where they are; the one who had that id until now goes on as themselves. Somebody without a
   * known person who turns out to be one of those here becomes them: whoever came in for them turns
   * around and walks out, nobody vanishes from the picture.
   */
  private identify(here: ReadonlyMap<AgentId, string | null | undefined>): void {
    const body = new Map<string, Actor>();
    for (const a of this.actors.values()) {
      const p = personOf(a);
      if (p && (!body.has(p) || here.get(a.id) === p)) body.set(p, a);
    }
    const ids = new Map<Actor, AgentId>();
    for (const [id, p] of here) {
      const b = p ? body.get(p) : undefined;
      const now = this.actors.get(id);
      // two sessions may say for a moment that they are the same person: each stays who it is
      if (!b || b === now || (now && personOf(now) === p) || here.get(b.id) === p || ids.has(b)) continue;
      // whoever is in the hand stays in it, and nobody vanishes for somebody who is not even inside
      if (now && !personOf(now) && (this.plays.held?.a === now || (b.outside && !now.outside))) this.gone(b);
      else ids.set(b, id);
    }
    if (!ids.size) return;

    const homes = new Map<Actor, Spot | null>();
    for (const [b, id] of [...ids]) {
      const was = this.actors.get(id);
      if (!was || ids.has(was)) continue;
      const p = personOf(was);
      if (p && !this.actors.has(residentId(p))) {
        ids.set(was, residentId(p));
        continue;
      }
      // they were this person all along: the seat they took is theirs
      if (!p) homes.set(b, was.home);
      this.desks.delete(id);
      this.plays.instead(was, b);
      if (was.outside) this.actors.delete(id);
      else {
        // nothing to say any more: that is said by who they turned out to be
        this.says(was, 'calm', was.snap);
        ids.set(was, `gone:${++this.strangers}`);
      }
    }
    const lawn = new Map<AgentId, number>();
    for (const [b, id] of ids) {
      const n = this.lawnUsed.get(homes.has(b) ? id : b.id);
      if (n !== undefined && here.has(id) && (b.helper || homes.has(b))) lawn.set(id, n);
    }
    for (const [b, id] of ids) {
      this.actors.delete(b.id);
      if (!here.has(b.id)) this.teamOf.delete(b.id);
      this.lawnUsed.delete(b.id);
      this.lawnUsed.delete(id);
    }
    for (const [id, n] of lawn) this.lawnUsed.set(id, n);
    this.plays.rename(new Map([...ids].map(([b, id]) => [b.id, id])));
    for (const [b, id] of ids) {
      b.id = id;
      b.home = homes.get(b) ?? null;
      if (b.leaving) {
        b.to = null;
        b.leaving = false;
      }
      this.actors.set(id, b);
    }
    this.plays.aim();
  }

  private actor(id: AgentId, kind: Actor['kind'], snap: AgentSnapshot): Actor {
    let a = this.actors.get(id);
    if (!a) {
      const g = this.map.gate;
      const k = hash01(hashString(id), this.seed);
      a = {
        id, kind, snap, level: 'calm', who: snap, since: 0, began: NaN, helper: false, outside: g !== null, from: this.t, x: g ? g.outside[0] : 0, y: 0, z: g ? g.outside[1] : 0, yaw: g ? Math.PI : Math.PI / 4,
        way: [], bends: [], hold: 0, easy: 0, minds: 0, waited: 0, seek: false, v: 0, w: 0, gait: false, feet: new Feet(), drift: newPose(), look: new Float32Array(3), spot: null, home: null, goal: null, to: null, air: null, leaving: false, phase: 0, k, pose: newPose(), settled: false, scale: 1, wash: 0,
        free: false, habit: habitOf(snap.staffId ?? id), play: null, waved: -Infinity, waveTill: 0, strollAt: 0, rounds: 0
      };
      this.actors.set(id, a);
    }
    if (snap.staffId !== a.snap.staffId) a.habit = habitOf(snap.staffId ?? id);
    a.snap = snap;
    a.kind = kind;
    return a;
  }

  /** what they have to say, because of whom, and since when */
  private says(a: Actor, level: AttentionLevel, who: AgentSnapshot): void {
    a.level = level;
    a.who = who;
    if (a.began === who.statusSince) return;
    a.began = who.statusSince;
    // a time to come: from before the clock was set back, so long ago
    a.since = a.began > this.now + 5000 ? -Infinity : a.began;
  }

  /** out of the park */
  private gone(a: Actor): void {
    this.actors.delete(a.id);
    this.lawnUsed.delete(a.id);
    if (!a.snap.staffId) {
      this.desks.delete(a.id);
      this.under.delete(a.id);
    }
    this.plays.forget(a);
  }

  /** the place they have already */
  private keep(a: Actor, list: readonly Spot[], used: Set<string>, held: Set<Actor>): void {
    if (!a.goal || used.has(a.goal.id) || !list.includes(a.goal)) return;
    used.add(a.goal.id);
    held.add(a);
  }
  private onSoft(s: { x: number; z: number }): boolean {
    return this.soft.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < FEET);
  }
  private onFeet(s: { x: number; z: number }): boolean {
    for (const q of this.feet) if (Math.hypot(q.x - s.x, q.z - s.z) < FEET) return true;
    return false;
  }
  /** the row of flags of this seat would come up through somebody who stands there for a while */
  private rowOnFeet(seat: Spot): boolean {
    return this.feet.some((q) => this.plays.flags.crosses(seat, q.x, q.z));
  }
  /** a free place out of a list, never one that belongs to somebody else; `last`: rather not these; `free`: also not where somebody spends a while */
  private take(list: readonly Spot[], used: Set<string>, last?: ReadonlySet<string>, free = false): Spot | null {
    let some: Spot | null = null;
    for (const s of list) {
      if (used.has(s.id) || this.onFeet(s) || (free && this.onSoft(s))) continue;
      if (last?.has(s.id)) {
        some ??= s;
        continue;
      }
      some = s;
      break;
    }
    if (some) used.add(some.id);
    return some;
  }
  /** somebody else on the lawn has place `n` */
  private onLawn(n: number, but: AgentId): boolean {
    for (const [o, k] of this.lawnUsed) if (k === n && o !== but && this.actors.has(o)) return true;
    return false;
  }
  private lawn(id: AgentId, used: Set<string>): Spot {
    const had = this.lawnUsed.get(id);
    if (had !== undefined && !used.has(`lawn${had}`)) {
      const s = this.map.lawn(had);
      // who is there already stays; who was there before may find somebody on it
      if (this.actors.get(id)?.goal === s || !this.onFeet(s)) {
        used.add(s.id);
        return s;
      }
    }
    let i = 0;
    // not on a patch a project may come to, and not where the flags would come up through somebody
    const kept = (q: Spot): boolean => GLADES.some((g) => Math.hypot(g[0] - q.x, g[1] - q.z) < GLADE) || (this.feet.length > 0 && this.rowOnFeet(q));
    while (used.has(`lawn${i}`) || this.onLawn(i, id) || this.onFeet(this.map.lawn(i)) || this.onSoft(this.map.lawn(i)) || (this.map.kind === 'park' && i < 200 && kept(this.map.lawn(i)))) i++;
    this.lawnUsed.set(id, i);
    used.add(`lawn${i}`);
    return this.map.lawn(i);
  }

  /**
   * Nothing to do for a while already. Also who has finished, once the folder lies on my table: that nobody has
   * looked at it yet is what that folder says, and the number at the top; nothing changes in what they are. (Not on the second screen, nor the widget)
   */
  private spare(a: Actor, snap: AgentSnapshot, now: number): boolean {
    if (a.level === 'calm') return snap.status === 'resting' || now - a.since >= IDLE_LEAVES_MS;
    return a.level === 'delivered' && this.plays.handedOver(a) && now - a.since >= DONE_LEAVES_MS;
  }
  private static deskKey(a: Actor): string {
    return a.snap.staffId ?? a.id;
  }
  /**
   * The people of one project sit together (zones.ts). Everybody keeps the seat they have while it is in their
   * project's place; else they get the one they had before, if it is free. The others keep off the rest of those
   * while there is room, and off the seats whose flags would come up through somebody
   */
  private seats(people: readonly { a: Actor; e: RosterEntry }[], used: Set<string>, now: number): void {
    const spare = new Set<string>();
    for (const r of this.residents) {
      const s = this.desks.get(staffIdOfResident(r.id) ?? r.id);
      if (s) spare.add(s.id);
    }
    // where somebody's things are, whether they are here or not
    for (const id of this.recall.kept) spare.add(id);
    const members: Member[] = [];
    for (const { a, e } of people) {
      const key = ParkSim.deskKey(a);
      const had = this.desks.get(key);
      const lead = this.teamOf.has(a.id);
      if (lead && had) spare.add(had.id);
      const idle = this.spare(a, e.agent, now);
      const lawn = a.home?.id.startsWith('lawn') === true;
      members.push({ id: a.id, project: a.snap.project.key, active: !idle, sits: !lead, seat: a.home && !lawn ? a.home.id : null, under: a.home ? this.under.get(key) : undefined, liked: had && !had.id.startsWith('lawn') ? had.id : null });
    }
    if (this.feet.length) for (const z of this.map.zones) for (const s of z.seats) if (this.rowOnFeet(s)) spare.add(s.id);
    const liking = (project: string): number | undefined => {
      const id = this.preferZone(project);
      const k = id === undefined ? -1 : this.map.zones.findIndex((z) => z.id === id);
      if (k >= 0) return k;
      return this.formerly.get(project);
    };
    const plan = seating(this.claims, members, now, { zones: this.zoneSeats, prefer: liking, blocked: (id) => used.has(id) || this.onFeet(this.seatOf.get(id)!), spare });
    for (const [key, c] of this.claims) if (!plan.claims.has(key) && c.zone >= 0) this.formerly.set(key, c.zone);
    this.claims = plan.claims;
    for (const c of plan.claims.values()) if (c.emptyAt !== null) this.replanAt = Math.min(this.replanAt, c.emptyAt + ZONE_HOLD_MS);
    for (const { a } of people) {
      const s = plan.seats.get(a.id);
      if (!s) continue;
      const key = ParkSim.deskKey(a);
      if (s.seat) a.home = this.seatOf.get(s.seat)!;
      else {
        // the place on the lawn they had before, if nobody has it
        const had = this.desks.get(key);
        const n = had?.id.startsWith('lawn') ? Number(had.id.slice(4)) : -1;
        if (n >= 0 && !this.lawnUsed.has(a.id) && !this.onLawn(n, a.id)) this.lawnUsed.set(a.id, n);
        a.home = this.lawn(a.id, used);
      }
      used.add(a.home.id);
      this.under.set(key, s.under);
      this.desks.set(key, a.home);
    }
  }

  /** a board for every project that has people here: at its place, else beside the blanket of its lead */
  private posts(people: readonly { a: Actor }[]): void {
    this.posted = people;
    this.reboard();
  }
  private posted: readonly { a: Actor }[] = [];
  private reboard(): void {
    const people = this.posted;
    const want = new Map<string, Place>();
    for (const lead of [false, true]) {
      for (const { a } of people) {
        const { key, name } = a.snap.project;
        if (!name || want.has(key)) continue;
        const team = this.teamOf.get(a.id);
        if (lead !== (team !== undefined)) continue;
        const zone = this.claims.get(key)?.zone;
        if (team) {
          const b = BLANKETS[team.k]!;
          const at = Math.PI * 1.25 + 0.5;
          want.set(key, { x: b.x + Math.sin(at) * 1.42, y: 0, z: b.z + Math.cos(at) * 1.42, scale: 1, text: name });
        } else if (zone === undefined) continue;
        else if (zone >= 0) want.set(key, { ...this.signAt(zone), text: name });
        // no place was left: beside the first of them on the lawn
        else if (a.home) want.set(key, { x: a.home.x + Math.cos(a.home.yaw) * 0.55, y: 0, z: a.home.z - Math.sin(a.home.yaw) * 0.55, scale: 1, text: name });
      }
    }
    for (const [key, b] of this.boards) {
      const w = want.get(key) ?? null;
      want.delete(key);
      if (w && w.x === b.x && w.z === b.z && b.off === null) b.text = w.text;
      else if (w && w.x === b.x && w.z === b.z) {
        // it was on its way out, and belongs here after all: back from as far as it was
        b.at = this.t - SIGN_S * (1 - this.bare(b));
        b.off = b.to = null;
        b.text = w.text;
      } else {
        b.off ??= this.t;
        b.to = w;
      }
    }
    for (const [key, w] of want) this.boards.set(key, { ...w, at: this.t, off: null, to: null });
    // the park opens: they stand there
    if (!this.seeded) this.repost(true);
  }
  /** which place the board of each zone has, as the island is turned (`signTurn`) */
  private readonly turned = new Map<number, number>();
  private signAt(zone: number): { x: number; y: number; z: number; scale: number } {
    const z = this.map.zones[zone]!;
    const t = z.turned[this.turned.get(zone) ?? -1];
    return t ? { ...z.sign, x: t.x, z: t.z } : z.sign;
  }
  /** the island is turned this far now (rad): a board nobody could read from there goes to the other side; `now`: at once */
  face(yaw: number, now = false): void {
    // (who turns to whoever looks has to know as well)
    this.plays.viewer = yaw + TO_VIEWER;
    let other = false;
    this.map.zones.forEach((z, k) => {
      const had = this.turned.get(k) ?? -1;
      const is = signTurn(z, yaw, had);
      if (is !== had) this.turned.set(k, is), (other = true);
    });
    if (!other) return;
    this.reboard();
    if (now) this.repost(true);
  }
  /** boards that are gone stand where they belong now, or are no more; `now`: without the time it takes */
  private repost(now = false): void {
    for (const [key, b] of this.boards) {
      if (now) b.at = -Infinity;
      if (b.off === null || (!now && this.t - b.off < SIGN_S)) continue;
      if (b.to) Object.assign(b, b.to, { at: now ? -Infinity : this.t, off: null, to: null });
      else this.boards.delete(key);
    }
  }
  private get posting(): boolean {
    for (const b of this.boards.values()) if (b.off !== null || this.t - b.at < SIGN_S) return true;
    return false;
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
    this.colleagues = this.opening(now);
    this.roster = buildRoster(this.agents);
    const seen = new Set<AgentId>();
    const used = new Set<string>();
    const goals = new Map<Actor, Spot>();
    const shown = widget ? this.roster.slice(0, this.map.desks.length) : this.roster;
    this.folded = widget ? this.roster.slice(this.map.desks.length) : [];

    const here = new Map<AgentId, string | null | undefined>();
    for (const e of shown) for (const s of widget ? [e.agent] : [e.agent, ...e.children]) here.set(s.id, s.staffId);
    if (!widget) for (const r of this.residents) here.set(r.id, staffIdOfResident(r.id) ?? r.snap.staffId);
    this.identify(here);

    const people: { a: Actor; e: RosterEntry }[] = [];
    const moods: [Actor, Mood][] = [];
    for (const e of shown) {
      const was = this.actors.get(e.agent.id)?.snap;
      const a = this.actor(e.agent.id, 'agent', e.agent);
      this.says(a, e.level, e.urgentChild ?? e.agent);
      const mood = was && this.watched(now) && was.id === e.agent.id ? moodAfter(was, e.agent) : null;
      if (mood) moods.push([a, mood]);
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
        this.says(a, 'calm', a.snap);
        a.leaving = false;
        a.home = this.map.me;
        used.add(this.map.me.id);
        goals.set(a, this.plays.mySpot ?? this.map.me);
        seen.add(a.id);
      }
      // while I stand somewhere, nobody sits down on my feet or on those of who waits there (or stands for the photo)
      this.feet = this.plays.feet();
      this.soft = this.plays.soft();
      // teams: a person with helpers sits with them on a blanket
      const teamUsed = new Set<number>();
      for (const [id, t] of this.teamOf) {
        const p = people.find((q) => q.a.id === id);
        // it counts from the moment the last helper is gone
        if (p?.e.children.length) t.until = Infinity;
        else if (t.until === Infinity) t.until = now + TEAM_HOLD_MS;
        if (!p || t.until <= now) this.teamOf.delete(id);
        else {
          teamUsed.add(t.k);
          if (!p.e.children.length) this.replanAt = Math.min(this.replanAt, t.until);
        }
      }
      for (const { a, e } of people) {
        if (!e.children.length || this.teamOf.has(a.id)) continue;
        const free = (t: readonly Spot[], i: number): boolean => !teamUsed.has(i) && !t.some((s) => this.onFeet(s));
        // rather not where others have a picnic, but when there is no other they make room
        let k = this.map.teams.findIndex((t, i) => free(t, i) && !this.rowOnFeet(t[0]!) && !t.some((s) => this.onSoft(s)));
        if (k < 0) k = this.map.teams.findIndex((t, i) => free(t, i) && !this.rowOnFeet(t[0]!));
        if (k < 0) k = this.map.teams.findIndex(free);
        if (k < 0) continue;
        teamUsed.add(k);
        this.teamOf.set(a.id, { k, until: Infinity });
        // the desk is free for somebody else meanwhile
        a.home = null;
      }
      this.seats(people, used, now);
      // whoever has a place that still fits their state keeps it: nobody moves because of others
      const held = new Set<Actor>();
      for (const { a, e } of people) {
        if (a.level === 'waiting' && meHere) {
          // nobody runs after me: they come when I stand still again
          if (meWalks && a.goal?.id.startsWith('ask') && !used.has(a.goal.id)) {
            used.add(a.goal.id);
            held.add(a);
          } else this.keep(a, ask, used, held);
        }
        else if (!this.teamOf.has(a.id) && this.spare(a, e.agent, now)) this.keep(a, e.agent.status === 'resting' ? this.map.naps : this.everyLeisure, used, held);
      }
      for (const r of this.residents) {
        const a = this.actors.get(r.id);
        if (a) this.keep(a, this.everyLeisure, used, held);
      }
      for (const { a, e } of people) {
        const team = this.teamOf.get(a.id);
        const team0 = team ? this.map.teams[team.k]![0]! : null;
        // the lead's place is taken like any other: no guest of a picnic stays on it
        if (team0) used.add(team0.id);
        const place = team0 ?? a.home!;
        let goal = place;
        if (held.has(a)) goal = a.goal!;
        else if (a.level === 'waiting' && meHere) {
          // the places around me are made for this
          const free = ask.find((s) => !used.has(s.id));
          if (free) used.add((goal = free).id);
        }
        else if (!team0) {
          if (this.spare(a, e.agent, now)) goal = this.take(e.agent.status === 'resting' ? this.map.naps : this.likes(a), used, undefined, true) ?? place;
          else if (a.level === 'calm') this.replanAt = Math.min(this.replanAt, a.since + IDLE_LEAVES_MS);
          else if (a.level === 'delivered' && this.plays.pastimes.wide) this.replanAt = Math.min(this.replanAt, Math.max(a.since + DONE_LEAVES_MS, now + BRINGS_MS));
        }
        // whoever has had nothing to do for long naps between two things; they do not sleep until something comes
        // (the second screen has nothing but strolls for them: there they rest)
        a.free = !team0 && this.spare(a, e.agent, now) && (e.agent.status !== 'resting' || this.plays.pastimes.wide);
        goals.set(a, goal);
        this.plays.flags.sync(a.id, a.snap, a.level === 'calm' || a.free ? null : place, this.t);
        const places = team ? this.map.teams[team.k]!.slice(1) : [];
        for (const c of e.children) this.keep(this.actor(c.id, 'agent', c), places, used, held);
        for (const c of e.children) {
          const h = this.actors.get(c.id)!;
          this.says(h, attentionOf(c), c);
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
        this.says(a, 'calm', r.snap);
        a.leaving = false;
        seen.add(a.id);
        goals.set(a, held.has(a) ? a.goal! : (this.take(this.likes(a), used, undefined, true) ?? this.lawn(a.id, used)));
        a.free = true;
      }
      this.plays.flags.drop((id) => !people.some((p) => p.a.id === id));
      this.posts(people);
    }
    for (const a of this.actors.values()) {
      if (seen.has(a.id)) continue;
      if (widget || !this.map.gate || !this.seeded || a.outside) this.gone(a);
      else if (!a.leaving) {
        a.leaving = true;
        a.goal = null;
        a.spot = null;
        a.home = null;
        a.to = null;
        a.free = false;
        this.lawnUsed.delete(a.id);
        // held in the air: they come down first
        this.plays.leaves(a);
        if (!a.play && !a.air && !this.plays.farewell(a)) this.exit(a);
      }
    }
    for (const [a, goal] of goals) {
      a.scale = (a.helper ? 0.86 : 1) * (widget ? 1.18 : 1);
      a.goal = goal;
      if (a.play && !this.plays.fits(a, used)) this.plays.stop(a);
      // the state has something to say: no more greeting
      if (!this.plays.idle(a) || a.snap.status === 'resting') a.waveTill = 0;
      this.head(a);
    }
    for (const [a, mood] of moods) this.plays.feel(a, mood);
    this.admit();
  }

  // ------------------------------------------------------------------ the gate

  /** lets the next one in: whoever comes together does not walk in as one. Me first, then who needs me, then in turn */
  private admit(): void {
    if (this.t < this.gateAt) return;
    const rank = (a: Actor): number => (a.kind === 'me' ? 0 : needsMe(a.level) ? 1 : 2);
    let next: Actor | null = null;
    for (const a of this.actors.values()) if (a.outside && !this.kept(a) && !this.unknown(a) && (!next || rank(a) < rank(next))) next = a;
    if (!next) return;
    // one at a time under the arch
    for (const a of this.actors.values()) if (!a.outside && (a.play?.kind === 'arrive' || a.to?.id === 'arch')) return;
    next.outside = false;
    next.wash = 1;
    // on their feet from the first picture on
    poseAt(next.pose, 'stand', 'stand', this.t, 0, next.k);
    this.gateAt = this.t + GATE_S;
    this.plays.arrive(next, this.newcomer(next.id, personOf(next)));
    const friends = next.kind === 'me' ? null : this.recall.missed(personOf(next), this.now);
    if (friends) this.plays.reunions.add(next, friends, this.now);
  }
  /** they may be somebody who is inside, and it will be known in a moment: they do not come in before that */
  private unknown(a: Actor): boolean {
    if (a.kind !== 'agent' || a.snap.staffId) return false;
    const since = this.t - a.from;
    if (a.snap.kind !== 'subagent') return since < UNKNOWN_S;
    if (since < UNKNOWN_HELPER_S) for (const o of this.actors.values()) if (o.helper && !o.outside) return true;
    return false;
  }
  queued(a: Actor): number {
    let n = 0;
    for (const o of this.actors.values()) {
      if (o.outside && !this.kept(o)) n++;
      if (o === a) break;
    }
    return n;
  }

  // ------------------------------------------------------------------ moving

  myself(): Actor | null {
    const a = this.me && this.actors.get(this.me.id);
    return a && !a.leaving ? a : null;
  }
  replan(): void {
    this.replanAt = 0;
  }
  own(a: Actor): Spot | null {
    const team = this.teamOf.get(a.id);
    return team ? this.map.teams[team.k]![0]! : a.home;
  }
  head(a: Actor): void {
    const to = a.play?.spot ?? a.goal;
    if (!to || a.leaving || a.air || a.play?.kind === 'dust' || this.kept(a)) return;
    if (a.to === to) return;
    a.to = to;
    a.spot = null;
    a.settled = false;
    if (!this.seeded || this.map.kind === 'widget' || (a.kind === 'me' && !this.meSeen) || (a.kind === 'resident' && a.outside && this.colleagues === 'now')) this.place(a);
    else this.exit(a);
  }
  /** they need another way: out of the park, or to where they are sent */
  exit(a: Actor): void {
    // whoever walks does not stop dead for it
    if (!a.v) a.way = [];
    a.seek = true;
  }

  /**
   * What somebody who walks still goes along the way they are on, up to where they can have stopped:
   * from there the new one begins. It is always open ground, and the feet know of the turn beforehand
   */
  private onward(a: Actor): Pt[] {
    const out: Pt[] = [];
    const top = this.plays.speed(a);
    let far = halted(a.v, top);
    let [px, pz] = [a.x, a.z];
    for (const p of a.way) {
      if (far <= 0) break;
      const d = Math.hypot(p[0] - px, p[1] - pz);
      out.push(d <= far ? p : [px + ((p[0] - px) * far) / d, pz + ((p[1] - pz) * far) / d]);
      far -= d;
      // slower there already
      for (const b of a.bends) if (b.at === p) far = Math.min(far, halted(b.v, top));
      [px, pz] = p;
    }
    return out;
  }
  /** first `on` (onward), then this way: the sharper it turns off there, the slower they are by then */
  private join(a: Actor, on: readonly Pt[], way: readonly Pt[]): void {
    a.way = [...on, ...way];
    a.bends = a.bends.filter((b) => on.includes(b.at));
    if (!on.length) return;
    const at = on[on.length - 1]!;
    const [bx, bz] = on[on.length - 2] ?? [a.x, a.z];
    const top = this.plays.speed(a);
    let v = top;
    for (const [x, z] of way) {
      const d = Math.hypot(x - at[0], z - at[1]);
      if (d > 1e-3) v = Math.min(v, bend(top, turn(Math.atan2(at[0] - bx, at[1] - bz), Math.atan2(x - at[0], z - at[1]))));
      if (d > TURNS) break;
    }
    if (v < top) a.bends.push({ at, v });
  }
  meets(a: Actor, to: Spot, v: number): boolean {
    const under = [...this.actors.values()].filter((o) => o !== a && !o.outside && (o.seek || o.way.length > 0));
    if (!under.length) return false;
    // (in the next steps)
    if (this.paths.left <= 0 || under.some((o) => !o.way.length)) return true;
    const me = { x: a.x, z: a.z, way: this.paths.find([a.x, a.z], [to.x, to.z], this.sitting(a)), v };
    return under.some((o) => meet(me, { x: o.x, z: o.z, way: o.way, v: this.plays.speed(o) }));
  }
  onto(a: Actor, way: readonly Pt[]): boolean {
    const on = this.onward(a);
    const at = on[on.length - 1] ?? [a.x, a.z];
    if (!this.paths.clear(at, way[0]!)) return false;
    // not back to its beginning, when that is close by and the next point can be reached as well
    let i = 0;
    while (i + 1 < way.length && Math.hypot(way[i]![0] - at[0], way[i]![1] - at[1]) < CLOSE && this.paths.clear(at, way[i + 1]!)) i++;
    this.join(a, on, way.slice(i));
    return true;
  }

  /** the ways of this step: me first, then who is walking already, then the others; no more than a few */
  private ways(): void {
    for (const first of [true, false]) {
      for (const a of this.actors.values()) {
        if (!a.seek || a.outside || a.hold > this.t || (a.kind === 'me' || a.v > 0) !== first) continue;
        if (this.paths.left <= 0) return;
        const on = this.onward(a);
        const at: Pt = on[on.length - 1] ?? [a.x, a.z];
        const people = this.sitting(a);
        let way: Pt[] | null = [];
        if (a.leaving) way = this.wayOut(a, at, people);
        else if (a.play?.kind === 'lap') way = this.plays.lapFrom(at, people);
        else if (a.to) way = this.paths.find(at, [a.to.x, a.to.z], people);
        if (!way) continue;
        this.join(a, on, way);
        a.seek = false;
      }
    }
  }
  /** out of the park by the way out: to where they look back, if they do, and on from there */
  private wayOut(a: Actor, at: Pt, people: readonly Spot[]): Pt[] {
    const out = this.map.exit ?? this.map.gate!;
    const rite = a.play?.kind === 'leave' ? a.play : null;
    if (rite?.part === 3) return [out.outside];
    const way = this.paths.find(at, out.inside, people);
    return rite ? way : [...way, out.outside];
  }
  /** whoever walks looks ahead, and steps aside or lets others pass; one after the other, so that not both of two do */
  private mind(): void {
    const { bodies } = this;
    for (const a of this.actors.values()) {
      if (!a.way.length) a.waited = 0;
      if (!a.way.length || a.outside || a.air || a.minds > this.t || this.plays.frozen(a)) continue;
      a.minds = this.t + LOOKS_S;
      const end = a.way[a.way.length - 1]!;
      bodies.length = 0;
      const photo = a.play?.kind === 'photo';
      const left = photo ? length(a) : 0;
      for (const o of this.actors.values()) {
        if (o === a || o.outside || o.air || o.wash > 0.5) continue;
        const walks = o.way.length > 0;
        // everybody waits for the last one: who has further to go keeps to the way, the others go around them
        if (photo && walks && o.play?.kind === 'photo' && left > length(o)) continue;
        const at = walks ? o.way[o.way.length - 1]! : [o.x, o.z];
        // who has their place next to mine is as close as the places are
        const room = Math.min(ROOM, Math.hypot(at[0]! - end[0], at[1]! - end[1]) - 0.03);
        if (room > 0.15) bodies.push({ x: o.x, z: o.z, way: o.way, v: walks ? Math.max(o.v, this.plays.speed(o) * (o.easy > this.t ? EASY : 0.8)) : 0, room });
      }
      const top = this.plays.speed(a);
      const does = aside(a.x, a.z, a.way, Math.max(a.v, top * 0.8), bodies, this.clear);
      if (does === EASY) {
        // … but not for ever
        if ((a.waited += LOOKS_S) < (photo ? PATIENCE_PHOTO_S : PATIENCE_S)) a.easy = this.t + 0.2;
      } else {
        if (!does) continue;
        a.way = does;
        a.bends = a.bends.filter((b) => does.includes(b.at));
      }
    }
  }
  private readonly bodies: Body[] = [];
  private readonly clear = (a: Pt, b: Pt): boolean => this.paths.clear(a, b);

  /** where somebody sits or stands, or will by the time others come by */
  private sitting(but: Actor): Spot[] {
    const out: Spot[] = [];
    for (const o of this.actors.values()) {
      if (o === but || o.leaving) continue;
      const s = o.spot ?? (o.play?.kind === 'stroll' || o.play?.kind === 'lap' ? null : o.to);
      if (s) out.push(s);
      // who has not set out yet is still there
      if (o.hold > this.t && !o.outside && !o.air) out.push({ id: '', x: o.x, z: o.z, yaw: o.yaw, seat: 'stand' });
    }
    return out;
  }

  private place(a: Actor): void {
    const g = a.to!;
    a.x = g.x;
    a.z = g.z;
    a.yaw = g.yaw;
    a.way = [];
    a.seek = a.outside = false;
    a.wash = 0;
    a.v = a.w = 0;
    a.gait = false;
    a.feet.free();
    a.spot = g;
    this.plays.arrived(a, this.now);
    if (a.to === g) this.still(a, this.t);
  }
  /** no way from one pose to the next: they have it. `t` = where in it they are */
  private still(a: Actor, t: number): void {
    const [name, seat] = this.poseNow(a);
    poseAt(a.pose, name, seat, t, 0, a.k);
    // (what they eat, and how much of it is left)
    if (name === 'eat') this.plays.adjust(a, a.pose, name);
    a.look.fill(0);
    a.drift.fill(0);
    a.feet.free();
    if (a.spot) a.yaw = a.spot.yaw;
    a.w = 0;
    a.settled = true;
  }

  /** everyone where they belong, at once (reduced motion, after a long pause) */
  settle(): void {
    this.plays.finish();
    this.recall.still();
    this.repost(true);
    for (let round = 0; round < 3; round++) {
      let again = false;
      for (const a of this.actors.values()) {
        if (this.plays.held?.a === a) {
          this.still(a, this.t);
          continue;
        }
        if (a.leaving) {
          this.gone(a);
          continue;
        }
        this.head(a);
        if (a.spot && !a.settled) this.still(a, needsMe(a.level) || a.play ? this.t : a.k * 10);
        if (!a.to || a.spot) continue;
        this.place(a);
        again = true;
      }
      // I am there: who waits for me comes along
      if (this.replanAt === 0) this.plan(this.now);
      else if (!again) break;
    }
    this.plays.tidy();
  }

  /** what a standing or sitting person does now */
  private poseNow(a: Actor): [PoseName, SeatKind] {
    const seat = a.air ? 'stand' : (a.spot?.seat ?? 'stand');
    const own = this.plays.pose(a, this.now);
    const name = own ?? poseFor(a, seat);
    // (by then there are only a few pictures a second)
    if (name === 'raise' && this.now - a.since >= LONG_WAIT_MS) return ['raiseOn', seat];
    return [name, own === 'waitSit' ? 'ground' : seat];
  }

  /** whether somebody walks or changes pose right now */
  get moving(): boolean {
    if (this.asleep) return false;
    if (this.colleagues || this.plays.busy || this.posting || this.recall.busy(this.t)) return true;
    for (const a of this.actors.values()) if (a.way.length || a.seek || a.outside || (!a.settled && !this.plays.eased(a)) || a.air || a.wash > 0 || a.waveTill > this.t || (a.play && !this.plays.rests(a))) return true;
    return false;
  }
  /** how much moves in place: rest costs no frames, and a request nobody answers for long only a few */
  life(now: number): 'work' | 'slow' | 'none' {
    if (this.asleep) return 'none';
    const { small } = this.plays;
    if (small === 'work') return small;
    let life: 'slow' | 'none' = small ?? 'none';
    for (const a of this.actors.values()) {
      if (a.play?.kind === 'photo') continue;
      if (a.level === 'working' || a.play?.kind === 'picnic' || (a.play?.kind === 'pastime' && a.spot !== null) || (needsMe(a.level) && now - a.since < LONG_WAIT_MS && !this.plays.sits(a, now))) return 'work';
      if (needsMe(a.level)) life = 'slow';
    }
    return life;
  }

  /** `calm`: only people who need the user keep moving (focus mode, reduced motion) */
  step(dt: number, now: number, calm: boolean): void {
    this.clock(now);
    const asleep = this.asleep;
    // what happens while nobody watches is not played afterwards
    if (!asleep) this.steppedAt = now;
    this.paths.left = WAYS_A_STEP;
    if (!this.seeded && this.openedAt !== null && now - this.openedAt > OPENING_MS) this.seeded = true;
    // they were shown with the step before
    if (this.colleagues === 'now') this.colleagues = null;
    if (now >= this.replanAt) {
      this.plan(now);
      if (asleep) this.settle();
    }
    if (asleep) return;
    this.t += dt;
    this.repost();
    this.admit();
    this.plays.tick(dt, now, calm);
    this.tell(now);
    this.ways();
    this.mind();
    const out = this.map.exit?.outside;
    for (const a of this.actors.values()) {
      if (a.outside) continue;
      // through the gate they come out of the paper, and on the way out they go back into it
      if (!a.leaving) a.wash = Math.max(0, a.wash - dt / WASH_IN_S);
      else if (out && !a.air) a.wash = Math.max(a.wash, clamp(1 - Math.hypot(a.x - out[0], a.z - out[1]) / FADES, 0, 1));
      let seat: SeatKind;
      let name: PoseName;
      const frozen = this.plays.frozen(a);
      const stepped = a.way.length > 0 && (!frozen || a.v > 0);
      /** where the body will face */
      let facing = a.yaw;
      if (stepped) {
        // who has to stop on the way takes a step to do it
        const top = this.plays.speed(a);
        let far = 0;
        let most = top;
        let [px, pz] = [a.x, a.z];
        for (const p of a.way) {
          far += Math.hypot(p[0] - px, p[1] - pz);
          [px, pz] = p;
          for (const b of a.bends) if (b.at === p) most = Math.min(most, until(b.v, top, far, dt));
        }
        if (a.easy > this.t) most = Math.min(most, top * EASY);
        let want = a.yaw;
        a.v = pace(a.v, top, far, dt, most, frozen);
        let left = a.v * dt;
        const went = Math.min(a.v * dt, 0.3);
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
        const was = a.yaw;
        face(a, want, dt);
        name = this.plays.walkPose(a);
        a.phase = a.feet.walk(a, a.phase, went, turn(was, a.yaw), want, top, a.v, dt, name === 'tiptoe' ? TIPTOE : 1);
        seat = 'stand';
        if (!a.way.length) {
          a.v = 0;
          // where they go now is not found yet
          if (!a.seek) {
            if (!a.leaving) {
              a.spot = a.to;
              this.plays.arrived(a, now);
            } else if (!this.plays.looksBack(a)) {
              // (… unless they look back once more first)
              this.gone(a);
              continue;
            }
          }
        }
      } else {
        a.v = 0;
        this.plays.progress(a, now);
        [name, seat] = this.poseNow(a);
        const gaze = this.plays.gaze(a);
        const body = this.plays.body(a);
        if (body !== null) facing = body;
        else if (gaze !== null && a.spot && seat === 'stand') facing += gaze;
        else if ((name === 'wave' || name === 'waveBig') && seat === 'stand') facing += this.plays.toMe(a);
        else if (a.spot && !frozen) facing = a.spot.yaw;
        else a.w = 0;
        // (who still turns when they face the right way comes to rest there all the same)
        if (facing !== a.yaw || a.w) face(a, facing, dt);
      }
      const still = calm && !needsMe(a.level) && !a.way.length && !frozen && !a.play;
      poseAt(this.want, name, seat, still ? a.k * 10 : this.t, stepped ? a.phase : (this.plays.since(a) ?? a.phase), a.k);
      this.plays.adjust(a, this.want, name);
      if (name === 'wave' || name === 'waveBig') this.want[P.headY] = this.plays.toMe(a);
      a.air?.bend(this.want, a.yaw);
      if (this.plays.empty(a)) this.want[P.folder] = 0;
      this.unlook(a);
      const walks = a.v > 0 && (name === 'walk' || name === 'tiptoe' || name === 'bring' || name === 'carry');
      if (walks) {
        const { long } = a.feet;
        const has = name === 'tiptoe' ? TIPTOE : 1;
        lengthen(this.want, long, has);
        // the swing of the steps is not softened, or it would lag behind the feet. That is only what the
        // walking pose does with time; anything else that changes meanwhile is softened as ever
        if (a.gait) {
          poseAt(this.from, name, seat, this.t - dt, a.phase - a.feet.did, a.k);
          this.plays.adjust(a, this.from, name);
          lengthen(this.from, long, has);
          for (let i = 0; i < a.pose.length; i++) a.pose[i]! += this.want[i]! - this.from[i]!;
        }
      }
      a.gait = walks;
      // a critically damped spring for every number: nothing leaps when the pose changes, neither at first nor when it changes again
      const rate = walks || name === 'lifted' || name === 'land' ? POSE_FAST : this.plays.slow(a) ? POSE_SLOW : POSE;
      const e = Math.exp(-rate * dt);
      if (a.air) a.feet.free();
      else a.feet.unbend(a);
      let far = 0;
      for (let i = 0; i < a.pose.length; i++) {
        const d = a.pose[i]! - this.want[i]!;
        if (i === P.blink) {
          a.pose[i] = this.want[i]!;
          continue;
        }
        // the feet are not where the pose has them, but where they stand
        if (i >= P.flx && i <= P.frz && !a.air) continue;
        const c = a.drift[i]! + rate * d;
        a.pose[i] = this.want[i]! + (d + c * dt) * e;
        a.drift[i] = (a.drift[i]! - rate * c * dt) * e;
        far = Math.max(far, Math.abs(d));
      }
      if (!a.air) {
        if (!stepped) a.feet.rest(a, this.want, facing, dt);
        a.feet.put(a, stepped ? 0.05 : this.want[P.fly]!, 1 - Math.exp(-dt * SOFT), dt);
      }
      far = Math.max(far, this.gaze(a, dt));
      // who arrived in this very step still has to sit down
      a.settled = !stepped && !a.way.length && !a.seek && !a.feet.busy && far < (a.settled && (name === 'raise' || name === 'ask') ? CALLS : 0.12) && (!a.spot || (Math.abs(turn(a.yaw, a.spot.yaw)) < 0.03 && Math.abs(a.w) < 0.3));
    }
    // places for flags take a moment to find: one in a step, those for later while nothing else goes on
    if (this.map.kind === 'park' && !this.plays.flags.work(!this.moving) && !this.moving) this.plays.prepare();
  }

  /** the pose without the look at a point */
  private unlook(a: Actor): void {
    a.pose[P.headX]! -= a.look[0]!;
    a.pose[P.headY]! -= a.look[1]!;
    a.pose[P.torsoY]! -= a.look[2]!;
  }
  /** turns head and shoulders to the point they look at, and back: softly and always alike, whatever the rest of the body does. Returns how far that is still */
  private gaze(a: Actor, dt: number): number {
    let gaze = this.plays.gaze(a);
    // behind them on the way: over the shoulder they took, also when the way bends
    if (gaze !== null && a.v > 0 && Math.abs(gaze) > NECK + WAIST && gaze * a.look[1]! < 0) gaze = -gaze;
    const f = 1 - Math.exp(-dt * SOFT);
    let far = 0;
    const to = (i: number, goal: number): void => {
      const d = goal - a.look[i]!;
      far = Math.max(far, Math.abs(d));
      a.look[i]! += d * f;
    };
    const neck = gaze === null ? 0 : clamp(gaze, -NECK, NECK);
    // the head does what the point asks for, not what the pose does with it
    const tilt = gaze === null ? null : this.plays.tilt(a);
    to(0, tilt === null ? 0 : tilt - this.want[P.headX]!);
    to(1, gaze === null ? 0 : neck - this.want[P.headY]!);
    to(2, gaze === null ? 0 : clamp(gaze - neck, -WAIST, WAIST));
    a.pose[P.headX]! += a.look[0]!;
    a.pose[P.headY]! += a.look[1]!;
    a.pose[P.torsoY]! += a.look[2]!;
    return far;
  }

  // ------------------------------------------------------------------ Stage (stage.ts)

  /** a breath of wind goes over the island */
  get blows(): boolean {
    return this.plays.wind.blows;
  }
  /** how far it pushes there what is large and slow, 0 … about 1.3 */
  breeze(x: number, z: number): number {
    return this.plays.wind.push(x, z, this.t);
  }

  props(out: Prop[]): void {
    this.plays.props(out);
    const l = this.boardList;
    l.begin(out);
    this.recall.draw(this.t, l);
    // the board turns to whoever looks, as the flags do
    for (const b of this.boards.values()) l.put('sign', b.x, b.y, b.z, TO_VIEWER, 0, 0, b.scale, this.bare(b), ParkSim.board(b));
  }
  touches(out: Touch[]): void {
    this.plays.touches(out, (put) => this.recall.touches((i, x, y, z, r) => put('photo', i, x, y, z, r)));
  }
  /** the user is already playing: from now on people walk instead of being there */
  private touched(): void {
    this.hands = true;
    if (this.openedAt !== null) this.seeded = true;
  }
  touch(kind: TouchKind, index: number, x: number, z: number): boolean {
    this.touched();
    if (kind === 'photo') return this.recall.touch(index);
    return this.plays.touch(kind, index, x, z);
  }
  lookMe(x: number, z: number): boolean {
    this.touched();
    return this.plays.lookMe(x, z);
  }
  walkMe(x: number, z: number): boolean {
    this.touched();
    return this.plays.walkMe(x, z);
  }
  recallMe(): boolean {
    return this.plays.recallMe();
  }
  lift(id: AgentId): boolean {
    this.touched();
    return this.plays.lift(id);
  }
  carry(x: number, z: number, out = false): void {
    this.plays.carry(x, z, out);
  }
  drop(yaw?: number): void {
    this.plays.drop(yaw);
  }
  play(kind: CollabBeatKind, id: AgentId): boolean {
    // nobody watches: the states show it by themselves
    if (!this.watching) return false;
    return MOMENTS[kind]?.(this.plays, id) ?? false;
  }
  gather(on: boolean, yaw = TO_VIEWER): void {
    this.touched();
    // the people of the roster first, then who is here without a session
    const main = this.roster.map((e) => this.actors.get(e.agent.id));
    const rest = this.residents.map((r) => this.actors.get(r.id));
    this.plays.gather(on, yaw, [this.myself(), ...main, ...rest].filter((a): a is Actor => !!a));
  }
  lookTo(yaw: number): void {
    this.plays.lookTo(yaw);
  }
  hiddenFaces(yaw: number, pitch: number): number {
    return this.plays.hiddenFaces(yaw, pitch);
  }
  get gathered(): boolean {
    return this.plays.gathered;
  }
  get topFolder(): AgentId | null {
    return this.plays.pile.top;
  }

  // ------------------------------------------------------------------ v0.1.2: places kept until each part is made

  /** what the island remembers */
  memory: ParkMemory | null = null;
  /** somebody watches */
  watching = true;
  /** so much sooner than usual they come to rest (s) */
  private sooner = 0;
  /** since when that is so (sim time) */
  private watchAt = 0;
  /** … and since when by the clock (epoch ms); null: not known yet */
  private watchedAt: number | null = null;
  /** when the pointer last moved over the picture (epoch ms) */
  private attendedAt = -Infinity;
  /** which model a board is: as wide as its name, and on a table lower than on the lawn */
  private static board(b: Board): number {
    return signTint(boardEms(boardText(b.text)), b.y === 0);
  }
  /** how much of a board that comes or goes is missing */
  private bare(b: Board): number {
    return b.off !== null ? clamp((this.t - b.off) / SIGN_S, 0, 1) : clamp(1 - (this.t - b.at) / SIGN_S, 0, 1);
  }
  signs(out: Sign[]): void {
    let n = 0;
    for (const b of this.boards.values()) {
      let q = this.signPool[n++];
      if (!q) this.signPool.push((q = { x: 0, y: 0, z: 0, text: '', tint: 0, fade: 0 }));
      q.x = b.x;
      q.tint = ParkSim.board(b);
      q.y = b.y + signFace(q.tint).y * b.scale;
      q.z = b.z;
      q.text = boardText(b.text);
      q.fade = this.bare(b);
      out.push(q);
    }
  }
  /** `rare`: the graphics card manages a picture or two a second at most */
  live(on: boolean, rare = false): void {
    if (on === this.watching) return;
    this.sooner = rare ? RARE_S : 0;
    this.watching = on;
    this.watchAt = this.t;
    this.watchedAt = this.now || null;
  }
  attend(now: number, yaw?: number): void {
    this.attendedAt = now;
    if (yaw !== undefined) this.plays.viewer = yaw;
  }
  /** the pointer was over the picture a moment ago: people find something else to do more often */
  /** whether somebody wears one is a question of looks: the engine knows */
  hats: (a: Actor) => boolean = () => false;
  hat(a: Actor): boolean {
    return this.hats(a);
  }
  attended(now: number): boolean {
    return now - this.attendedAt < ATTENDED_MS;
  }
  /** nobody watches: whoever walks comes to a halt where they are … */
  get halting(): boolean {
    return !this.watching && this.t - this.watchAt >= HALT_S - this.sooner;
  }
  /** … and then nothing moves, and no time passes, until somebody watches again. Nobody is left in the air for it */
  get asleep(): boolean {
    if (this.watching || (this.t - this.watchAt < REST_S - this.sooner && this.now - (this.watchedAt ?? this.now) < REST_MS - this.sooner * 1000)) return false;
    for (const a of this.actors.values()) if (a.air) return false;
    return true;
  }
  leisure(on: boolean): void {
    this.plays.pastimes.wide = on;
  }
  welcome(yaw: number): void {
    this.plays.welcome(yaw);
  }
  notice(id: AgentId, yaw: number): boolean {
    return this.plays.notice(id, yaw);
  }
  remember(memory: ParkMemory | null, now = this.now): boolean {
    const { recall } = this;
    const first = recall.memory === null && memory !== null;
    const other = recall.set(memory, now, this.t);
    this.memory = recall.memory;
    this.plays.photos = recall.photos.length > 0;
    this.plays.sapling = recall.sapling ? SAPLING_SPOT : null;
    this.plays.kept = recall.kept;
    if (!recall.memory) return other;
    // everybody goes back to the seat they had, unless they have found one here meanwhile
    const early = first && !this.hands && this.openedAt !== null && this.now - this.openedAt <= RECALL_MS;
    if (early) this.desks.clear();
    for (const id of Object.keys(recall.memory.people)) {
      const seat = recall.seatOf(id);
      if (seat && !this.desks.has(id)) this.desks.set(id, seat);
    }
    if (early) this.reseat();
    return other || early;
  }
  /** the photos on the line, the newest first: they hang at PHOTO_LINE (art/scenery.ts) */
  get photos(): readonly PhotoMemory[] {
    return this.recall.photos;
  }
  /** the island remembers a moment after it opened: they sit where they sat the last time, as if it had been known from the beginning */
  private reseat(): void {
    this.claims.clear();
    this.formerly.clear();
    this.under.clear();
    for (const a of this.actors.values()) if (a.kind === 'agent') a.home = null;
    const { seeded } = this;
    this.seeded = false;
    this.plan(this.now);
    this.seeded = seeded;
  }
  private readonly known: Known[] = [];
  /** once a second: who is here, for the memory */
  private tell(now: number): void {
    if (!this.recall.memory || now - this.toldAt < TELL_MS) return;
    this.toldAt = now;
    this.known.length = 0;
    for (const a of this.actors.values()) {
      const staffId = personOf(a);
      if (!staffId || a.kind === 'me' || a.outside || a.leaving) continue;
      const zone = a.kind === 'agent' && !a.helper && a.snap.project.name ? this.claims.get(a.snap.project.key)?.zone : undefined;
      this.known.push({
        staffId,
        seat: a.spot !== null && a.spot === a.home && a.spot.seat === 'table' ? a.spot.id : null,
        project: zone === undefined ? null : a.snap.project.key,
        zone: zone === undefined ? null : (this.map.zones[zone]?.id ?? null)
      });
    }
    this.recall.tell(this.known, now);
  }
  notes(out: MemoryNote[]): void {
    this.recall.notes(out);
  }
  takePhotoId(): string | null {
    return this.recall.take();
  }
}
