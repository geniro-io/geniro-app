import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { commitMarksOf } from '../shared/commit-trailers';
import {
  type CommitEntry,
  type CommitList,
  COMMITS_MAX,
  type CommitSignature,
} from '../shared/contracts';
import { gitReadEnv, readSafeConfig } from './git-safe-config';

const execFileAsync = promisify(execFile);

const GIT_TIMEOUT_MS = 10_000;
const LOG_MAX_BUFFER = 16 * 1024 * 1024;
const FIELD = '\u001f';
const RECORD = '\u001e';
const UNREAD = 'The commits of this folder could not be read.';

const SIGNATURES: Record<string, CommitSignature> = {
  G: 'good',
  B: 'bad',
  N: 'none',
};

/**
 * A repository's own `gpg.*program` names a program git would run to check a
 * signature, so a folder that sets one gets its commits listed without the
 * check: its signatures read `unknown`.
 */
async function repositoryNamesSigner(
  dir: string,
  config: readonly string[],
): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...config,
        'config',
        '--show-scope',
        '--name-only',
        '-z',
        '--get-regexp',
        '^gpg\\..*program$',
      ],
      { cwd: dir, env: gitReadEnv(), timeout: GIT_TIMEOUT_MS },
    );
    const fields = stdout.split('\0');
    for (let at = 0; at + 1 < fields.length; at += 2) {
      if (!['system', 'global', 'command'].includes(fields[at]!)) {
        return true;
      }
    }
    return false;
  } catch (error) {
    return (error as { code?: unknown }).code !== 1;
  }
}

/** One `git log` record: sha, author, address, date, signature, message. */
export function parseCommitLog(
  stdout: string,
  checked: boolean,
): CommitEntry[] {
  return stdout
    .split(RECORD)
    .map((record) => record.replace(/^\n/, ''))
    .filter((record) => record.trim() !== '')
    .flatMap((record): CommitEntry[] => {
      const [sha, authorName, authorEmail, committedAt, signed, ...message] =
        record.split(FIELD);
      if (sha === undefined || !/^[0-9a-f]{40,64}$/.test(sha)) {
        return [];
      }
      const { subject, coAuthors, agentLine } = commitMarksOf(
        message.join(FIELD),
      );
      const signature: CommitSignature = checked
        ? (SIGNATURES[signed ?? ''] ?? 'unknown')
        : 'unknown';
      return [
        {
          sha,
          authorName: authorName ?? '',
          authorEmail: authorEmail ?? '',
          committedAt: committedAt ?? '',
          subject,
          coAuthors,
          agentLine,
          signature,
        },
      ];
    });
}

/**
 * The commits `dir` holds past `baseSha`, newest first. Read under the
 * read-side safe config (no repository hooks, filters or fsmonitor); never
 * rejects, an unreadable folder answers its reason.
 */
export async function readCommits(
  dir: string,
  baseSha: string,
): Promise<CommitList> {
  const config = await readSafeConfig(dir);
  if (config === null) {
    return { commits: [], truncated: false, unavailableReason: UNREAD };
  }
  const checked = !(await repositoryNamesSigner(dir, config));
  try {
    const { stdout } = await execFileAsync(
      'git',
      [
        ...config,
        'log',
        `--max-count=${COMMITS_MAX + 1}`,
        `--format=%H%x1f%an%x1f%ae%x1f%cI%x1f${checked ? '%G?' : ''}%x1f%B%x1e`,
        `${baseSha}..HEAD`,
        '--',
      ],
      {
        cwd: dir,
        env: gitReadEnv(),
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: LOG_MAX_BUFFER,
      },
    );
    const commits = parseCommitLog(stdout, checked);
    return {
      commits: commits.slice(0, COMMITS_MAX),
      truncated: commits.length > COMMITS_MAX,
      unavailableReason: null,
    };
  } catch {
    return { commits: [], truncated: false, unavailableReason: UNREAD };
  }
}
