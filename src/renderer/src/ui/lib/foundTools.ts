/** Which tools are on this computer, and how many sessions of theirs are followed (onboarding). Pure. */
import type { Provider } from '@shared/provider';
import type { ClaudeEnvInfo } from '@shared/types';

export function foundTools(env: Pick<ClaudeEnvInfo, 'cliFound' | 'configDirs' | 'sources'> | null): { found: Provider[]; sessions: number } {
  if (!env) return { found: [], sessions: 0 };
  const claudeSessions = env.configDirs.reduce((n, d) => n + (d.sessionCount ?? 0), 0);
  const others = (env.sources ?? []).filter((s) => s.provider !== 'claude');
  // Claude Code counts as found by its command line or by its sessions (the desktop app, an editor)
  const found: Provider[] = env.cliFound || claudeSessions > 0 ? ['claude'] : [];
  for (const s of others) if (s.exists) found.push(s.provider);
  return { found, sessions: claudeSessions + others.reduce((n, s) => n + s.sessionCount, 0) };
}
