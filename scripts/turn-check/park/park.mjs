/** A page of the park for the scenes of rows.mjs: made-up people, news as the main process sends them, a hand. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, Stage } from '../lib.mjs';

/** @typedef {import('../lib.mjs').Pt} Pt */
/** @typedef {import('../lib.mjs').Row} Row */
/** @typedef {Record<string, any>} Snap an AgentSnapshot, or a part of one */
/**
 * Which page. `live`: on the browser's own clock.
 * @typedef {{ page?: 'main' | 'widget' | 'board', w?: number, h?: number, lang?: 'zh-CN' | 'en', live?: boolean, query?: string, fresh?: boolean, less?: boolean, form?: 'office' | 'queue' }} Open
 */

/** the part of the product a scene is about is not there (yet): a miss, said in words */
export class Missing extends Error {}
/** @param {unknown} there @param {string} what @returns {asserts there} */
export function need(there, what) {
  if (!there) throw new Missing(what);
}

const LIB = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'page.js'), 'utf8');
const j = JSON.stringify;

export class Park {
  /** @param {Stage} stage @param {Open} o */
  constructor(stage, o) {
    this.stage = stage;
    this.o = o;
    /** @type {Snap[]} */
    this.list = [];
    /** the record of what happened, as far as the page was told @type {Snap[]} */
    this.record = [];
    this.count = 0;
    /** am I at the computer? */
    this.here = true;
  }
  /** @param {import('@playwright/test').Browser} b @param {string} url of the site @param {Open} o @param {string | null} spoil text of a function of the engine */
  static async start(b, url, o, spoil) {
    const page = o.page ?? 'main';
    const file = page === 'main' ? 'index.html?e2e=1&freeze=1' : page === 'widget' ? `widget.html?e2e=1&freeze=1&mock=w5&form=${o.form ?? 'office'}` : 'board.html?e2e=1&freeze=1';
    const s = new Park(await Stage.open(b, `${url}/${file}&locale=${o.lang ?? 'zh-CN'}${o.query ?? ''}`, { w: o.w, h: o.h, less: o.less }), o);
    await s.eval(LIB);
    if (spoil) await s.eval(`(${spoil})(__probe.engine())`);
    if (!o.live) await s.stage.freeze();
    return s;
  }
  /** on the browser's own clock, now: a live page stands still once it was frozen */
  get real() {
    return !!this.o.live && !this.stage.clocked;
  }
  close() {
    return this.stage.close();
  }
  /** @template T @param {string} js @returns {Promise<T>} */
  eval(js) {
    return this.stage.eval(js);
  }
  /** a page that was used before: nobody chosen, the view at the front */
  async again() {
    if (this.o.live || (this.o.page ?? 'main') !== 'main') return;
    await this.stage.key('Escape');
    await this.stage.front();
  }
  /** errors of the page since the last time @returns {string[]} */
  told() {
    return [...new Set(this.stage.errors.splice(0))];
  }

  // ---------------------------------------------------------------- people and news

