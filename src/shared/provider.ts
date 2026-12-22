/**
 * Which tool a session belongs to. The session id says it: sessions of Claude Code keep their
 * plain id, those of the other tools carry a prefix (docs/PARK.md, "接入").
 */
export type Provider = 'claude' | 'codex' | 'antigravity';

/** in the order they are listed */
export const PROVIDERS: readonly Provider[] = ['claude', 'codex', 'antigravity'];

/** the short label of a person; product names, the same in every language */
export const PROVIDER_LABEL: Record<Provider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/** the product as named in settings, self-check and notes */
export const PROVIDER_PRODUCT: Record<Provider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity CLI',
};

const PREFIX: Record<Exclude<Provider, 'claude'>, string> = {
  codex: 'codex:',
  antigravity: 'agy:',
};

export function providerOf(sessionId: string): Provider {
  if (sessionId.startsWith(PREFIX.codex)) return 'codex';
  if (sessionId.startsWith(PREFIX.antigravity)) return 'antigravity';
  return 'claude';
}

/** the id the tool itself knows (without our prefix) */
export function nativeSessionId(sessionId: string): string {
  const provider = providerOf(sessionId);
  return provider === 'claude' ? sessionId : sessionId.slice(PREFIX[provider].length);
}
