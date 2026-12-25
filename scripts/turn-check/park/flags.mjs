/** The little flags beside a seat, one for every step of the list, as they are drawn. */
import { need, Park } from './park.mjs';

/** @type {import('./judge.mjs').Piece[]} */
export const PIECES = [];
/** @param {string} rows @param {(c: import('./judge.mjs').Ctx) => Promise<void>} run */
const piece = (rows, run) => PIECES.push({ rows, run });

const SITS = "__park.actors().filter((a) => /^a\\d/.test(a.id)).every((a) => !a.outside && a.spot && a.spot === a.goal)";
/**
 * The flags and sticks of the picture, each by the pixels that change when it alone is left out:
 * [kind, px, height, width, whose row it stands in]. `near`: only that person's. Whose it is the simulation
 * says: the outer ones of a row may be nearer to a neighbour. Whether its middle is, is asked by flag.whose.
 */
const EACH = (/** @type {string} */ near = '') => `(() => {
  const all = __park.props().filter((p) => p.kind === 'flag' || p.kind === 'stick');
  const rows = __park.sim().plays.flags;
  const whose = (p) => { for (const [id, s] of rows.sets) if (s.row && !s.stale) for (let i = 0; i < s.total; i++) { const [x, z] = rows.place(s.row, s.total, i); if (Math.hypot(x - p.x, z - p.z) < 1e-6) return id; } };
  return all.map((p) => [p, whose(p)]).filter(([, id]) => !${JSON.stringify(near)} || id === ${JSON.stringify(near)}).map(([p, id]) => {
    const s = __park.e().orbit.view.scale / __park.e().orbit.view.dpr;
    const q = __park.to(p.x, 0.32, p.z);
    const d = __park.drawn((o) => o.kind === p.kind && Math.abs(o.x - p.x) < 1e-6 && Math.abs(o.z - p.z) < 1e-6, __park.around(q, Math.max(20, s * 0.62)));
    return [p.kind, d.n, d.h, d.w, id];
  });
})()`;

piece('flag.count', async ({ open, say }) => {
  const s = await open();
  /** @type {[number, number][]} */
  const lists = [];
  for (let total = 1; total <= 20; total++) for (const done of new Set([0, 1, total >> 1, total - 1, total])) lists.push([done, total]);
  const N = 12;
  await s.many(N, { todos: Park.todos(1, 2) });
  await s.until(SITS, 40, 1000);
  let [diff, n] = [0, 0];
  /** @type {string[]} */
  const notes = [];
  for (let k = 0; k < lists.length; k += N) {
    const now = lists.slice(k, k + N);
    await s.people((t) => Array.from({ length: N }, (_, i) => Park.agent(`a${String(i).padStart(2, '0')}`, t, now[i] ? { todos: Park.todos(...now[i]), turnStartedAt: t + k } : {})));
    await s.wait(1200);
    /** what is there, and what of it can be seen: somebody or a table may stand before a row, so from four sides @type {Map<string, { flag: number, stick: number, seen: Set<number>, all: number }>} */
    const rows = new Map();
    for (const yaw of [0, 180, 90, 270]) {
      if (yaw && [...rows.values()].every((r) => r.seen.size === r.flag + r.stick)) break;
      await s.stage.front(yaw);
      /** @type {[string, number, number, number, string][]} */
      const each = await s.eval(EACH());
      if (!yaw) for (const [kind, , , , id] of each) {
        // one that stands in nobody's row is one too many
        if (!id) {
          diff++, notes.push(`a ${kind} in nobody's row`);
          continue;
        }
        const r = rows.get(id) ?? { flag: 0, stick: 0, seen: new Set(), all: 0 };
        r[/** @type {'flag' | 'stick'} */ (kind)]++;
        rows.set(id, r);
      }
      /** @type {Map<string, number>} */
      const at = new Map();
      for (const [, px, , , id] of each) {
        const i = at.get(id) ?? 0;
        at.set(id, i + 1);
        if (px >= 4) rows.get(id)?.seen.add(i);
      }
    }
    now.forEach(([done, total], i) => {
      const r = rows.get(`a${String(i).padStart(2, '0')}`) ?? { flag: 0, stick: 0, seen: new Set(), all: 0 };
      const all = r.flag + r.stick;
      let d = Math.abs(all - Math.min(8, total));
      if (total <= 8) d += Math.abs(r.flag - done);
      else if (Math.abs(r.flag - (done / total) * 8) > 1) d++;
      // what the simulation says has to be in the picture as well
      if (r.seen.size < all) d += all - r.seen.size;
      if (d) notes.push(`${done} of ${total}: ${r.flag} flags, ${r.stick} sticks, ${r.seen.size} to be seen`);
      if (r.seen.size) n++;
      diff += d;
    });
  }
  need(n, 'no flag in the picture');
  say('flag.count', diff, n, notes.slice(0, 4).join('; ') || `${lists.length} lists, from up to four sides`);
});

