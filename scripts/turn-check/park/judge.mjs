/**
 * The scenes of rows.mjs: which piece brings which row, the half of the simulation, the half of the
 * page, and what becomes of the two. A piece whose part of the product is not there yet says so and is
 * a miss; one that breaks off is a miss as well, and never takes the others with it.
 */
import { LIMITS, SPOILT, spoilSource } from './rows.mjs';
import { catches, passes, simulate } from './sim.mjs';
import { Missing, Park } from './park.mjs';
import { loadPark } from './load.mjs';
import { brokenOff, room } from '../limits.mjs';
import { Incomplete } from '../trace.mjs';
import * as alive from './alive.mjs';
import * as flags from './flags.mjs';
import * as handle from './handle.mjs';
import * as steps from './steps.mjs';
import * as me from './me.mjs';
import * as lifts from './lifts.mjs';
import * as things from './things.mjs';
import * as planes from './planes.mjs';
import * as photo from './photo.mjs';
import * as views from './views.mjs';
import * as look from './look.mjs';

/** @typedef {import('./sim.mjs').Read} Read */
/**
 * What a piece gets.
 * @typedef {object} Ctx
 * @property {(o?: import('./park.mjs').Open) => Promise<Park>} open a page of the park; the same one again for the same wish
 * @property {(id: string, value: number, seen: number, note?: string) => void} say `seen`: how often the witness was there
 * @property {(tell: () => void) => void} atEnd as in scenes.mjs `Run`
 * @property {(id: string) => boolean} wants somebody asked for this row
 * @property {() => Promise<any>} map the park's own map and shapes, read from the source
 * @property {string} root the sources the page was built from
 * @property {string | null} spoilt @property {string} pictures folder @property {(text: string) => void} log
 */
/** @typedef {{ rows: string, run: (c: Ctx) => Promise<void> }} Piece */

/** @type {{ PIECES: Piece[], SPOILS: Record<string, string> }[]} */
const FILES = [alive, flags, handle, steps, me, lifts, things, planes, photo, views, look];
/** @type {Piece[]} */
const PIECES = FILES.flatMap((f) => f.PIECES);
/** spoilt versions that belong to the engine or the page: text of a function of the engine, run in the page @type {Record<string, string>} */
const SPOILS = Object.assign({}, ...FILES.map((f) => f.SPOILS));

/** @type {Map<string, Piece>} */
const pieceOf = new Map();
for (const p of PIECES) for (const id of p.rows.split(/\s+/)) {
  if (!LIMITS[id] || LIMITS[id].by === 'sim') throw new Error(`${id}: a piece for a row that has no page`);
  if (pieceOf.has(id)) throw new Error(`${id}: two pieces`);
  pieceOf.set(id, p);
}
for (const name of Object.keys(SPOILS)) if (!SPOILT[name]) throw new Error(`${name}: spoils no row`);

/** rows of the page nobody has written the scene of @returns {string[]} */
export const unwritten = () => Object.keys(LIMITS).filter((id) => LIMITS[id]?.by !== 'sim' && !pieceOf.has(id));
/** can this spoilt version be made on the page? @param {string} name */
export const onPage = (name) => name in SPOILS || spoilSource(name) !== null;

/** @typedef {Read & { ok: boolean, halves: Record<string, Read> }} Judged */

/**
 * @param {import('@playwright/test').Browser} b
 * @param {{ url: string, root: string, rows: string[], pictures: string, spoilt?: string | null, log?: (s: string) => void }} o
 * @returns {Promise<Map<string, Judged>>}
 */
