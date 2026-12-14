import { homedir } from 'node:os';
import { join } from 'node:path';

import {
  type CliAgentDescriptor,
  jsonBooleanField,
  parseJsonObject,
  readUserInfoAccount,
} from './agent-descriptor';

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
};
