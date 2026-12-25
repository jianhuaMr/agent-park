/**
 * Runs in the page before anything of the page (read as text by lib.mjs, not a module).
 *
 * It owns the page's clock, so that a frame happens exactly when the rig says so:
 *   live     the browser's own clock and frames; every frame is weighed (CPU, GPU, painted or not), and
 *            told is when it really ran: a frame that waited behind something else keeps the time of the
 *            beat it was meant for
 *   clocked  time stands still until `frames()` moves it on: 60, 120, 144 or 480 frames a second,
 *            the same on a busy machine as on an idle one
 * and it listens at the borders of the page (timers, events, WebGL, the page canvas), never inside
 * the product: what it needs to know of the camera it asks the engine's public methods.
 */
(() => {
  const realNow = performance.now.bind(performance);
  const BrowserDate = Date;
  /**
   * Every page opens at ten in the morning, 15 January 2026: people without a session go home between
   * 20:00 and 07:00, so the number of people in the park would depend on when the rig runs.
   */
  const SHIFT = new BrowserDate(2026, 0, 15, 10, 0, 0).getTime() - BrowserDate.now();
  class RealDate extends BrowserDate {
    static now() {
      return BrowserDate.now() + SHIFT;
    }
  }
  const native = {
    raf: window.requestAnimationFrame.bind(window),
    set: window.setTimeout.bind(window),
    clear: window.clearTimeout.bind(window)
  };
  let clocked = false;
  /** virtual time (ms, on the scale of performance.now) and what Date.now() is ahead of it */
  let vt = 0;
  let ahead = 0;
  // a loop that waits for the clock must still end
  const nowMs = () => (clocked ? (vt += 1e-7) : realNow());

  const S = {
    /** ms of page code since the last frame ended */
    cpu: 0,
    depth: 0,
    commits: 0,
    /** what the last frames were like */
    log: [],
    recording: false,
    words: false,
    /** id of somebody to keep an eye on */
    track: null,
    /** asked after every frame, for its row @type {null | (() => unknown)} */
    watch: null,
    asked: 0,
    paints: 0,
    presents: 0,
    copies: 0,
    draws: 0,
    /** things that have no place in a gesture: [what, times] */
    heavy: {},
    /** double clicks as the browser sees them */
    doubles: 0,
    /** what a hand did since the last frame of a live run: [what, when it did it] */
    heard: [],
    said: [],
    gpuName: '',
    timer: ''
  };

  /** run page code and count its time (only the outermost call) */
  function weigh(fn, self, args) {
    if (S.depth) return fn.apply(self, args);
    S.depth = 1;
    const a = realNow();
    try {
      return fn.apply(self, args);
    } finally {
      S.cpu += realNow() - a;
      S.depth = 0;
    }
  }
  function safely(fn, args) {
    try {
      weigh(fn, window, args);
    } catch (err) {
      reportError(err);
    }
  }

  // ---------------------------------------------------------------- clock

  performance.now = nowMs;
  class RigDate extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(RigDate.now());
    }
    static now() {
      return clocked ? Math.floor(vt + ahead) : RealDate.now();
    }
  }
  window.Date = RigDate;
  const stamps = new WeakMap();
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp');
  Object.defineProperty(Event.prototype, 'timeStamp', {
    configurable: true,
    get() {
      const t = stamps.get(this);
      return t === undefined ? stamp.get.call(this) : t;
    }
  });
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointerrawupdate', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'wheel', 'keydown', 'keyup'])
    window.addEventListener(type, (e) => clocked && stamps.set(e, vt), { capture: true, passive: true });
  // told before anything of the page can keep it to itself
  window.addEventListener('dblclick', () => S.doubles++, { capture: true, passive: true });
  // … and what sets something going, with the time at which the hand did it, however late the page hears of it:
  // a key, the wheel, a double click; the first px of a pull, the px with which it is no click any more, and the
  // first report after that: a push aside does not catch up on the px that made it one
  let press = null;
  const hear = (what, e) => S.recording && !clocked && S.heard.push([what, stamp.get.call(e)]);
  const from = (type, fn) => window.addEventListener(type, fn, { capture: true, passive: true });
  from('keydown', (e) => hear(e.key, e));
  from('wheel', (e) => hear('wheel', e));
  from('dblclick', (e) => hear('dblclick', e));
  from('pointerdown', (e) => (press = { x: e.clientX, y: e.clientY, px: false, drag: null, along: false }));
  from('pointermove', (e) => {
    if (!press || !e.buttons || clocked) return;
    if (press.drag && !press.along && Math.hypot(e.clientX - press.drag.x, e.clientY - press.drag.y) >= 1) hear('along', e), (press.along = true);
    // several reports of the mouse come as one event with the time of the last
    const all = e.getCoalescedEvents();
    for (const q of all.length ? all : [e]) {
      const far = Math.hypot(q.clientX - press.x, q.clientY - press.y);
      if (far >= 1 && !press.px) hear('px', q), (press.px = true);
      if (far > 4 && !press.drag) hear('drag', q), (press.drag = { x: e.clientX, y: e.clientY });
    }
  });

  let ids = 1e6;
  const timers = new Map();
  function arm(id, t) {
    if (clocked) return;
    t.native = native.set(() => fire(id), Math.max(0, t.due - realNow()));
  }
  function fire(id) {
    const t = timers.get(id);
    if (!t) return;
    if (t.every === null) timers.delete(id);
    else {
      t.due += Math.max(1, t.every);
      arm(id, t);
    }
    if (typeof t.fn === 'function') safely(t.fn, t.args);
  }
  const timer = (every) => (fn, ms = 0, ...args) => {
    const id = ids++;
    const t = { fn, args, due: nowMs() + Math.max(0, Number(ms) || 0), every: every ? Math.max(0, Number(ms) || 0) : null, native: 0 };
    timers.set(id, t);
    arm(id, t);
    return id;
  };
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = (id) => {
    const t = timers.get(id);
    if (!t) return;
    timers.delete(id);
    native.clear(t.native);
  };

  let rafs = new Map();
  let running = null;
  let waiting = false;
  function want() {
    if (waiting || clocked) return;
    waiting = true;
    native.raf((ts) => {
      waiting = false;
      if (clocked) return;
      frame(ts);
      if (S.recording || rafs.size) want();
    });
  }
  window.requestAnimationFrame = (fn) => {
    const id = ids++;
    rafs.set(id, fn);
    S.asked++;
    want();
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    rafs.delete(id);
    running?.delete(id);
  };

  /** one frame: everybody who asked for it, then the notes */
  function frame(ts) {
    const ran = realNow();
    const list = (running = rafs);
    const asked = list.size;
    rafs = new Map();
    if (S.recording) gpuBegin();
    // one that is called off by an earlier one of the same frame is left out
    for (const fn of list.values()) safely(fn, [ts]);
    running = null;
    if (S.recording) gpuEnd();
    note(ts, asked, clocked ? null : { ran, done: realNow(), heard: S.heard.length ? S.heard : null });
    S.after?.(ts);
  }

  // ---------------------------------------------------------------- the camera, as the engine tells it

  const engine = () => window.__aoEngine ?? window.__aoWidgetEngine ?? window.__aoBoardEngine ?? null;
  function camera() {
    const e = engine();
    if (!e) return null;
    const p = typeof e.getPose === 'function' ? e.getPose() : null;
    const yaw = typeof e.getYaw === 'function' ? e.getYaw() : p?.yaw;
    const who = S.track && typeof e.agentScreenRect === 'function' ? e.agentScreenRect(S.track) : null;
    return { yaw, pitch: p?.pitch, scale: who ? who.width : null, x: who ? who.x + who.width / 2 : null, y: who ? who.y + who.height : null };
  }

  let lastTs = 0;
  /** `real`: when it really ran, and what was heard before it; nothing on the rig's own clock, where a frame runs when it is due */
  function note(ts, asked, real) {
    if (S.recording) {
      const c = camera();
      S.log.push({
        t: ts,
        gap: lastTs ? ts - lastTs : 0,
        cpu: S.cpu,
        gpu: null,
        asked,
        painted: S.presents > 0 || S.copies > 0,
        presents: Math.max(S.presents, S.copies),
        draws: S.draws,
        commits: S.commits,
        heavy: Object.keys(S.heavy).length ? S.heavy : null,
        said: S.words ? S.said : null,
        ...real,
        ...(S.watch ? { w: S.watch() } : {}),
        ...c
      });
      S.pendingRow = S.log[S.log.length - 1];
      gpuNote(S.pendingRow);
    }
    for (const c of contexts) c.open = false;
    lastTs = ts;
    S.cpu = 0;
    S.presents = S.copies = S.draws = S.commits = 0;
    S.heavy = {};
    S.said = [];
    S.heard = [];
  }

  // ---------------------------------------------------------------- page code other than frames and timers

  const wrapped = new WeakMap();
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const wrap = (fn) => {
    if (typeof fn !== 'function') return fn;
    let w = wrapped.get(fn);
    if (!w) wrapped.set(fn, (w = function (...a) { return weigh(fn, this, a); }));
    return w;
  };
  EventTarget.prototype.addEventListener = function (type, fn, o) {
    return add.call(this, type, wrap(fn), o);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, o) {
    return remove.call(this, type, (typeof fn === 'function' && wrapped.get(fn)) || fn, o);
  };
  const port = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
  if (port?.set) Object.defineProperty(MessagePort.prototype, 'onmessage', { ...port, set(fn) { port.set.call(this, wrap(fn)); } });

  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberRoot() { S.commits++; },
    onPostCommitFiberRoot() {},
    onCommitFiberUnmount() {}
  };

  // ---------------------------------------------------------------- WebGL and the page canvas

  /** contexts of the page: { gl, canvas, null framebuffer bound, … } */
  const contexts = [];
  /** the canvas on the page, and the one its picture is made in */
  const pageCanvas = () => document.querySelector('[data-testid="office-canvas"]') ?? document.querySelector('canvas');
  let mainGl = null;
  const heavy = (what) => (S.heavy[what] = (S.heavy[what] ?? 0) + 1);

  function hookGl(gl, canvas) {
    const c = { gl, canvas, screen: true, open: false, fresh: true, own: null, theirs: new Set(), ext: null };
    contexts.push(c);
    const raw = (n) => gl[n].bind(gl);
    c.begin = raw('beginQuery');
    c.end = raw('endQuery');
    c.param = raw('getQueryParameter');
    const bind = raw('bindFramebuffer');
    gl.bindFramebuffer = (t, f) => {
      if (t !== gl.READ_FRAMEBUFFER) {
        c.screen = f === null;
        if (f !== null) c.open = false;
      }
      bind(t, f);
    };
    for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const f = raw(n);
      gl[n] = (...a) => {
        if (c === mainGl) {
          S.draws++;
          c.fresh = true;
          if (c.screen && !c.open) {
            c.open = true;
            S.presents++;
          }
        }
        f(...a);
      };
    }
    // compiled or sent to the graphics card for good: belongs before the gesture
    for (const n of ['compileShader', 'linkProgram', 'texImage2D', 'texStorage2D', 'renderbufferStorage', 'renderbufferStorageMultisample']) {
      const f = raw(n);
      gl[n] = (...a) => {
        heavy(n);
        f(...a);
      };
    }
    const data = raw('bufferData');
    gl.bufferData = (...a) => {
      if (a[2] === gl.STATIC_DRAW) heavy('bufferData');
      data(...a);
    };
    // the product may weigh its own frames: only one such clock can run at a time, so ours steps aside
    gl.beginQuery = (t, q) => {
      if (t === c.ext?.TIME_ELAPSED_EXT && c.own) {
        c.end(t);
        c.parts.push(c.own);
        c.own = null;
      }
      if (t === c.ext?.TIME_ELAPSED_EXT && c.parts) c.parts.push(q);
      c.begin(t, q);
    };
    gl.endQuery = (t) => {
      c.end(t);
      if (t === c.ext?.TIME_ELAPSED_EXT && c.parts) ownQuery(c);
    };
    // on the rig's own clock the card is done at once: the real milliseconds it takes are hundreds of made-up
    // ones there, and the engine would rest after every picture as for a very slow card (view/pace.ts, Breath)
    const sync = raw('getSyncParameter');
    gl.getSyncParameter = (s, what) => (clocked && what === gl.SYNC_STATUS ? gl.SIGNALED : sync(s, what));
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (!S.gpuName) S.gpuName = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return c;
  }

  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
    const had = contexts.find((c) => c.canvas === this);
    const ctx = getContext.call(this, kind, ...a);
    if (!ctx) return ctx;
    if (kind === 'webgl2' && !had) hookGl(ctx, this);
    if (kind === 'webgl2' && this === pageCanvas()) mainGl = contexts.find((c) => c.canvas === this);
    return ctx;
  };
  const C2 = CanvasRenderingContext2D.prototype;
  const drawImage = C2.drawImage;
  const sheets = new Map();
  C2.drawImage = function (src, ...a) {
    if (this.canvas === pageCanvas()) {
      const from = contexts.find((c) => c.canvas === src);
      if (from) {
        mainGl = from;
        // a picture laid over another one (a soft change) is still one picture
        if (from.fresh) S.copies++;
        from.fresh = false;
      } else if (S.words && this.globalAlpha > 0.5) {
        // names and bubbles kept as stamps on a sheet: which stamp, and where it is put
        if (!sheets.has(src)) sheets.set(src, sheets.size);
        const [sx, sy, sw, sh, x, y] = a.length > 5 ? a : [0, 0, src.width, src.height, a[0], a[1]];
        const m = this.getTransform();
        S.said.push([`stamp ${sheets.get(src)}:${sx},${sy},${sw},${sh}`, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      }
    }
    return drawImage.call(this, src, ...a);
  };
  const fillText = C2.fillText;
  C2.fillText = function (s, x, y, ...a) {
    if (S.words && this.globalAlpha > 0.5 && this.canvas === pageCanvas()) {
      const m = this.getTransform();
      S.said.push([String(s), m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
    }
    return fillText.call(this, s, x, y, ...a);
  };

  // GPU time of a frame: a timer query, or how long the card needs until it has finished
  const open = [];
  let wanted = true;
  function ownQuery(c) {
    c.own = c.gl.createQuery();
    c.begin(c.ext.TIME_ELAPSED_EXT, c.own);
  }
  function gpuBegin() {
    const c = mainGl;
    if (!c || !wanted || c.gl.isContextLost()) return;
    if (c.ext === null) {
      c.ext = c.gl.getExtension('EXT_disjoint_timer_query_webgl2') ?? false;
      S.timer = c.ext ? 'EXT_disjoint_timer_query_webgl2' : 'readPixels fence';
    }
    if (!c.ext) return;
    c.parts = [];
    ownQuery(c);
  }
  const px = new Uint8Array(4);
  function gpuEnd() {
    const c = mainGl;
    if (!c || !wanted) return;
    if (c.ext && c.parts) {
      if (c.own) {
        c.end(c.ext.TIME_ELAPSED_EXT);
        c.parts.push(c.own);
        c.own = null;
        // The frame goes to the card in one piece. Without this a part of it now and then waits for the
        // screen, and the query counts the waiting: on the same drag 95% read 15 ms without and 7 with,
        // the outliers all just under one frame of the screen, whatever the frames around them cost
        c.gl.flush();
      }
    } else if (c.ext === false && S.draws) {
      const a = realNow();
      c.gl.readPixels(0, 0, 1, 1, c.gl.RGBA, c.gl.UNSIGNED_BYTE, px);
      S.fence = realNow() - a;
    }
  }
  function gpuNote(row) {
    const c = mainGl;
    if (!c) return;
    if (c.ext && c.parts) {
      open.push({ c, parts: c.parts, row });
      c.parts = null;
      gpuCollect();
    } else if (c.ext === false) {
      row.gpu = S.fence ?? 0;
      S.fence = 0;
    }
  }
  function gpuCollect() {
    while (open.length) {
      const { c, parts, row } = open[0];
      const gl = c.gl;
      if (gl.isContextLost()) {
        open.shift();
        continue;
      }
      const ready = parts.every((q) => c.param(q, gl.QUERY_RESULT_AVAILABLE));
      if (!ready) return;
      row.gpu = gl.getParameter(c.ext.GPU_DISJOINT_EXT) ? null : parts.reduce((s, q) => s + c.param(q, gl.QUERY_RESULT), 0) / 1e6;
      open.shift();
    }
  }

  // ---------------------------------------------------------------- for the rig

  /** timers that are due up to `t`, in order */
  function advance(t) {
    for (;;) {
      let next = null;
      for (const [id, x] of timers) if (x.due <= t && (!next || x.due < next.due || (x.due === next.due && id < next.id))) next = { id, due: x.due };
      if (!next) break;
      vt = Math.max(vt, next.due);
      fire(next.id);
    }
    vt = Math.max(vt, t);
  }

  const bell = new MessageChannel();
  let rung = null;
  port.set.call(bell.port1, () => rung?.());
  const breath = () => new Promise((r) => {
    rung = r;
    bell.port2.postMessage(0);
  });

  window.__probe = {
    S,
    engine,
    camera,
    /** the clock stands still from now on */
    freeze() {
      if (clocked) return vt;
      vt = realNow();
      ahead = RealDate.now() - vt;
      clocked = true;
      for (const t of timers.values()) native.clear(t.native);
      return vt;
    },
    thaw() {
      if (!clocked) return;
      clocked = false;
      const off = realNow() - vt;
      for (const [id, t] of timers) {
        t.due += off;
        arm(id, t);
      }
      if (rafs.size) want();
    },
    /** the clock moves to `t` without a frame (an event comes then) */
    goto: advance,
    get now() {
      return clocked ? vt : realNow();
    },
    /** frames at these times; what the page put off for a moment (promises, messages) runs in between */
    async frames(times) {
      for (const t of times) {
        advance(t);
        frame(t);
        await breath();
      }
    },
    record(on, o = {}) {
      S.recording = on;
      S.words = on && o.words === true;
      wanted = o.gpu !== false;
      if (on) {
        S.log = [];
        S.track = o.track ?? S.track;
        S.presents = S.copies = S.draws = S.commits = S.cpu = S.asked = 0;
        S.heavy = {};
        S.said = [];
        S.heard = [];
        lastTs = 0;
        if (!clocked) want();
      }
    },
    async take() {
      for (let i = 0; i < 60 && open.length && !clocked; i++) {
        gpuCollect();
        if (open.length) await new Promise((r) => native.set(r, 8));
      }
      open.length = 0;
      const log = S.log;
      S.log = [];
      return log;
    },
    /** the picture without names: a copy of what was just made (call it right after `frames`) */
    main: () => mainGl,
    pageCanvas,
    real: native,
    realNow
  };
})();
