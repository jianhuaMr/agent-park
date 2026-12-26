/**
 * (v0.1.6) "Go and handle it": which program a session is open in, where that is known. A session in
 * a terminal or an editor is not among them: nobody tells us which window it is. PURE TS.
 */
import { providerOf } from './provider';
import { sourceOf } from './sources';
import type { AgentSnapshot } from './types';

export type GoToApp = 'Claude' | 'Codex' | 'Orca' | 'Antigravity';

export interface GoToResult {
  /** 'session': the program was asked for this very conversation; 'app': the program only; 'none': it is not here */
  opened: 'session' | 'app' | 'none';
  app: GoToApp;
  /** what the conversation is called, to find it by */
  title?: string;
}

export function goToApp(a: Pick<AgentSnapshot, 'entrypoint' | 'origin' | 'sessionId'>): GoToApp | undefined {
  if (a.origin === 'demo') return undefined;
  if (a.entrypoint === 'orca' || a.entrypoint === 'codex-orca') return 'Orca';
  const source = sourceOf(a);
  const tool = providerOf(a.sessionId);
  if (tool === 'claude') return source === 'desktop' ? 'Claude' : undefined;
  if (tool === 'codex') return source === 'app' ? 'Codex' : undefined;
  return source === 'terminal' ? undefined : 'Antigravity';
}
