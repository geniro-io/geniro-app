import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import {
  type CliAgentDescriptor,
  jsonBooleanField,
  parseJsonObject,
  readUserInfoAccount,
  recordOf,
} from './agent-descriptor';

/**
 * Grok's binary, which Grok's installer links `cursor-agent` to while the name
 * is free, and Cursor's own switch relinks it to.
 *
 * TWIN: `isGrokHost` in the daemon's `cursor-switched.utils.ts`.
 */
function isGrokHost(path: string): boolean {
  try {
    return basename(realpathSync(path)).startsWith('agent-host');
  } catch {
    return false;
  }
}

/** TWIN: `isSwitchRecorded` in the daemon's `cursor-switched.utils.ts`. */
function isSwitchRecorded(env: NodeJS.ProcessEnv): boolean {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const configDir =
    env.CURSOR_CONFIG_DIR?.trim() ||
    (xdg ? join(xdg, 'cursor') : join(env.HOME ?? homedir(), '.cursor'));
  try {
    const record = recordOf(
      JSON.parse(readFileSync(join(configDir, 'grok-switch.json'), 'utf8')),
    );
    const { schema, state } = record ?? {};
    return schema === 1 && (state === 'pending' || state === 'active');
  } catch {
    return false;
  }
}

/** What the main process knows about `cursor-agent`. */
export const CURSOR_AGENT_DESCRIPTOR: CliAgentDescriptor = {
  kind: 'cursor-agent',
  // `CURSOR_AUTH_TOKEN` is read on the CLI's own login path beside the key, so
  // it is as much a bearer credential — and it reached the claude probe while
  // only the key was named.
  ownEnvKeys: ['CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN'],
  // `cursor-agent status --format json` returns `{"isAuthenticated": bool, …}`
  // (verified on 2026.08.11-e8db854). Its human output has a THIRD state,
  // `Partially authenticated (missing refresh token)`, that matched neither
  // wording — a half-expired session read as ready while turns failed.
  // A named configuration's account is the CLI's file store under that
  // directory as HOME; its Keychain login ignores every config directory.
  signInFiles: ['.cursor/auth.json', '.cursor/mcp-auth.json'],
  loginProbe: {
    args: ['status', '--format', 'json'],
    read: jsonBooleanField('isAuthenticated'),
    account: readUserInfoAccount,
    profileEnv: (dir) => ({
      HOME: dir,
      AGENT_CLI_CREDENTIAL_STORE: 'file',
      NODE_COMPILE_CACHE: join(
        homedir(),
        'Library',
        'Caches',
        'cursor-compile-cache',
      ),
    }),
    // Twin of the daemon adapter's `CURSOR_KEYCHAIN_SERVICE` and `CURSOR_KEYCHAIN_ACCOUNT`.
    savedLogin: (configDir) =>
      configDir === null
        ? { service: 'cursor-access-token', account: 'cursor-user' }
        : null,
  },
  // `about --format json` answers `{"latestStatus": …, "latestVersion": …}`
  // (measured 2026-09-03 on 2026.08.31-4057e58). Its bundle switches on exactly
  // `up_to_date` and `update_available`, so those are the only values it
  // vouches for and anything else reads as unknown.
  latestProbe: {
    args: ['about', '--format', 'json'],
    read: (stdout: string) => {
      const row = parseJsonObject(stdout);
      const status = row?.['latestStatus'];
      const latest = row?.['latestVersion'];
      return {
        available:
          status === 'update_available'
            ? true
            : status === 'up_to_date'
              ? false
              : null,
        latestVersion:
          typeof latest === 'string' && latest.length > 0 ? latest : null,
      };
    },
  },
  updateArgs: ['update'],
  // Unpacks into `~/.local/share/cursor-agent/versions/<v>` and links
  // `~/.local/bin/cursor-agent` (read 2026-10-09). It only PRINTS the PATH
  // advice for the user's shell, and asks nothing.
  installer: { url: 'https://cursor.com/install', shell: '/bin/bash' },
  isForeignBinary: isGrokHost,
  foreignNotice: (env) =>
    isSwitchRecorded(env)
      ? {
          label: 'Switched to Grok',
          text: 'This Cursor install has been switched to Grok. Use Grok, or switch back with `cursor-agent update --channel cursor`.',
        }
      : null,
};
