import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NormalizedEvent } from '@shared/events';
import { AgentRegistry } from '../../../src/main/core/model/registry';
import { ANTIGRAVITY_DIALECT, AntigravitySource } from '../../../src/main/core/sources/antigravity';
import { FileTailer } from '../../../src/main/core/transcript/tailer';
import { addSteps, CHILD, CONV, failure, logPath, model, result, system, toLines, user, writeSteps, type Step } from './antigravity.helpers';
import { FakeClock, ofType, tempDir } from './helpers';

const MIN = 60_000;
const ID = `agy:${CONV}`;
const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function setup(env: NodeJS.ProcessEnv = {}) {
  const home = tempDir('ap-agy-');
  const clock = new FakeClock(Date.now());
  const registry = new AgentRegistry({ now: clock.now, dialect: ANTIGRAVITY_DIALECT });
  const seen: NormalizedEvent[] = [];
  const source = new AntigravitySource({
    sink: {
      emit: (e) => void (seen.push(e), registry.ingest(e)),
      emitMany: (es) => void (seen.push(...es), registry.ingestMany(es))
    },
    env: { AGENT_OFFICE_E2E: '1', AGENT_PARK_AGY_HOME: home, ...env },
    historyHours: 24,
    activeWindowMinutes: 30,
    now: clock.now,
    fastIntervalMs: 1e9,
    slowIntervalMs: 1e9
  });
  cleanup.push(async () => {
    await source.stop();
    registry.dispose();
    rmSync(home, { recursive: true, force: true });
  });
  const start = async (): Promise<void> => {
    await source.start();
    registry.finishInitialLoad(clock.t);
  };
  return { home, clock, registry, source, start, take: () => seen.splice(0) };
}

/** a finished file from `ago` ms before now */
function age(path: string, ago: number): void {
  const t = new Date(Date.now() - ago);
  utimesSync(path, t, t);
}

function summaries(home: string, rows: { id: string; title?: string; cwd?: string; parent?: string; status?: string; at?: number }[]): void {
  const db = new DatabaseSync(join(home, 'conversation_summaries.db'));
  db.exec(
    'create table if not exists conversation_summaries (conversation_id text primary key, title text, workspace_uris text, parent_conversation_id text, agent_name text, status text, not_fully_idle numeric, last_modified_time datetime)'
  );
  for (const r of rows) {
    db.prepare('insert or replace into conversation_summaries values (?,?,?,?,?,?,0,?)').run(
      r.id,
      r.title ?? '',
      r.cwd ? JSON.stringify([pathToFileURL(r.cwd).href]) : '',
      r.parent ?? '',
      '',
      `CASCADE_RUN_STATUS_${r.status ?? 'IDLE'}`,
      new Date(r.at ?? Date.now()).toISOString().replace('T', ' ').replace('Z', '1234+00:00')
    );
  }
  db.close();
}

function stepDb(home: string, id: string, steps: [number, number][]): void {
  mkdirSync(join(home, 'conversations'), { recursive: true });
  const db = new DatabaseSync(join(home, 'conversations', `${id}.db`));
  db.exec('create table steps (idx integer primary key, step_type integer, status integer)');
  steps.forEach(([type, status], i) => db.prepare('insert into steps values (?,?,?)').run(i, type, status));
  db.close();
}

