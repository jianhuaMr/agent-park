/**
 * What the packaging config, the installer script, the workflows and the docs promise each other.
 * The installer itself is run by scripts/check-installer.ps1 on the Windows CI machine.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '@shared/settings';
import { parseArgs } from '../../../scripts/smoke-packaged.mjs';
import { migrateSettings } from '../../../src/main/core/settingsMigrations';
import { parseStaffFileReport } from '../../../src/main/core/staff/file';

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

describe('the upgrade check', () => {
  const script = read('scripts/check-installer.ps1');
  const fixture = (name: string): string => read(`fixtures/userdata/v0.1.0/${name}`);

  it('refuses outside CI and where a data folder exists, before it does anything', () => {
    const code = script.slice(script.indexOf('#>'));
    const first = Math.min(...['Set-Location', 'Install-App $', 'Start-Process', 'Remove-Item', 'New-Item', 'Copy-Item'].map((w) => code.indexOf(w)));
    const ci = code.indexOf('if (-not $env:CI) { throw');
    const folder = code.indexOf('if (Test-Path -LiteralPath $data) { throw');
    expect(ci).toBeGreaterThan(-1);
    expect(folder).toBeGreaterThan(ci);
    expect(first).toBeGreaterThan(folder);
  });

  it('CI hands it the installer of an older version, made from that version’s commit', () => {
    const ci = read('.github/workflows/ci.yml');
    const from = /check-installer\.ps1 .*-From "\$env:RUNNER_TEMP\/previous\/release\/Agent-Park-(\d+\.\d+\.\d+)-setup\.exe"/.exec(ci)?.[1];
    expect(from).toBeDefined();
    expect(from).not.toBe(version);
    expect(ci).toMatch(/git fetch --no-tags --depth 1 origin [0-9a-f]{40}\n/);
  });

  it('its data files are ones the app takes as they are: nothing dropped, nothing migrated away', () => {
    const settings = JSON.parse(fixture('settings.json')) as Record<string, unknown>;
    const { value } = migrateSettings(settings);
    const { schemaVersion, ...own } = settings;
    expect(schemaVersion).toBe(3);
    expect(sanitizeSettings(value)).toMatchObject(own);
    const staff = parseStaffFileReport(fixture('staff.json'));
    expect(staff?.dropped).toBe(0);
    expect(staff?.file).toMatchObject(JSON.parse(fixture('staff.json')) as object);
    // the two entries the script asks for by id
    for (const id of [staff?.file.staff[0]?.id, staff?.file.departments[0]?.id]) expect(script).toContain(`'${id}'`);
  });

  it('smoke-packaged uses the folder it is given; never together with --demo', () => {
    expect(parseArgs(['app', '--user-data', 'folder', '--park', '--', '--x'])).toMatchObject({ app: 'app', userData: 'folder', park: true, demo: false, extra: ['--x'] });
    expect('userData' in parseArgs(['app'])).toBe(false);
    expect(() => parseArgs(['app', '--user-data'])).toThrow(/needs a folder/);
    expect(() => parseArgs(['app', '--user-data', '--park'])).toThrow(/needs a folder/);
    expect(() => parseArgs(['app', '--demo', '--user-data', 'folder'])).toThrow(/do not go together/);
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
