/** The little row of flags beside a seat: one per step of the task list (pure). */
import type { AgentId, AgentSnapshot } from '../../../../../shared/types';
import { clamp } from '../render/math';
import { BLANKETS, DROP, edge, GATE, TO_VIEWER, TREE, type ParkMap, type Pt, type Spot } from '../world/map';

export const MAX_FLAGS = 8;
/** a full row on the lawn: as wide as whoever it belongs to and their laptop, so that it is plain whose it is */
const WIDEST = 0.66;
const NARROWEST = 0.6;
/** at a table they stand on it, small, beyond the laptop: so far ahead of the seat, and from one to the next (m); how large, and how high the table is */
const DESK = { ahead: 0.7, aside: 0.33, gap: 0.045, scale: 0.42, y: 0.765 } as const;
/** closer than wished only where there is no room */
const TIGHTER = [1, 0.88, 0.76];
export const FLAG_SCALE = 0.72;
export const POP_S = 0.55;
/** the middle of a person stays this far from a row */
const ASIDE = 0.35;
/** a row so far behind somebody who sits on the ground is seen over their head from the front (x and z added up, m) */
const LOW = 1.6;
/** places on the lawn that are likely enough to be taken */
const LAWN = 14;

/** flags and sticks for a list of `n` steps, `done` of them done: longer lists in proportion */
export function countFlags(done: number, n: number): { done: number; total: number } {
  if (n <= MAX_FLAGS) return { done, total: n };
  const k = Math.round((done / n) * MAX_FLAGS);
  // the first step shows, and the row is full only when everything is done
  return { done: done >= n ? MAX_FLAGS : Math.min(MAX_FLAGS - 1, done > 0 ? Math.max(1, k) : 0), total: MAX_FLAGS };
}

interface Row {
  x: number;
  z: number;
  /** on a table: how high it is; else 0 */
  y: number;
  dx: number;
  dz: number;
  gap: number;
}
export interface FlagSet {
  /** null: its place is not worked out yet (FlagRows.work), nothing is drawn */
  row: Row | null;
  /** the seat it belongs to; null: the row stays where it was */
  seat: Spot | null;
  done: number;
  total: number;
  /** sim time the newest flag went up; -1: long ago */
  pop: number;
  sig: string;
  turn: number | undefined;
  /** the list of the turn before, all done: not about what happens now */
  stale: boolean;
}

/** finds and remembers the place of the row that belongs to a seat */
export class FlagRows {
  readonly sets = new Map<AgentId, FlagSet>();
  private readonly rows = new Map<string, Row>();
  private readonly seats: Spot[];
  private readonly close: ReadonlySet<Spot>;
  /** the places of the map where people have lists: their rows are worked out ahead */
  private readonly ahead: Spot[];
  /** seats somebody has whose rows are not worked out: nobody is to stand there when a list comes */
  private readonly soon = new Set<Spot>();
  constructor(private readonly map: ParkMap) {
    const park = map.kind === 'park';
    this.seats = [...map.desks, ...(map.me ? [map.me] : []), ...map.teams.flat(), ...map.zones.flatMap((z) => z.seats), ...map.leisure, ...map.naps, ...(park ? Array.from({ length: LAWN }, (_, i) => map.lawn(i)) : [])];
    this.close = new Set(map.zones.flatMap((z) => z.seats));
    this.ahead = park ? [...map.desks, ...map.teams.map((t) => t[0]!)] : [];
  }

  /** between two sticks of a full row at this seat, when there is room */
  private gapOf(spot: Spot): number {
    let next = Infinity;
    for (const s of this.seats) if (s !== spot) next = Math.min(next, Math.hypot(s.x - spot.x, s.z - spot.z));
    return Math.max(NARROWEST, Math.min(WIDEST, next - 0.14)) / (MAX_FLAGS - 1);
  }

