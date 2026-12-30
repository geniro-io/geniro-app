import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { ProjectCode } from '../shared/contracts';
import { GITHUB_HOST } from '../shared/pull-request-ref';
import { parseGitRemote } from './git-remote';
import { gitReadEnv, READ_CONFIG } from './git-safe-config';
import { readSignIn } from './pull-requests';

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 5_000;

const GITLAB_HOST = 'gitlab.com';

/** A host as a CLI may be handed it: never one it could read as an option. */
const HOST_NAME = /^[a-z0-9][a-z0-9.-]*(?::\d{1,5})?$/u;

/** A server that says in its own name that it is GitLab. */
const NAMES_GITLAB = /(?:^|[.-])gitlab[.-]/u;

const LOCAL_ADDRESS = /^(?:file:\/\/|\/|\.{1,2}(?:\/|$)|~)/u;

async function git(dir: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...READ_CONFIG, ...args], {
    cwd: dir,
    env: { ...gitReadEnv(), LC_ALL: 'C' },
    timeout: GIT_TIMEOUT_MS,
  });
  return stdout.trim();
}

async function readHost(address: string): Promise<ProjectCode> {
  const host = parseGitRemote(address)?.host ?? null;
  if (host === null || !HOST_NAME.test(host)) {
    return { place: 'host', host: null, forge: null, signIn: 'unread' };
  }
  if (host === GITHUB_HOST) {
    return {
      place: 'host',
      host,
      forge: 'github',
      signIn: await readSignIn('github', host),
    };
  }
  const signIn = await readSignIn('gitlab', host);
  return host === GITLAB_HOST ||
    NAMES_GITLAB.test(host) ||
    signIn === 'signed-in'
    ? { place: 'host', host, forge: 'gitlab', signIn }
    : { place: 'host', host, forge: null, signIn: 'unread' };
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
  return LOCAL_ADDRESS.test(address)
    ? { place: 'local' }
    : await readHost(address);
}
