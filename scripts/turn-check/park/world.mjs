/** Made-up people and a clock of its own, for the rows that the simulation alone can answer. */

/** @param {any} park what load.mjs found @param {number} start the fixed time of every scene (epoch ms) @param {((sim: any) => void) | null} spoil */
export function maker(park, start, spoil) {
  const { ParkSim, PARK_MAP, ME_ID, meSnapshot, residentId } = park;
  const me = { id: ME_ID, snap: meSnapshot({ name: 'me', seed: 1, present: true }) };
  /** @param {string} id @param {any} [patch] */
  const agent = (id, patch = {}) => ({
    id, sessionId: id, kind: 'main', origin: 'cli', displayName: id, avatarSeed: 7, project: { key: 'p', cwd: '/p', name: 'p' }, status: 'working', activity: 'writing',
    statusSince: start, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, counters: { toolCalls: 0, edits: 0, commands: 0, errors: 0, turns: 0 }, createdAt: 0, lastActivityAt: start, ...patch
  });
  const idle = { status: 'idle', activity: 'none', statusSince: start - 100_000 };
  /** @param {string} id */
  const resident = (id) => ({ id: residentId(id), snap: agent(residentId(id), { ...idle, statusSince: 0, staffId: id }) });

  class World {
    /** @param {any[]} agents @param {{ me?: boolean, rest?: string[], seed?: number, map?: any, spoilt?: boolean }} [o] */
    constructor(agents = [], o = {}) {
      this.now = start;
      this.calm = false;
      /** results only: as the engine does with the system's switch on */
      this.less = false;
      this.meHere = o.me !== false;
      this.rest = (o.rest ?? []).map(resident);
      this.sim = new ParkSim(o.map ?? PARK_MAP, o.seed ?? 1);
      if (spoil && o.spoilt !== false) spoil(this.sim);
      this.set(agents);
    }
    /** @param {any[]} agents */
    set(agents) {
      this.agents = agents;
      const bound = new Set(agents.map((a) => a.staffId && residentId(a.staffId)));
      this.sim.set(agents, this.rest.filter((r) => !bound.has(r.id)), this.meHere ? me : null, this.now);
      if (this.less) this.sim.settle();
    }
    /** one of them has news @param {string} id @param {any} patch */
    change(id, patch) {
      this.set((this.agents ?? []).map((a) => (a.id === id ? { ...agent(id, { statusSince: this.now, staffId: a.staffId, kind: a.kind, parentId: a.parentId, todos: a.todos }), ...patch } : a)));
    }
    /** @param {number} dt */
    step(dt) {
      this.now += dt * 1000;
      this.sim.step(dt, this.now, this.calm || this.less);
      if (this.less) this.sim.settle();
    }
    /** @param {number} sec @param {() => (void | boolean)} [each] true: enough @param {number} [hz] */
    run(sec, each, hz = 30) {
      const n = Math.round(sec * hz);
      for (let i = 0; i < n; i++) {
        this.step(1 / hz);
        if (each?.() === true) return;
      }
    }
    /** the seconds until `f`; `most` when it does not come: a number, so that a spoilt version can be caught with it @param {() => boolean} f @param {number} most @param {number} [hz] */
    until(f, most, hz = 30) {
      const from = this.now;
      if (f()) return 0;
      this.run(most, f, hz);
      return f() ? (this.now - from) / 1000 : most;
    }
    /** @param {string} id */
    a(id) {
      return this.sim.actors.get(id);
    }
    get me() {
      return this.sim.actors.get(ME_ID);
    }
    get all() {
      return [...this.sim.actors.values()];
    }
    /** @param {string} [kind] @returns {any[]} */
    props(kind) {
      /** @type {any[]} */
      const out = [];
      this.sim.props(out);
      return out.filter((p) => !kind || p.kind === kind).map((p) => ({ ...p }));
    }
    /** @returns {any[]} */
    touches() {
      /** @type {any[]} */
      const out = [];
      this.sim.touches(out);
      return out;
    }
  }
  /** @param {number} n @param {any} [patch] @param {string} [p] */
  const many = (n, patch = {}, p = 'a') => Array.from({ length: n }, (_, i) => agent(`${p}${String(i).padStart(2, '0')}`, patch));
  return {
    World, agent, resident, many, idle, start, ME: ME_ID,
    waiting: { status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: true } },
    guessed: { status: 'waiting', activity: 'none', waiting: { reason: 'permission', certain: false } },
    failed: { status: 'error', activity: 'none' },
    /** @param {number} at @param {number} [edits] */
    delivered: (at, edits = 1) => ({ status: 'done', activity: 'none', delivery: { at, durationSec: 5, edits, commands: 0 } }),
    /** @param {number} done @param {number} n */
    todos: (done, n) => Array.from({ length: n }, (_, i) => ({ content: `step ${i}`, status: i < done ? 'completed' : 'pending' }))
  };
}
/** @param {{x: number, z: number}} a @param {{x: number, z: number}} b */
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** the largest change of speed from one step to the next (the first one after the start left out) @param {number[]} at @param {number} hz */
export function kick(at, hz) {
  const v = at.slice(1).map((x, i) => (x - Number(at[i])) * hz);
  let most = 0;
  for (let i = 1; i < v.length; i++) most = Math.max(most, Math.abs(Number(v[i]) - Number(v[i - 1])));
  return most;
}
/** angle from a to b, -PI … PI @param {number} a @param {number} b */
export const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
