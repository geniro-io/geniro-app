import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseCommitLog, readCommits } from './git-commits';

const root = mkdtempSync(join(tmpdir(), 'git-commits-spec-'));
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Sam User',
  GIT_AUTHOR_EMAIL: 'sam@example.com',
  GIT_COMMITTER_NAME: 'Sam User',
  GIT_COMMITTER_EMAIL: 'sam@example.com',
};
const MEMBER =
  'Co-authored-by: Tony Stark · Senior Engineer (Dev Team) <engineer.dev-team@agents.geniro.invalid>';

function git(repo: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
}

let repo = '';
let base = '';

beforeAll(() => {
  writeFileSync(join(root, 'gitconfig'), '[init]\n\tdefaultBranch = main\n');
  process.env.GIT_CONFIG_GLOBAL = env.GIT_CONFIG_GLOBAL;
  repo = mkdtempSync(join(root, 'repo-'));
  git(repo, 'init', '-q');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'chore: start');
  base = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: one', '-m', MEMBER);
  git(
    repo,
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'fix: two',
    '-m',
    'Body: prose\nnot a trailer',
  );
});

afterAll(() => {
  delete process.env.GIT_CONFIG_GLOBAL;
  rmSync(root, { recursive: true, force: true });
});

describe('readCommits', () => {
  it('lists the commits past the base, newest first, with their marks', async () => {
    const list = await readCommits(repo, base);

    expect(list.unavailableReason).toBeNull();
    expect(list.truncated).toBe(false);
    expect(list.commits.map((commit) => commit.subject)).toEqual([
      'fix: two',
      'feat: one',
    ]);
    expect(list.commits[1]).toMatchObject({
      authorName: 'Sam User',
      authorEmail: 'sam@example.com',
      coAuthors: [
        {
          name: 'Tony Stark · Senior Engineer (Dev Team)',
          address: 'engineer.dev-team@agents.geniro.invalid',
        },
      ],
      signature: 'none',
    });
    expect(list.commits[0]?.coAuthors).toEqual([]);
  });

  it('checks no signature in a repository that names its own signing program', async () => {
    git(repo, 'config', 'gpg.program', '/tmp/not-a-program');
    try {
      const list = await readCommits(repo, base);
      expect(
        list.commits.every((commit) => commit.signature === 'unknown'),
      ).toBe(true);
    } finally {
      git(repo, 'config', '--unset', 'gpg.program');
    }
  });

  it('answers its reason, never a throw, for a folder that is no repository', async () => {
    const list = await readCommits(root, base);
    expect(list).toMatchObject({
      commits: [],
      unavailableReason: expect.any(String),
    });
  });
});

describe('parseCommitLog', () => {
  it('skips a record whose first field is no sha', () => {
    expect(parseCommitLog('garbage\u001fa\u001fb\u001e', true)).toEqual([]);
  });
});
