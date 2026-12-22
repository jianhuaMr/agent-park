/**
 * Agent Park and Agent Office can be installed side by side: other port, other hook address, other
 * identity. Neither recognises the other's hooks as its own (a "complete removal" of one keeps the
 * other's), and Park never takes an update made for the office.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildHookCommand, buildHookUrl, isAnyOfOurHooks, isOurHookUrl, ourCommandInfo } from '../../src/main/linkage/hooks/installer';
import { HAS_RELEASES } from '../../src/main/shell/updateLogic';
import { TOGGLE_SHORTCUT } from '../../src/main/shell/shortcuts';
import { DEFAULT_HOOK_PORT } from '../../src/shared/settings';

const ROOT = join(__dirname, '..', '..');
const TOKEN = 'a-token-of-either-app-1';
const officeUrl = (port: number): string => `http://127.0.0.1:${port}/hooks/${TOKEN}`;

describe('apart from Agent Office', () => {
  it('does not take the office hooks for its own, whatever the port or token', () => {
    for (const port of [47821, DEFAULT_HOOK_PORT]) {
      const url = officeUrl(port);
      const command = buildHookCommand(port, TOKEN).replace('/park-hooks/', '/hooks/');
      expect(command).toContain(url);
      expect(isAnyOfOurHooks({ type: 'http', url })).toBe(false);
      expect(isOurHookUrl(url, TOKEN)).toBe(false);
      expect(isAnyOfOurHooks({ type: 'command', command })).toBe(false);
      expect(ourCommandInfo(command, TOKEN)).toBeNull();
    }
    expect(isAnyOfOurHooks({ type: 'http', url: buildHookUrl(DEFAULT_HOOK_PORT, TOKEN) })).toBe(true);
  });

  it('writes an address the office does not take for its own', () => {
    // the office's rule (hooks/installer.ts there)
    const office = /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9]\d{3,4})\/hooks\/([A-Za-z0-9_-]{16,64})$/;
    expect(office.test(officeUrl(47821))).toBe(true);
    expect(office.test(buildHookUrl(DEFAULT_HOOK_PORT, TOKEN))).toBe(false);
  });

  it('has its own identity, port and shortcut, and no update channel', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; productName: string };
    expect([pkg.name, pkg.productName]).toEqual(['agent-park', 'Agent Park']);
    const builder = readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8');
    expect(builder).toMatch(/^appId: com\.agentpark\.app$/m);
    expect(builder).toMatch(/^publish: null$/m);
    expect(DEFAULT_HOOK_PORT).not.toBe(47821);
    expect(TOGGLE_SHORTCUT).not.toBe('CommandOrControl+Alt+Shift+O');
    expect(HAS_RELEASES).toBe(false);
  });
});
