/**
 * What scripts/lock-probe.mjs finds out about its window, and what follows from it (pure where it can
 * be: tests/unit/scripts/lockProbe.test.ts).
 *
 * @typedef {import('@playwright/test').Page} Page
 * @typedef {{ perSecond: number, visibility: string, webgl: boolean, lost: boolean, colours: number }} Painted
 * @typedef {{ pointermove: number, pointerdown: number, pointerup: number, dblclick: number, wheel: number, contextmenu: number, keydown: number }} Heard
 * @typedef {{ error: string }} Failed
 * @typedef {{
 *   name: string,
 *   noOcclusion: boolean,
 *   facts?: { session: string, visible: boolean, noOcclusion: boolean, displays: unknown[] } | Failed,
 *   painted?: Painted | Failed,
 *   screenshot?: number | Failed,
 *   capture?: number | Failed,
 *   heard?: Heard | Failed,
 *   clicked?: true | Failed,
 *   error?: string
 * }} Round what one start of the window showed; `screenshot`, `capture`: different colours in the picture
 */

/** @param {number} ms */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * What comes of it, or `{ error }` after `ms`: whatever hangs must not take the time of the rest.
 * @template T @param {number} ms @param {() => T | Promise<T>} what @returns {Promise<T | Failed>}
 */
export function within(ms, what) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<Failed>} */
  const late = new Promise((r) => (timer = setTimeout(() => r({ error: `no answer within ${ms} ms` }), ms)));
  return Promise.race([
    Promise.resolve()
      .then(what)
      .catch((/** @type {unknown} */ err) => ({ error: String(err instanceof Error ? err.message : err).split('\n')[0] ?? 'failed' })),
    late
  ]).finally(() => clearTimeout(timer));
}

/** Pictures of the display that the page got during `ms`, and what is in its canvas. @param {Page} page @param {number} ms @returns {Promise<Painted>} */
export async function look(page, ms) {
  const read = () =>
    page.evaluate(() => {
      const g = /** @type {any} */ (globalThis);
      const c = g.document.getElementById('c');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const all = new Set();
      for (let i = 0; i < d.length; i += 4 * 31) all.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      return { t: g.performance.now(), n: g.__seen.pictures, webgl: g.__seen.webgl, lost: g.__seen.lost, visibility: g.document.visibilityState, colours: all.size };
    });
  const a = await read();
  await wait(ms);
  const b = await read();
  return { perSecond: Math.round(((b.n - a.n) / (b.t - a.t)) * 10_000) / 10, visibility: b.visibility, webgl: b.webgl, lost: b.lost, colours: b.colours };
}

/** Mouse, wheel and keys, sent the way the window tests send them. @param {Page} page @returns {Promise<Heard>} */
export async function listen(page) {
  const read = () => page.evaluate(() => ({ .../** @type {any} */ (globalThis).__seen.events }));
  const before = await read();
  await page.mouse.move(80, 80);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(80 + i * 10, 80);
  await page.mouse.up();
  await page.mouse.dblclick(120, 90);
  await page.mouse.click(100, 90, { button: 'right' });
  await page.mouse.wheel(0, 100);
  await page.keyboard.press('ArrowRight');
  await wait(300);
  const after = await read();
  const n = (/** @type {string} */ k) => (after[k] ?? 0) - (before[k] ?? 0);
  return { pointermove: n('pointermove'), pointerdown: n('pointerdown'), pointerup: n('pointerup'), dblclick: n('dblclick'), wheel: n('wheel'), contextmenu: n('contextmenu'), keydown: n('keydown') };
}

/* ------------------------------------------ verdict ------------------------------------------ */

/** @template T @param {T | Failed | undefined} v @returns {v is T} */
const fine = (v) => v !== undefined && !(typeof v === 'object' && v !== null && 'error' in v);

/** a display that saves power may show fewer pictures: enough for the tests, not for measuring @param {Round} r */
export const paints = (r) => fine(r.painted) && r.painted.perSecond >= 20 && r.painted.visibility === 'visible' && r.painted.webgl && !r.painted.lost && r.painted.colours >= 6;

/** @param {Round} r */
const listens = (r) => {
  if (!fine(r.heard) || r.clicked !== true) return false;
  const h = r.heard;
  return h.pointermove >= 4 && h.pointerdown >= 3 && h.pointerup >= 3 && h.dblclick >= 1 && h.wheel >= 1 && h.contextmenu >= 1 && h.keydown >= 1;
};
/** @param {Round} r */
const pictured = (r) => fine(r.screenshot) && r.screenshot >= 6 && fine(r.capture) && r.capture >= 6;

/**
 * Whether the screen was locked meanwhile. 'unknown': Electron could not tell or did not answer, or it
 * changed on the way.
 * @param {Round[]} rounds @returns {'locked' | 'open' | 'unknown'}
 */
export function screenOf(rounds) {
  const said = new Set(rounds.flatMap((r) => (fine(r.facts) && r.facts.session !== 'unknown' ? [r.facts.session === 'locked' ? 'locked' : 'open'] : [])));
  const [only] = said;
  return said.size === 1 && only ? /** @type {'locked' | 'open'} */ (only) : 'unknown';
}

/** for the last lines @param {Round[]} rounds */
export const screenLine = (rounds) => ({ locked: 'screen: locked', open: 'screen: not locked', unknown: 'screen: not known whether it was locked' })[screenOf(rounds)];

/** the variable that makes the window tests start as the second round did */
export const SWITCH = 'AGENT_PARK_E2E_NO_OCCLUSION=1';

/**
 * @typedef {{ word: 'ALL' | 'SWITCH' | 'NO-PICTURE' | 'UNSURE' | 'STOP', code: number, needs: string, why: string }} Verdict
 *   `needs`: what the window tests have to be started with, '' for nothing
 */

/** @param {Round[]} rounds @returns {Verdict} */
export function verdictOf(rounds) {
  const v = windowVerdict(rounds);
  // a good word that may be about an open screen must not be taken for one about a locked screen
  if (v.word !== 'STOP' && screenOf(rounds) === 'unknown') return { word: 'UNSURE', code: 50, needs: v.needs, why: `${v.why}, but whether the screen was locked meanwhile is not known` };
  return v;
}

/** @param {Round[]} rounds @returns {Verdict} */
function windowVerdict(rounds) {
  const live = rounds.filter((r) => !r.error && paints(r) && listens(r));
  // a window without the switch comes first where both work
  live.sort((a, b) => Number(a.noOcclusion) - Number(b.noOcclusion));
  const whole = live.find(pictured);
  if (whole && !whole.noOcclusion) return { word: 'ALL', code: 0, needs: '', why: 'a window paints, can be pictured and hears mouse and keys' };
  if (whole) return { word: 'SWITCH', code: 10, needs: SWITCH, why: 'all of it works once Chromium does not work out which windows are covered' };
  const [best] = live;
  if (best) return { word: 'NO-PICTURE', code: 20, needs: best.noOcclusion ? SWITCH : '', why: 'a window paints and hears mouse and keys; pictures of it do not come' };
  const failed = rounds.find((r) => r.error);
  if (failed) return { word: 'STOP', code: 30, needs: '', why: `the window did not open or did not answer: ${failed.error}` };
  if (rounds.some(paints)) return { word: 'STOP', code: 30, needs: '', why: 'a window paints, but mouse and keys do not reach it' };
  return { word: 'STOP', code: 30, needs: '', why: 'a window opens, but nothing is painted in it' };
}

/** Whether the first round leaves a question for the second. @param {Round} first */
export const askAgain = (first) => verdictOf([first]).word !== 'ALL';
