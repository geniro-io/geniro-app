import { spawn } from 'node:child_process';

import {
  ACCOUNT_UNKNOWN,
  ACCOUNT_UNKNOWN_REASON,
  type AccountEnv,
  folderAccount,
  withAccount,
  type WorkOwner,
} from './code-account-env';
import { defaultRemoteBranch, git } from './git-changes';
import { gitFailureLine } from './git-failure';
import { READ_CONFIG, SAFE_CONFIG } from './git-safe-config';
import type { WorktreeLog } from './worktree-include';

/** How long a start waits for the server before it goes on from what this Mac last saw of it. */
export const FETCH_TIMEOUT_MS = 15_000;

/** Starts of one repository as one account this close together share one answer of the server. */
export const FETCH_SHARED_MS = 60_000;

const KILL_AFTER_MS = 2_000;

/** TWIN: `MAIN_BRANCH_NAMES` in the daemon's `v1/agents/utils/repository-root.ts`. */
const MAIN_BRANCH_NAMES: readonly string[] = ['main', 'master', 'develop'];

const ORIGIN = 'refs/remotes/origin/';

interface SharedFetch {
  /** Why the server's branch could not be fetched, null once it was. */
  failure: Promise<string | null>;
  settledAt: number | null;
}

const fetches = new Map<string, SharedFetch>();

async function read(folder: string, args: string[]): Promise<string | null> {
  return (await git(folder, args, READ_CONFIG))?.trim() ?? null;
}

/** Asks for no password: neither in a terminal, nor in a window of a helper. */
function fetchEnv(account: AccountEnv): NodeJS.ProcessEnv {
  return {
    ...withAccount(process.env, account),
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
  };
}

function fetchBranch(
  account: AccountEnv,
  folder: string,
  branch: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(
      'git',
      [
        ...SAFE_CONFIG,
        'fetch',
        '--quiet',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-write-fetch-head',
        '--no-auto-maintenance',
        'origin',
        `+refs/heads/${branch}:${ORIGIN}${branch}`,
      ],
      {
        cwd: folder,
        env: fetchEnv(account),
        stdio: ['ignore', 'ignore', 'pipe'],
        // A group of its own: it has no terminal for ssh to ask in, and ssh ends with it.
        detached: true,
      },
    );
    const signal = (name: NodeJS.Signals): void => {
      try {
        if (child.pid !== undefined) {
          process.kill(-child.pid, name);
        }
      } catch {
        // It ended meanwhile.
      }
    };
    let said = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      said = (said + chunk).slice(-2_000);
    });
    let force: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => {
      signal('SIGTERM');
      force = setTimeout(() => signal('SIGKILL'), KILL_AFTER_MS);
      force.unref();
      resolve(`the server did not answer in ${FETCH_TIMEOUT_MS / 1000} s`);
    }, FETCH_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(deadline);
      resolve(error.message);
    });
    // Not 'close': a connection ssh keeps open for later holds the pipe.
    child.on('exit', (code) => {
      clearTimeout(deadline);
      clearTimeout(force);
      child.stderr.destroy();
      resolve(
        code === 0
          ? null
          : gitFailureLine(
              Object.assign(new Error(), { stderr: said }),
              `git fetch exited ${code}`,
            ),
      );
    });
  });
}

async function sharedFetch(
  folder: string,
  repository: string,
  branch: string,
  owner: WorkOwner,
): Promise<string | null> {
  const account = await folderAccount(folder, owner);
  if (account === ACCOUNT_UNKNOWN) {
    return ACCOUNT_UNKNOWN_REASON;
  }
  const key = `${repository}\n${branch}\n${account.login ?? ''}`;
  const held = fetches.get(key);
  if (
    held !== undefined &&
    (held.settledAt === null || Date.now() - held.settledAt < FETCH_SHARED_MS)
  ) {
    return held.failure;
  }
  const asked: SharedFetch = {
    failure: fetchBranch(account.env, folder, branch),
    settledAt: null,
  };
  fetches.set(key, asked);
  void asked.failure.then(() => {
    asked.settledAt = Date.now();
  });
  return asked.failure;
}

/** The first commit `args` lists, '' for none, null when git could not say. */
function firstOf(folder: string, args: string[]): Promise<string | null> {
  return read(folder, ['rev-list', '--max-count=1', ...args]);
}

/**
 * The commit a new copy of `folder` is cut from, or null for its own HEAD.
 *
 * On a main branch with no commit of its own the copy starts from the default
 * branch as the server holds it now (user decision 2026-12-29), and from what
 * this Mac last saw of it when the server cannot be asked. Any other branch, a
 * detached HEAD, work not pushed yet and a repository without `origin` are the
 * base themselves, and ask nobody.
 *
 * It is asked as the account of `owner`'s project, whose folder this may not be.
 *
 * Given as a commit rather than `origin/<branch>`, which would become the
 * upstream of the new branch.
 */
export async function serverBaseOf(
  folder: string,
  log: WorktreeLog,
  owner: WorkOwner,
): Promise<string | null> {
  const current = await read(folder, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const found = await defaultRemoteBranch(folder, READ_CONFIG);
  const ref =
    found === null
      ? null
      : await read(folder, ['rev-parse', '--symbolic-full-name', found]);
  const branch = ref?.startsWith(ORIGIN) ? ref.slice(ORIGIN.length) : '';
  if (
    ref === null ||
    branch === '' ||
    branch === 'HEAD' ||
    current === null ||
    !(current === branch || MAIN_BRANCH_NAMES.includes(current))
  ) {
    return null;
  }
  const unpushed = await firstOf(folder, ['HEAD', '--not', '--remotes=origin']);
  const own =
    unpushed === ''
      ? // A merge the server holds brings nothing by itself: a release merged into main.
        await firstOf(folder, ['--no-merges', 'HEAD', '--not', ref])
      : unpushed;
  if (own !== '') {
    log(
      'info',
      `a new copy of ${folder} starts from its own ${current}: ${own === null ? `git could not compare it with origin/${branch}` : `it holds ${own}, which origin/${branch} does not`}`,
    );
    return null;
  }
  const repository = await read(folder, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  const failure = await sharedFetch(
    folder,
    repository ?? folder,
    branch,
    owner,
  );
  const commit = await read(folder, [
    'rev-parse',
    '--verify',
    '--quiet',
    `${ref}^{commit}`,
  ]);
  if (failure === null) {
    log(
      'info',
      `a new copy of ${folder} starts from origin/${branch}, ${commit}`,
    );
  } else {
    log(
      'warn',
      `a new copy of ${folder} starts from origin/${branch} as last fetched, ${commit}: ${failure}`,
    );
  }
  return commit;
}
