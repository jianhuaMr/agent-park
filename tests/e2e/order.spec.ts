/**
 * Where people sit (docs/tasks/V012.md D1, D4): the people of one project share a table, whatever tool they
 * use, with its name on a small board; and I sit down on what I click.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { AGY_CONVERSATION, CODEX_THREAD, writeAgySession, writeCodexSession } from '../otherTools';
import { atRest, CANVAS, openPark, type EngineLike, type Point } from './hand';
import { agentsOf, collectPageErrors, expect, personOf, tempRoot, test } from './helpers';
import { session, sessionId } from './sessions';

interface Spot {
  id: string;
  x: number;
  z: number;
  seat: string;
}
interface ParkEngine extends EngineLike {
  sim: {
    actors: Map<string, { x: number; z: number; spot: Spot | null; home: Spot | null }>;
    map: { zones: { id: string; seats: Spot[]; sign: { x: number; z: number } }[]; perches: { kind: string; seats: Spot[] }[]; me: Spot };
    signs(out: { x: number; y: number; z: number; text: string }[]): void;
  };
}
type ParkWindow = { __aoEngine: ParkEngine };

/** the work place (sim/zones.ts) somebody's own seat belongs to */
const zoneOf = (page: Page, id: string): Promise<string | null> =>
  page.evaluate((who) => {
    const { sim } = (globalThis as unknown as ParkWindow).__aoEngine;
    const home = sim.actors.get(who)?.home;
    return sim.map.zones.find((z) => z.seats.some((s) => s.id === home?.id))?.id ?? null;
  }, id);

/** the boards that stand: what is written on them, and the work place each stands in */
const boards = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(() => {
    const { sim } = (globalThis as unknown as ParkWindow).__aoEngine;
    const all: { x: number; y: number; z: number; text: string }[] = [];
    sim.signs(all);
    return Object.fromEntries(all.map((b) => [b.text, [...sim.map.zones].sort((p, q) => Math.hypot(p.sign.x - b.x, p.sign.z - b.z) - Math.hypot(q.sign.x - b.x, q.sign.z - b.z))[0]!.id]));
  });

test('the people of one project share a table under its name, whatever tool they use; another project has its own', async () => {
  test.setTimeout(150_000);
  const tools = tempRoot('tools');
  const [garden, ledger] = [join(tools, 'garden'), join(tools, 'ledger')];
  for (const d of [garden, ledger]) mkdirSync(d);
  const [codexHome, agyHome] = [join(tools, 'codex'), join(tools, 'agy')];
  const { app, page } = await openPark({ env: { CODEX_HOME: codexHome, AGENT_PARK_AGY_HOME: agyHome } });
  const pageErrors = collectPageErrors(page);
  expect(await boards(page)).toEqual({});

  writeCodexSession(codexHome, garden);
  writeAgySession(agyHome, garden);
  const claude = session(app.claudeConfigDir, sessionId(21), garden);
  claude.ask('Placeholder task');
  const other = session(app.claudeConfigDir, sessionId(22), ledger);
  other.ask('Placeholder task');
  const crew = [`codex:${CODEX_THREAD}`, `agy:${AGY_CONVERSATION}`, claude.id];
  await expect.poll(async () => (await agentsOf(page)).map((a) => a.id), { timeout: 20_000 }).toEqual(expect.arrayContaining([...crew, other.id]));
  for (const id of [...crew, other.id])
    await expect.poll(async () => {
      const p = await personOf(page, id);
      return !!p && p.spot !== null && p.spot === p.home;
    }, { timeout: 60_000, message: `${id} at their place` }).toBe(true);

  const table = await zoneOf(page, crew[0]!);
  expect(table).not.toBeNull();
  for (const id of crew) expect(await zoneOf(page, id), id).toBe(table);
  const second = await zoneOf(page, other.id);
  expect(second).not.toBeNull();
  expect(second).not.toBe(table);
  await expect.poll(() => boards(page)).toEqual({ garden: table, ledger: second });

  // they go on sitting there, and the board stands, when one of them is done
  claude.finish('Done.');
  await expect.poll(async () => (await agentsOf(page)).find((a) => a.id === claude.id)?.status, { timeout: 15_000 }).not.toBe('working');
  await page.waitForTimeout(1_000);
  for (const id of crew.slice(0, 2)) expect(await zoneOf(page, id), id).toBe(table);
  expect(await boards(page)).toEqual({ garden: table, ledger: second });
  expect(pageErrors).toEqual([]);
});

test('I sit down on the bench I click, and stay; a click on my own place brings me back', async () => {
  test.setTimeout(150_000);
  const { page } = await openPark();
  const pageErrors = collectPageErrors(page);
  await atRest(page);
  /** a point of the page that means something to sit on, of this kind; the pointer is a hand there */
  const perch = async (kind: string): Promise<Point> => {
    let at: Point | null = null;
    await expect
      .poll(async () => (at = await page.evaluate(([sel, want]) => {
        interface El {
          getBoundingClientRect(): { x: number; y: number; width: number; height: number };
        }
        const g = globalThis as unknown as ParkWindow & { document: { querySelector(s: string): El; elementFromPoint(x: number, y: number): El | null } };
        const canvas = g.document.querySelector(sel);
        const r = canvas.getBoundingClientRect();
        const { sim } = g.__aoEngine;
        const on = (x: number, y: number): boolean => {
          const hit = g.document.elementFromPoint(x, y) === canvas ? (g.__aoEngine.pick(x, y) as unknown as { kind: string; touch?: { kind: string; index: number } } | null) : null;
          return hit?.kind === 'touch' && hit.touch?.kind === 'perch' && sim.map.perches[hit.touch.index]?.kind === want;
        };
        for (let y = r.y + 4; y < r.y + r.height; y += 4) for (let x = r.x + 4; x < r.x + r.width; x += 4) if ([[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => on(x + dx!, y + dy!))) return { x, y };
        return null;
      }, [CANVAS.main, kind] as const)), { timeout: 15_000, message: `a ${kind} in the picture` })
      .not.toBeNull();
    await page.mouse.move(at!.x, at!.y);
    await expect.poll(() => page.locator(CANVAS.main).evaluate((el) => (el as unknown as { style: { cursor: string } }).style.cursor), { message: 'a hand over it' }).toBe('pointer');
    return at!;
  };
  /** 'bench', …: what I sit on; 'home': my own place; null: neither */
  const where = (): Promise<string | null> =>
    page.evaluate(() => {
      const { sim } = (globalThis as unknown as ParkWindow).__aoEngine;
      const me = sim.actors.get('@me')!;
      if (!me.spot) return null;
      const near = (s: Spot): boolean => Math.hypot(s.x - me.x, s.z - me.z) < 0.1;
      if (near(sim.map.me)) return 'home';
      return sim.map.perches.find((p) => p.kind !== 'seat' && p.seats.some((s) => near(s) && s.seat === me.spot!.seat))?.kind ?? null;
    });
  await expect.poll(where).toBe('home');

  const bench = await perch('bench');
  await page.mouse.click(bench.x, bench.y);
  await expect.poll(where, { timeout: 40_000, message: 'I sit on the bench' }).toBe('bench');
  // sitting I am in no hurry: standing I would go home after a minute (V012 D4)
  await page.waitForTimeout(65_000);
  expect(await where()).toBe('bench');

  const mine = await perch('seat');
  await page.mouse.click(mine.x, mine.y);
  await expect.poll(where, { timeout: 40_000, message: 'my own place again' }).toBe('home');
  expect(pageErrors).toEqual([]);
});
