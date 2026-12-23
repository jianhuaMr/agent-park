/**
 * A toy island: a painted disc with a few figures on it, behind the same few public methods as the
 * park (getYaw, getPose, pick, …) and the same mouse and keys. The rig is tried on it before it
 * judges anything (selftest.mjs): the good one must pass every row, and each `?bad=` must be caught.
 *
 *   light   1:1 under the hand, thrown on like a turntable      fast    400 degrees a second
 *   slow    now and then a frame of 40 ms                       swim    strokes lie on the glass
 *   steady  30 frames a second whatever the screen can do       twice   painted for every event as well
 *   hardcap the top speed is cut off                            bounce  swings back and forth
 *   timed   flights of a fixed length                           pop     sharp at once when it rests
 *   wall    pitch and zoom end at a wall                        late    starts two frames after the hand
 *   perframe moves by frames, not by time                       awake   paints although nothing moves
 *   flicker shadows and strokes tremble                         upload  sends a model in the gesture
 *   stumble for a tenth of every second no picture, although the page has nothing to do
 *   freeze  the thread stands still for 42 ms now and then, moving or not, between two pictures and not in one
 *   trail   what a frame goes on with in a promise takes 25 ms now and then
 *   once    the freeze again, but only on every third page that is opened
 *   card    the thread is free, but now and then the card is busy for 60 ms with something else (burn.js)
 *   tardy   Home, the wheel and a double click are answered after 300 ms
 *   grab    what the hand does in the first 95 ms after the press is lost
 */
