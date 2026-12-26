/** (v0.1.6) "Go and handle it" (src/main/shell/goTo.ts): the right program, the right conversation, and no claim beyond that. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentSnapshot } from '@shared/types';
import { goToApp } from '@shared/goTo';
import { goToSession, type GoToDeps } from '../../../src/main/shell/goTo';

const SID = '11111111-1111-4111-8111-111111111111';
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function records(...list: Record<string, unknown>[]): string {
  const root = mkdtempSync(join(tmpdir(), 'ap-goto-'));
  dirs.push(root);
  const dir = join(root, 'account', 'org');
  mkdirSync(dir, { recursive: true });
  list.forEach((r, i) => writeFileSync(join(dir, `local_${i}.json`), JSON.stringify(r)));
  writeFileSync(join(dir, 'local_broken.json'), `{"cliSessionId":"${SID}"`);
  return root;
}
const agent = (entrypoint: string, sessionId = SID, more: Partial<AgentSnapshot> = {}): AgentSnapshot =>
  ({ id: sessionId, sessionId, kind: 'main', origin: 'cli', entrypoint, title: 'Made-up title', ...more }) as AgentSnapshot;

function deps(o: Partial<GoToDeps> = {}) {
  const did: string[] = [];
  const d: GoToDeps = {
    platform: 'darwin',
    claudeRecords: '/nowhere',
    handlerOf: async (u) => ({ name: u.startsWith('codex') ? 'ChatGPT' : u.startsWith('orca') ? 'Orca' : 'Claude.app' }),
    openLink: async (u) => void did.push(u),
    openApp: async (n) => (did.push(n), true),
    ...o
  };
  return { d, did };
}

describe('goToSession', () => {
  it('Claude app: the conversation that runs this session, the latest of several', async () => {
    const { d, did } = deps({
      claudeRecords: records(
        { sessionId: 'local_old', cliSessionId: SID, title: 'Old', lastActivityAt: 1 },
        { sessionId: 'local_new', cliSessionId: SID, title: 'New', lastActivityAt: 2 },
        { sessionId: 'local_other', cliSessionId: 'x', title: SID, lastActivityAt: 3 }
      )
    });
    expect(await goToSession(agent('claude-desktop'), d)).toEqual({ opened: 'session', app: 'Claude', title: 'New' });
    expect(did).toEqual(['claude://code/continue?session=local_new']);
  });

  it('Claude app, no record of it, or a record with an odd id: the program only, with the title to look for', async () => {
    for (const root of ['/nowhere', records({ sessionId: 'local_x&evil=1', cliSessionId: SID })]) {
      const { d, did } = deps({ claudeRecords: root });
      expect(await goToSession(agent('claude-desktop'), d)).toEqual({ opened: 'app', app: 'Claude', title: 'Made-up title' });
      expect(did).toEqual(['Claude']);
    }
  });

  it('Codex app: its thread, without our prefix; another program takes such links: ours, by either name', async () => {
    const a = agent('codex-app', `codex:${SID}`);
    const one = deps();
    expect((await goToSession(a, one.d))?.opened).toBe('session');
    expect(one.did).toEqual([`codex://threads/${SID}`]);
    const two = deps({ handlerOf: async () => ({ name: 'Some Other App', path: '/x/Other.app' }) });
    expect((await goToSession(a, two.d))?.opened).toBe('app');
    expect(two.did).toEqual(['ChatGPT']);
    const old = deps({ handlerOf: async () => undefined, openApp: async (n) => n === 'Codex' });
    expect((await goToSession(a, old.d))?.opened).toBe('app');
    const three = deps({ openLink: async () => Promise.reject(new Error('no')), openApp: async () => false });
    expect((await goToSession(a, three.d))?.opened).toBe('none');
  });

  it('Orca, whichever tool runs in it: the program only', async () => {
    for (const a of [agent('orca'), agent('orca', `codex:${SID}`)]) {
      const { d, did } = deps();
      expect((await goToSession(a, d))?.opened).toBe('app');
      expect(did).toEqual(['Orca']);
    }
  });

  it('a terminal, an editor, a script or the demo: not known which window, nothing is opened', async () => {
    for (const a of [agent('cli'), agent('claude-vscode'), agent('sdk-ts'), agent('codex-cli', 'codex:x'), agent('codex-exec', 'codex:x'), agent('claude-desktop', SID, { origin: 'demo' })]) {
      const { d, did } = deps();
      expect(goToApp(a, 'darwin')).toBeUndefined();
      expect(await goToSession(a, d)).toBeUndefined();
      expect(did).toEqual([]);
    }
  });

  it('where it could never be brought to the front there is no button', () => {
    const on = (p: string): (string | undefined)[] => [agent('claude-desktop'), agent('codex-app', 'codex:x'), agent('orca')].map((a) => goToApp(a, p));
    expect(on('darwin')).toEqual(['Claude', 'Codex', 'Orca']);
    expect(on('win32')).toEqual(['Claude', 'Codex', undefined]);
    expect(on('linux')).toEqual([undefined, undefined, undefined]);
  });
});
