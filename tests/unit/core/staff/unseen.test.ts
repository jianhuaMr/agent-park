/**
 * (v0.1.6) Every delivery is looked at by itself, and none goes unnoticed: with the end of its session,
 * with a restart, or behind a newer one. Real AgentRegistry, AckStore and StaffService; synthetic
 * events and temp dirs only.
 */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent, NormalizedEventBody } from '@shared/events';
import { AckStore } from '../../../../src/main/core/acks';
import { AgentRegistry } from '../../../../src/main/core/model/registry';
import type { DeliveryRecord } from '@shared/staff';
import { keepRecent, STAFF_FILE } from '../../../../src/main/core/staff/file';
import { StaffService } from '../../../../src/main/core/staff/service';
import { StaffStore } from '../../../../src/main/core/staff/store';
import { FakeClock, tempDir } from '../helpers';

const T0 = Date.parse('2026-12-17T09:00:00.000Z');

/** the folder's department key is resolved (a git probe), so binding a session there is synchronous */
function knowFolder(staff: StaffService, cwd: string): Promise<unknown> {
  return (staff as unknown as { resolveKey(c: string): Promise<unknown> }).resolveKey(cwd);
}
const MIN = 60_000;
const HOUR = 60 * MIN;
const REPO = '/work/demo-finance';

