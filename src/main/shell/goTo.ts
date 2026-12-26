/**
 * (v0.1.6) Brings the program a session is open in to the front, at the conversation where it can be
 * asked for. Never starts another process of the session. The links are the programs' own and not
 * promised by anybody: where one is not understood the program is still in front, and the answer
 * carries the conversation's title. The Claude app's records are only read, for one id and a title.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { goToApp, type GoToApp, type GoToResult } from '@shared/goTo';
import { nativeSessionId } from '@shared/provider';
import { isSafeSessionId } from '@shared/resume';
import type { AgentSnapshot } from '@shared/types';

export interface GoToDeps {
  /** the folder the Claude app keeps its conversations' records in */
  claudeRecords: string;
  /** is there a program for links of this scheme? */
  handles(url: string): Promise<boolean>;
  openLink(url: string): Promise<void>;
  /** bring an installed program to the front by its name; false: not possible here */
  openApp(name: GoToApp): Promise<boolean>;
}

const LOCAL_ID = /^local_[A-Za-z0-9-]{1,100}$/;

/** The Claude app's own id and title of the conversation that runs `cliSessionId`. */
export async function claudeConversation(root: string, cliSessionId: string): Promise<{ id: string; title?: string } | undefined> {
  const names = await readdir(root, { recursive: true }).catch(() => [] as string[]);
  let best: { id: string; title?: string; at: number } | undefined;
  for (const name of names) {
    if (!/(^|[\\/])local_[^\\/]*\.json$/.test(name)) continue;
    try {
      const text = await readFile(join(root, name), 'utf8');
      if (!text.includes(cliSessionId)) continue;
      const r = JSON.parse(text) as Record<string, unknown>;
      if (r.cliSessionId !== cliSessionId || typeof r.sessionId !== 'string' || !LOCAL_ID.test(r.sessionId)) continue;
      const at = typeof r.lastActivityAt === 'number' ? r.lastActivityAt : 0;
      if (!best || at > best.at) best = { id: r.sessionId, at, ...(typeof r.title === 'string' && r.title ? { title: r.title } : {}) };
    } catch {
      // being written, or not a record: the others are still looked at
    }
  }
  return best;
}

export async function goToSession(a: AgentSnapshot, deps: GoToDeps): Promise<GoToResult | undefined> {
  const app = goToApp(a);
  if (!app) return undefined;
  let title = a.title ?? a.firstPrompt;
  let link: string | undefined;
  if (isSafeSessionId(a.sessionId)) {
    if (app === 'Codex') link = `codex://threads/${nativeSessionId(a.sessionId)}`;
    if (app === 'Claude') {
      const c = await claudeConversation(deps.claudeRecords, a.sessionId);
      title = c?.title ?? title;
      if (c) link = `claude://code/continue?session=${c.id}`;
    }
  }
  const say = (opened: GoToResult['opened']): GoToResult => ({ opened, app, ...(title ? { title: title.slice(0, 200) } : {}) });
  if (link && (await deps.handles(link).catch(() => false))) {
    try {
      await deps.openLink(link);
      return say('session');
    } catch {
      // not taken: the program alone
    }
  }
  return say((await deps.openApp(app).catch(() => false)) ? 'app' : 'none');
}
