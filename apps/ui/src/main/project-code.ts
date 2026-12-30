import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { ProjectCode } from '../shared/contracts';
import { parseGitRemote } from './git-remote';
import { gitReadEnv, READ_CONFIG } from './git-safe-config';

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 5_000;

/** A host a CLI may be handed: never one it could read as an option. */
const HOST_NAME = /^[a-z0-9][a-z0-9.-]*(?::\d{1,5})?$/u;

/** TWIN: `GITHUB_REPOSITORY_PATTERN` in the daemon's `v1/code-accounts/code-accounts.types.ts`. */
const REPOSITORY = /^[a-z0-9_-]+\/[a-z0-9._-]+$/iu;

const PASSWORD_ADDRESS = /^https?:\/\/[^@/:]*:[^@/]+@/iu;

const LOCAL_ADDRESS = /^(?:file:\/\/|\/|\.{1,2}(?:\/|$)|~)/u;

async function git(dir: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...READ_CONFIG, ...args], {
    cwd: dir,
    env: { ...gitReadEnv(), LC_ALL: 'C' },
    timeout: GIT_TIMEOUT_MS,
  });
  return stdout.trim();
}

/** What the checked-out branch itself pushes to: a remote's name or an address; empty when nothing names one. */
async function branchPushRemote(dir: string): Promise<string> {
  try {
    const head = await git(dir, ['symbolic-ref', '-q', 'HEAD']);
    return await git(dir, [
      'for-each-ref',
      '--format=%(push:remotename)',
      head,
    ]);
  } catch {
    return '';
  }
}

/** `onBranch`: work goes on in `dir` on its checked-out branch, whose own push remote then decides. */
export async function readProjectCode(
  dir: string,
  onBranch = false,
): Promise<ProjectCode> {
  let addresses: string[];
  try {
    const remotes = (await git(dir, ['remote'])).split('\n');
    // Exits 1 where it is not set.
    const ofBranch = onBranch ? await branchPushRemote(dir) : '';
    const chosen = await git(dir, ['config', 'remote.pushDefault']).catch(
      () => '',
    );
    const remote =
      [ofBranch, chosen, 'origin'].find((name) => remotes.includes(name)) ??
      remotes[0] ??
      '';
    const isAddress =
      !remotes.includes(ofBranch) && parseGitRemote(ofBranch) !== null;
    if (remote === '' && !isAddress) {
      return { place: 'local' };
    }
    addresses = isAddress
      ? [ofBranch]
      : (
          await git(dir, ['remote', 'get-url', '--push', '--all', '--', remote])
        ).split('\n');
  } catch (err) {
    const { stderr } = err as { stderr?: unknown };
    return {
      place:
        typeof stderr === 'string' && /not a git repository/iu.test(stderr)
          ? 'no-repository'
          : 'unread',
    };
  }
  if (addresses.every((address) => LOCAL_ADDRESS.test(address))) {
    return { place: 'local' };
  }
  const remotes = addresses.map(parseGitRemote);
  const [host = ''] = remotes.map((remote) => remote?.host ?? '');
  // Git pushes to every address at once, so no one of them says where the code goes.
  const only = remotes.length === 1 ? remotes[0]?.path : undefined;
  return {
    place: 'host',
    host:
      HOST_NAME.test(host) && remotes.every((remote) => remote?.host === host)
        ? host
        : null,
    repository:
      host === 'github.com' && only !== undefined && REPOSITORY.test(only)
        ? only
        : null,
    ownLogin: addresses.some((address) => PASSWORD_ADDRESS.test(address)),
  };
}
