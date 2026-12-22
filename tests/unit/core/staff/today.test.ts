/**
 * (v0.1.1) "Handed in today" for the group photo: turns with at least one verified file, one each,
 * real people only, right over midnight, a restart, an update from an older file and a staff.json
 * that could not be read at first. Pure rules first, then a real registry with a real store.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent, NormalizedEventBody } from '@shared/events';
import type { DeliveryItem } from '@shared/delivery';
import { AckStore } from '../../../../src/main/core/acks';
import { createParseContext, parseLine } from '../../../../src/main/core/transcript/parser';
import { AgentRegistry } from '../../../../src/main/core/model/registry';
import { emptyStaffFile, parseStaffFileReport, STAFF_FILE } from '../../../../src/main/core/staff/file';
import { StaffService } from '../../../../src/main/core/staff/service';
import { StaffStore } from '../../../../src/main/core/staff/store';
import { countToday, handedInToday, mergeToday, wantsToday, type EndedTurn } from '../../../../src/main/core/staff/today';
import { FakeClock, tempDir, waitFor } from '../helpers';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** local times: the day changes at the reader's midnight, wherever the test runs */
const at = (h: number, m = 0, day = 17): number => new Date(2026, 11, day, h, m).getTime();

describe('the rules', () => {
  const turn = (agentId: string, endedAt: number, files = true, revision = false): EndedTurn => ({ agentId, endedAt, files, ...(revision ? { revision } : {}) });

  it('one per turn with a file, none for an answer in words, and no turn twice', () => {
    const f = emptyStaffFile(at(8));
    expect(handedInToday(f, at(9))).toBe(0);
    expect(countToday(f, turn('a', at(9)), at(9))).toBe(true);
    expect(countToday(f, turn('a', at(9)), at(9, 1))).toBe(false);
    expect(wantsToday(f, 'a', at(9), at(9, 1))).toBe(false);
    countToday(f, turn('a', at(10), false), at(10));
    countToday(f, turn('b', at(10, 30)), at(10, 30));
    countToday(f, turn('a', at(11)), at(11));
    expect(handedInToday(f, at(12))).toBe(3);
  });

  it('a new day starts at 0; a turn of yesterday looked at late does not count today', () => {
    const f = emptyStaffFile(at(8));
    countToday(f, turn('a', at(23, 58)), at(23, 58));
    expect(handedInToday(f, at(23, 59))).toBe(1);
    expect(handedInToday(f, at(0, 0, 18))).toBe(0);
    expect(countToday(f, turn('b', at(23, 59)), at(0, 1, 18))).toBe(false);
    countToday(f, turn('a', at(0, 5, 18)), at(0, 5, 18));
    expect(handedInToday(f, at(0, 6, 18))).toBe(1);
    // yesterday's stay a week (their turn may go on), then they are forgotten
    expect(f.handedIn!.done).toHaveLength(2);
    countToday(f, turn('c', at(9, 0, 27)), at(9, 0, 27));
    expect(f.handedIn).toEqual({ marks: { c: { from: at(9, 0, 27), to: at(9, 0, 27), in: true } }, done: [{ id: 'c', from: at(9, 0, 27), at: at(9, 0, 27) }] });
  });

  it('in another time zone the day is the one of the clock there, for every piece by itself', () => {
    const before = process.env.TZ;
    const zone = (tz: string): void => {
      process.env.TZ = tz;
      expect(new Intl.DateTimeFormat('en', { timeZone: tz, day: 'numeric' }).format(0)).toBe(String(new Date(0).getDate()));
    };
    try {
      zone('Asia/Seoul');
      const west = emptyStaffFile(0);
      const night = Date.UTC(2026, 11, 21, 16); // 22 Dec 01:00 there, 21 Dec 08:00 in Los Angeles
      countToday(west, turn('a', night), night);
      expect(handedInToday(west, night + HOUR)).toBe(1);
      zone('America/Los_Angeles');
      expect(handedInToday(west, Date.UTC(2026, 11, 22, 18))).toBe(0);

      const east = emptyStaffFile(0);
      const evening = Date.UTC(2026, 11, 22, 4); // 21 Dec 20:00 there, 22 Dec 13:00 in Seoul
      countToday(east, turn('a', evening), evening);
      zone('Asia/Seoul');
      expect(handedInToday(east, evening + HOUR)).toBe(1);
      expect(countToday(east, turn('b', evening + HOUR), evening + HOUR)).toBe(true);
      expect(handedInToday(east, evening + HOUR)).toBe(2);
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it('two prompts right after each other are two pieces, whatever the clocks of their signals', () => {
    const f = emptyStaffFile(at(8));
    const one = { ...turn('a', at(9)), startedAt: at(8, 50), prompted: true };
    countToday(f, one, at(9));
    // the second prompt's own time lies a little before the end as the live signal dated it
    countToday(f, { ...turn('a', at(9, 5)), startedAt: at(9) - 60, prompted: true }, at(9, 5));
    expect(handedInToday(f, at(9, 5))).toBe(2);
    // the first one again, by a clock a little late: it is not the last any more
    expect(countToday(f, { ...one, endedAt: at(9) + 300 }, at(9, 6))).toBe(false);
    expect(handedInToday(f, at(9, 6))).toBe(2);
  });

  it('the same turn looked at again follows its files; an older turn is left alone', () => {
    const f = emptyStaffFile(at(8));
    countToday(f, turn('a', at(9), false), at(9));
    expect(countToday(f, turn('a', at(9), true, true), at(9))).toBe(true);
    expect(countToday(f, turn('a', at(9), true, true), at(9))).toBe(false);
    expect(handedInToday(f, at(9))).toBe(1);
    countToday(f, turn('a', at(9), false, true), at(9));
    expect(handedInToday(f, at(9))).toBe(0);
    countToday(f, turn('a', at(10)), at(10));
    expect(countToday(f, turn('a', at(9), true, true), at(10))).toBe(false);
    expect(handedInToday(f, at(10))).toBe(1);
  });

  it('a session branched off another one repeats its turns: the same work, once', () => {
    const f = emptyStaffFile(at(8));
    countToday(f, turn('a', at(9)), at(9));
    countToday(f, turn('fork-of-a', at(9)), at(9, 30));
    countToday(f, turn('fork-of-a', at(9, 40)), at(9, 40));
    expect(handedInToday(f, at(10))).toBe(2);
  });

  it('counted beside a file that could not be read: merged, nothing twice', () => {
    const f = emptyStaffFile(at(8));
    countToday(f, turn('a', at(9)), at(9));
    const mem = emptyStaffFile(at(10));
    // the replay reads the transcript's own time, a little before the one of the live end
    countToday(mem, turn('a', at(9) - 50), at(10));
    countToday(mem, turn('b', at(10)), at(10));
    expect(mergeToday(f, mem.handedIn, at(10))).toBe(true);
    expect(handedInToday(f, at(10))).toBe(2);
    expect(mergeToday(f, mem.handedIn, at(10))).toBe(false);
    expect(handedInToday(f, at(1, 0, 18))).toBe(0);
  });

  it('staff.json: kept over a round trip, absent in older files, a damaged part never costs the rest', () => {
    const f = emptyStaffFile(at(8));
    const old = parseStaffFileReport(JSON.stringify(f))!;
    expect(old).toMatchObject({ dropped: 0 });
    expect(old.file.handedIn).toBeUndefined();
    countToday(f, turn('a', at(9)), at(9));
    expect(parseStaffFileReport(JSON.stringify(f))).toEqual({ file: f, dropped: 0 });
    for (const bad of [5, [], { marks: [], done: [] }, { marks: {} }, { done: [] }]) {
      const r = parseStaffFileReport(JSON.stringify({ ...f, handedIn: bad }))!;
      expect(r.dropped, JSON.stringify(bad)).toBe(1);
      expect(r.file.handedIn).toBeUndefined();
      expect(r.file.recordingSince).toBe(f.recordingSince);
    }
    const loose = parseStaffFileReport(JSON.stringify({ ...f, handedIn: { marks: { a: { from: 4, to: 5, in: true }, b: 'x', c: { from: 1 } }, done: [{ id: 'a', from: 4, at: 5 }, { id: 'z', from: 4, at: 5 }, null, { id: 'a', from: 4, at: 9 }] } }))!;
    expect(loose.file.handedIn).toEqual({ marks: { a: { from: 4, to: 5, in: true } }, done: [{ id: 'a', from: 4, at: 5 }] });
  });
});

/* ------------------------------------------------------------------ with the registry and the store */

const REPO = '/work/demo-docs';
const dirs: string[] = [];
const services: StaffService[] = [];
afterEach(async () => {
  for (const s of services.splice(0)) await s.dispose();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function userData(): string {
  const d = tempDir('ap-today-');
  dirs.push(d);
  return d;
}

type Ev = [body: NormalizedEventBody, session: string, at: number];

async function boot(ud: string, clock: FakeClock, replay: Ev[] = [], readFile?: (p: string) => Promise<string>) {
  const acks = await AckStore.open({ filePath: join(ud, 'acks.json'), now: clock.now, debounceMs: 1, log: () => {} });
  const store = await StaffStore.open({ filePath: join(ud, STAFF_FILE), now: clock.now, debounceMs: 1, log: () => {}, ...(readFile ? { readFile, retryDelaysMs: [1] } : {}) });
  const staff = new StaffService({
    store,
    locale: () => 'en',
    nicknames: () => ({}),
    env: { homeDir: '/home/u', tmpDirs: [], platform: 'linux' },
    now: clock.now,
    emitIntervalMs: 0,
    hasGitEntry: async (d) => d === REPO,
    recoverDelaysMs: [5],
    log: () => {}
  });
  services.push(staff);
  let checked = 0;
  const reg = new AgentRegistry({
    now: clock.now,
    locale: 'en',
    acks,
    staff,
    timers: { setTimeout: () => 0, clearTimeout: () => {} },
    // every .md that a turn names is there
    verifyDelivery: async (req) => {
      checked++;
      return req.candidates.filter((c) => c.path.endsWith('.md')).map((c): DeliveryItem => ({ path: c.path, name: c.path.split('/').pop()!, kind: 'doc' }));
    }
  });
  staff.attach(reg);
  const send = (body: NormalizedEventBody, session: string, time: number, historical = false): void => {
    reg.ingest({ ...body, ref: { sessionId: session }, at: time, source: 'transcript', ...(historical ? { historical: true } : {}) } as NormalizedEvent);
  };
  for (const [body, s, time] of replay) send(body, s, time, true);
  reg.finishInitialLoad(clock.t);
  await staff.afterInitialLoad();
  await reg.whenSettled();
  staff.reconcile();
  return { reg, staff, send, checked: () => checked, finished: () => reg.stats().today.finished, save: () => Promise.all([acks.flush(), staff.flush()]) };
}

let n = 0;
const turn = (session: string, end: number, file?: string): Ev[] => {
  const id = `t${++n}`;
  return [
    [{ type: 'session.meta', cwd: REPO }, session, end - MIN],
    [{ type: 'user.prompt', text: 'placeholder task' }, session, end - MIN],
    ...(file
      ? ([
          [{ type: 'tool.start', toolUseId: id, name: 'Write', input: { file_path: `${REPO}/${file}` } }, session, end - 30_000],
          [{ type: 'tool.end', toolUseId: id, isError: false }, session, end - 29_000]
        ] as Ev[])
      : []),
    [{ type: 'assistant.text', text: 'Done.' }, session, end],
    [{ type: 'turn.end', reason: 'end_turn' }, session, end]
  ];
};

describe('through the registry', () => {
  const live = async (b: Awaited<ReturnType<typeof boot>>, clock: FakeClock, log: Ev[], evs: Ev[]): Promise<void> => {
    for (const e of evs) {
      log.push(e);
      clock.t = e[2];
      b.send(...e);
    }
    await b.reg.whenSettled();
    // the core does this with every update: the people of these sessions get their turns
    b.staff.reconcile();
    await new Promise((r) => setTimeout(r, 15));
    b.staff.reconcile();
  };

  it('three replies and one report: one; the update carries it; looking at the work changes nothing', async () => {
    const clock = new FakeClock(at(9));
    const b = await boot(userData(), clock);
    expect(b.finished()).toBe(0);
    const log: Ev[] = [];
    await live(b, clock, log, [...turn('s1', at(10)), ...turn('s1', at(10, 10)), ...turn('s1', at(10, 20), 'report.md'), ...turn('s2', at(10, 30))]);
    expect(b.finished()).toBe(1);
    expect(b.reg.stats().today.deliveries).toBe(4);
    let pushed: number | undefined;
    b.reg.onUpdate((u) => (pushed = u.stats.today.finished));
    b.reg.flushUpdates();
    expect(pushed).toBe(1);
    b.reg.acknowledge('all');
    expect(b.finished()).toBe(1);
  });

  it('demo people hand in nothing', async () => {
    const clock = new FakeClock(at(9));
    const b = await boot(userData(), clock);
    const demo = (body: NormalizedEventBody, time: number): void =>
      b.reg.ingest({ ...body, ref: { sessionId: 'demo-1' }, at: time, source: 'demo' } as NormalizedEvent);
    for (const [body, , time] of turn('demo-1', at(9), 'report.md')) demo(body, time);
    await b.reg.whenSettled();
    expect(b.reg.get('demo-1')).toMatchObject({ origin: 'demo', delivery: { kind: 'doc' } });
    expect(b.finished()).toBe(0);
  });

  it('after a restart: the same number, nothing verified again, and what was handed in meanwhile', async () => {
    const ud = userData();
    const clock = new FakeClock(at(9));
    const first = await boot(ud, clock);
    const log: Ev[] = [];
    await live(first, clock, log, [...turn('s1', at(10), 'a.md'), ...turn('s1', at(11), 'a.md'), ...turn('s2', at(11, 30), 'b.md'), ...turn('s2', at(11, 40))]);
    first.reg.acknowledge('all');
    expect(first.finished()).toBe(3);
    await first.save();

    clock.t = at(12);
    const again = await boot(ud, clock, log);
    expect(again.finished()).toBe(3);
    expect(again.checked()).toBe(0);
    await again.save();

    // the program was closed while one more was handed in
    clock.t = at(14);
    const third = await boot(ud, clock, [...log, ...turn('s1', at(13), 'c.md')]);
    expect(third.finished()).toBe(4);
  });

  it('over midnight, without a restart and with one', async () => {
    const ud = userData();
    const clock = new FakeClock(at(23));
    const b = await boot(ud, clock);
    const log: Ev[] = [];
    await live(b, clock, log, turn('s1', at(23, 50), 'a.md'));
    expect(b.finished()).toBe(1);
    b.reg.flushUpdates();
    let pushed: number | undefined;
    b.reg.onUpdate((u) => (pushed = u.stats.today.finished));
    clock.t = at(0, 0, 18) + 500;
    b.reg.tick(clock.t);
    b.reg.flushUpdates();
    expect(pushed).toBe(0);
    await live(b, clock, log, turn('s1', at(0, 30, 18), 'b.md'));
    expect(b.finished()).toBe(1);
    await b.save();
    clock.t = at(1, 0, 18);
    expect((await boot(ud, clock, log)).finished()).toBe(1);
    clock.t = at(9, 0, 19);
    expect((await boot(ud, clock, log)).finished()).toBe(0);
  });

  it('the first run and an update from an older staff.json: today so far is looked at once, no person gets a turn too many', async () => {
    const log = [...turn('s1', at(9), 'a.md'), ...turn('s1', at(10)), ...turn('s2', at(10, 30), 'b.md'), ...turn('s0', at(22, 0, 16), 'old.md')];
    const ud = userData();
    const clock = new FakeClock(at(11));
    const b = await boot(ud, clock, log);
    expect(b.finished()).toBe(2);
    expect(b.staff.directory().staff.map((s) => s.tasksDone)).toEqual(b.staff.directory().staff.map(() => 0));
    await b.save();
    await b.staff.dispose();

    // the file as the version before wrote it: no such part
    const path = join(ud, STAFF_FILE);
    const file = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    delete file.handedIn;
    writeFileSync(path, JSON.stringify(file));
    clock.t = at(11, 30);
    expect((await boot(ud, clock, log)).finished()).toBe(2);
  });

  it('staff.json locked at the start: counted beside it, then put into it', async () => {
    const ud = userData();
    const clock = new FakeClock(at(9));
    const first = await boot(ud, clock);
    const log: Ev[] = [];
    await live(first, clock, log, turn('s1', at(10), 'a.md'));
    await first.save();
    await first.staff.dispose();

    let locked = true;
    const readFile = async (p: string): Promise<string> => {
      if (locked) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      return readFileSync(p, 'utf8');
    };
    clock.t = at(10, 30);
    const b = await boot(ud, clock, log, readFile);
    expect(b.staff.directory().readOnly).toBe(true);
    expect(b.finished()).toBe(1);
    await live(b, clock, log, turn('s1', at(11), 'b.md'));
    expect(b.finished()).toBe(2);
    clock.t += HOUR;
    locked = false;
    await waitFor(() => b.staff.directory().readOnly === undefined);
    expect(b.finished()).toBe(2);
    await b.save();
    expect((await boot(ud, clock, log)).finished()).toBe(2);
  });

  /* one turn, one piece: the model may go on by itself after its end (a task in the background is done) */
  const goesOn = (session: string, end: number, file?: string): Ev[] => turn(session, end, file).filter(([b]) => b.type !== 'user.prompt' && b.type !== 'session.meta');
  /** the count followed live, after a restart, and on a first run over the same records */
  const threeWays = async (evs: Ev[], replayed: Ev[] = evs): Promise<{ live: number; restart: number; firstRun: number }> => {
    const ud = userData();
    const clock = new FakeClock(at(8));
    const b = await boot(ud, clock);
    await live(b, clock, [], evs);
    const n1 = b.finished()!;
    await b.save();
    clock.t += MIN;
    return { live: n1, restart: (await boot(ud, clock, replayed)).finished()!, firstRun: (await boot(userData(), clock, replayed)).finished()! };
  };
  const all = (n: number) => ({ live: n, restart: n, firstRun: n });

  it('a turn that goes on without a new prompt is still the one piece', async () => {
    expect(await threeWays([...turn('s1', at(10), 'a.md'), ...goesOn('s1', at(10, 5))]), 'says one more thing').toEqual(all(1));
    expect(await threeWays([...turn('s1', at(10), 'a.md'), ...goesOn('s1', at(10, 5), 'b.md'), ...goesOn('s1', at(10, 9))]), 'writes one more').toEqual(all(1));
    expect(await threeWays([...turn('s1', at(10)), ...goesOn('s1', at(10, 5), 'b.md')]), 'its file comes later').toEqual(all(1));
    expect(await threeWays([...turn('s1', at(10), 'a.md'), ...goesOn('s1', at(10, 5)), ...turn('s1', at(10, 20), 'b.md')]), 'then a new prompt').toEqual(all(2));
  });

  it('it went on while the program was closed: still one; a file that came only then is counted', async () => {
    for (const [first, more, n] of [['a.md', undefined, 1], ['a.md', 'b.md', 1], [undefined, 'b.md', 1], [undefined, undefined, 0]] as const) {
      const ud = userData();
      const clock = new FakeClock(at(8));
      const b = await boot(ud, clock);
      const log: Ev[] = [];
      await live(b, clock, log, turn('s1', at(10), first));
      await b.save();
      clock.t = at(11);
      expect((await boot(ud, clock, [...log, ...goesOn('s1', at(10, 30), more)])).finished(), `${first} ${more}`).toBe(n);
    }
  });

  it('over midnight: handed in before it, one more sentence after it: nothing of the new day', async () => {
    const evs = [...turn('s1', at(23, 50), 'a.md'), ...goesOn('s1', at(0, 10, 18))];
    expect(await threeWays(evs)).toEqual(all(0));
  });

  it('long records are read from their last part only: the rest of a counted turn is not a new one', async () => {
    const evs = [...turn('s1', at(10), 'a.md'), ...goesOn('s1', at(10, 5), 'b.md')];
    const cut = (from: number): Ev[] => evs.slice(from);
    for (let from = 2; from < evs.length; from++) expect((await threeWays(evs, cut(from))).restart, `from line ${from}`).toBe(1);
  });

  it('a live hook and its transcript have other clocks: the same turn after a restart, and in a session branched off', async () => {
    const hooks: Ev[] = [];
    const lines: Ev[] = [];
    for (const [i, end] of [at(10), at(10, 20)].entries()) {
      const t = turn('s1', end, `f${i}.md`);
      lines.push(...t.slice(0, -1), [{ type: 'turn.end', reason: 'end_turn' }, 's1', end + 300]);
      hooks.push(...t.map((e): Ev => (e[0].type === 'user.prompt' ? [e[0], e[1], e[2] + 40] : e[0].type === 'turn.end' ? [e[0], e[1], e[2] + 100] : e)));
    }
    const ud = userData();
    const clock = new FakeClock(at(8));
    const b = await boot(ud, clock);
    for (const [i, [body, s, time]] of hooks.entries()) {
      clock.t = time;
      const hook = body.type === 'user.prompt' || body.type === 'turn.end';
      b.reg.ingest({ ...body, ref: { sessionId: s }, at: time, source: hook ? 'hook' : 'transcript' } as NormalizedEvent);
      // the transcript's own line of the prompt follows
      if (body.type === 'user.prompt') b.send(body, s, lines[i]![2]);
      if (body.type === 'turn.end') await b.reg.whenSettled();
    }
    expect(b.finished()).toBe(2);
    await b.save();
    clock.t = at(10, 30);
    const branch = lines.map(([body, , time]): Ev => [body, 'branch', time]);
    expect((await boot(ud, clock, lines)).finished()).toBe(2);
    expect((await boot(ud, clock, [...lines, ...branch])).finished()).toBe(2);
  });

  it('real lines: a task in the background ends after the turn, and the model says one more sentence', async () => {
    let id = 0;
    const line = (time: number, o: object): string =>
      JSON.stringify({ uuid: `u${++id}`, sessionId: 's1', isSidechain: false, cwd: REPO, timestamp: new Date(time).toISOString(), ...o });
    const says = (time: number, content: object, stop: string): string =>
      line(time, { type: 'assistant', message: { id: `m${++id}`, role: 'assistant', model: 'claude-x', content: [content], stop_reason: stop } });
    const lines = [
      line(at(10), { type: 'user', origin: { kind: 'human' }, promptSource: 'typed', message: { role: 'user', content: 'placeholder task' } }),
      says(at(10, 1), { type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: `${REPO}/a.md`, content: 'x' } }, 'tool_use'),
      line(at(10, 2), { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'w1', content: 'ok' }] } }),
      says(at(10, 3), { type: 'text', text: 'Written, the check still runs.' }, 'end_turn'),
      line(at(10, 8), { type: 'user', origin: { kind: 'task-notification' }, promptSource: 'system', message: { role: 'user', content: '<task-notification>placeholder</task-notification>' } }),
      says(at(10, 9), { type: 'text', text: 'The check is through.' }, 'end_turn')
    ];
    const ctx = createParseContext({ sessionId: 's1' });
    const evs = lines.flatMap((l) => parseLine(l, ctx)).map((e): Ev => [e, 's1', e.at]);
    expect(evs.filter(([b]) => b.type === 'user.prompt')).toHaveLength(1);
    expect(evs.filter(([b]) => b.type === 'turn.end')).toHaveLength(2);
    expect(await threeWays(evs)).toEqual(all(1));
  });
});