const dirs: string[] = [];
/** whatever still writes into the folder of a test: it is done before the folder goes */
const services: { dispose(): Promise<void> }[] = [];
afterEach(async () => {
  for (const s of services.splice(0)) await s.dispose();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function userData(): string {
  const d = tempDir('ao-replay-');
  dirs.push(d);
  return d;
}

type Ev = [body: NormalizedEventBody, session: string, at: number];

async function boot(ud: string, clock: FakeClock, replay: Ev[] = []) {
  const acks = await AckStore.open({ filePath: join(ud, 'acks.json'), now: clock.now, debounceMs: 1, log: () => {} });
  const store = await StaffStore.open({ filePath: join(ud, STAFF_FILE), now: clock.now, debounceMs: 1, log: () => {} });
  const staff = new StaffService({
    store,
    locale: () => 'en',
    nicknames: () => ({}),
    env: { homeDir: '/home/u', tmpDirs: [], platform: 'linux' },
    now: clock.now,
    emitIntervalMs: 0,
    hasGitEntry: async (d) => d === REPO,
    log: () => {}
  });
  services.push(staff, acks);
  const reg = new AgentRegistry({ now: clock.now, locale: 'en', acks, staff, timers: { setTimeout: () => 0, clearTimeout: () => {} }, verifyDelivery: async () => [] });
  staff.attach(reg);
  const send = (body: NormalizedEventBody, session: string, at: number, historical = false): void => {
    const e = { ...body, ref: { sessionId: session }, at, source: 'transcript' } as NormalizedEvent;
    if (historical) e.historical = true;
    reg.ingest(e);
  };
  for (const [body, s, at] of replay) send(body, s, at, true);
  reg.finishInitialLoad(clock.t);
  await staff.afterInitialLoad();
  await reg.whenSettled();
  staff.reconcile();
  return { reg, staff, acks, send };
}

const finished = (session: string, at: number): Ev[] => [
  [{ type: 'session.meta', cwd: REPO }, session, at - MIN],
  [{ type: 'user.prompt', text: 'placeholder task' }, session, at - MIN],
  [{ type: 'assistant.text', text: 'Done.' }, session, at],
  [{ type: 'turn.end', reason: 'end_turn' }, session, at]
];

describe('deliveries nobody looked at', () => {
  async function three(ud: string, clock: FakeClock) {
    const b = await boot(ud, clock);
    const log: Ev[] = [];
    for (let i = 1; i <= 3; i++) {
      const at = T0 + i * 10 * MIN;
      const evs: Ev[] = [
        ...(i === 1 ? ([[{ type: 'session.meta', cwd: REPO }, 's1', at - MIN]] as Ev[]) : []),
        [{ type: 'user.prompt', text: `placeholder task ${i}` }, 's1', at - MIN],
        [{ type: 'assistant.text', text: `Result ${i}.` }, 's1', at],
        [{ type: 'turn.end', reason: 'end_turn' }, 's1', at]
      ];
      for (const [body, s, t] of evs) {
        clock.t = t;
        b.send(body, s, t);
      }
      log.push(...evs);
      await b.reg.whenSettled();
      b.staff.reconcile();
    }
    return { b, log };
  }
  const ends = (b: Awaited<ReturnType<typeof boot>>, reason: string, at: number): void =>
    b.reg.ingest({ type: 'session.end', reason, ref: { sessionId: 's1' }, at, source: 'hook' } as NormalizedEvent);
  const unseen = (b: Awaited<ReturnType<typeof boot>>): string[] =>
    b.staff.directory().staff.flatMap((s) => s.recent.filter((r) => r.unseen).map((r) => r.summary ?? ''));
  const save = async (b: Awaited<ReturnType<typeof boot>>): Promise<void> => {
    await b.acks.flush();
    await b.staff.flush();
  };

  it('three in a row, the third looked at, the session over, a restart: the first two are still not looked at', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const { b, log } = await three(ud, clock);
    expect(unseen(b)).toEqual(['Result 3.', 'Result 2.', 'Result 1.']);
    b.reg.acknowledge('s1', b.reg.get('s1')!.delivery!.at);
    expect(unseen(b)).toEqual(['Result 2.', 'Result 1.']);
    clock.t += MIN;
    ends(b, 'prompt_input_exit', clock.t);
    expect(b.reg.get('s1')).toMatchObject({ status: 'offline' }); // gone on from: they call nobody
    await save(b);

    clock.t += 9 * HOUR; // asleep overnight
    const again = await boot(ud, clock, log);
    expect(unseen(again)).toEqual(['Result 2.', 'Result 1.']);
    const p = again.staff.directory().staff[0]!;
    expect(p.recent[1]).toMatchObject({ by: 's1', text: 'Result 2.' });
    // one of them is looked at, by itself
    again.staff.seenRecord(p.id, p.recent[1]!.at);
    expect(unseen(again)).toEqual(['Result 1.']);
    expect(again.staff.directory().staff[0]!.recent[1]).not.toHaveProperty('text');
  });

  it('after a week nobody is going to look at them any more', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const { b } = await three(ud, clock);
    await save(b);
    clock.t += 6 * 24 * HOUR;
    expect(unseen(await boot(ud, clock))).toHaveLength(3);
    clock.t += 24 * HOUR;
    const late = await boot(ud, clock);
    expect(unseen(late)).toEqual([]);
    expect(late.staff.directory().staff[0]!.recent).toHaveLength(3);
  });

  it('a cleared session calls nobody after a restart either; its delivery is still in the folder', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const { b, log } = await three(ud, clock);
    clock.t += MIN;
    ends(b, 'clear', clock.t);
    expect(b.reg.get('s1')).toMatchObject({ status: 'offline' });
    await save(b);
    clock.t += MIN;
    const again = await boot(ud, clock, log);
    expect(again.reg.get('s1')).toMatchObject({ status: 'offline' });
    expect(unseen(again)).toHaveLength(3);
  });

  it('while somebody else is free, a new session does not take the place of who stays', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    const first = b.reg.get('s1')!.staffId!;
    b.send({ type: 'session.meta', cwd: REPO }, 's2', clock.t);
    b.send({ type: 'user.prompt', text: 'other' }, 's2', clock.t);
    b.staff.reconcile();
    const second = b.reg.get('s2')!.staffId!;
    expect(second).not.toBe(first);
    b.reg.ingest({ type: 'session.end', ref: { sessionId: 's2' }, at: ++clock.t, source: 'hook' } as NormalizedEvent);
    ends(b, 'other', ++clock.t);
    b.staff.reconcile();
    expect(b.staff.directory().staff.find((s) => s.id === first)!.presentAgentId).toBe('s1');
    b.send({ type: 'session.meta', cwd: REPO }, 's3', ++clock.t);
    b.send({ type: 'user.prompt', text: 'another' }, 's3', clock.t);
    b.staff.reconcile();
    expect(b.reg.get('s3')!.staffId).toBe(second);
    expect(b.reg.get('s1')).toMatchObject({ status: 'idle', delivery: { text: 'Result 3.' } });
    expect(b.staff.directory().staff).toHaveLength(2);
  });

  it("'all' looks at every one of them", async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    b.reg.acknowledge('all');
    expect(unseen(b)).toEqual([]);
  });

  const one = (ud: string, clock: FakeClock) => boot(ud, clock);
  const play = async (b: Awaited<ReturnType<typeof boot>>, clock: FakeClock, evs: Ev[]): Promise<void> => {
    for (const [body, s, t] of evs) {
      clock.t = t;
      b.send(body, s, t);
    }
    await b.reg.whenSettled();
    b.staff.reconcile();
  };

  it.each([-100, 100])('one end told by two clocks (%i ms apart) is one delivery, and stays looked at after a restart', async (off) => {
    for (const looked of [true, false]) {
      const ud = userData();
      const clock = new FakeClock(T0);
      const b = await one(ud, clock);
      const at = T0 + 10 * MIN;
      const log = finished('s1', at);
      await play(b, clock, log.slice(0, 3));
      const hook = at + off;
      clock.t = Math.max(hook, at);
      b.reg.ingest({ type: 'turn.end', reason: 'end_turn', ref: { sessionId: 's1' }, at: hook, source: 'hook' } as NormalizedEvent);
      b.send(...log[3]!);
      await b.reg.whenSettled();
      b.staff.reconcile();
      if (looked) b.reg.acknowledge('s1', b.reg.get('s1')!.delivery!.at);
      await save(b);
      clock.t += MIN;
      const again = await boot(ud, clock, log);
      expect(again.staff.directory().staff[0]!.recent).toHaveLength(1);
      expect(unseen(again)).toHaveLength(looked ? 0 : 1);
      if (looked) expect(again.reg.get('s1')!.delivery).toBeUndefined();
      else {
        again.reg.acknowledge('s1', again.reg.get('s1')!.delivery!.at);
        expect(unseen(again)).toEqual([]);
      }
    }
  });

  it('a session that goes on by itself hands in each time, also when it is read afterwards', async () => {
    const log: Ev[] = finished('s1', T0 + 10 * MIN);
    const at = T0 + 11 * MIN;
    log.push([{ type: 'assistant.text', text: 'And more.' }, 's1', at], [{ type: 'turn.end', reason: 'end_turn' }, 's1', at + 1000]);
    const clock = new FakeClock(T0);
    const live = await one(userData(), clock);
    await play(live, clock, log);
    // the app has recorded before, and was not running while this went on
    const ud = userData();
    const before = new FakeClock(T0);
    await save(await one(ud, before));
    before.t = clock.t;
    const read = await boot(ud, before, log);
    expect(unseen(live)).toEqual(['And more.', 'Done.']);
    expect(unseen(read)).toEqual(unseen(live));
  });

  it('asleep past its time at the desk: looked at in the folder, it does not come back', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    b.reg.tick(clock.t);
    const slept = clock.t;
    clock.t += 13 * HOUR;
    b.reg.slept(slept, clock.t);
    b.reg.tick(clock.t);
    b.reg.acknowledge('all');
    for (let i = 0; i < 20; i++) b.reg.tick((clock.t += HOUR));
    expect(unseen(b)).toEqual([]);
    expect(b.reg.get('s1')?.delivery).toBeUndefined();
    expect(b.reg.get('s1')?.status ?? 'offline').toBe('offline');
  });

  it('opened just as the next task came: it was looked at', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    const at = b.reg.get('s1')!.delivery!.at;
    b.send({ type: 'user.prompt', text: 'next' }, 's1', (clock.t += MIN));
    b.reg.acknowledge('s1', at);
    expect(unseen(b)).toEqual(['Result 2.', 'Result 1.']);
  });

  it('archived long after the person had gone quiet: nobody stays, and none comes back', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const { b, log } = await three(ud, clock);
    for (let i = 0; i < 14; i++) b.reg.tick((clock.t += HOUR));
    expect(b.reg.get('s1')).toMatchObject({ status: 'idle', delivery: { text: 'Result 3.' } });
    ends(b, 'archived', (clock.t += MIN));
    expect(b.reg.get('s1')).toMatchObject({ status: 'offline' });
    await save(b);
    expect((await boot(ud, clock, log)).reg.get('s1')?.status ?? 'offline').toBe('offline');
  });

  it('cleared before its reply was read, and the app closed: nobody stays after the restart', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const b = await one(ud, clock);
    const at = T0 + 10 * MIN;
    const log = finished('s1', at);
    await play(b, clock, log.slice(0, 2));
    b.reg.ingest({ type: 'turn.end', reason: 'end_turn', ref: { sessionId: 's1' }, at, source: 'hook' } as NormalizedEvent);
    clock.t = at + 500;
    ends(b, 'clear', clock.t);
    await save(b);
    clock.t += MIN;
    const again = await boot(ud, clock, log);
    expect(unseen(again)).toEqual(['Done.']);
    expect(again.reg.get('s1')).toMatchObject({ status: 'offline' });
  });

  it('over for 25 hours, then a restart: still there with it; after 48 not', async () => {
    const ud = userData();
    const clock = new FakeClock(T0);
    const { b, log } = await three(ud, clock);
    ends(b, 'other', (clock.t += MIN));
    await save(b);
    clock.t += 25 * HOUR;
    const again = await boot(ud, clock, log);
    expect(again.reg.get('s1')).toMatchObject({ status: 'idle', delivery: { text: 'Result 3.' } });
    expect(again.staff.oldestStaying(48 * HOUR)).toBeDefined();
    clock.t += 24 * HOUR;
    again.reg.tick(clock.t);
    expect(again.reg.get('s1')).toBeUndefined();
  });

  it('a session that has had two people: its newest delivery is found, whoever has it', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    const file = (b.staff as unknown as { file: { staff: { recent: DeliveryRecord[] }[] } }).file;
    const old = { ...file.staff[0]!.recent[0]!, at: T0 };
    delete old.unseen;
    file.staff.unshift({ ...file.staff[0]!, recent: [old] });
    expect(b.staff.unseen('s1')).toMatchObject({ text: 'Result 3.' });
  });

  it('the files of a card that is open stay openable when newer deliveries push its record out', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    const p = b.staff.directory().staff[0]!;
    const file = (b.staff as unknown as { file: { staff: { recent: DeliveryRecord[] }[] } }).file;
    const it = file.staff[0]!.recent[2]!;
    it.items = [{ path: '/work/demo-finance/a.xlsx', name: 'a.xlsx', kind: 'sheet' } as never];
    b.staff.seenRecord(p.id, it.at);
    file.staff[0]!.recent.pop();
    expect(b.staff.history(p.id)!.items.map((i) => i.name)).toEqual(['a.xlsx']);
  });

  it('a helper is answered where its lead is', async () => {
    const clock = new FakeClock(T0);
    const b = await one(userData(), clock);
    const helper = (id: string): void => b.reg.ingest({ type: 'assistant.thinking', ref: { sessionId: 's1', subagentId: id }, at: clock.t, source: 'transcript' } as NormalizedEvent);
    b.send({ type: 'user.prompt', text: 'x' }, 's1', clock.t);
    helper('h1');
    b.send({ type: 'session.meta', cwd: REPO, entrypoint: 'claude-desktop' }, 's1', clock.t);
    helper('h2');
    expect(b.reg.list().filter((a) => a.kind === 'subagent').map((a) => a.entrypoint)).toEqual(['claude-desktop', 'claude-desktop']);
  });

  it('kept running for more than a week: past their time without a restart as well', async () => {
    const clock = new FakeClock(T0);
    const { b } = await three(userData(), clock);
    clock.t += 8 * 24 * HOUR;
    b.staff.prune();
    expect(unseen(b)).toEqual([]);
  });

  it('the last ten are kept, and with them those not looked at', () => {
    const rec = (i: number, u: boolean): DeliveryRecord => ({ at: 1000 - i, kind: 'note', ...(u ? { unseen: true as const } : {}) });
    expect(keepRecent(Array.from({ length: 20 }, (_, i) => rec(i, i === 14))).map((r) => 1000 - r.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14]);
    expect(keepRecent(Array.from({ length: 80 }, (_, i) => rec(i, true)))).toHaveLength(50);
    // the ones looked at do not take their places
    expect(keepRecent(Array.from({ length: 60 }, (_, i) => rec(i, i >= 10))).filter((r) => r.unseen)).toHaveLength(50);
  });
});
