import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HooksInstaller } from '../../../src/main/linkage/hooks/installer';
import { isRemoveHooksRun, removeInstalledHooks } from '../../../src/main/linkage/removeHooks';

/** what the uninstaller runs (scripts/installer.nsh): `Agent Park.exe --remove-hooks` */
let home: string;
let userData: string;
const inHome = (): string => join(home, '.claude', 'settings.json');
const OTHER = '{"hooks":[{"type":"http","url":"http://127.0.0.1:47821/hooks/another-app-token-1234"}]}';
const MINE = `{\n  "theme": "dark",\n  "hooks": {\n    "Stop": [\n      ${OTHER}\n    ]\n  }\n}\n`;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ap-remove-'));
  userData = join(home, 'data');
  mkdirSync(join(home, '.claude'));
  mkdirSync(userData);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const install = (dir: string, transport: 'http' | 'command'): Promise<unknown> =>
  new HooksInstaller({ configDir: () => dir, port: () => 47831, token: () => 'tok_ABCdef123-xyz', transport: () => transport, log: () => {} }).install();

describe('--remove-hooks (uninstall)', () => {
  it('is only that argument', () => {
    expect(isRemoveHooksRun(['app.exe', '--remove-hooks'])).toBe(true);
    expect(isRemoveHooksRun(['app.exe', '--hidden'])).toBe(false);
  });

  it.each(['http', 'command'] as const)('takes our entries out (%s), leaves other hooks as they were, keeps a backup in the data folder', async (transport) => {
    writeFileSync(inHome(), MINE);
    await install(join(home, '.claude'), transport);
    expect(readFileSync(inHome(), 'utf8')).toContain('/park-hooks/');
    expect(await removeInstalledHooks({ userData, env: {}, home, log: () => {} })).toBe(true);
    expect(JSON.parse(readFileSync(inHome(), 'utf8'))).toEqual(JSON.parse(MINE));
    expect(readdirSync(join(userData, 'hooks-backups'))).toHaveLength(1);
  });

  it('also looks in ~/.claude when CLAUDE_CONFIG_DIR points elsewhere', async () => {
    const dir = join(home, 'elsewhere');
    mkdirSync(dir);
    await install(dir, 'http');
    await install(join(home, '.claude'), 'http');
    expect(await removeInstalledHooks({ userData, env: { CLAUDE_CONFIG_DIR: dir }, home, log: () => {} })).toBe(true);
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).not.toContain('park-hooks');
    expect(readFileSync(inHome(), 'utf8')).not.toContain('park-hooks');
  });

  it('writes nothing when there is nothing of ours', async () => {
    expect(await removeInstalledHooks({ userData, env: {}, home, log: () => {} })).toBe(false);
    expect(existsSync(inHome())).toBe(false);
    writeFileSync(inHome(), MINE);
    expect(await removeInstalledHooks({ userData, env: {}, home, log: () => {} })).toBe(false);
    expect(readFileSync(inHome(), 'utf8')).toBe(MINE);
  });
});
