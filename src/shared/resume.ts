/**
 * How a session is continued on the command line, per tool. The id is the tool's own (without our
 * prefix); callers that build a shell command check it first (`isSafeSessionId`).
 */
import { nativeSessionId, providerOf } from './provider';

const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/** The id the tool itself knows (our `codex:` / `agy:` prefix aside) is a plain token. */
export function isSafeSessionId(id: string): boolean {
  return SESSION_ID_RE.test(nativeSessionId(id));
}

export function resumeProgram(sessionId: string): string {
  const p = providerOf(sessionId);
  return p === 'codex' ? 'codex' : p === 'antigravity' ? 'agy' : 'claude';
}

export function resumeArgs(sessionId: string): string {
  const id = nativeSessionId(sessionId);
  const p = providerOf(sessionId);
  return p === 'codex' ? `resume ${id}` : p === 'antigravity' ? `--conversation ${id}` : `--resume ${id}`;
}