  /** the time of day in the page, ms @returns {Promise<number>} */
  now() {
    return this.eval('Date.now()');
  }
  /** somebody who works; made up. Times are ms before now when they are given as `-ago` in the patch @param {string} id @param {number} now @param {Snap} [patch] @returns {Snap} */
  static agent(id, now, patch = {}) {
    let seed = 7;
    for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
    return {
      id, sessionId: id, kind: 'main', origin: 'cli', displayName: `N${id}`, avatarSeed: seed, project: { key: 'p', cwd: '/work/p', name: 'p' }, status: 'working', activity: 'writing',
      statusSince: now - 20_000, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, counters: { toolCalls: 0, edits: 0, commands: 0, errors: 0, turns: 1 }, createdAt: now - 3_600_000, lastActivityAt: now, turnStartedAt: now - 60_000, ...patch
    };
  }
  /** a list of steps @param {number} done @param {number} n */
  static todos(done, n) {
    return Array.from({ length: n }, (_, i) => ({ content: `step ${i + 1}`, status: i < done ? 'completed' : 'pending' }));
  }
  /**
   * These people and nobody else are at work, told to the page as the main process tells it.
   * @param {(now: number) => Snap[]} make
   */
  async people(make) {
    this.list = make(await this.now());
    await this.send();
  }
  /** @param {number} n @param {Snap} [patch] @param {string} [p] @returns {Promise<void>} */
  many(n, patch = {}, p = 'a') {
    return this.people((t) => Array.from({ length: n }, (_, i) => Park.agent(`${p}${String(i).padStart(2, '0')}`, t, patch)));
  }
  /** news of one of them: a new state from now on @param {string} id @param {(now: number) => Snap} patch */
  async change(id, patch) {
    const t = await this.now();
    this.list = this.list.map((a) => (a.id === id ? Park.agent(id, t, { staffId: a.staffId, kind: a.kind, parentId: a.parentId, todos: a.todos, createdAt: a.createdAt, turnStartedAt: a.turnStartedAt, statusSince: t, ...patch(t) }) : a));
    await this.send();
  }
  async send() {
    const ok = await this.eval(`(() => { const o = window.office; if (!o?.setAgents) return false; o.setAgents(${j(this.list.map((a) => JSON.parse(j(a))))}); return true; })()`);
    if (!ok) throw new Error('the page takes no made-up people');
  }
  /** a live moment of the record, as the page gets it: the news of the main process with a record of what happened @param {Snap[]} moments */
  async moments(moments) {
    this.record.push(...moments.map((m) => ({ id: `m${++this.count}`, kind: 'handover', certainty: 'certain', evidence: [], live: true, ...m })));
    await this.eval(`(() => { const s = window.office.simulation; s.seq++; window.office.emit('agents:update', { seq: s.seq, full: s.list(), stats: s.stats(), collab: ${j({ seq: this.count, me: { presence: this.here ? 'present' : 'away' }, moments: this.record })} }); })()`);
  }

  /** I come and go, as the record says it @param {boolean} here */
  async presence(here) {
    this.here = here;
    await this.moments([]);
    // the page works out who I am in a pass of its own
    await new Promise((r) => setTimeout(r, 60));
    await this.stage.rest(200);
    if (!!(await this.me()) !== here) await this.eval(`(() => { const e = __park.e(); if (e.me) e.setMe({ ...e.me, present: ${here} }); })()`);
    // from my seat to the gate it is a long way
    for (let i = 0; i < 8 && (i < 2 || !!(await this.me()) !== here); i++) await this.skip(6000);
    need(!!(await this.me()) === here, here ? 'I do not come back' : 'I do not go away');
  }

  // ---------------------------------------------------------------- looking

  /** @param {string} id @returns {Promise<any>} */
  who(id) {
    return this.eval(`__park.plain(__park.sim().actors.get(${j(id)})) ?? null`);
  }
  /** @returns {Promise<any>} */
  me() {
    return this.eval('__park.plain(__park.me()) ?? null');
  }
  /** @returns {Promise<any[]>} */
  all() {
    return this.eval('__park.actors().map(__park.plain)');
  }
  /** what the simulation wants to have drawn @param {string} [kind] @returns {Promise<any[]>} */
  props(kind) {
    return this.eval(`__park.props(${kind ? j(kind) : ''})`);
  }
  /** px on the page of a point of the park @param {number} x @param {number} y @param {number} z @returns {Promise<Pt>} */
  to(x, y, z) {
    return this.eval(`__park.to(${x}, ${y}, ${z})`);
  }
  /** pixels that a kind of thing makes in the picture @param {string} kind @param {Pt} [at] @param {number} [d] @returns {Promise<{ n: number, w: number, h: number, x: number, y: number, x0: number, y0: number }>} */
  drawn(kind, at, d = 40) {
    return this.eval(`__park.drawn((p) => p.kind === ${j(kind)}${at ? `, __park.around(${j(at)}, ${d})` : ''})`);
  }
  /** @returns {Promise<{ yaw: number, pitch: number, scale: number, x: number, y: number | null, z: number }>} */
  view() {
    return this.eval('__park.view()');
  }
  /** what the engine told the page since the last time @returns {Promise<[string, any][]>} */
  heard() {
    return this.eval('__park.heard.splice(0)');
  }
  /** a place on somebody the hand can take hold of @param {string} id @returns {Promise<Pt>} */
  async body(id) {
    const p = await this.eval(`__park.body(${j(id)})`);
    need(p, `${id} cannot be reached by the hand`);
    return /** @type {Pt} */ (p);
  }
  /** a place on open lawn the hand can press: neither a person nor a thing nor the page over it @param {number} x @param {number} z the point of the park to begin at @returns {Promise<Pt & { gx: number, gz: number }>} */
  async lawn(x, z) {
    const p = await this.eval(`(() => {
      const c = __probe.pageCanvas(), m = __park.sim().map;
      for (let d = 0; d < 6; d += 0.25) for (let i = 0; i < 12; i++) {
        const [gx, gz] = [${x} + Math.cos(i * 0.5236) * d, ${z} + Math.sin(i * 0.5236) * d];
        const p = __park.to(gx, 0, gz);
        if (document.elementFromPoint(p.x, p.y) !== c) continue;
        const k = __park.e().pick?.(p.x, p.y);
        const [nx, nz] = __park.sim().paths.nearestOpen?.(gx, gz) ?? [gx, gz];
        if (k?.kind === 'ground' && Math.hypot(nx - gx, nz - gz) < 0.02) return { x: p.x, y: p.y, gx, gz };
      }
      return null;
    })()`);
    need(p, 'no open lawn to click on');
    return /** @type {Pt & { gx: number, gz: number }} */ (p);
  }