'use strict';
(() => {
  const bad = new URLSearchParams(location.search).get('bad') ?? '';
  const is = (n) => bad === n;
  const RAD = Math.PI / 180;
  const canvas = document.querySelector('canvas');
  const c2 = canvas.getContext('2d');
  const glc = document.createElement('canvas');
  const gl = glc.getContext('webgl2', { antialias: false });

  // ------------------------------------------------------------ the camera

  /** everything about the weight of the island in one place; degrees, seconds */
  const W = {
    turn: 180, // a pull across the window
    grip: 15, // how firmly it follows the hand (1/s)
    top: is('fast') ? 400 : 100,
    push: is('fast') ? 4000 : 370, // most it gains in a second
    glide: 7.4,
    tilt: { per: 0.055, grip: 10 },
    min: 14,
    max: 68
  };
  const soft = (v, max) => max * Math.tanh(v / max);
  /** a heavy thing drawn to a goal: never faster than `top`, never pushed harder than `push`, no swing */
  function pull(s, goal, w, dt, top = W.top, push = W.push) {
    const n = Math.max(1, Math.ceil(dt / 0.0011));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const e = goal - s.p;
      const k = is('bounce') ? 0.35 : 1;
      const want = is('hardcap') ? Math.max(-top, Math.min(top, (e * w) / 2)) : soft((e * w) / (2 * k), top);
      const a = is('hardcap') ? Math.sign(want - s.v) * Math.min(push, Math.abs(want - s.v) / (h || 1)) : soft(2 * w * k * (want - s.v), push);
      const v = s.v;
      s.v += a * h;
      s.p += ((v + s.v) / 2) * h;
    }
  }
  const yaw = { p: 0, v: 0, goal: 0 };
  const pitch = { p: 34, v: 0, goal: 34 };
  const zoom = { p: 1, v: 0, goal: 1, w: 9 };
  const px = { p: 0, v: 0, goal: 0 };
  const py = { p: 0, v: 0, goal: 0 };
  let grip = W.grip;
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = system.matches;
  system.addEventListener('change', () => (reduced = system.matches));
  let hand = null;
  let flight = null;
  /** the hand's own angle beyond an end counts less and less */
  const rubber = (v, lo, hi, k) => (is('wall') ? Math.max(lo, Math.min(hi, v)) : v < lo ? lo - soft((lo - v) * 0.5, k) : v > hi ? hi + soft((v - hi) * 0.5, k) : v);
  let handPitch = 34;

  function step(dt) {
    if (is('perframe') && dt > 0) dt = 1 / 60;
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 0.7);
      const k = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (2 - 2 * flight.t) ** 3 / 2;
      yaw.p = flight.from + (yaw.goal - flight.from) * k;
      yaw.v = 0;
      if (flight.t === 1) flight = null;
    } else if (is('light')) {
      if (!hand) {
        yaw.p += yaw.v * dt;
        yaw.v *= Math.exp(-3.4 * dt);
        if (Math.abs(yaw.v) < 1) yaw.v = 0;
      }
    } else pull(yaw, yaw.goal, grip, dt);
    if (!hand) pitch.goal = Math.max(W.min, Math.min(W.max, pitch.goal));
    pull(pitch, pitch.goal, W.tilt.grip, dt, 70, 300);
    zoom.goal = hand ? zoom.goal : zoom.goal + (Math.max(0.8, Math.min(6, zoom.goal)) - zoom.goal) * (1 - Math.exp(-9 * dt));
    // critically damped, solved exactly: its speed never jumps either
    {
      const [w, d] = [zoom.w, zoom.p - zoom.goal];
      const c = zoom.v + w * d;
      const e = Math.exp(-w * dt);
      zoom.p = zoom.goal + (d + c * dt) * e;
      zoom.v = (zoom.v - w * c * dt) * e;
    }
    if (Math.abs(zoom.goal - zoom.p) < 1e-5 && Math.abs(zoom.v) < 1e-4) (zoom.p = zoom.goal), (zoom.v = 0);
    // the place that is looked at follows the hand at once, or a spring when it flies
    for (const s of [px, py]) if (s.fly) pull(s, s.goal, 9, dt, 1e4, 1e5); else s.p = s.goal;
    if (reduced) settle();
    // at rest it is exactly there
    for (const s of [yaw, pitch]) if (!is('light') && !flight && Math.abs(s.goal - s.p) < 0.003 && Math.abs(s.v) < 0.03) (s.p = s.goal), (s.v = 0);
    for (const s of [px, py]) if (Math.abs(s.goal - s.p) < 0.00001 && Math.abs(s.v) < 0.0001) (s.p = s.goal), (s.v = 0);
  }
  function settle() {
    for (const s of [yaw, pitch, zoom, px, py]) (s.p = s.goal), (s.v = 0);
  }
  const moving = () => flight || [yaw, pitch, zoom, px, py].some((s) => s.p !== s.goal || s.v !== 0) || (is('light') && yaw.v !== 0);

  // ------------------------------------------------------------ the picture

  const VS = `#version 300 es
  in vec3 a; uniform vec3 uR,uU,uF; uniform vec4 uCam; uniform vec3 uAt; out vec3 w;
  void main(){ w=a+uAt; gl_Position=vec4((dot(w,uR)-uCam.x)*uCam.z,(dot(w,uU)-uCam.y)*uCam.w,dot(w,uF)/70.,1.); }`;
  const FS = `#version 300 es
  precision highp float; in vec3 w; out vec4 o; uniform vec3 uC,uR,uU; uniform float uSwim,uJit; uniform int uHeavy; uniform vec4 uCam;
  float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
  void main(){ vec2 p=uSwim>.5?vec2(dot(w,uR)-uCam.x,dot(w,uU)-uCam.y):w.xz; p+=uJit;
    float s=n(vec2(p.x*.9+p.y*.4,(p.y-.45*p.x)*4.))-.5; for(int i=0;i<uHeavy;i++) s+=(n(p*float(i+2))-.5)*1e-4; o=vec4(uC*(1.+s*.13),1.); }`;
  const prog = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const x = gl.createShader(t);
    gl.shaderSource(x, s);
    gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
    gl.attachShader(prog, x);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const u = (n) => gl.getUniformLocation(prog, n);
  const U = Object.fromEntries(['uR', 'uU', 'uF', 'uCam', 'uAt', 'uC', 'uSwim', 'uJit', 'uHeavy'].map((n) => [n, u(n)]));
  const R = 12;
  const disc = [];
  for (let i = 0; i < 96; i++) disc.push(0, 0, 0, ...[i + 1, i].flatMap((k) => [Math.cos((k * Math.PI) / 48) * R, 0, Math.sin((k * Math.PI) / 48) * R]));
  const box = [];
  const V = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 4, -1], [1, 4, -1], [1, 4, 1], [-1, 4, 1]].map((v) => v.map((q) => q * 0.25));
  for (const f of [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]) for (const i of [0, 1, 2, 0, 2, 3]) box.push(...V[f[i]]);
  const model = (d) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
    return { b, n: d.length / 3 };
  };
  const DISC = model(disc);
  const BOX = model(box);
  const people = [{ id: 'a', x: 3, z: 1 }, { id: 'b', x: -4, z: 3 }, { id: 'c', x: 1, z: -5 }, { id: 'me', x: -2, z: -3 }];
  const walker = { id: 'w', x: 0, z: 6 };
  let lifted = null;
  /** where they were before the hand took them: they go back there */
  let seat = [0, 0];

  const cam = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], x: 0, y: 0, s: 40 };
  function look() {
    const [a, b] = [yaw.p * RAD + Math.PI / 4, pitch.p * RAD];
    const [hx, hz] = [Math.sin(a), Math.cos(a)];
    cam.r = [hz, 0, -hx];
    cam.u = [-Math.sin(b) * hx, Math.cos(b), -Math.sin(b) * hz];
    cam.f = [-Math.cos(b) * hx, -Math.sin(b), -Math.cos(b) * hz];
    cam.s = (Math.min(canvas.width, canvas.height * 1.4) / 26) * zoom.p;
    // the middle, as a point of the ground
    cam.x = px.p * cam.r[0] + py.p * cam.r[2];
    cam.y = px.p * cam.u[0] + py.p * cam.u[2];
  }
  const at = (x, z) => [canvas.width / 2 + (x * cam.r[0] + z * cam.r[2] - cam.x) * cam.s, canvas.height / 2 - (x * cam.u[0] + z * cam.u[2] - cam.y) * cam.s];
  function ground(sx, sy) {
    const [X, Y] = [(sx - canvas.width / 2) / cam.s + cam.x, (canvas.height / 2 - sy) / cam.s + cam.y];
    const d = Y / -cam.f[1];
    return [cam.r[0] * X + (cam.f[0] / cam.u[1]) * d, cam.r[2] * X + (cam.f[2] / cam.u[1]) * d];
  }
  /** px of the ground under the picture at rest and in passing; 1 = as sharp as it gets */
  let n = 0;
  let first = true;
  function paint() {
    n++;
    look();
    const part = is('pop') && moving() ? 0.25 : 1;
    const [w, h] = [Math.round(canvas.width * part), Math.round(canvas.height * part)];
    if (glc.width !== w || glc.height !== h) [glc.width, glc.height] = [w, h];
    if (is('upload') && hand?.drag && first) {
      model(disc);
      first = false;
    }
    if (is('slow') && moving() && n % 40 === 39) for (const t = Date.now() + 40; realNow() < t; );
    gl.viewport(0, 0, glc.width, glc.height);
    gl.clearColor(0.98, 0.97, 0.94, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform3fv(U.uR, cam.r);
    gl.uniform3fv(U.uU, cam.u);
    gl.uniform3fv(U.uF, cam.f);
    gl.uniform4f(U.uCam, cam.x, cam.y, (2 * cam.s) / canvas.width, (2 * cam.s) / canvas.height);
    gl.uniform1f(U.uSwim, is('swim') ? 1 : 0);
    gl.uniform1i(U.uHeavy, is('heavy') ? 110 : 0);
    gl.uniform1f(U.uJit, is('flicker') ? (n % 3) * 0.3 : 0);
    const put = (m, x, z, y, col) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.uniform3f(U.uAt, x, y, z);
      gl.uniform3fv(U.uC, col);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    };
    put(DISC, 0, 0, 0, [0.62, 0.76, 0.45]);
    for (const p of [...people, walker]) put(BOX, p.x, p.z, p.y ?? 0, [0.5, 0.55, 0.75]);
    c2.drawImage(glc, 0, 0, canvas.width, canvas.height);
    c2.fillStyle = '#333';
    c2.font = '13px sans-serif';
    for (const p of people) {
      const [x, y] = at(p.x, p.z);
      c2.fillText(p.id + ' name', x - 18, y - cam.s * 1.1);
    }
  }
  const realNow = () => window.__probe.realNow() + (Date.now() - performance.now());

  // ------------------------------------------------------------ frames

  let raf = 0;
  let last = 0;
  let asked = true;
  let woke = 0;
  const wake = () => {
    asked = true;
    if (!raf) woke = performance.now();
    raf ||= requestAnimationFrame(tick);
  };
  let skipped = 0;
  function tick(ts) {
    raf = 0;
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : Math.min(1 / 60, Math.max(1 / 250, (ts - woke) / 1000));
    if (is('stumble') && ts % 1000 < 100) return void (raf = requestAnimationFrame(tick));
    if (is('steady') && last && ts - last < 32) return void (raf = requestAnimationFrame(tick));
    last = ts;
    const walking = walker.t > 0;
    if (walking) {
      walker.t = Math.max(0, walker.t - dt);
      walker.x += dt * 1.1;
    }
    step(dt);
    paint();
    if (is('trail') && moving() && n % 40 === 39) void Promise.resolve().then(() => {
      for (const t = realNow() + 25; realNow() < t; );
    });
    asked = false;
    if (moving() || walking || is('awake')) raf = requestAnimationFrame(tick);
    else last = 0;
  }

  // ------------------------------------------------------------ the hand

  const turnTo = (goal) => {
    grip = W.glide;
    yaw.goal = goal;
    if (is('timed') || is('light')) flight = { from: yaw.p, t: 0 };
    if (reduced) settle();
    wake();
  };
  const home = () => {
    handPitch = pitch.goal = 34;
    zoom.goal = 1;
    zoom.w = 9;
    px.goal = py.goal = 0;
    px.fly = py.fly = true;
    turnTo(Math.round(yaw.p / 360) * 360);
  };
  const who = (x, y) => [...people, walker].find((p) => {
    const b = rect(p);
    return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  });
  const rect = (p) => {
    const [x, y] = at(p.x, p.z);
    return { x: x - 0.3 * cam.s, y: y - 1.1 * cam.s, width: 0.6 * cam.s, height: 1.2 * cam.s };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (hand) return;
    canvas.setPointerCapture(e.pointerId);
    lifted = e.button === 0 ? (who(e.clientX, e.clientY) ?? null) : null;
    if (lifted) seat = [lifted.x, lifted.z];
    hand = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pan: e.button === 2 || e.shiftKey, drag: false, wait: 0, t: e.timeStamp, t0: e.timeStamp };
    if (hand.pan || lifted) return;
    // a hand on the island holds it: what is left of a push is taken up smoothly
    flight = null;
    grip = W.grip;
    yaw.goal = yaw.p + (1.3 * yaw.v) / W.grip;
    if (is('light')) yaw.v = 0;
    hand.goal = yaw.goal;
    handPitch = pitch.p;
    wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!hand || (is('grab') && e.timeStamp - hand.t0 < 95)) return;
    const [dx, dy] = [e.clientX - hand.x, e.clientY - hand.y];
    // the island feels the first px; only a person and a push aside wait until it is more than a click
    if (!hand.drag && (lifted || hand.pan) && Math.hypot(e.clientX - hand.x0, e.clientY - hand.y0) < 3) return;
    hand.drag = true;
    if (is('late') && hand.wait++ < 2) return;
    [hand.x, hand.y] = [e.clientX, e.clientY];
    if (lifted) {
      const [a, b] = [ground(e.clientX - dx, e.clientY - dy), ground(e.clientX, e.clientY)];
      lifted.x += b[0] - a[0];
      lifted.z += b[1] - a[1];
    } else if (hand.pan) {
      const [a, b] = [ground(e.clientX - dx, e.clientY - dy), ground(e.clientX, e.clientY)];
      px.fly = py.fly = false;
      px.goal -= b[0] - a[0];
      py.goal -= b[1] - a[1];
    } else {
      const turn = (-dx / innerWidth) * W.turn;
      if (is('light')) {
        yaw.p += turn;
        yaw.v += (turn / Math.max(0.001, (e.timeStamp - hand.t) / 1000) - yaw.v) * 0.3;
      }
      yaw.goal += turn;
      handPitch += dy * W.tilt.per;
      pitch.goal = rubber(handPitch, W.min, W.max, 9);
      if (is('twice')) paint();
    }
    hand.t = e.timeStamp;
    wake();
  });
  addEventListener('pointerup', () => {
    if (hand?.drag && !hand.pan && !lifted) {
      if (!is('light')) {
        // slides on with the speed it has
        grip = W.glide;
        yaw.goal = yaw.p + (2 * yaw.v) / W.glide;
        pitch.goal = pitch.p + (1.2 * pitch.v) / W.tilt.grip;
      }
      if (reduced) (yaw.v = 0), (yaw.goal = yaw.p);
    }
    if (lifted) [lifted.x, lifted.z] = seat;
    hand = lifted = null;
    wake();
  });
  /** what answers late, on the browser's own clock */
  const soon = (fn) => (is('tardy') ? (e) => void window.__probe.real.set(() => fn(e), 300) : fn);
  canvas.addEventListener('dblclick', soon((e) => {
    const p = who(e.clientX, e.clientY);
    if (!p) return home();
    px.goal = p.x;
    py.goal = p.z;
    px.fly = py.fly = true;
    zoom.goal = 3;
    zoom.w = 9;
    wake();
  }));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('wheel', soon((e) => {
    const k = Math.exp(-e.deltaY * 0.001);
    const raw = zoom.goal * k;
    zoom.w = 36;
    zoom.goal = rubber(raw, 0.8, 6, raw < 1 ? 0.12 : 1);
    wake();
  }));
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Home' || e.key === '0') soon(home)();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') turnTo((is('light') ? yaw.p : yaw.goal) + (e.key === 'ArrowRight' ? -30 : 30));
  });
  document.getElementById('home').addEventListener('click', home);

  window.__aoEngine = {
    getYaw: () => yaw.p * RAD,
    getPose: () => ({ yaw: yaw.p * RAD, pitch: pitch.p * RAD, scale: zoom.goal, x: px.p, y: null, z: py.p }),
    setPose(p) {
      if (p.yaw !== undefined) yaw.goal = p.yaw / RAD;
      if (p.pitch !== undefined) handPitch = pitch.goal = p.pitch / RAD;
      if (p.scale !== undefined) zoom.goal = p.scale === 'auto' ? 1 : p.scale;
      if (p.x !== undefined) px.goal = p.x;
      if (p.z !== undefined) py.goal = p.z;
      flight = null;
      settle();
      wake();
    },
    getScale: () => zoom.p,
    setOptions(o) {
      if (o.reducedMotion !== undefined) reduced = o.reducedMotion;
      if (o.scale !== undefined) (zoom.goal = zoom.p = o.scale === 'auto' ? 1 : o.scale), (zoom.v = 0);
      wake();
    },
    resetView: home,
    pick(x, y) {
      const p = who(x, y);
      if (p) return { kind: 'person', id: p.id };
      const [gx, gz] = ground(x, y);
      return Math.hypot(gx, gz) < R ? { kind: 'ground', x: gx, z: gz } : null;
    },
    agentScreenRect(id) {
      const p = [...people, walker].find((q) => q.id === id);
      return p ? rect(p) : null;
    },
    /** somebody walks for a while */
    walk() {
      walker.x = -3;
      walker.t = 3;
      wake();
    }
  };
  window.office = { simulation: { list: () => [...people.filter((p) => p.id !== 'me'), walker].map((p) => ({ id: p.id, displayName: p.id })) } };
  [canvas.width, canvas.height] = [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio];
  void skipped, asked;
  const hold = () => {
    for (const t = realNow() + 42; realNow() < t; );
    window.__probe.real.set(hold, 450 + Math.random() * 300);
  };
  if (is('freeze')) hold();
  if (is('card')) {
    window.__burn.ready(60);
    const busy = () => {
      window.__burn.now();
      window.__probe.real.set(busy, 450 + Math.random() * 300);
    };
    busy();
  }
  if (is('once')) fetch('/nth').then((r) => r.text()).then((n) => n % 3 === 1 && hold());
  wake();
})();