  private free(x: number, z: number, own: Spot): boolean {
    const m = this.map;
    if (edge(m, x, z) > 0.93 || Math.hypot(x - own.x, z - own.z) < 0.35) return false;
    if (m.rects.some((r) => x > r.x0 - 0.05 && x < r.x1 + 0.05 && z > r.z0 - 0.17 && z < r.z1 + 0.17)) return false;
    if (m.circles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.1) || Math.hypot(x - TREE.x, z - TREE.z) < 1.6) return false;
    for (const b of BLANKETS) {
      const [c, s] = [Math.cos(b.turn), Math.sin(b.turn)];
      const [u, v] = [(x - b.x) * c - (z - b.z) * s, (x - b.x) * s + (z - b.z) * c];
      if (Math.max(Math.abs(u), Math.abs(v)) < 1.27) return false;
    }
    if (Math.hypot(x - GATE.x, z - GATE.z) < 1.1 || Math.hypot(x - DROP.x, z - DROP.z) < 0.4) return false;
    for (const s of m.ask) if (Math.hypot(x - s.x, z - s.z) < 0.3) return false;
    const off = (s: Spot | null): boolean => !s || s === own || Math.hypot(x - s.x, z - s.z) > 0.36;
    // … and off whoever has found a place of their own further out on the lawn
    return this.seats.every(off) && [...this.sets.values()].every((q) => off(q.seat));
  }

  /** works out the place of one row if somebody's is missing, or will be; `rest`: nothing else goes on, one for later will do. False: nothing to do */
  work(rest: boolean): boolean {
    for (const s of this.sets.values()) {
      if (s.row || !s.seat) continue;
      s.row = this.rowOf(s.seat);
      return true;
    }
    for (const s of this.soon) {
      this.soon.delete(s);
      if (this.rows.has(s.id)) continue;
      this.rowOf(s);
      return true;
    }
    if (!rest) return false;
    while (this.ahead.length && this.rows.has(this.ahead[0]!.id)) this.ahead.shift();
    const next = this.ahead.shift();
    if (next) this.rowOf(next);
    return next !== undefined;
  }

  /** somebody's row has no place yet */
  get missing(): boolean {
    for (const s of this.sets.values()) if (!s.row && s.seat) return true;
    return false;
  }
  /** all rows stand, and no flag pops up any more */
  still(): void {
    while (this.missing) this.work(false);
    for (const s of this.sets.values()) s.pop = -1;
  }

  private rowOf(spot: Spot): Row {
    const had = this.rows.get(spot.id);
    if (had) return had;
    if (spot.seat === 'table') {
      // across, beyond the laptop: off the hands and the face, and nearer to its own seat than to any other
      const [s, c] = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
      // (who sits with their back to the front view would hide it: there it stands to their side)
      const back = Math.cos(spot.yaw - TO_VIEWER) < -0.9;
      const [ahead, side] = back ? [DESK.ahead - 0.04, DESK.aside] : [DESK.ahead, 0];
      const row: Row = { x: spot.x + s * ahead - c * side, z: spot.z + c * ahead + s * side, y: DESK.y, dx: c, dz: -s, gap: DESK.gap };
      this.rows.set(spot.id, row);
      return row;
    }
    const widest = this.gapOf(spot);
    const f: Pt = [Math.sin(spot.yaw), Math.cos(spot.yaw)];
    const r: Pt = [f[1], -f[0]];
    // at work on a patch of the lawn, with somebody close on either side
    const lawn = this.close.has(spot) && spot.seat === 'ground';
    let best: Row | null = null;
    let cost = Infinity;
    // the rows that can come close at all
    const others = [...this.rows.values()].filter((q) => !q.y && Math.hypot(q.x - spot.x, q.z - spot.z) < 3);
    const seats = this.seats.filter((s) => s !== spot && Math.hypot(s.x - spot.x, s.z - spot.z) < 6);
    const look = (gap: number, ahead: number, side: number, d: Pt, base: number): void => {
      const x = spot.x + f[0] * ahead + r[0] * side;
      const z = spot.z + f[1] * ahead + r[1] * side;
      // a row that runs away from the front view closes up in the picture
      let c = base + Math.abs(d[0] + d[1]) * 0.8;
      // it can only get worse from here
      if (c >= cost) return;
      // whose row it is must be plain: in the middle it is closer to its own seat than to any other
      const own = Math.hypot(x - spot.x, z - spot.z);
      if (seats.some((s) => Math.hypot(x - s.x, z - s.z) <= own)) return;
      for (let i = 0; i < MAX_FLAGS; i++) {
        const o = (i - (MAX_FLAGS - 1) / 2) * gap;
        const px = x + d[0] * o;
        const pz = z + d[1] * o;
        if (!this.free(px, pz, spot)) return;
        for (const q of others) for (let j = 0; j < MAX_FLAGS; j++) {
          const p = (j - (MAX_FLAGS - 1) / 2) * q.gap;
          if (Math.hypot(q.x + q.dx * p - px, q.z + q.dz * p - pz) < 0.13) return;
        }
        // from the front view: rather not behind somebody's back
        for (const s of this.seats) if (px + pz < s.x + s.z && Math.abs(px - pz - s.x + s.z) < 0.48 && s.x + s.z - px - pz < (lawn && s.seat === 'ground' ? LOW : 2.2)) c += 0.3;
        if (c >= cost) return;
      }
      cost = c;
      best = { x, z, y: 0, dx: d[0], dz: d[1], gap };
    };
    for (const k of TIGHTER) {
      if (best) break;
      const gap = widest * k;
      for (const [i, side] of [0, 0.28, -0.28, 0.5, -0.5, 0.7, -0.7, 0.9, -0.9, 1.05, -1.05].entries()) for (const back of [0.15, 0.42, 0.5, 0.62, 0.78, 0.95, 1.15]) look(gap, -back, side, r, i * 0.05 + back * 0.4);
      for (const side of [0.55, -0.55, 0.68, -0.68, 0.85, -0.85]) for (const ahead of [0.1, -0.2, 0.35, -0.5]) look(gap, ahead, side, f, 0.2 + Math.abs(side) * 0.3);
      if (spot.seat === 'ground') {
        for (const ahead of [0.85, 1.05]) look(gap, ahead, 0, r, 0.4);
        if (lawn) for (const side of [0, 0.28, -0.28]) for (const back of [1.3, 1.45]) look(gap, -back, side, r, back * 0.4);
      }
    }
    best ??= { x: spot.x - f[0] * 0.6, z: spot.z - f[1] * 0.6, y: 0, dx: r[0], dz: r[1], gap: widest * TIGHTER[2]! };
    this.rows.set(spot.id, best);
    return best;
  }

  /** the row of a person at their seat; null: this person shows none now */
  sync(id: AgentId, a: AgentSnapshot, seat: Spot | null, t: number): void {
    if (seat && !this.rows.has(seat.id)) this.soon.add(seat);
    const todos = a.todos;
    const was = this.sets.get(id);
    if (!todos?.length) {
      this.sets.delete(id);
      return;
    }
    let done = 0;
    let sig = '';
    for (const q of todos) {
      if (q.status === 'completed') done++;
      sig += `${q.status[0]}${q.content}\n`;
    }
    const same = was?.sig === sig;
    const stale = was !== undefined && same && (was.stale || (done === todos.length && a.turnStartedAt !== was.turn && a.status === 'working'));
    const n = countFlags(done, todos.length);
    this.sets.set(id, {
      row: seat ? (this.rows.get(seat.id) ?? null) : (was?.row ?? null), seat,
      ...n, total: seat ? n.total : 0, sig, stale,
      turn: stale || !same ? a.turnStartedAt : was.turn,
      pop: was && was.total && n.done > was.done ? t : (was?.pop ?? -1)
    });
  }
  drop(gone: (id: AgentId) => boolean): void {
    for (const id of this.sets.keys()) if (gone(id)) this.sets.delete(id);
  }
  /** whether somebody at (x, z) would stand in the row of this seat, however many sticks there are now */
  crosses(seat: Spot, x: number, z: number): boolean {
    const q = this.rows.get(seat.id);
    if (!q || q.y) return false;
    const half = ((MAX_FLAGS - 1) / 2) * q.gap;
    const o = clamp((x - q.x) * q.dx + (z - q.z) * q.dz, -half, half);
    return Math.hypot(q.x + q.dx * o - x, q.z + q.dz * o - z) < ASIDE;
  }
  /** how large the flags of a row are */
  static size(row: Row): number {
    return row.y ? DESK.scale : FLAG_SCALE;
  }
  /** stick `i` of `total` */
  place(row: Row, total: number, i: number): Pt {
    const o = (i - (total - 1) / 2) * row.gap;
    return [row.x + row.dx * o, row.z + row.dz * o];
  }
}
