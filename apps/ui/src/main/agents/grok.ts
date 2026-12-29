import {
  type CliAgentDescriptor,
  type LoginProbe,
  parseJsonObject,
  readUserInfoAccount,
} from './agent-descriptor';

/**
 * `grok whoami --format json` answers `{"status": "authenticated",
 * "isAuthenticated": true, …, "userInfo": {…}}`; signed out it prints
 * `Not logged in`, which is not JSON. Of `userInfo` only the address
 * and the team name are read (`readUserInfoAccount`), and nothing is stored.
 */
export const readGrokLogin: LoginProbe['read'] = ({ stdout, stderr }) => {
  const value = parseJsonObject(stdout)?.['isAuthenticated'];
  if (typeof value === 'boolean') {
    return value;
  }
  return `${stdout}\n${stderr}`.toLowerCase().includes('not logged in')
    ? false
    : null;
};

/**
 * `grok update --check --json` answers `{currentVersion, installedVersion,
 * latestVersion, updateAvailable}`; the CLI vouches for `updateAvailable`, so
 * no version strings are compared here.
 */
export function readGrokLatest(stdout: string): {
  available: boolean | null;
  latestVersion: string | null;
} {
  const row = parseJsonObject(stdout);
  const available = row?.['updateAvailable'];
  const latest = row?.['latestVersion'];
  return {
    available: typeof available === 'boolean' ? available : null,
    latestVersion:
      typeof latest === 'string' && latest.length > 0 ? latest : null,
  };
}

/** What the main process knows about `grok` (Grok Build). */
export const GROK_DESCRIPTOR: CliAgentDescriptor = {
  kind: 'grok',
  // TWIN PARSER: the grok adapter's `auth.isolatedEnvKeys` in the daemon.
  ownEnvKeys: [
    'XAI_API_KEY',
    'GROK_CODE_XAI_API_KEY',
    'GROK_BUILD_API_KEY',
    'GROK_BUILD_AUTH_TOKEN',
    'GROK_BUILD_AUTH_TOKEN_FILE',
    'GROK_BUILD_SERVICE_ACCOUNT_KEY',
    'GROK_HOME',
  ],
  signInFiles: ['.grok/auth.json'],
  loginProbe: {
    args: ['whoami', '--format', 'json'],
    read: readGrokLogin,
    account: readUserInfoAccount,
    profileEnv: (dir) => ({ GROK_HOME: dir }),
  },
  latestProbe: {
    args: ['update', '--check', '--json'],
    read: readGrokLatest,
  },
  updateArgs: ['update'],
  // The vendor installer also links `~/.local/bin/agent` beside
  // `~/.local/bin/grok`; the binary itself lives under `~/.grok/bin`.
  installer: { url: 'https://x.ai/cli/unified/install.sh', shell: '/bin/bash' },
};
