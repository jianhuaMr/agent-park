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

  it('the last ten are kept, and with them those not looked at', () => {
    const rec = (i: number, u: boolean): DeliveryRecord => ({ at: 1000 - i, kind: 'note', ...(u ? { unseen: true as const } : {}) });
    expect(keepRecent(Array.from({ length: 20 }, (_, i) => rec(i, i === 14))).map((r) => 1000 - r.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14]);
    expect(keepRecent(Array.from({ length: 80 }, (_, i) => rec(i, true)))).toHaveLength(50);
  });
});
