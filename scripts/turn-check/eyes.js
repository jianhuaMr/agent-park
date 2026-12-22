/**
 * Runs in the page: compares pictures (read as text by scenes.mjs, like probe.js). Everything is
 * taken from the picture itself; of the camera it knows only which place of the ground lies under
 * which pixel (the engine's `pick`).
 */
window.__eyes = (() => {
  const P = window.__probe;
  const scratch = document.createElement('canvas');
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  /** grey levels of a canvas, in its own pixels @param {HTMLCanvasElement} from */
  function grey(from) {
    if (scratch.width !== from.width || scratch.height !== from.height) [scratch.width, scratch.height] = [from.width, from.height];
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(from, 0, 0);
    const d = ctx.getImageData(0, 0, from.width, from.height).data;
    const g = new Float32Array(from.width * from.height);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
    return { g, w: from.width, h: from.height };
  }
  /** the picture without names: what the graphics card made, or the page canvas when that is the same */
  const drawn = () => P.main()?.canvas ?? P.pageCanvas();

  /** ground → px of the picture `w` wide: least squares over places that are open ground */
  function mapping(w, h) {
    const e = P.engine();
    if (typeof e.pick !== 'function') return null;
    const r = P.pageCanvas().getBoundingClientRect();
    const pts = [];
    for (let i = 1; i < 16; i++) for (let j = 1; j < 12; j++) {
      const [x, y] = [(r.width * i) / 16, (r.height * j) / 12];
      const k = e.pick(r.x + x, r.y + y);
      if (k?.kind === 'ground') pts.push([k.x, k.z, (x * w) / r.width, (y * h) / r.height]);
    }
    if (pts.length < 6) return null;
    // normal equations of (X, Z, 1) → sx and → sy
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const bx = [0, 0, 0];
    const by = [0, 0, 0];
    for (const [X, Z, sx, sy] of pts) {
      const v = [X, Z, 1];
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) M[a][b] += v[a] * v[b];
        bx[a] += v[a] * sx;
        by[a] += v[a] * sy;
      }
    }
    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(M);
    const solve = (b) => [0, 1, 2].map((c) => det(M.map((row, a) => row.map((q, k) => (k === c ? b[a] : q)))) / D);
    const [ax, ay] = [solve(bx), solve(by)];
    const off = Math.max(...pts.map(([X, Z, sx, sy]) => Math.hypot(ax[0] * X + ax[1] * Z + ax[2] - sx, ay[0] * X + ay[1] * Z + ay[2] - sy)));
    return { ax, ay, off };
  }

  const N = 56; // samples along a patch
  const SIDE = 1.3; // metres: open grass between the furniture
  const INK = 6; // grey levels: dabs are weaker, ink is stronger
  const RIM = 12; // samples kept free around it, for the search
  function patch(f, X, Z) {
    const { g, w, h, m } = f;
    const out = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [x, z] = [X + ((i + 0.5) / N - 0.5) * SIDE, Z + ((j + 0.5) / N - 0.5) * SIDE];
      const [sx, sy] = [m.ax[0] * x + m.ax[1] * z + m.ax[2] - 0.5, m.ay[0] * x + m.ay[1] * z + m.ay[2] - 0.5];
      if (sx < 1 || sy < 1 || sx > w - 3 || sy > h - 3) return null;
      const [a, b] = [Math.floor(sx), Math.floor(sy)];
      const [u, v] = [sx - a, sy - b];
      const k = b * w + a;
      out[j * N + i] = (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + w] * (1 - u) + g[k + w + 1] * u) * v;
    }
    return out;
  }
  /** what is left without the slow changes (light, patches of the lawn): the dabs */
  function fine(p) {
    const S = new Float64Array((N + 1) * (N + 1));
    for (let j = 0; j < N; j++) for (let i = 0, row = 0; i < N; i++) S[(j + 1) * (N + 1) + i + 1] = S[j * (N + 1) + i + 1] + (row += p[j * N + i]);
    const out = new Float32Array(N * N);
    const R = 7;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [a, b, c, d] = [Math.max(0, i - R), Math.max(0, j - R), Math.min(N, i + R + 1), Math.min(N, j + R + 1)];
      out[j * N + i] = p[j * N + i] - (S[d * (N + 1) + c] - S[b * (N + 1) + c] - S[d * (N + 1) + a] + S[b * (N + 1) + a]) / ((c - a) * (d - b));
    }
    return out;
  }
  /** likeness (−1…1) of two patches, the second one moved by (dx, dy) samples */
  function like(a, b, dx, dy) {
    let [aa, bb, ab] = [0, 0, 0];
    for (let j = RIM; j < N - RIM; j++) for (let i = RIM; i < N - RIM; i++) {
      const p = a[j * N + i];
      const q = b[(j + dy) * N + i + dx];
      aa += p * p;
      bb += q * q;
      ab += p * q;
    }
    return ab / Math.sqrt(aa * bb + 1e-9);
  }
  /** how far the dabs of patch b lie from those of a, in samples, and how alike they are unmoved */
  function slide(a, b) {
    let best = [-2, 0, 0];
    for (let dy = -RIM + 1; dy < RIM; dy++) for (let dx = -RIM + 1; dx < RIM; dx++) {
      const l = like(a, b, dx, dy);
      if (l > best[0]) best = [l, dx, dy];
    }
    const [l, x, y] = best;
    const peak = (m, p) => (Math.abs(m + p - 2 * l) < 1e-9 ? 0 : (0.5 * (m - p)) / (m + p - 2 * l));
    const at = (dx, dy) => (Math.max(Math.abs(dx), Math.abs(dy)) < RIM ? like(a, b, dx, dy) : l);
    return { dx: x + peak(at(x - 1, y), at(x + 1, y)), dy: y + peak(at(x, y - 1), at(x, y + 1)), best: l, same: like(a, b, 0, 0) };
  }

  /** the dabs of a place of open lawn; null where furniture, a path or the edge of a shadow lies in it */
  function lawn(f, X, Z) {
    const p = patch(f, X, Z);
    if (!p) return null;
    const q = fine(p);
    let s = 0;
    for (let i = 0; i < q.length; i++) {
      s += q[i] * q[i];
      // a tuft of grass in ink must not speak louder than the dabs around it
      q[i] = Math.max(-INK, Math.min(INK, q[i]));
    }
    s = Math.sqrt(s / q.length);
    return s < 0.6 || s > 5.5 ? null : q;
  }

  const kept = [];
  return {
    /** keep every picture from now on: 'drawn' = without names, 'page' = as seen, 'png' = as seen, for a file */
    watch(what) {
      kept.length = 0;
      P.S.after = what ? () => {
        if (what === 'png') return void kept.push(P.pageCanvas().toDataURL('image/png'));
        const f = grey(what === 'drawn' ? drawn() : P.pageCanvas());
        if (what === 'drawn') f.m = mapping(f.w, f.h);
        kept.push(f);
      } : null;
    },
    take() {
      const k = kept.slice();
      this.watch('');
      return k;
    },
    /** dabs of the lawn in frames `far` apart: median slide and likeness over all open places */
    strokes(far) {
      const out = { slide: [], same: [], motion: [], off: 0, places: 0 };
      for (let k = 0; k + far < kept.length; k++) {
        const [A, B] = [kept[k], kept[k + far]];
        if (!A.m || !B.m) return null;
        out.off = Math.max(out.off, A.m.off, B.m.off);
        for (let X = -11; X <= 11; X += 0.65) for (let Z = -11; Z <= 11; Z += 0.65) {
          // on the island, and in front of its middle: further back the crowns of the trees stand before the lawn
          if (Math.hypot(X, Z) > 8.5 || A.m.ay[0] * X + A.m.ay[1] * Z < 0) continue;
          const [p, q] = [lawn(A, X, Z), lawn(B, X, Z)];
          if (!p || !q) continue;
          const at = (f) => [f.m.ax[0] * X + f.m.ax[1] * Z + f.m.ax[2], f.m.ay[0] * X + f.m.ay[1] * Z + f.m.ay[2]];
          const [u, v] = [at(A), at(B)];
          const moved = Math.hypot(u[0] - v[0], u[1] - v[1]);
          // where the picture hardly moves there is nothing to tell
          if (moved < 1) continue;
          const r = slide(p, q);
          const [mx, mz] = [(r.dx * SIDE) / N, (r.dy * SIDE) / N];
          out.slide.push(Math.hypot(B.m.ax[0] * mx + B.m.ax[1] * mz, B.m.ay[0] * mx + B.m.ay[1] * mz));
          out.same.push(r.same);
          out.motion.push(moved);
          out.places++;
        }
      }
      const mid = (v) => v.sort((a, b) => a - b)[v.length >> 1] ?? NaN;
      return { slide: mid(out.slide), same: 100 * mid(out.same), motion: mid(out.motion), off: out.off, places: out.places };
    },
    /** change of the whole picture between neighbours: mean per block, the liveliest tenth (people) left out */
    changes() {
      const B = 24;
      const out = [];
      for (let k = 1; k < kept.length; k++) {
        const [a, b] = [kept[k - 1], kept[k]];
        if (a.w !== b.w || a.h !== b.h) {
          out.push(99);
          continue;
        }
        const blocks = [];
        for (let y = 0; y + B <= a.h; y += B) for (let x = 0; x + B <= a.w; x += B) {
          let s = 0;
          for (let j = y; j < y + B; j += 2) for (let i = x; i < x + B; i += 2) s += Math.abs(a.g[j * a.w + i] - b.g[j * a.w + i]);
          blocks.push(s / ((B * B) / 4));
        }
        blocks.sort((p, q) => p - q);
        const n = Math.floor(blocks.length * 0.9);
        out.push(blocks.slice(0, n).reduce((s, v) => s + v, 0) / n);
      }
      return out;
    },
    /**
     * % of the pixels that went to and fro by more than `least` grey levels in all, over the kept
     * pictures; null when the picture never changed: then there was nothing to see
     */
    toAndFro(least) {
      const n = kept[0].g.length;
      if (kept.some((f) => f.g.length !== n)) return 100;
      let bad = 0;
      let moved = 0;
      for (let i = 0; i < n; i++) {
        let way = 0;
        for (let k = 1; k < kept.length; k++) way += Math.abs(kept[k].g[i] - kept[k - 1].g[i]);
        if (way > 0) moved++;
        if (way - Math.abs(kept[kept.length - 1].g[i] - kept[0].g[i]) > least) bad++;
      }
      return moved ? (100 * bad) / n : null;
    }
  };
})();
