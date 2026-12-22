/** One judgement: all scenes on one page address, the table, the verdict. */
import { mkdirSync } from 'node:fs';
import { LIMITS, band, room, within } from './limits.mjs';
import { SCENES } from './scenes.mjs';
import { Stage } from './lib.mjs';

/** @typedef {import('./limits.mjs').Id} Id */
/** @typedef {{ id: Id, value: number, note: string, ok: boolean }} Found */
/** which scene brings which rows @type {Record<string, Id[]>} */
export const ROWS = {
  pulls: ['start.normal', 'start.hard', 'follow.time', 'follow.back', 'width.turn', 'yank.gain', 'top.max', 'top.reached', 'top.soft', 'normal.speed', 'first.frame', 'first.amount', 'newest.point', 'paints.frame', 'speed.even', 'frames.turn', 'glide.time', 'glide.turn', 'glide.back', 'speed.jumps', 'brake.time', 'brake.back', 'rates.end', 'rates.way', 'pitch.heavier'],
  flights: ['key.turn', 'key.jumps', 'home.front', 'home.short', 'home.jumps', 'home.typing', 'frames.fly', 'fly.jumps', 'fly.break', 'fly.back', 'fly.timed', 'top.max'],
  direct: ['pan.direct', 'frames.pan', 'zoom.direct', 'frames.zoom', 'zoom.over', 'zoom.returns', 'pitch.over', 'pitch.tighter', 'pitch.returns', 'lift.direct', 'frames.lift'],
  widget: ['widget.top', 'widget.jumps', 'widget.lighter', 'widget.home'],
  pictures: ['strokes.slide', 'strokes.creep', 'strokes.same', 'still.flicker', 'rest.pop', 'size.turning'],
  life: ['react.commits', 'labels.jump', 'labels.blink', 'walk.even', 'walk.stall'],
  quiet: ['idle.paints', 'less.frames', 'less.glide'],
  sweeps: ['sweep.jumps'],
  breaks: ['break.turn', 'break.place'],
  homes: ['home.near', 'home.whole', 'rates.fly', 'rates.end', 'brake.time', 'follow.time', 'width.turn', 'top.max'],
  still: ['idle.after', 'less.frames', 'less.system'],
  costs: ['move.p95', 'move.max', 'move.gap'],
  more: ['first.px', 'rates.tilt', 'rates.place', 'head.jumps', 'head.turn', 'late.step', 'late.pop', 'less.frames'],
  large: ['big.move'],
  weight: ['cost.median', 'cost.p95', 'cost.max', 'gap.max', 'later.p95', 'later.max', 'later.gap', 'first.uploads', 'big.fps', 'busy.cost', 'busy.gap', 'top.max'],
  guests: ['guests.task', 'guests.gap']
};

// a limit nobody measures would never be missed
for (const id of Object.keys(LIMITS)) if (!Object.values(ROWS).some((r) => r.includes(/** @type {Id} */ (id)))) throw new Error(`no scene measures ${id}`);

/**
 * @param {import('@playwright/test').Browser} b
 * @param {{ main: string, widget?: string, empty?: string, scenes: string[], pictures: string, people?: number, log?: (s: string) => void }} o
 * @returns {Promise<Found[]>}
 */
export async function judge(b, o) {
  const log = o.log ?? (() => undefined);
  mkdirSync(o.pictures, { recursive: true });
  /** @type {Map<Id, Found>} */
  const found = new Map();
  /** @param {Id} id @param {number} value @param {string} [note] */
  const say = (id, value, note = '') => {
    const ok = within(id, value);
    const had = found.get(id);
    // told twice (the top speed of several scenes): the worse one stands, the one with less room to its limit
    if (!had || (had.ok && !ok) || (had.ok === ok && !(room(id, value) >= room(id, had.value)))) found.set(id, { id, value, note, ok });
  };
  for (const name of o.scenes) {
    const scene = SCENES[name];
    if (!scene) throw new Error(`no scene ${name}: ${Object.keys(SCENES).join(', ')}`);
    const t = performance.now();
    log(name);
    /** @type {Stage[]} */
    const pages = [];
    try {
      await scene({
        say,
        log,
        pictures: o.pictures,
        open: async (x = {}) => {
          const s = await Stage.open(b, (x.widget ? o.widget : x.empty ? o.empty : null) ?? o.main, { w: x.w, h: x.h, people: x.widget || x.empty ? 0 : (o.people ?? 0) });
          pages.push(s);
          if (!x.live) await s.freeze();
          return s;
        }
      });
    } catch (err) {
      log(`  the scene broke off: ${err instanceof Error ? err.message : String(err)}`);
      for (const p of pages) await p.close().catch(() => undefined);
    }
    for (const p of pages) for (const e of new Set(p.errors)) log(`  page: ${e}`);
    // what was not measured is not passed
    for (const id of ROWS[name] ?? []) if (!found.has(id)) say(id, NaN, 'not measured');
    log(`  ${((performance.now() - t) / 1000).toFixed(0)} s`);
  }
  return [...found.values()].sort((p, q) => Object.keys(LIMITS).indexOf(p.id) - Object.keys(LIMITS).indexOf(q.id));
}

/** @param {number} v */
const num = (v) => (Number.isNaN(v) ? 'none' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
/** @param {Found[]} found */
export function table(found) {
  return found
    .map((f) => {
      const l = /** @type {import('./limits.mjs').Limit} */ (LIMITS[f.id]);
      return `${f.ok ? ' ok ' : 'MISS'}  ${f.id.padEnd(15)} ${num(f.value).padStart(7)} ${l.unit.padEnd(5)} ${band(f.id).padEnd(13)} ${l.what}${f.note ? `  (${f.note})` : ''}`;
    })
    .join('\n');
}
