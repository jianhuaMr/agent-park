/**
 * What the Antigravity CLI keeps about its conversations next to their steps: title, workspace,
 * parent, running or idle. All of it is optional: a conversation is shown from its steps alone.
 *
 *   cache/conversation_metadata.json   {conversations: {<id>: {summary: {Title, WorkspaceURIs, …}}}}
 *   cache/last_conversations.json      {<workspace folder>: <conversation id>}
 *   history.jsonl                      {display, timestamp, workspace, conversationId?}  (typed prompts)
 *   conversation_summaries.db          SQLite: title, workspace_uris, parent_conversation_id, status, …
 *   conversations/<id>.db              SQLite: steps (step_type, status)
 *
 * The databases are opened `immutable`: SQLite then takes no lock and creates no file next to them
 * (a plain read-only connection to a database in WAL mode does both). The price: what a running agy
 * has not yet written back into the main file is not seen, so nothing here may be taken for live.
 */
import { readFile, stat } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fromFileUri } from './parser';

export interface ConversationFacts {
  title?: string;
  cwd?: string;
  parentId?: string;
  agentName?: string;
  /** agy says nothing runs in it, as of `modifiedAt` */
  idle?: boolean;
  modifiedAt?: number;
}

export type LastStep = { index: number; kind: 'error' | 'other' };

const MAX_JSON_BYTES = 32 * 1024 * 1024;
/** `ERROR_MESSAGE`, a step the CLI does not always write to the jsonl when it ends a turn */
const STEP_ERROR_MESSAGE = 17;

type Row = Record<string, unknown>;
const isRec = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function openDb(path: string): DatabaseSync | undefined {
  // absent in some runtimes: then the json files have to do
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  if (!sqlite) return undefined;
  const url = pathToFileURL(path);
  url.search = '?immutable=1';
  return new sqlite.DatabaseSync(url, { readOnly: true });
}

function query<T>(path: string, fn: (db: DatabaseSync) => T): T | undefined {
  let db: DatabaseSync | undefined;
  try {
    db = openDb(path);
    return db ? fn(db) : undefined;
  } catch {
    return undefined; // missing, being rewritten, another layout: go without
  } finally {
    try {
      db?.close();
    } catch {
      // nothing to do
    }
  }
}

