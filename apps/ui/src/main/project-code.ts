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

const LOCAL_ADDRESS = /^(?:file:\/\/|\/|\.{1,2}(?:\/|$)|~)/u;

async function git(dir: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...READ_CONFIG, ...args], {
    cwd: dir,
    env: { ...gitReadEnv(), LC_ALL: 'C' },
    timeout: GIT_TIMEOUT_MS,
  });
  return stdout.trim();
}

export async function readProjectCode(dir: string): Promise<ProjectCode> {
  let address: string;
  try {
    const remotes = (await git(dir, ['remote'])).split('\n');
    const remote = remotes.includes('origin') ? 'origin' : (remotes[0] ?? '');
    if (remote === '') {
      return { place: 'local' };
    }
    address = await git(dir, ['remote', 'get-url', '--', remote]);
  } catch (err) {
    const { stderr } = err as { stderr?: unknown };
    return {
      place:
        typeof stderr === 'string' && /not a git repository/iu.test(stderr)
          ? 'no-repository'
          : 'unread',
    };
  }
  if (LOCAL_ADDRESS.test(address)) {
    return { place: 'local' };
  }
  const remote = parseGitRemote(address);
  const host = remote?.host ?? '';
  return {
    place: 'host',
    host: HOST_NAME.test(host) ? host : null,
    repository:
      host === 'github.com' && REPOSITORY.test(remote?.path ?? '')
        ? (remote?.path ?? null)
        : null,
  };
}
