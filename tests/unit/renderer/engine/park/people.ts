/** People and time for the park tests; all of it made up. */
import { buildRoster } from '../../../../../src/shared/attention';
import type { AgentSnapshot, TodoItem } from '../../../../../src/shared/types';
import { meSnapshot, ME_ID, residentId } from '../../../../../src/renderer/src/engine/sim/presence';
import { ParkSim, type Actor } from '../../../../../src/renderer/src/engine/park/sim/sim';
import type { Prop, PropKind, Touch } from '../../../../../src/renderer/src/engine/park/sim/stage';
import { PARK_MAP } from '../../../../../src/renderer/src/engine/park/world/map';

export const NOW = 1_000_000;
export type Patch = Partial<AgentSnapshot>;
export function agent(id: string, patch: Patch = {}): AgentSnapshot {
  return {
    id, sessionId: id, kind: 'main', origin: 'cli', displayName: id, avatarSeed: 7, project: { key: 'p', cwd: '/p', name: 'p' }, status: 'working', activity: 'writing',
    statusSince: NOW, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, counters: { toolCalls: 0, edits: 0, commands: 0, errors: 0, turns: 0 }, createdAt: 0, lastActivityAt: NOW, ...patch
  };
}
/**
 * … in three projects, so that they sit as they did before projects sat together: one after the other at the
 * best seats of all tables, the long one and the two round ones in turn (for what is not about who sits where)
 */
export function spread(l: AgentSnapshot[]): AgentSnapshot[] {
  const round = new Map<number, string>([[4, 'q'], [7, 'q'], [10, 'q'], [14, 'q'], [5, 'r'], [8, 'r'], [11, 'r'], [15, 'r']]);
  const rank = new Map(buildRoster(l).map((e, i) => [e.agent.id, i]));
  return l.map((a) => {
    const key = round.get(rank.get(a.id) ?? -1);
    return key ? { ...a, project: { key, cwd: `/${key}`, name: key } } : a;
  });
}
/** … of whom it is known who they are: only then are the colleagues shown at once when the park opens */
export const known = (l: AgentSnapshot[]): AgentSnapshot[] => l.map((a) => ({ ...a, staffId: a.staffId ?? `p-${a.id}` }));
export const me = { id: ME_ID, snap: meSnapshot({ name: 'me', seed: 1, present: true }) };
export const waiting: Patch = { status: 'waiting', waiting: { reason: 'permission', certain: true } } as Patch;
export const failed: Patch = { status: 'error', activity: 'none' };
/** nothing to do since long ago */
export const idle: Patch = { status: 'idle', activity: 'none', statusSince: NOW - 100_000 };
export const delivered = (at = NOW): Patch => ({ status: 'done', activity: 'none', delivery: { at, durationSec: 5, edits: 1, commands: 0 } });
export const steps = (done: number, n: number, name = 'step'): Patch => ({ todos: Array.from({ length: n }, (_, i): TodoItem => ({ content: `${name}${i}`, status: i < done ? 'completed' : 'pending' })) });
export const resident = (id: string): { id: string; snap: AgentSnapshot } => ({ id: residentId(id), snap: agent(residentId(id), { ...idle, statusSince: 0, staffId: id }) });

/** a park with a clock of its own; the people given are there from the start */
export class World {
  readonly sim: ParkSim;
  now = NOW;
  calm = false;
  private agents: AgentSnapshot[] = [];
  private rest: ReturnType<typeof resident>[] = [];
  constructor(agents: AgentSnapshot[], public meHere = true, rest: string[] = [], seed = 1, map = PARK_MAP) {
    this.sim = new ParkSim(map, seed);
    this.rest = rest.map(resident);
    this.set(agents);
  }
  set(agents: AgentSnapshot[]): void {
    this.agents = agents;
    const bound = new Set(agents.map((a) => a.staffId && residentId(a.staffId)));
    this.sim.set(agents, this.rest.filter((r) => !bound.has(r.id)), this.meHere ? me : null, this.now);
  }
  /** these colleagues have no session, from now on */
  come(rest: string[]): void {
    this.rest = rest.map(resident);
    this.set(this.agents);
  }
  /** changes one of the people */
  now_(id: string, patch: Patch): void {
    this.set(this.agents.map((a) => (a.id === id ? agent(id, { statusSince: this.now, staffId: a.staffId, ...patch }) : a)));
  }
  run(sec: number, each?: () => void | boolean, dt = 1 / 30): void {
    for (let t = 0; t < sec; t += dt) {
      this.now += dt * 1000;
      this.sim.step(dt, this.now, this.calm);
      if (each?.() === true) return;
    }
  }
  /** steps until `f`; the seconds it took */
  until(f: () => boolean, max = 60): number {
    const from = this.now;
    this.run(max, f);
    if (!f()) throw new Error(`not within ${max} s`);
    return (this.now - from) / 1000;
  }
  a(id: string): Actor {
    const a = this.sim.actors.get(id);
    if (!a) throw new Error(`no ${id}`);
    return a;
  }
  get me(): Actor {
    return this.a(ME_ID);
  }
  props(kind?: PropKind): Prop[] {
    const out: Prop[] = [];
    this.sim.props(out);
    return out.filter((p) => !kind || p.kind === kind).map((p) => ({ ...p }));
  }
  /** what lies on the blankets out of a basket, whatever it is */
  foods(): Prop[] {
    return this.props().filter((p) => ['sandwich', 'apple', 'riceBall', 'cookie', 'melon'].includes(p.kind));
  }
  touches(): Touch[] {
    const out: Touch[] = [];
    this.sim.touches(out);
    return out;
  }
}
/** what people do of their own accord, step by step: when somebody (or some of them together) found something else to do, what it was, and how many were under way for it */
export class Leisure {
  readonly begun: { what: string; at: number; who: string }[] = [];
  walking = 0;
  private readonly seen = new WeakSet<object>();
  step(w: World): void {
    this.walking = 0;
    for (const a of w.sim.actors.values()) {
      const p = a.play;
      if (p?.kind !== 'stroll' && p?.kind !== 'pastime') continue;
      if (a.v > 0) this.walking++;
      const together = p.doing?.group;
      const it = together ?? p;
      if (!this.seen.has(it) && !this.seen.has(p)) this.begun.push({ what: p.doing?.what ?? 'stroll', at: w.now, who: a.id });
      this.seen.add(it).add(p);
    }
  }
  /** ms from one to the next */
  get gaps(): number[] {
    return this.begun.slice(1).map((b, i) => b.at - this.begun[i]!.at);
  }
}
export const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
