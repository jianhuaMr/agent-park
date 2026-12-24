/**
 * The half of the rows of rows.mjs that the simulation alone can judge: in this process, without a
 * browser, on made-up people and a clock of its own. `loadPark` takes the sources as they are.
 *
 *   node scripts/turn-check/park/sim.mjs [folder of the work copy] [--only=lift,photo.time] [--good] [--json]
 *
 * Every row twice or more: as the work copy is (has to pass), and with each of its spoilt versions (has
 * to miss, with a number, while the witness is there). `--good`: only the first. Ends with 1 when
 * anything is not so.
 */
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CLOCK, LIMITS, SPOILT, spoilSource } from './rows.mjs';
import { PIECES_1 } from './sim-1.mjs';
import { PIECES_2 } from './sim-2.mjs';
import { maker } from './world.mjs';

/** what was read, and how often its witness was seen @typedef {{ value: number, seen: number, note: string }} Read */

const PIECES = [...PIECES_1, ...PIECES_2];
const MINE = Object.keys(LIMITS).filter((id) => LIMITS[id]?.by.startsWith('sim'));
{
  const said = PIECES.flatMap((p) => p.rows);
  for (const id of MINE) if (said.filter((q) => q === id).length !== 1) throw new Error(`${id}: ${said.includes(id) ? 'two pieces' : 'no piece'} for it`);
  for (const id of said) if (!MINE.includes(id)) throw new Error(`${id}: a piece without a row for the simulation`);
}

/** @type {Map<string, Promise<any>>} */
const parks = new Map();
/**
 * @param {string} root the work copy @param {string[]} rows those of them that need the page are left out
 * @param {string | null} [spoilt]
 * @returns {Promise<Map<string, Read>>}
 */
export async function simulate(root, rows, spoilt = null) {
  const wanted = rows.filter((id) => MINE.includes(id));
  /** @type {Map<string, Read>} */
  const out = new Map();
  if (!wanted.length) return out;
  if (!parks.has(root)) parks.set(root, import('./load.mjs').then((l) => l.loadPark(root)));
  const park = await parks.get(root);
  if (park.offDutyHour?.(new Date(CLOCK.ms).getHours())) throw new Error('at the time of the scenes the colleagues would be at home');
  const code = spoilt && spoilSource(spoilt);
  const m = maker(park, CLOCK.ms, code ? new Function(`return ${code}`)() : null);
  // the time of day and chance are the scenes' own: whoever asks the computer for them is told
  const [clock, chance] = [Date.now, Math.random];
  /** @param {string} what */
  const no = (what) => () => {
    throw new Error(`a scene asked for ${what}`);
  };
  Date.now = no('the time of the computer');
  Math.random = no('chance');
  try {
    for (const p of PIECES) {
      if (!p.rows.some((id) => wanted.includes(id))) continue;
      try {
        p.run({ park, m, World: m.World, say: (id, value, seen, note = '') => void (wanted.includes(id) && out.set(id, { value, seen, note })) });
      } catch (e) {
        for (const id of p.rows) if (wanted.includes(id) && !out.has(id)) out.set(id, { value: NaN, seen: 0, note: `broke off: ${e instanceof Error ? e.message : e}` });
      }
    }
  } finally {
    Date.now = clock;
    Math.random = chance;
  }
  for (const id of wanted) if (!out.has(id)) out.set(id, { value: NaN, seen: 0, note: 'not measured' });
  return out;
}

/** passed: a number inside the limit, and the scene really took place @param {string} id @param {Read} r */
export function passes(id, r) {
  const l = /** @type {import('./rows.mjs').Row} */ (LIMITS[id]);
  return Number.isFinite(r.value) && r.seen >= l.witness.min && r.value >= (l.min ?? -Infinity) - 1e-9 && r.value <= (l.max ?? Infinity) + 1e-9;
}
/** caught: a number outside of the limit, and the scene really took place @param {string} id @param {Read} r */
export function catches(id, r) {
  return Number.isFinite(r.value) && r.seen >= /** @type {import('./rows.mjs').Row} */ (LIMITS[id]).witness.min && !passes(id, r);
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? null;
  const root = resolve(args.find((a) => !a.startsWith('--')) ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..'));
  const wanted = MINE.filter((id) => !only || only.some((q) => id === q || id.startsWith(`${q}.`)));
  const began = performance.now();
  const good = await simulate(root, wanted);
  /** row -> spoilt version -> what was read @type {Map<string, Map<string, Read>>} */
  const bad = new Map();
  if (!args.includes('--good')) for (const [name, s] of Object.entries(SPOILT)) {
    const rows = s.rows.filter((id) => wanted.includes(id));
    for (const [id, f] of await simulate(root, rows, name)) bad.set(id, (bad.get(id) ?? new Map()).set(name, f));
  }
  const num = (/** @type {number} */ v) => (Number.isFinite(v) ? String(+v.toFixed(3)) : 'none');
  let wrong = 0;
  const result = wanted.map((id) => {
    const g = /** @type {Read} */ (good.get(id));
    const spoilt = [...(bad.get(id) ?? [])].map(([name, f]) => ({ name, ...f, caught: catches(id, f) }));
    if (!passes(id, g) || spoilt.some((b) => !b.caught)) wrong++;
    return { id, ...g, ok: passes(id, g), spoilt };
  });
  if (args.includes('--json')) console.log(JSON.stringify(result));
  else {
    for (const r of result) {
      const l = /** @type {import('./rows.mjs').Row} */ (LIMITS[r.id]);
      const band = l.min === undefined ? `<= ${l.max}` : l.max === undefined ? `>= ${l.min}` : `${l.min} to ${l.max}`;
      const spoilt = r.spoilt.map((b) => `${b.name}: ${num(b.value)}${b.caught ? '' : ` NOT CAUGHT (seen ${b.seen}) ${b.note}`}`).join(', ');
      console.log(`${r.ok ? ' ok ' : 'MISS'} ${r.id.padEnd(16)} ${num(r.value).padStart(8)} ${l.unit.padEnd(3)} ${band.padEnd(14)} seen ${String(r.seen).padEnd(6)} ${spoilt}${r.note ? `  (${r.note})` : ''}`);
    }
    const n = result.reduce((k, r) => k + r.spoilt.length, 0);
    console.log(`\n${result.length} rows of the simulation in ${((performance.now() - began) / 1000).toFixed(0)} s; missed: ${result.filter((r) => !r.ok).map((r) => r.id).join(', ') || 'none'}; spoilt versions caught: ${result.reduce((k, r) => k + r.spoilt.filter((b) => b.caught).length, 0)} of ${n}`);
  }
  process.exitCode = wrong ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