describe('AntigravitySource', () => {
  it('replays history silently, then follows a conversation: working, delivered', async () => {
    const h = setup();
    const t = Date.now() - 10 * MIN;
    age(writeSteps(h.home, CONV, [user(0, t, 'First'), model(1, t + 1000, { text: 'Done one.' })]), 10 * MIN - 5000);
    await h.start();
    const first = h.take();
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((e) => e.historical)).toBe(true);
    expect(h.registry.get(ID)?.status).not.toBe('working');
    expect(h.source.info()).toEqual({ path: h.home, exists: true, sessionCount: 1 });

    const now = Date.now();
    addSteps(h.home, CONV, [user(2, now, 'Second'), model(3, now, { calls: [['run_command', { CommandLine: 'make', toolSummary: 'Build it' }]] })]);
    await h.source.pollFast();
    expect(h.take().every((e) => !e.historical)).toBe(true);
    expect(h.registry.get(ID)).toMatchObject({ status: 'working', activity: 'running', lastPrompt: 'Second', entrypoint: 'agy-cli' });

    addSteps(h.home, CONV, [result(4, now), model(5, now, { text: 'Built.' })]);
    await h.source.pollFast();
    expect(h.registry.get(ID)).toMatchObject({ status: 'done', lastText: 'Built.' });
    h.take();
    await h.source.pollFast();
    await h.source.pollSlow();
    expect(h.take()).toEqual([]);
  });

  it('switched off in the middle of the first load: it says nothing any more', async () => {
    const h = setup();
    writeSteps(h.home, CONV, [user(0, Date.now() - MIN, 'First'), model(1, Date.now() - MIN + 1000, { text: 'Done one.' })]);
    const loading = h.source.start();
    await h.source.stop();
    await loading;
    expect(h.take()).toEqual([]);
  });

  it('lines cut anywhere (also inside a character) are read once, whole', async () => {
    const h = setup();
    const now = Date.now();
    writeSteps(h.home, CONV, [user(0, now, 'Go')]);
    await h.start();
    h.take();
    const bytes = Buffer.from(toLines([model(1, now, { text: '完成了' })]));
    const cut = bytes.indexOf(Buffer.from('完')) + 1;
    appendFileSync(logPath(h.home, CONV), bytes.subarray(0, cut));
    await h.source.pollFast();
    expect(h.take()).toEqual([]);
    appendFileSync(logPath(h.home, CONV), bytes.subarray(cut));
    await h.source.pollFast();
    expect(ofType(h.take(), 'assistant.text').map((e) => e.text)).toEqual(['完成了']);
  });

  it('a question waits for the person for certain; a silent command only maybe', async () => {
    const h = setup();
    const now = Date.now();
    writeSteps(h.home, CONV, [user(0, now, 'Go')]);
    await h.start();
    addSteps(h.home, CONV, [model(1, now, { calls: [['ask_question', { questions: [{ question: 'Blue or green?' }] }]] })]);
    await h.source.pollFast();
    expect(h.registry.get(ID)).toMatchObject({ status: 'waiting', waiting: { reason: 'question', certain: true } });
    addSteps(h.home, CONV, [result(2, now), model(3, now, { calls: [['run_command', { CommandLine: 'make' }]] })]);
    await h.source.pollFast();
    expect(h.registry.get(ID)?.status).toBe('working');
    h.registry.tick(h.clock.advance(20_000));
    expect(h.registry.get(ID)?.status).toBe('working');
    h.registry.tick(h.clock.advance(40_000));
    expect(h.registry.get(ID)).toMatchObject({ status: 'waiting', waiting: { certain: false } });
    // its result settles it: nobody was waiting
    addSteps(h.home, CONV, [result(4, h.clock.t)]);
    await h.source.pollFast();
    expect(h.registry.get(ID)?.status).toBe('working');
    expect(h.registry.get(ID)?.waiting).toBeUndefined();
  });

  it('a runtime without node:sqlite: the json files and the steps are enough', async () => {
    const h = setup();
    const cwd = join(h.home, 'demo-project');
    writeSteps(h.home, CONV, [user(0, Date.now(), 'Go')]);
    summaries(h.home, [{ id: CONV, title: 'Only in the database' }]);
    mkdirSync(join(h.home, 'cache'));
    writeFileSync(join(h.home, 'cache', 'last_conversations.json'), JSON.stringify({ [cwd]: CONV }));
    vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined as never);
    await h.start();
    await h.source.pollSlow();
    expect(h.registry.get(ID)).toMatchObject({ status: 'working', firstPrompt: 'Go', project: { name: 'demo-project' } });
    expect(h.registry.get(ID)?.title).toBeUndefined();
  });

  it('title and folder from the databases, which are left untouched', async () => {
    const h = setup();
    const cwd = join(h.home, 'demo-project');
    writeSteps(h.home, CONV, [user(0, Date.now(), 'Go')]);
    summaries(h.home, [{ id: CONV, title: 'Monthly summary', cwd, status: 'RUNNING' }]);
    const before = readdirSync(h.home).sort();
    await h.start();
    expect(h.registry.get(ID)).toMatchObject({ title: 'Monthly summary', project: { name: 'demo-project' } });
    expect(readdirSync(h.home).sort()).toEqual(before);
  });

  it('without a database: the folder from the json files, the prompt as what it is about', async () => {
    const h = setup();
    const now = Date.now();
    writeSteps(h.home, CONV, [user(0, now, 'Go')], 'transcript.jsonl');
    const cwd = join(h.home, 'other-project');
    writeFileSync(join(h.home, 'history.jsonl'), JSON.stringify({ display: 'x', timestamp: now + 500, workspace: cwd }) + '\n');
    writeFileSync(join(h.home, 'conversation_summaries.db'), 'not a database');
    await h.start();
    expect(h.registry.get(ID)).toMatchObject({ firstPrompt: 'Go', project: { name: 'other-project' } });
    mkdirSync(join(h.home, 'cache'));
    writeFileSync(join(h.home, 'cache', 'conversation_metadata.json'), JSON.stringify({ conversations: { [CONV]: { summary: { Title: 'Named', WorkspaceURIs: [pathToFileURL(cwd).href] } } } }));
    await h.source.pollSlow();
    expect(h.registry.get(ID)?.title).toBe('Named');
  });

  it('a subagent is a helper of its parent, never a person of its own', async () => {
    const h = setup();
    const now = Date.now();
    writeSteps(h.home, CONV, [user(0, now, 'Go')]);
    await h.start();
    writeSteps(h.home, CHILD, [system(0, now), model(1, now, { calls: [['search_web', { query: 'x' }]] })]);
    await h.source.pollFast();
    expect(h.registry.list().map((a) => a.id)).toEqual([ID]); // whose it is: not known yet
    addSteps(h.home, CONV, [model(1, now, { calls: [['invoke_subagent', { Role: 'Check numbers', TypeName: 'research' }]] }), result(2, now, `id ${CHILD}`)]);
    await h.source.pollFast();
    expect(h.registry.get(`${ID}/${CHILD}`)).toMatchObject({ kind: 'subagent', parentId: ID, role: 'research', title: 'Check numbers' });
    expect(h.source.info().sessionCount).toBe(1);
  });

  it('a helper whose parent names it late is no person of its own any more', async () => {
    const h = setup();
    const now = Date.now();
    writeSteps(h.home, CONV, [user(0, now, 'Go')]);
    await h.start();
    writeSteps(h.home, CHILD, [system(0, now), model(1, now, { calls: [['search_web', { query: 'x' }]] })]);
    await h.source.pollFast();
    h.clock.advance(31_000);
    await h.source.pollFast();
    expect(h.registry.get(`agy:${CHILD}`)?.status).not.toBe('offline');
    addSteps(h.home, CONV, [model(1, now, { calls: [['invoke_subagent', { Role: 'Check numbers', TypeName: 'research' }]] }), result(2, now, `id ${CHILD}`)]);
    await h.source.pollFast();
    await h.source.pollFast();
    expect(h.registry.get(`${ID}/${CHILD}`)).toMatchObject({ kind: 'subagent', parentId: ID, title: 'Check numbers' });
    expect(h.registry.get(`agy:${CHILD}`)?.status ?? 'offline').toBe('offline');
    expect(h.source.info().sessionCount).toBe(1);
  });

  it('a read that fails halfway loses nothing: the rest follows, and the past stays the past', async () => {
    const h = setup();
    const t = Date.now() - 5 * MIN;
    writeSteps(h.home, CONV, [user(0, t, 'Go'), model(1, t, { text: 'done' })]);
    const read = FileTailer.prototype.readNew;
    let n = 0;
    vi.spyOn(FileTailer.prototype, 'readNew').mockImplementation(async function (this: FileTailer, st) {
      if (++n === 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      const r = await read.call(this, st);
      return n === 1 ? { ...r, more: true } : r;
    });
    cleanup.push(() => void vi.restoreAllMocks());
    await h.start();
    await h.source.pollFast();
    const seen = h.take();
    expect(ofType(seen, 'user.prompt').map((e) => e.text)).toEqual(['Go']);
    expect(seen.filter((e) => e.type !== 'heartbeat').every((e) => e.historical)).toBe(true);
  });

  it('the end of a turn the steps do not show', async () => {
    const h = setup();
    const t = Date.now() - 5 * MIN;
    const open: Step[] = [user(0, t, 'Go'), model(1, t, { calls: [['run_command', { CommandLine: 'x' }]] }), result(2, t)];
    age(writeSteps(h.home, CONV, open), 4 * MIN);
    age(writeSteps(h.home, CHILD, open), 4 * MIN);
    const third = '33333333-3333-4333-8333-333333333333';
    age(writeSteps(h.home, third, open), 4 * MIN);
    const fourth = '44444444-4444-4444-8444-444444444444';
    age(writeSteps(h.home, fourth, [...open, failure(3, t, 'quota used up')]), 4 * MIN);
    summaries(h.home, [{ id: CONV }, { id: CHILD }, { id: third, at: t - MIN }]);
    stepDb(h.home, CONV, [[14, 3], [15, 3], [132, 3], [17, 3]]);
    stepDb(h.home, CHILD, [[14, 3], [15, 3], [132, 3], [15, 6]]);
    stepDb(h.home, third, [[14, 3], [15, 3], [132, 3], [15, 6]]);
    await h.start();
    const ends = ofType(h.take(), 'turn.end').map((e) => [e.ref.sessionId.slice(4, 5), e.reason, e.error]);
    expect(ends.sort()).toEqual([
      ['1', 'error', 'Antigravity stopped with an error'],
      ['2', 'interrupted', undefined],
      // 3: idle since before this turn — says nothing about it
      ['4', 'error', 'quota used up']
    ]);
  });

  it('a replaced file is read again; old conversations are left alone until they go on', async () => {
    const h = setup();
    const t = Date.now() - 48 * 60 * MIN;
    const p = writeSteps(h.home, CONV, [user(0, t, 'Old'), model(1, t, { text: 'x'.repeat(500) })]);
    age(p, 48 * 60 * MIN);
    await h.start();
    expect(h.take()).toEqual([]);
    addSteps(h.home, CONV, [user(2, Date.now(), 'Again')]);
    await h.source.pollSlow();
    const es = ofType(h.take(), 'user.prompt');
    expect(es.map((e) => [e.text, !!e.historical])).toEqual([['Old', true], ['Again', false]]);
    writeSteps(h.home, CONV, [user(0, Date.now(), 'New')]);
    await h.source.pollFast();
    expect(ofType(h.take(), 'user.prompt').map((e) => e.text)).toEqual(['New']);
  });

  it('a missing folder is quiet and picked up when it appears; an isolated run reads no real home', async () => {
    const h = setup();
    rmSync(h.home, { recursive: true });
    await h.start();
    expect(h.source.info().exists).toBe(false);
    writeSteps(h.home, CONV, [user(0, Date.now(), 'Go')]);
    await h.source.pollFast();
    expect(h.registry.get(ID)?.status).toBe('working');

    const iso = setup({ AGENT_PARK_AGY_HOME: '' });
    writeSteps(join(iso.home, '.gemini', 'antigravity-cli'), CONV, [user(0, Date.now(), 'Go')]);
    await iso.start();
    expect(iso.source.info()).toEqual({ path: '', exists: false, sessionCount: 0 });
    expect(iso.take()).toEqual([]);
    expect(existsSync(iso.home)).toBe(true);
  });
});
