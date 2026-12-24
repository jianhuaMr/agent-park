/**
 * Runs in the page (read as text by park.mjs, after probe.js): what the scenes of park/ ask of a
 * page. It reads the simulation and the camera through the engine's own fields, and whether something
 * is really drawn from the pixels: the same frozen moment painted with it and without it.
 */
(() => {
  const P = window.__probe;
  const e = () => P.engine();
  const sim = () => e().sim;
  const box = () => P.pageCanvas().getBoundingClientRect();
  const dpr = () => e().orbit.view.dpr;
  /** CSS px on the page of a point of the park */
  const to = (x, y, z) => {
    const r = box();
    const [px, py] = e().orbit.toScreen(x, y, z);
    return { x: r.x + px / dpr(), y: r.y + py / dpr() };
  };
  /** the point of the ground under CSS px of the page */
  const ground = (px, py) => {
    const r = box();
    return e().orbit.ground((px - r.x) * dpr(), (py - r.y) * dpr());
  };
  const props = (kind) => {
    const out = [];
    sim().props(out);
    return out.filter((p) => !kind || p.kind === kind).map((p) => ({ ...p }));
  };
  const actors = () => [...sim().actors.values()];
  const plain = (a) => a && { id: a.id, kind: a.kind, level: a.level, x: a.x, y: a.y, z: a.z, yaw: a.yaw, scale: a.scale, v: a.v, free: a.free, habit: a.habit, outside: a.outside, helper: a.helper, seat: a.spot?.id ?? null, how: a.spot?.seat ?? null, goal: a.goal?.id ?? null, play: a.play?.kind ?? null, ways: a.way.length, pose: [...a.pose], waveTill: a.waveTill, air: !!a.air };
  const me = () => actors().find((a) => a.kind === 'me');

  /** the pixels of the page canvas around a place (CSS px of the page), as the eye sees them now */
  const own = document.createElement('canvas');
  const pixels = (r) => {
    const b = box();
    const c = P.pageCanvas();
    const k = c.width / b.width;
    const [x, y, w, h] = r ? [Math.round((r.x - b.x) * k), Math.round((r.y - b.y) * k), Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k))] : [0, 0, c.width, c.height];
    own.width = w;
    own.height = h;
    const g = own.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, -x, -y);
    return g.getImageData(0, 0, w, h);
  };
  /** where two pictures differ by more than `by` of 255: how many, their box and middle; px of the picture */
  const changed = (a, b, by = 12) => {
    let [n, x0, y0, x1, y1, sx, sy] = [0, 1e9, 1e9, -1, -1, 0, 0];
    for (let i = 0, y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++, i += 4) {
      if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) <= by) continue;
      n++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return { n, w: n ? x1 - x0 + 1 : 0, h: n ? y1 - y0 + 1 : 0, x: n ? sx / n : 0, y: n ? sy / n : 0, x0: n ? x0 : 0, y0: n ? y0 : 0 };
  };
  /** this very moment, painted once more */
  const paint = () => e().step(0);
  /** … with some of the things left out: `keep(prop)` */
  const without = (drop, look) => {
    const s = sim();
    const get = s.props;
    s.props = (out) => {
      const all = [];
      get.call(s, all);
      for (const p of all) if (!drop(p)) out.push(p);
    };
    try {
      paint();
      return look();
    } finally {
      s.props = get;
      if (Object.getPrototypeOf(s).props === get) delete s.props;
      paint();
    }
  };
  /** the pixels a thing makes: `drop` says which props, `r` where to look (all of the canvas without it) */
  const drawn = (drop, r, by) => {
    paint();
    const a = pixels(r);
    return changed(a, without(drop, () => pixels(r)), by);
  };
  /** the pixels somebody makes: painted once with them far away under the ground */
  const person = (id, r, by) => {
    const a = sim().actors.get(id);
    paint();
    const was = pixels(r);
    const y = a.y;
    a.y = -60;
    paint();
    const now = pixels(r);
    a.y = y;
    paint();
    return changed(was, now, by);
  };
  /**
   * How much of each face the picture shows: the same moment painted with and without that person, in the
   * round of the head, read before anything is written over the picture. Shares, 1 = all of it to be seen.
   * `hip`: where a pose keeps the height of the hips. `out`: the share that lies outside of the picture, which
   * is not to be seen either. `trunk`: one that the picture leaves out, and that hides all the same
   */
  const over = document.createElement('canvas');
  const faces = (who, hip, trunk) => {
    const g = e().gpu.canvas;
    const [w, h, k] = [g.width, g.height, e().view.scale];
    const at = who.map((a) => {
      const [x, y] = e().orbit.toScreen(a.x, a.y + (a.pose[hip] + 0.675) * a.scale, a.z);
      const [rx, ry] = [0.25 * a.scale * k, 0.24 * a.scale * k];
      let bole = null;
      if (trunk && e().orbit.near(trunk.x, trunk.z) > e().orbit.near(a.x, a.z)) {
        const [tx, low] = e().orbit.toScreen(trunk.x, 0, trunk.z);
        bole = { x: tx, r: trunk.r * k, low, high: e().orbit.toScreen(trunk.x, trunk.top, trunk.z)[1] };
      }
      return { a, bole, x0: Math.round(x - rx), y0: Math.round(y - ry), w: Math.max(2, Math.round(2 * rx)), h: Math.max(2, Math.round(2 * ry)) };
    });
    over.width = w;
    over.height = h;
    const c = over.getContext('2d', { willReadFrequently: true });
    const read = (q) => c.getImageData(q.x0, q.y0, q.w, q.h).data;
    paint();
    c.drawImage(g, 0, 0);
    const all = at.map(read);
    const out = at.map((q, i) => {
      const y = q.a.y;
      q.a.y = -60;
      paint();
      c.clearRect(q.x0, q.y0, q.w, q.h);
      c.drawImage(g, q.x0, q.y0, q.w, q.h, q.x0, q.y0, q.w, q.h);
      q.a.y = y;
      const [a, b] = [all[i], read(q)];
      let [n, on, out] = [0, 0, 0];
      for (let v = 0, o = 0; v < q.h; v++) for (let u = 0; u < q.w; u++, o += 4) {
        const [du, dv] = [((u + 0.5) / q.w) * 2 - 1, ((v + 0.5) / q.h) * 2 - 1];
        if (du * du + dv * dv > 1) continue;
        n++;
        const [X, Y] = [q.x0 + u, q.y0 + v];
        if (X < 0 || Y < 0 || X >= w || Y >= h) out++;
        else if (q.bole && Math.abs(X - q.bole.x) < q.bole.r && Y > q.bole.high && Y < q.bole.low) continue;
        else if (Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]), Math.abs(a[o + 3] - b[o + 3])) > 2) on++;
      }
      return { id: q.a.id, seen: on / n, out: out / n };
    });
    paint();
    return out;
  };
  /**
   * The same with only the people, the ground and the trunk of the big tree in the picture: the rule for new
   * places asks who is behind somebody else or that trunk. Leaves give way by themselves, and that takes them a
   * moment. A trunk is of one piece with its leaves, so it is put back as a post
   */
  const among = (who, hip, trunk) => {
    const g = e().gpu;
    const had = g.crowns.map((d) => d.mesh);
    g.crowns.forEach((d) => (d.mesh = nothing(d.mesh)));
    g.keptOf.scale = 0;
    try {
      return without(() => true, () => faces(who, hip, trunk));
    } finally {
      g.crowns.forEach((d, i) => (d.mesh = had[i]));
      g.keptOf.scale = 0;
      paint();
    }
  };
  /** a place on somebody's body the hand can press: nothing else is there, not even their own bubble */
  const body = (id) => {
    const a = sim().actors.get(id);
    if (!a) return null;
    for (const up of [0.45, 0.6, 0.35, 0.75, 0.25, 0.9]) for (const side of [0, 4, -4, 8, -8]) {
      const p = to(a.x, a.y + up * a.scale, a.z);
      p.x = Math.round(p.x + side);
      p.y = Math.round(p.y);
      if (document.elementFromPoint(p.x, p.y) !== P.pageCanvas()) continue;
      const k = e().pick(p.x, p.y);
      if (k && k.kind === 'person' && k.id === id && !k.bubble) return p;
    }
    return null;
  };
  /**
   * A model of nothing in the place of this one. The engine draws a surface in parts (what is round has an
   * outline, what lies level is painted first): each of its numbers has to be 0. With the number of all its
   * corners alone the round part of a crown stayed in the picture. Only the kinds of its corner numbers stay
   */
  const none = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, /type/i.test(k) ? v : typeof v === 'number' ? 0 : Array.isArray(v) ? v.map(() => 0) : v]));
  const nothing = (m) => ({ ...m, near: none(m.near), afar: none(m.afar), inkCount: 0, markCount: 0, heldLines: [0, 0] });
  /** the picture with a tree crown left out: number `i`, as the engine keeps them; null: it keeps none */
  const crown = (i, look) => {
    const g = e().gpu;
    const d = g?.crowns?.[i];
    if (!d) return null;
    // the still park is drawn without looking at a place of its own: the crown itself has to be empty
    const m = d.mesh;
    const again = () => {
      if (g.keptOf) g.keptOf.scale = 0;
      paint();
    };
    d.mesh = nothing(m);
    try {
      again();
      return look();
    } finally {
      d.mesh = m;
      again();
    }
  };
  /**
   * From now on a click on a thing is only written down (`taps`), nothing moves for it: hundreds of
   * clicks find the park as it was. `off`: as before.
   */
  const taps = [];
  let undo = null;
  const spy = (on, through) => {
    undo?.();
    undo = null;
    taps.length = 0;
    if (!on) return;
    const [s, g] = [sim(), e()];
    const was = [s.touch, s.walkMe, g.emit];
    s.touch = (kind, index, x, z) => (taps.push(kind + index), through ? was[0].call(s, kind, index, x, z) : true);
    if (!through) s.walkMe = () => (taps.push('walk'), false);
    g.emit = function (n, v) {
      if (n !== 'openDelivery') return was[2].apply(this, arguments);
      taps.push('folders0');
    };
    undo = () => ([s.touch, s.walkMe, g.emit] = was);
  };
  const around = (p, d) => ({ x: p.x - d, y: p.y - d, w: 2 * d, h: 2 * d });
  const view = () => {
    const p = e().getPose();
    return { yaw: (p.yaw * 180) / Math.PI, pitch: (p.pitch * 180) / Math.PI, scale: e().getScale(), x: p.x, y: p.y, z: p.z };
  };
  /** what is written over people, and the heads at the edge: as the engine keeps it for the next picture */
  const tags = () => {
    const list = e().tags?.list;
    if (!list) return null;
    const [b, k, r] = [box(), dpr(), (e().tags.heads?.[0]?.w ?? 0) / 2];
    return list.map((t) => ({ box: { x: b.x + t.b.x / k, y: b.y + t.b.y / k, w: t.b.w / k, h: t.b.h / k }, brief: t.brief, head: { x: b.x + (t.ex.at + r) / k, y: b.y + (t.ey.at + r) / k, r: r / k }, id: t.a.id, says: t.say && t.talk.at > 0.05 ? t.text : '', level: t.level, name: t.call.at > 0.05 || (t.say && t.talk.at > 0.05) ? t.a.snap.displayName : '', away: t.away || t.edge.at > 0.05, strong: t.edge.at}));
  };
  window.__park = { e, tags, sim, box, to, ground, props, actors, plain, me, pixels, changed, paint, without, drawn, person, faces, among, body, crown, nothing, spy, taps, around, view, heard: [] };
  // what the engine tells the page, from now on
  if (typeof e().on === 'function') for (const n of ['select', 'follow', 'activate', 'openDelivery', 'openStaff', 'view', 'hover', 'pointerOverContent', 'gathered']) e().on(n, (v) => window.__park.heard.push([n, v]));
})();