piece('flag.size flag.edge', async ({ open, say }) => {
  // on a page of its own: a flag that another scene left behind is still going down
  const s = await open({ fresh: true });
  await s.many(1, { todos: Park.todos(8, 8) });
  await s.until(SITS, 40, 1000);
  await s.wait(1500);
  /** @type {[string, number, number, number, string][]} */
  const eight = (await s.eval(EACH('a00'))).filter((/** @type {any[]} */ p) => p[1] > 0);
  need(eight.length, 'no flag in the picture');
  // one that stands half behind its neighbour is not smaller for it: the middle of eight
  const h = eight.map((p) => p[2]).sort((a, b) => a - b);
  say('flag.size', /** @type {number} */ (h[h.length >> 1]), eight.filter((p) => p[0] === 'flag').length, `${h[0]} to ${h[h.length - 1]} px high`);

  // one flag alone, from close by and from every side
  await s.people((t) => [Park.agent('a00', t, { todos: Park.todos(1, 1) })]);
  await s.wait(1500);
  const f = (await s.props('flag'))[0];
  need(f, 'no flag for a list of one step that is done');
  // out in the open, and without shadows, which are no cloth: which way the cloth turns is asked, not whether a table or a tree stands before it
  const [fx, fz] = [0.3, 4.1];
  await s.eval(`(() => { const s = __park.sim(), get = s.props; s.props = function (out) { get.call(s, out); for (const p of out) if (p.kind === 'flag') [p.x, p.z] = [${fx}, ${fz}]; }; for (const d of __park.e().gpu?.crowns ?? []) d.mesh = __park.nothing(d.mesh); const g = __park.e().gpu, draw = g.render; g.render = function (w, h, v, list, how) { for (const d of list) d.shadow = false; return draw.call(this, w, h, v, list, how); }; })()`);
  /** @type {number[]} */
  const w = [];
  for (let yaw = 0; yaw < 360; yaw += 15) {
    await s.eval(`__probe.engine().setPose({ yaw: ${(yaw * Math.PI) / 180}, pitch: 0.6, scale: 6, x: ${fx}, y: 0.4, z: ${fz} }, 0)`);
    await s.stage.rest(500);
    // the cloth without its stick: the widest line of the pixels it makes, less the two px of the pole
    const px = await s.eval(`(() => {
      const f = __park.props('flag')[0], q = __park.to(f.x, 0.42, f.z), r = __park.around(q, 170);
      __park.paint();
      const a = __park.pixels(r), b = __park.without((p) => p.kind === 'flag', () => __park.pixels(r));
      let most = 0;
      for (let y = 0; y < a.height; y++) {
        let [x0, x1] = [1e9, -1];
        for (let x = 0; x < a.width; x++) {
          const i = 4 * (y * a.width + x);
          if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) <= 16) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
        }
        most = Math.max(most, x1 - x0 + 1);
      }
      return most;
    })()`);
    // nothing at all is the narrowest there is
    w.push(px);
  }
  need(Math.max(...w) > 0, 'the flag is nowhere to be seen');
  say('flag.edge', (100 * Math.min(...w)) / Math.max(...w), w.length, `${Math.min(...w)} to ${Math.max(...w)} px wide, narrowest at yaw ${w.indexOf(Math.min(...w)) * 15}`);
});

/** @type {Record<string, string>} */
export const SPOILS = {
  // whatever way the engine turns them for the eye: half as large, and always for the same side
  // whichever way the engine turns them: the model has the last word
  sideways: `(e) => { const go = e.gpu.render.bind(e.gpu); e.gpu.render = (w, h, v, list, how) => { const flags = e.propGpu?.get('flag') ?? []; for (const d of list) if (flags.includes(d.mesh)) { const m = d.model, k = Math.hypot(m[4], m[5], m[6]), c = Math.SQRT1_2 * k; m[0] = c; m[1] = 0; m[2] = -c; m[4] = 0; m[5] = k; m[6] = 0; m[8] = c; m[9] = 0; m[10] = c; } return go(w, h, v, list, how); }; }`
};