  // ---------------------------------------------------------------- time and hands

  /** time goes by, 12 pictures a second: only for waiting @param {number} ms */
  async wait(ms) {
    if (this.real) await sleep(ms);
    else await this.stage.play({ hz: 12, ms });
  }
  /**
   * A long time goes by for the people, 30 steps a second as they always walk, without pictures; then
   * half a second with them. With `js` the park is asked after every step, and what it said is given back.
   * @param {number} ms @param {string} [js] @returns {Promise<any[]>}
   */
  async skip(ms, js) {
    if (this.real) return sleep(ms).then(() => []);
    if (!this.stage.clocked) await this.stage.freeze();
    const from = /** @type {number} */ (this.stage.now);
    const n = Math.round((ms * 30) / 1000);
    const said = [];
    for (let k = 0; k < n; k += 300) said.push(...(await this.eval(`(async () => { const s = __park.sim(), e = __park.e(), out = [], ask = ${js ? `() => (${js})` : 'null'}; for (let i = ${k + 1}; i <= ${Math.min(n, k + 300)}; i++) { __probe.goto(${from} + (i * 1000) / 30); s.step(1 / 30, e.now(), e.reduced === true || e.focusMode === true); if (e.reduced) s.settle(); if (ask) out.push(ask()); if (i % 50 === 0) await Promise.resolve(); } return out; })()`)));
    this.stage.now = from + (n * 1000) / 30;
    await this.stage.rest(500);
    return said;
  }
  /** waits until the text is true in the page: the seconds, or `most` @param {string} js @param {number} most s @param {number} [every] ms */
  async until(js, most, every = 250) {
    for (let t = 0; t < most * 1000; t += every) {
      if (await this.eval(`!!(${js})`)) return t / 1000;
      if (this.real) await sleep(every);
      else await this.stage.play({ hz: 60, ms: every });
    }
    return (await this.eval(`!!(${js})`)) ? most : Infinity;
  }
  /** every frame is written down with what `js` says then (`w` of the row) @param {string | null} js */
  async watch(js) {
    await this.eval(`void (__probe.S.watch = ${js ? `() => (${js})` : 'null'})`);
  }
  /** a click, or two or three quick ones, with the time in between @param {Pt} p @param {{ n?: number, gap?: number, hold?: number, at?: number, second?: Pt }} [o] @returns {import('../lib.mjs').Hand[]} */
  static clicks(p, o = {}) {
    const { n = 1, gap = 180, hold = 60, at = 20 } = o;
    return Array.from({ length: n }, (_, i) => ({ down: at + i * gap, up: at + i * gap + hold, count: i + 1, path: () => (i && o.second ? o.second : p) }));
  }
  /** @param {Pt} p @param {{ n?: number, gap?: number, hold?: number, second?: Pt }} [o] */
  async click(p, o = {}) {
    const hands = Park.clicks(p, o);
    const ms = (/** @type {number} */ (hands[hands.length - 1]?.up)) + 20;
    // a page that runs by itself goes on doing so
    if (this.real) await this.stage.live({ ms, hands, unread: true });
    else await this.stage.play({ hz: 60, ms, hands });
  }
  /** a little time, in which every picture is made @param {number} ms */
  async rest(ms) {
    if (this.real) await sleep(ms);
    else await this.stage.rest(ms);
  }
}
