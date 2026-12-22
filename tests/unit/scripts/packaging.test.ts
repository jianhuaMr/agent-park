/**
 * What the packaging config, the installer script, the workflows and the docs promise each other.
 * The installer itself is run by scripts/check-installer.ps1 on the Windows CI machine.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const version = (JSON.parse(read('package.json')) as { version: string }).version;

describe('Windows installer', () => {
  const config = read('electron-builder.yml');

  it('is a per-user x64 NSIS installer in Chinese and English, with the shortcuts', () => {
    expect(config).toMatch(/target: nsis\n\s+arch: \[x64\]/);
    for (const line of ['perMachine: false', 'runAfterFinish: true', 'shortcutName: Agent Park', 'include: scripts/installer.nsh']) {
      expect(config).toContain(line);
    }
    expect(config).toMatch(/zh_CN/);
    expect(config).toMatch(/en_US/);
    expect(existsSync(join(root, 'resources/icon.ico'))).toBe(true);
  });

  it('has the one file name that the config, the check, the release and the README use', () => {
    expect(config).toContain('Agent-Park-${version}-setup.${ext}');
    expect(read('scripts/check-installer.ps1')).toContain('Agent-Park-$version-setup.exe');
    expect(read('.github/workflows/beta-release.yml')).toContain('Agent-Park-$VERSION-setup.exe');
    expect(read('README.md')).toContain(`Agent-Park-${version}-setup.exe`);
  });

  it('takes the hook entries out on uninstall only, not on an upgrade', () => {
    const nsh = read('scripts/installer.nsh');
    expect(nsh.indexOf('${ifNot} ${isUpdated}')).toBeGreaterThan(-1);
    expect(nsh.indexOf('--remove-hooks')).toBeGreaterThan(nsh.indexOf('${ifNot} ${isUpdated}'));
    expect(read('src/main/linkage/removeHooks.ts')).toContain("'--remove-hooks'");
  });
});

describe('beta release', () => {
  const release = read('.github/workflows/beta-release.yml');

  it('publishes the installer that CI tested, as a pre-release, after the whole CI', () => {
    expect(release).toContain('uses: ./.github/workflows/ci.yml');
    expect(release).toContain('needs: [check, ci]');
    expect(release).toContain('--prerelease');
    expect(release).not.toContain('electron-builder');
    expect(read('.github/workflows/ci.yml')).toContain('name: installer-windows');
    expect(release).toContain('name: installer-windows');
  });

  it('never replaces anything published and uses no secrets', () => {
    expect(release).not.toMatch(/--clobber|release (upload|edit|delete)|\{\{ *secrets\./);
    expect(read('.github/workflows/ci.yml')).not.toMatch(/\{\{ *secrets\./);
  });
});
