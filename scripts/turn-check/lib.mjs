/**
 * The hands and eyes of the rig: builds the renderer into a folder of its own, serves it, opens it
 * without a window on the real graphics card, and moves a real mouse and keyboard through the
 * browser's input (trusted events, not calls into the product).
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { timed } from './motion.mjs';
import { atLeast, finished, Incomplete, missing, recorded } from './trace.mjs';

/** @typedef {{ x: number, y: number }} Pt */
/**
 * One frame, as probe.js writes it down; angles in degrees after `degrees()`.
 * @typedef {object} Row
 * @property {number} t ms
 * @property {number} gap ms since the frame before
 * @property {number} cpu @property {number | null} gpu
 * @property {boolean} painted @property {number} presents @property {number} draws
 * @property {number} commits @property {number} asked
 * @property {Record<string, number> | null} heavy
 * @property {[string, number, number][] | null} said
 * @property {number} yaw @property {number} pitch
 * @property {number | null} scale @property {number | null} x @property {number | null} y
 * @property {any} [w] what `__probe.S.watch` said after this frame
 * Only on the browser's own clock:
 * @property {number} [ran] @property {number} [done] @property {number} [came] ms: when the callbacks of the page really began, when the thread had finished the picture, and when it came on the screen (trace.mjs `finished`)
 * @property {boolean} [told] the browser's record has this frame (trace.mjs `missing`)
 * @property {[string, number][] | null} [heard] what a hand did since the frame before: a key, 'wheel', 'dblclick', 'px', 'drag', 'along', and when
 * @property {number} [seen] @property {number} [on] ms: the beat with which its picture was there, by the thread and by the screen @property {number} [wait] ms since the picture before (motion.mjs `timed`)
 */
/**
 * What the hand does: down at `down` ms, along `path` (ms since down → CSS px), up at `up`.
 * @typedef {object} Hand
 * @property {number} [down] @property {number} [up] ms; without it the button stays down
 * @property {(ms: number) => Pt} path
 * @property {'left' | 'right'} [button] @property {number} [modifiers]
 * @property {number} [every] moves per frame (default 1)
 * @property {number} [count] the how manieth of quick clicks this is, as the system counts them (default 1)
 */

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..', '..');
export const OUT = join(ROOT, 'artifacts', 'v011', 'turn-check');
const PROBE = readFileSync(join(HERE, 'probe.js'), 'utf8');
/** a standard window of the product (docs/tasks/V011.md D1) */
export const WINDOW = { w: 1424, h: 861 };

/** @param {number} ms */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The renderer as it ships (electron.vite.config.ts), built into `outDir`; nothing under out/ is touched.
 * @param {string} source folder of the sources @param {string} outDir
 */
