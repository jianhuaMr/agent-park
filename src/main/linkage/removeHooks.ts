/**
 * `Agent Park.exe --remove-hooks`: the uninstaller's last step (scripts/installer.nsh). Takes
 * every hook entry this app ever wrote out of Claude Code's settings.json (a backup is made first,
 * the user's own hooks and every other setting stay byte for byte) and exits. No window, no
 * single-instance lock, no server. Without it an uninstalled app would leave entries behind that
 * Claude Code goes on running at every tool call.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { otherHookConfigDirs, primaryConfigDir } from './claudeEnv';
import { HOOKS_BACKUP_DIR, HooksInstaller } from './hooks/installer';

export const REMOVE_HOOKS_ARG = '--remove-hooks';

export function isRemoveHooksRun(argv: readonly string[]): boolean {
  return argv.includes(REMOVE_HOOKS_ARG);
}

/** true: a settings.json held entries of ours and no longer does. Throws when the file cannot be read or written. */
export async function removeInstalledHooks(opts: { userData: string; env?: NodeJS.ProcessEnv; home?: string; log?: (line: string) => void }): Promise<boolean> {
  const home = opts.home ?? homedir();
  const primary = primaryConfigDir(opts.env ?? process.env, home);
  const installer = new HooksInstaller({
    configDir: () => primary,
    // an install made before CLAUDE_CONFIG_DIR was set went into ~/.claude
    otherConfigDirs: () => otherHookConfigDirs(primary, primaryConfigDir({}, home)),
    // the removal needs none of these three: it finds our entries by their own address
    port: () => 0,
    token: () => '',
    transport: () => 'http',
    backupDir: () => join(opts.userData, HOOKS_BACKUP_DIR),
    ...(opts.log ? { log: opts.log } : {})
  });
  return (await installer.uninstall()).changed;
}