export async function judgePark(b, o) {
  const log = o.log ?? (() => undefined);
  const spoilt = o.spoilt ?? null;
  /** @type {Map<string, Record<string, Read>>} */
  const halves = new Map(o.rows.map((id) => [id, {}]));
  for (const [id, r] of await simulate(o.root, o.rows, spoilt)) /** @type {Record<string, Read>} */ (halves.get(id)).simulation = r;

  const spoil = spoilt ? (SPOILS[spoilt] ?? (spoilSource(spoilt) ? `(e) => (${spoilSource(spoilt)})(e.sim)` : null)) : null;
  /** @type {Map<string, Park>} */
  const pages = new Map();
  try {
    for (const p of new Set(o.rows.flatMap((id) => pieceOf.get(id) ?? []))) {
      const ids = p.rows.split(/\s+/).filter((id) => halves.has(id));
      /** @type {Map<string, Read>} */
      const said = new Map();
      const t = performance.now();
      /** @type {Set<Park>} */
      const used = new Set();
      let why = '';
      let tell = () => {};
      try {
        await p.run({
          spoilt, log, root: o.root, pictures: o.pictures, map: () => loadPark(o.root),
          wants: (id) => ids.includes(id),
          atEnd: (f) => void (tell = f),
          say: (id, value, seen, note = '') => {
            if (!p.rows.split(/\s+/).includes(id)) throw new Error(`${id} is not a row of this piece`);
            if (!ids.includes(id)) return;
            const r = { value, seen, note };
            const had = said.get(id);
            // told twice: the worse one stands
            if (!had || (passes(id, had) && !passes(id, r)) || (passes(id, had) === passes(id, r) && (Number.isNaN(had.value) || room(id, value) < room(id, had.value)))) said.set(id, r);
          },
          open: async (x = {}) => {
            const key = JSON.stringify(x);
            let s = x.fresh ? undefined : pages.get(key);
            if (!s) {
              await pages.get(key)?.close();
              pages.set(key, (s = await Park.start(b, o.url, x, spoil)));
            } else await s.again();
            used.add(s);
            return s;
          }
        });
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        why = err instanceof Missing ? `not there: ${e.message}` : err instanceof Incomplete ? e.message : `broke off: ${e.message.split('\n')[0]}`;
        if (!(err instanceof Missing)) log(`  ${ids.join(' ')} broke off: ${e.stack ?? e.message}`);
        // whatever state the page is in: the next piece gets a new one
        for (const [k, s] of pages) if (used.has(s)) pages.delete(k), await s.close().catch(() => undefined);
      }
      try {
        tell();
      } catch (err) {
        why ||= `broke off: ${err instanceof Error ? err.message : String(err)}`;
      }
      for (const s of used) for (const e of s.told()) log(`  page: ${e}`);
      for (const id of ids) {
        const had = said.get(id);
        /** @type {Record<string, Read>} */ (halves.get(id)).page = had && !why ? had : { seen: had?.seen ?? 0, ...brokenOff(id, why || 'not measured', had) };
      }
      log(`  ${ids.join(' ')}: ${((performance.now() - t) / 1000).toFixed(0)} s`);
    }
  } finally {
    for (const s of pages.values()) await s.close().catch(() => undefined);
  }
  /** @type {Map<string, Judged>} */
  const out = new Map();
  for (const [id, h] of halves) {
    if (LIMITS[id]?.by !== 'sim') h.page ??= { value: NaN, seen: 0, note: 'nobody wrote the scene yet' };
    // both have to pass; the one with less room is told
    const [first, ...more] = Object.entries(h);
    if (!first) continue;
    let [name, r] = first;
    for (const [n, q] of more) if ((passes(id, r) && !passes(id, q)) || (passes(id, r) === passes(id, q) && !(room(id, q.value) >= room(id, r.value)))) [name, r] = [n, q];
    const few = Number.isFinite(r.value) && r.seen < /** @type {import('./rows.mjs').Row} */ (LIMITS[id]).witness.min;
    const note = `${few ? `seen only ${r.seen} times: ` : ''}${r.note}${more.length ? `${r.note ? ', ' : ''}${name}` : ''}`;
    out.set(id, { ...r, note, ok: Object.values(h).every((q) => passes(id, q)), halves: h });
  }
  return out;
}

/** a spoilt version is caught when every half that can judge the row misses it with a number @param {string} id @param {Judged} j */
export const caught = (id, j) => Object.values(j.halves).every((r) => catches(id, r));
