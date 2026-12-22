/**
 * How a session is continued on the command line, per tool. The id is the tool's own (without our
 * prefix); callers that build a shell command check it first (src/main/shell/terminal.ts).
 */
import { nativeSessionId, providerOf } from './provider';

export function resumeProgram(sessionId: string): string {
  const p = providerOf(sessionId);
  return p === 'codex' ? 'codex' : p === 'antigravity' ? 'agy' : 'claude';
}

export function resumeArgs(sessionId: string): string {
  const id = nativeSessionId(sessionId);
  const p = providerOf(sessionId);
  return p === 'codex' ? `resume ${id}` : p === 'antigravity' ? `--conversation ${id}` : `--resume ${id}`;
}
