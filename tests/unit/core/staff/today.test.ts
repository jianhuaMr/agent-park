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
    expect(f.handedIn).toEqual({ day: '2026-12-18', marks: { a: at(0, 5, 18) }, done: [{ id: 'a', at: at(0, 5, 18) }] });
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
    expect(mergeToday(f, mem.handedIn, at(1, 0, 18))).toBe(false);
  });

  it('staff.json: kept over a round trip, absent in older files, a damaged part never costs the rest', () => {
    const f = emptyStaffFile(at(8));
    const old = parseStaffFileReport(JSON.stringify(f))!;
    expect(old).toMatchObject({ dropped: 0 });
    expect(old.file.handedIn).toBeUndefined();
    countToday(f, turn('a', at(9)), at(9));
    expect(parseStaffFileReport(JSON.stringify(f))).toEqual({ file: f, dropped: 0 });
    for (const bad of [5, [], { day: 'today', marks: {}, done: [] }, { day: '2026-12-17', marks: [], done: [] }, { day: '2026-12-17', marks: {} }]) {
      const r = parseStaffFileReport(JSON.stringify({ ...f, handedIn: bad }))!;
      expect(r.dropped, JSON.stringify(bad)).toBe(1);
      expect(r.file.handedIn).toBeUndefined();
      expect(r.file.recordingSince).toBe(f.recordingSince);
    }
    const loose = parseStaffFileReport(JSON.stringify({ ...f, handedIn: { day: '2026-12-17', marks: { a: 5, b: 'x' }, done: [{ id: 'a', at: 5 }, { id: 'z', at: 5 }, null, { id: 'a', at: 9 }] } }))!;
    expect(loose.file.handedIn).toEqual({ day: '2026-12-17', marks: { a: 5 }, done: [{ id: 'a', at: 5 }] });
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
});
