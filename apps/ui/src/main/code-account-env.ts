import { z } from 'zod';

import type { DaemonHandle } from '../shared/contracts';

/** What makes a `gh` or git started here act as a chosen GitHub account; null leaves it to `gh`'s own active one. */
export type AccountEnv = Readonly<Record<string, string>> | null;

/** The daemon did not say, so nothing may act: not even as the active account. */
export const ACCOUNT_UNKNOWN = 'unknown' as const;
export type ResolvedAccount = AccountEnv | typeof ACCOUNT_UNKNOWN;

export const ACCOUNT_UNKNOWN_REASON =
  'Geniro can’t tell which GitHub account to use here, try again';

/** The daemon asks `gh` whether the account is still signed in, which may renew its token first. */
const RESOLVE_TIMEOUT_MS = 30_000;

const answerSchema = z.object({
  envs: z.array(z.record(z.string(), z.string()).nullable()),
});

type Target =
  | { kind: 'pull-requests'; as: 'project' | 'author'; urls: string[] }
  | { kind: 'folder'; folder: string };

let daemonHandle: () => DaemonHandle | null = () => null;

export function useCodeAccountDaemon(handle: () => DaemonHandle | null): void {
  daemonHandle = handle;
}

/**
 * TWIN PARSER: `ResolveCodeAccountsSchema` and `ResolvedCodeAccountsSchema` in
 * the daemon's `v1/code-accounts/code-accounts.types.ts`.
 */
async function resolve(
  target: Target,
  count: number,
): Promise<ResolvedAccount[]> {
  const unknown = Array.from({ length: count }, () => ACCOUNT_UNKNOWN);
  const handle = daemonHandle();
  if (handle === null) {
    return unknown;
  }
  try {
    const answer = await fetch(
      `http://${handle.host}:${handle.port}/v1/code-accounts/resolve`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${handle.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ target }),
        signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
      },
    );
    const { envs } = answerSchema.parse(await answer.json());
    return envs.length === count ? envs : unknown;
  } catch {
    return unknown;
  }
}

/**
 * Whose account each GitHub pull request is asked about as. `project`: the one
 * its thread's project uses now, to read and merge it; `author`: the one it was
 * opened under, to follow it.
 */
export function pullRequestAccounts(
  as: 'project' | 'author',
  urls: readonly string[],
): Promise<ResolvedAccount[]> {
  return urls.length === 0
    ? Promise.resolve([])
    : resolve({ kind: 'pull-requests', as, urls: [...urls] }, urls.length);
}

export async function folderAccount(folder: string): Promise<ResolvedAccount> {
  return (await resolve({ kind: 'folder', folder }, 1))[0] ?? ACCOUNT_UNKNOWN;
}

/** `base` acting as `account`. The daemon numbers git's entry from 0; the user's own entries keep their places before it. */
export function withAccount(
  base: NodeJS.ProcessEnv,
  account: AccountEnv,
): NodeJS.ProcessEnv {
  if (account === null) {
    return base;
  }
  const { GIT_CONFIG_KEY_0, GIT_CONFIG_VALUE_0, ...rest } = account;
  const entries = Number.parseInt(base.GIT_CONFIG_COUNT ?? '', 10) || 0;
  return {
    ...base,
    ...rest,
    GIT_CONFIG_COUNT: String(entries + 1),
    [`GIT_CONFIG_KEY_${entries}`]: GIT_CONFIG_KEY_0,
    [`GIT_CONFIG_VALUE_${entries}`]: GIT_CONFIG_VALUE_0,
  };
}

const ACCOUNT_FOLDER = '__GENIRO_CODE_ACCOUNT_FOLDER';

/**
 * Drops an account a Geniro was started under: one opened from an agent's shell
 * inherits what was chosen for that agent, and nothing of it is the user's own.
 * TWIN: `codeAccountEnv` in the daemon's `v1/agents/utils/code-account-env.ts`.
 */
export function dropInheritedAccount(env: NodeJS.ProcessEnv): void {
  const folder = env[ACCOUNT_FOLDER];
  if (folder === undefined) {
    return;
  }
  delete env[ACCOUNT_FOLDER];
  delete env.GH_CONFIG_DIR;
  for (const token of ['GH_TOKEN', 'GITHUB_TOKEN']) {
    if (env[token] === '') {
      delete env[token];
    }
  }
  const last = Number.parseInt(env.GIT_CONFIG_COUNT ?? '', 10) - 1;
  if (env[`GIT_CONFIG_VALUE_${last}`]?.startsWith(`${folder}/`)) {
    delete env[`GIT_CONFIG_KEY_${last}`];
    delete env[`GIT_CONFIG_VALUE_${last}`];
    if (last === 0) {
      delete env.GIT_CONFIG_COUNT;
    } else {
      env.GIT_CONFIG_COUNT = String(last);
    }
  }
}