export async function buildRenderer(source, outDir) {
  const [{ resolveConfig }, { build, mergeConfig }] = await Promise.all([import('electron-vite'), import('vite')]);
  const { config } = await resolveConfig({ configFile: join(source, 'electron.vite.config.ts'), logLevel: 'error' }, 'build', 'production');
  const renderer = config?.renderer;
  if (!renderer) throw new Error('electron.vite.config.ts has no renderer config');
  mkdirSync(outDir, { recursive: true });
  await build(mergeConfig(/** @type {import('vite').InlineConfig} */ (renderer), { configFile: false, base: './', logLevel: 'error', build: { outDir, emptyOutDir: true, reportCompressedSize: false } }));
}

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
/** @param {string} folder @returns {Promise<{ url: string, close: () => void }>} */
export function serve(folder) {
  const dir = resolve(folder);
  let asked = 0;
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = join(dir, path);
    if (path === '/favicon.ico') return void res.writeHead(204).end();
    // the how manieth page asks (toy.js): no page can know of the others by itself
    if (path === '/nth') return void res.end(String(++asked));
    if (!file.startsWith(dir) || !existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
  });
  return new Promise((done) =>
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      done({ url: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`, close: () => server.close() });
    })
  );
}

/** never a window: headless, with the graphics card of this computer; TURN_BROWSER=chrome takes the installed one */
export function browser() {
  const channel = process.env.TURN_BROWSER ?? (process.platform === 'win32' ? 'msedge' : undefined);
  return chromium.launch({
    ...(channel ? { channel } : {}),
    headless: true,
    args: [...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']
  });
}

/**
 * The machine by itself: how many of 90 pictures of a page with nothing but a colour that changes came late,
 * read as those of a movement are, by the thread and on the screen, and the longest wait. That page has a
 * process of its own, and nobody asks while a page of the product is open: read inside the product, or beside
 * it, what holds the product up would pass for the machine
 * @param {import('@playwright/test').Browser} b
 * @returns {Promise<{ late: number, longest: number }>}
 */
export async function machine(b) {
  const page = await b.newPage();
  try {
    const s = new Stage(page, await page.context().newCDPSession(page));
    // the page that was open before is still being cleared away, and this one has only just come
    await sleep(700);
    /** @type {[number, number, number][]} */
    let n = [];
    const record = await recorded(s, async () => {
      n = await s.eval(`new Promise((done) => {
        const all = [];
        const go = (t) => {
          const ran = performance.now();
          document.documentElement.style.background = all.length % 2 ? '#fff' : '#fefefe';
          all.push([t, ran, performance.now()]);
          if (all.length < 101) requestAnimationFrame(go); else done(all);
        };
        requestAnimationFrame(go);
      })`);
    });
    // the very first pictures of a page may come a beat apart, whatever the machine does: they are left out
    const waits = timed(whole(finished(n.map(([t, ran, done]) => /** @type {Row} */ ({ t, ran, done, painted: true })), record.log), record), record.end).map((r) => r.wait ?? 0).slice(11);
    return { late: waits.filter((w) => w > 20).length, longest: Math.max(...waits) };
  } finally {
    await page.close();
  }
}

/**
 * Nothing is read from a record that is not whole: no row passes on it, and none is told a length nobody saw. The
 * scene breaks off and says so. It is not played again by itself: what the same scene has read before from whole
 * records would be gone with it, and that may have been a loss. What the whole parts of the record show is told:
 * whoever plays it again has to know what there was already
 * @param {Row[]} rows @param {{ lost: boolean, tasks?: boolean, end: number }} of `end`: as for `timed` @returns {Row[]}
 */
function whole(rows, of) {
  const what = missing(rows, of);
  if (!what) return rows;
  throw new Incomplete(`record incomplete: ${what}; the longest wait in what is left of it is ${atLeast(rows, of.end).toFixed(0)} ms, and what the hole hides nobody knows`);
}

const DEG = 180 / Math.PI;
/** @param {Row[]} rows @returns {Row[]} */
const degrees = (rows) => rows.map((r) => ({ ...r, yaw: r.yaw * DEG, pitch: r.pitch * DEG }));

export class Stage {
  /** @param {import('@playwright/test').Page} page @param {import('@playwright/test').CDPSession} cdp */
  constructor(page, cdp) {
    this.page = page;
    this.cdp = cdp;
    /** @type {string[]} */
    this.errors = [];
    /** @type {Pt} */
    this.at = { x: 0, y: 0 };
    this.clocked = false;
    /** what the browser wrote down of the last `live` run @type {import('./trace.mjs').Event[]} */
    this.log = [];
  }

  /**
   * @param {import('@playwright/test').Browser} b @param {string} url
   * @param {{ w?: number, h?: number, dpr?: number, people?: number, less?: boolean }} [o] `less`: the system asks for less motion
   */
  static async open(b, url, o = {}) {
    const page = await b.newPage({ viewport: { width: o.w ?? WINDOW.w, height: o.h ?? WINDOW.h }, deviceScaleFactor: o.dpr ?? 1, ...(o.less ? { reducedMotion: 'reduce' } : {}) });
    const s = new Stage(page, await page.context().newCDPSession(page));
    page.on('pageerror', (e) => s.errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && s.errors.push(m.text().slice(0, 300)));
    await page.addInitScript(PROBE);
    await page.goto(url);
    // asked from outside: the page runs no text as code, and the browser's own way of waiting would try to
    for (const from = performance.now(); !(await s.eval('!!window.__probe?.engine()')); await sleep(50)) {
      if (performance.now() - from < 20_000) continue;
      await page.close();
      throw new Error('no engine on the page after 20 s');
    }
    await sleep(900);
    if (o.people) {
      await s.eval(`(async (n) => {
        const o = window.office;
        if (!o?.setAgents) return;
        const full = o.simulation.list();
        const lone = full.filter((a) => !a.parentId && a.kind === 'main');
        const all = [...full];
        for (let i = 0; all.length < n; i++) {
          const a = lone[i % lone.length];
          all.push({ ...a, id: a.id + '-x' + i, sessionId: a.sessionId + '-x' + i, displayName: a.displayName + (i + 2), avatarSeed: (a.avatarSeed + 7919 * (i + 1)) >>> 0, staffId: undefined, status: i % 3 ? 'working' : 'idle' });
        }
        o.setAgents(all);
      })(${o.people})`);
    }
    // people walk to their places, portraits are painted
    await sleep(1600);
    return s;
  }
  close() {
    return this.page.close();
  }
  /** @template T @param {string} js @returns {Promise<T>} */
  async eval(js) {
    const r = await this.cdp.send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n  in ${js.slice(0, 160)}`);
    return /** @type {T} */ (r.result.value);
  }
  /** @returns {Promise<{ yaw: number, pitch: number }>} degrees */
  async pose() {
    const c = await this.eval('window.__probe.camera()');
    const p = /** @type {{ yaw: number, pitch: number }} */ (c);
    return { yaw: p.yaw * DEG, pitch: p.pitch * DEG };
  }
  /** where the page canvas is @returns {Promise<{ x: number, y: number, w: number, h: number }>} */
  box() {
    return this.eval('(() => { const r = window.__probe.pageCanvas().getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()');
  }

  /**
   * A place to press that is neither a person nor a thing: near `x`, `y` (shares of the canvas).
   * @param {number} x @param {number} y @returns {Promise<Pt>}
   */
  empty(x, y) {
    return this.eval(`(() => {
      const e = window.__probe.engine(), r = window.__probe.pageCanvas().getBoundingClientRect();
      const [cx, cy] = [r.x + r.width * ${x}, r.y + r.height * ${y}];
      const free = (px, py) => {
        if (document.elementFromPoint(px, py) !== window.__probe.pageCanvas()) return false;
        if (typeof e.pick !== 'function') return true;
        const k = e.pick(px, py);
        return !k || k.kind === 'ground';
      };
      for (let d = 0; d < 400; d += 9) for (let i = 0; i < 12; i++) {
        const [px, py] = [cx + Math.cos(i * 0.5236) * d, cy + Math.sin(i * 0.5236) * d];
        if (free(px, py) && free(px + 14, py) && free(px - 14, py) && free(px, py + 14)) return { x: Math.round(px), y: Math.round(py) };
      }
      return { x: Math.round(cx), y: Math.round(cy) };
    })()`);
  }

  // ---------------------------------------------------------------- input

  /** @param {string} type @param {Pt} p @param {Record<string, unknown>} [o] @returns {Promise<unknown>} */
  mouse(type, p, o = {}) {
    this.at = p;
    return this.cdp.send('Input.dispatchMouseEvent', /** @type {never} */ ({ type, x: p.x, y: p.y, button: 'none', buttons: 0, clickCount: 0, pointerType: 'mouse', ...o }));
  }
  /** @param {string} key */
  async key(key) {
    /** @type {Record<string, [string, number]>} */
    const codes = { ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], Home: ['Home', 36], Escape: ['Escape', 27], 0: ['Digit0', 48] };
    const [code, vk] = codes[key] ?? [key, 0];
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...(key.length === 1 ? { text: key } : {}) });
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  }
  /** the page canvas takes the keys */
  focus() {
    return this.eval('window.__probe.pageCanvas().focus()');
  }

  // ---------------------------------------------------------------- the rig's own clock

  async freeze() {
    this.clocked = true;
    /** @type {number} */
    this.now = await this.eval('window.__probe.freeze()');
  }
  /** back to the browser's own clock */
  async thaw() {
    this.clocked = false;
    await this.eval('window.__probe.thaw()');
  }

  /**
   * Plays a hand and other moments at `hz` frames a second, on a clock of its own: every event comes
   * at its exact time, every frame exactly when it is due. Returns a row per frame, time 0 = the start.
   * @param {{ hz: number, ms: number, hands?: Hand[], at?: { ms: number, do: () => Promise<unknown> }[], words?: boolean, track?: string | null }} o
   * @returns {Promise<Row[]>}
   */
  async play(o) {
    if (!this.clocked) await this.freeze();
    const t0 = /** @type {number} */ (this.now);
    const step = 1000 / o.hz;
    const n = Math.round(o.ms / step);
    /** @type {{ ms: number, order: number, do: () => Promise<unknown> }[]} */
    const todo = [];
    (o.at ?? []).forEach((a, i) => todo.push({ ms: a.ms, order: i, do: a.do }));
    for (const h of o.hands ?? []) {
      const down = h.down ?? 0;
      const up = h.up ?? Infinity;
      const button = h.button ?? 'left';
      const held = { button, buttons: button === 'left' ? 1 : 2, modifiers: h.modifiers ?? 0 };
      todo.push({ ms: down, order: 0, do: async () => {
        await this.mouse('mouseMoved', h.path(0), { modifiers: h.modifiers ?? 0 });
        await this.mouse('mousePressed', h.path(0), { ...held, clickCount: h.count ?? 1 });
      } });
      // the mouse is asked right before each frame, as the browser hands over its newest place
      const every = h.every ?? 1;
      let last = h.path(0);
      for (let i = 0; i <= n * every; i++) {
        const ms = (i * step) / every;
        if (ms <= down || ms >= up) continue;
        const p = h.path(ms - down);
        if (p.x === last.x && p.y === last.y) continue;
        last = p;
        todo.push({ ms, order: 5, do: () => this.mouse('mouseMoved', p, held) });
      }
      if (up < Infinity) todo.push({ ms: up, order: 9, do: async () => {
        const p = h.path(up - down);
        if (p.x !== last.x || p.y !== last.y) await this.mouse('mouseMoved', p, held);
        await this.mouse('mouseReleased', p, { ...held, buttons: 0, clickCount: h.count ?? 1 });
      } });
    }
    todo.sort((a, b) => a.ms - b.ms || a.order - b.order);
    await this.eval(`window.__probe.record(true, ${JSON.stringify({ gpu: false, words: o.words === true, track: o.track ?? null })})`);
    let next = 0;
    for (let i = 0; i <= n; ) {
      const at = i * step;
      while (next < todo.length && /** @type {{ ms: number }} */ (todo[next]).ms <= at + 1e-6) {
        const e = /** @type {{ ms: number, do: () => Promise<unknown> }} */ (todo[next++]);
        await this.eval(`window.__probe.goto(${t0 + e.ms})`);
        await e.do();
      }
      const until = next < todo.length ? /** @type {{ ms: number }} */ (todo[next]).ms : Infinity;
      const times = [];
      while (i <= n && times.length < 24 && (times.length === 0 || i * step < until - 1e-6)) times.push(t0 + i++ * step);
      await this.eval(`window.__probe.frames(${JSON.stringify(times)})`);
    }
    this.now = t0 + n * step;
    /** @type {Row[]} */
    const rows = await this.eval('window.__probe.take()');
    await this.eval('window.__probe.record(false)');
    return degrees(rows).map((r) => ({ ...r, t: r.t - t0 }));
  }
  /** time passes, nothing is written down @param {number} ms */
  async rest(ms) {
    await this.play({ hz: 60, ms });
  }
  /**
   * Back to the front, at rest, whatever happened before. @param {number} [yaw] degrees, if not the front
   */
  async front(yaw = 0) {
    await this.eval(`(() => { const e = window.__probe.engine(); e.follow?.(null); e.select?.(null); e.setOptions?.({ scale: 'auto' }); if (e.setPose) e.setPose({ yaw: ${yaw / DEG}, pitch: ${34 / DEG}, scale: 'auto', x: 0, y: null, z: 0 }, 0); else e.resetView(); })()`);
    await this.rest(600);
  }

  // ---------------------------------------------------------------- the browser's own clock

  /**
   * Plays a hand in real time and weighs every frame.
   * Throws `Incomplete` when the browser lost a part of its record.
   * @param {{ ms: number, hands?: Hand[], at?: { ms: number, do: () => Promise<unknown> }[], tasks?: boolean, witness?: boolean, unread?: boolean }} o `tasks`: `log` has every piece of work (trace.mjs `longestTask`), `witness`: and what else the browser says of the screen (`presented`), `unread`: only for what the hand does, or for what the page itself says: no time of a picture is read from these rows
   * @returns {Promise<Row[]>}
   */
  async live(o) {
    if (this.clocked) await this.thaw();
    const record = await recorded(this, () => this.hand(o), o);
    this.log = record.log;
    const had = finished(await this.eval('window.__probe.take()'), this.log);
    const rows = o.unread ? had : whole(had, { lost: record.lost, tasks: o.tasks, end: record.end });
    const first = rows[0]?.t ?? 0;
    const since = (/** @type {number | undefined} */ t) => (t === undefined ? undefined : t - first);
    return timed(degrees(rows).map((r) => ({ ...r, t: r.t - first, ran: since(r.ran), done: since(r.done), ...(r.came === undefined ? {} : { came: since(r.came) }), heard: r.heard?.map(([what, t]) => /** @type {[string, number]} */ ([what, t - first])) ?? null })), record.end - first).slice(1);
  }
  /** what the hand of `live` does, at its time @param {{ ms: number, hands?: Hand[], at?: { ms: number, do: () => Promise<unknown> }[] }} o */
  async hand(o) {
    await this.eval('window.__probe.record(true)');
    const t0 = performance.now();
    const at = [...(o.at ?? [])].sort((a, b) => a.ms - b.ms);
    /** @type {Promise<unknown>[]} */
    const sent = [];
    const state = (o.hands ?? []).map(() => ({ down: false, up: false }));
    let sentAt = 0;
    let heard = 0;
    for (;;) {
      const ms = performance.now() - t0;
      if (ms > o.ms) break;
      while (at[0] && at[0].ms <= ms) sent.push(/** @type {{ do: () => Promise<unknown> }} */ (at.shift()).do());
      (o.hands ?? []).forEach((h, i) => {
        const s = /** @type {{ down: boolean, up: boolean }} */ (state[i]);
        const t = ms - (h.down ?? 0);
        const button = h.button ?? 'left';
        const held = { button, buttons: button === 'left' ? 1 : 2, modifiers: h.modifiers ?? 0 };
        if (t < 0 || s.up) return;
        if (!s.down) {
          s.down = true;
          sent.push(this.mouse('mouseMoved', h.path(0)), this.mouse('mousePressed', h.path(0), { ...held, clickCount: h.count ?? 1 }));
        } else if (h.up !== undefined && ms >= h.up) {
          s.up = true;
          sent.push(this.mouse('mouseReleased', h.path(h.up - (h.down ?? 0)), { ...held, buttons: 0, clickCount: h.count ?? 1 }));
        } else if (ms - sentAt >= 4) {
          // a mouse of 250 reports a second
          sentAt = ms;
          sent.push(this.mouse('mouseMoved', h.path(t), held));
        }
      });
      // one that fails is told at the end, as a broken scene; it must not take the whole run with it
      for (; heard < sent.length; heard++) sent[heard]?.catch(() => undefined);
      await new Promise((r) => setImmediate(r));
    }
    await Promise.all(sent);
    // before the browser hands over its record: that costs time, and no frame may be judged by it
    await this.eval('window.__probe.record(false)');
  }
}