/** '2026-01-02 03:04:05.1234567+09:00' */
export function parseDbTime(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const t = Date.parse(v.trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
  return Number.isFinite(t) && t > 0 ? t : undefined;
}

export class Catalog {
  private readonly root: string;
  private readonly stamps = new Map<string, string>();
  private meta = new Map<string, ConversationFacts>();
  private lastByConversation = new Map<string, string>();
  private history: { at: number; workspace: string; conversationId?: string }[] = [];
  private readonly rows = new Map<string, ConversationFacts>();
  private rowsStamp = '';

  constructor(root: string) {
    this.root = root;
  }

  /** Read again what changed. Returns whether anything did. */
  async refresh(): Promise<boolean> {
    const a = await this.json(join('cache', 'conversation_metadata.json'), (v) => {
      const next = new Map<string, ConversationFacts>();
      const all = isRec(v) && isRec(v.conversations) ? v.conversations : {};
      for (const [id, c] of Object.entries(all)) {
        const s = isRec(c) && isRec(c.summary) ? c.summary : undefined;
        if (!s) continue;
        const f: ConversationFacts = {};
        const title = str(s.Title);
        const ws = Array.isArray(s.WorkspaceURIs) ? str(s.WorkspaceURIs[0]) : undefined;
        if (title) f.title = title;
        if (ws) f.cwd = fromFileUri(ws);
        next.set(id, f);
      }
      this.meta = next;
    });
    const b = await this.json(join('cache', 'last_conversations.json'), (v) => {
      const next = new Map<string, string>();
      if (isRec(v)) for (const [dir, id] of Object.entries(v)) if (typeof id === 'string') next.set(id, fromFileUri(dir));
      this.lastByConversation = next;
    });
    const c = await this.text('history.jsonl', (s) => {
      this.history = [];
      for (const line of s.split('\n')) {
        try {
          const r: unknown = JSON.parse(line);
          if (!isRec(r) || typeof r.timestamp !== 'number' || !str(r.workspace)) continue;
          const id = str(r.conversationId);
          this.history.push({ at: r.timestamp, workspace: fromFileUri(r.workspace as string), ...(id ? { conversationId: id } : {}) });
        } catch {
          // an incomplete line
        }
      }
    });
    const stamp = await this.stamp('conversation_summaries.db');
    const d = stamp !== this.rowsStamp;
    if (d) {
      this.rowsStamp = stamp;
      this.rows.clear();
    }
    return a || b || c || d;
  }

  /** What is known about these conversations (`firstAt`: when the person's first prompt was sent). */
  facts(wanted: readonly { id: string; firstAt?: number }[]): Map<string, ConversationFacts> {
    this.loadRows(wanted.map((w) => w.id));
    const out = new Map<string, ConversationFacts>();
    for (const { id, firstAt } of wanted) {
      const f: ConversationFacts = { ...this.rows.get(id) };
      const m = this.meta.get(id);
      f.title = f.title ?? m?.title;
      f.cwd = m?.cwd ?? f.cwd ?? this.lastByConversation.get(id) ?? this.fromHistory(id, firstAt);
      out.set(id, f);
    }
    return out;
  }

  /** The last step in the conversation's own database. */
  lastStep(id: string): LastStep | undefined {
    return query(join(this.root, 'conversations', `${id}.db`), (db) => {
      const r = db.prepare('select idx, step_type from steps order by idx desc limit 1').get() as Row | undefined;
      if (!r || typeof r.idx !== 'number') return undefined;
      return { index: r.idx, kind: r.step_type === STEP_ERROR_MESSAGE ? ('error' as const) : ('other' as const) };
    });
  }

  private fromHistory(id: string, firstAt: number | undefined): string | undefined {
    const named = this.history.find((h) => h.conversationId === id);
    if (named) return named.workspace;
    if (firstAt === undefined) return undefined;
    // the prompt that was typed at that moment — unless two folders are possible
    const near = new Set(this.history.filter((h) => !h.conversationId && Math.abs(h.at - firstAt) <= 3000).map((h) => h.workspace));
    return near.size === 1 ? [...near][0] : undefined;
  }

  private loadRows(ids: string[]): void {
    const missing = ids.filter((id) => !this.rows.has(id));
    if (!missing.length || !this.rowsStamp) return;
    const found = query(join(this.root, 'conversation_summaries.db'), (db) => {
      const q = db.prepare(
        'select title, workspace_uris, parent_conversation_id, agent_name, status, not_fully_idle, last_modified_time from conversation_summaries where conversation_id = ?'
      );
      return missing.map((id) => [id, q.get(id) as Row | undefined] as const);
    });
    for (const id of missing) this.rows.set(id, {});
    for (const [id, r] of found ?? []) {
      if (!r) continue;
      const f: ConversationFacts = {};
      const title = str(r.title);
      const parent = str(r.parent_conversation_id);
      const agent = str(r.agent_name);
      const at = parseDbTime(r.last_modified_time);
      if (title) f.title = title;
      if (parent) f.parentId = parent;
      if (agent) f.agentName = agent;
      if (at !== undefined) f.modifiedAt = at;
      f.idle = r.status === 'CASCADE_RUN_STATUS_IDLE' && !r.not_fully_idle;
      try {
        const uris: unknown = JSON.parse(String(r.workspace_uris));
        const first = Array.isArray(uris) ? str(uris[0]) : undefined;
        if (first) f.cwd = fromFileUri(first);
      } catch {
        // none
      }
      this.rows.set(id, f);
    }
  }

  private async stamp(file: string): Promise<string> {
    try {
      const st = await stat(join(this.root, file));
      return st.size <= MAX_JSON_BYTES || file.endsWith('.db') ? `${st.mtimeMs}:${st.size}` : '';
    } catch {
      return '';
    }
  }

  private async text(file: string, take: (s: string) => void): Promise<boolean> {
    const stamp = await this.stamp(file);
    if (!stamp || stamp === this.stamps.get(file)) return false;
    try {
      take(await readFile(join(this.root, file), 'utf8'));
    } catch {
      return false; // being written: tried again next time
    }
    this.stamps.set(file, stamp);
    return true;
  }

  private json(file: string, take: (v: unknown) => void): Promise<boolean> {
    return this.text(file, (s) => take(JSON.parse(s)));
  }
}
