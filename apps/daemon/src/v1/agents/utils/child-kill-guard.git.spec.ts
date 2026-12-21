import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { COMMIT_MARKED_NOTICE, writeKillGuard } from './child-kill-guard';
import {
  COMMIT_TRAILERS_ENV,
  GIT_AUTHOR_EMAIL_ENV,
  GIT_AUTHOR_NAME_ENV,
} from './commit-identity';

const root = mkdtempSync(join(tmpdir(), 'git-wrapper-spec-'));
const guardDir = join(root, 'Application Support', "it's guard");
const home = join(root, 'home');
const globalConfig = join(root, 'gitconfig');
const NO_KILLS = {
  builtin: ['false'],
  external: '/usr/bin/false',
  ps: '/usr/bin/false',
};
const MEMBER =
  'Co-authored-by: Tony Stark · Senior Engineer (Dev Team) <engineer.dev-team@agents.geniro.invalid>';
const AGENT = 'Geniro-Agent: claude · Opus 5.5';
const MODEL = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';
const BASE_PATH = process.env.PATH ?? '/usr/bin:/bin';

mkdirSync(home, { recursive: true });
writeFileSync(
  join(root, 'editor.sh'),
  '#!/bin/sh\n{ printf "feat: x\\n"; cat "$1"; } > "$1.new" && mv "$1.new" "$1"\n',
);
chmodSync(join(root, 'editor.sh'), 0o755);
writeKillGuard(guardDir, NO_KILLS);
writeFileSync(
  globalConfig,
  '[user]\n\tname = Sam User\n\temail = sam@example.com\n[init]\n\tdefaultBranch = main\n',
);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let repo = '';

function shellEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    HOME: home,
    PATH: `${join(guardDir, 'bin')}:${BASE_PATH}`,
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    LC_ALL: 'C',
    ...extra,
  };
}

function sh(
  command: string,
  extra: Record<string, string> = {},
  shell = '/bin/sh',
): string {
  const result = spawnSync(shell, ['-c', command], {
    cwd: repo,
    env: shellEnv(extra),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    throw new Error(`${command} failed (${result.status}): ${result.stderr}`);
  }
  return result.stdout;
}

function marked(extra: Record<string, string> = {}): Record<string, string> {
  return { [COMMIT_TRAILERS_ENV]: `${MEMBER}\n${AGENT}`, ...extra };
}

function lastMessage(): string {
  return sh('git log -1 --format=%B');
}

function trailers(): string[] {
  return sh('git log -1 --format=%B')
    .split('\n')
    .filter((line) => /^(co-authored-by|geniro-agent): /i.test(line));
}

beforeEach(() => {
  repo = mkdtempSync(join(root, 'repo-'));
  sh('git init -q && git commit -q --allow-empty -m "chore: start"');
});

describe('the git wrapper on a member PATH', () => {
  it('passes every call through unchanged while commits are not marked', () => {
    sh('git commit -q --allow-empty -m "feat: plain"');
    expect(lastMessage()).toBe('feat: plain\n\n');
  });

  it.each([
    ['-m', 'git commit -q --allow-empty -m "feat: x"'],
    ['-F', 'printf "feat: x\\n" > msg && git commit -q --allow-empty -F msg'],
    ['-C dir', 'git -C . commit -q --allow-empty -m "feat: x"'],
    [
      '-c key=value',
      'git -c commit.cleanup=strip commit -q --allow-empty -m "feat: x"',
    ],
    [
      '--git-dir and --work-tree',
      'git --git-dir=.git --work-tree . commit -q --allow-empty -m "feat: x"',
    ],
    ['an editor', 'GIT_EDITOR="$PWD/../editor.sh" git commit -q --allow-empty'],
  ])(
    'adds the member line once to a commit made with %s',
    (_label, command) => {
      sh(command, marked());
      expect(trailers()).toEqual([MEMBER, AGENT]);
    },
  );

  it('keeps the CLI model trailer and adds the member beside it', () => {
    sh(`git commit -q --allow-empty -m "feat: x" -m "${MODEL}"`, marked());
    expect(trailers()).toEqual([MODEL, MEMBER, AGENT]);
  });

  it('does not repeat the line on an amend', () => {
    sh('git commit -q --allow-empty -m "feat: x"', marked());
    sh('git commit -q --amend --no-edit --allow-empty', marked());
    expect(trailers()).toEqual([MEMBER, AGENT]);
  });

  it('tells the agent on stderr which lines it added once a marked commit is made', () => {
    const result = spawnSync(
      '/bin/sh',
      ['-c', 'git commit -q --allow-empty -m "feat: x"'],
      {
        cwd: repo,
        env: shellEnv(marked()),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe(
      `${COMMIT_MARKED_NOTICE}\n  ${MEMBER}\n  ${AGENT}\n`,
    );
  });

  it('names only the lines the commit kept, read through the same -C, when the editor removed one', () => {
    writeFileSync(
      join(repo, '..', 'strip-coauthor.sh'),
      '#!/bin/sh\n{ printf "feat: x\\n"; grep -v "^Co-authored-by:" "$1"; } > "$1.new" && mv "$1.new" "$1"\n',
    );
    chmodSync(join(repo, '..', 'strip-coauthor.sh'), 0o755);
    const result = spawnSync(
      '/bin/sh',
      [
        '-c',
        'GIT_EDITOR="$PWD/../strip-coauthor.sh" git -C . commit -q --allow-empty',
      ],
      {
        cwd: repo,
        env: shellEnv(marked()),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    expect(result.status).toBe(0);
    expect(trailers()).toEqual([AGENT]);
    expect(result.stderr).toBe(`${COMMIT_MARKED_NOTICE}\n  ${AGENT}\n`);

    writeFileSync(
      join(repo, '..', 'strip-all.sh'),
      '#!/bin/sh\nprintf "feat: bare\\n" > "$1"\n',
    );
    chmodSync(join(repo, '..', 'strip-all.sh'), 0o755);
    const bare = spawnSync(
      '/bin/sh',
      ['-c', 'GIT_EDITOR="$PWD/../strip-all.sh" git commit -q --allow-empty'],
      {
        cwd: repo,
        env: shellEnv(marked()),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    expect(bare.status).toBe(0);
    expect(trailers()).toEqual([]);
    expect(bare.stderr).toBe('');
  });

  it('says nothing and keeps git exit code when the marked commit fails or commits are not marked', () => {
    const failed = spawnSync(
      '/bin/sh',
      ['-c', 'git commit -q -m "feat: nothing"'],
      {
        cwd: repo,
        env: shellEnv(marked()),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    expect(failed.status).toBe(1);
    expect(failed.stderr).not.toContain(COMMIT_MARKED_NOTICE);
    const plain = spawnSync(
      '/bin/sh',
      ['-c', 'git commit -q --allow-empty -m "feat: plain"'],
      {
        cwd: repo,
        env: shellEnv(),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    expect(plain.status).toBe(0);
    expect(plain.stderr).toBe('');
  });

  it('leaves other subcommands and a subcommand named after commit alone', () => {
    sh(
      'git commit-tree -h >/dev/null 2>&1 || true; git status --short',
      marked(),
    );
    sh('git -c alias.ci=commit ci -q --allow-empty -m "feat: alias"', marked());
    expect(trailers()).toEqual([]);
  });

  it('lets the repository hook see the final message, plain and husky-style', () => {
    const plain = join(repo, '.git', 'hooks', 'commit-msg');
    writeFileSync(
      plain,
      '#!/bin/sh\ncp "$1" "$(dirname "$0")/../../plain-seen"\n',
    );
    chmodSync(plain, 0o755);
    sh('git commit -q --allow-empty -m "feat: x"', marked());
    expect(sh('cat plain-seen')).toContain(MEMBER);

    mkdirSync(join(repo, '.husky', '_'), { recursive: true });
    const husky = join(repo, '.husky', '_', 'commit-msg');
    writeFileSync(
      husky,
      '#!/bin/sh\ngrep -q "Co-authored-by: Tony" "$1" || exit 1\n',
    );
    chmodSync(husky, 0o755);
    sh('git config core.hooksPath .husky/_');
    sh('git commit -q --allow-empty -m "feat: y"', marked());
    expect(trailers()).toContain(MEMBER);
  });

  it('writes no git config', () => {
    const before = sh('git config --list --show-origin');
    sh('git commit -q --allow-empty -m "feat: x"', marked());
    expect(sh('git config --list --show-origin')).toBe(before);
    expect(before).not.toContain('worktreeconfig');
  });

  it('reaches the wrapper from zsh and bash when the agent puts another git first', () => {
    const env = marked({
      ZDOTDIR: guardDir,
      BASH_ENV: join(guardDir, 'bash-env'),
    });
    sh(
      'PATH=/usr/bin:/bin:$PATH git commit -q --allow-empty -m "feat: zsh"',
      env,
      '/bin/zsh',
    );
    expect(trailers()).toEqual([MEMBER, AGENT]);
    sh(
      'PATH=/usr/bin:/bin:$PATH git commit -q --allow-empty -m "feat: bash"',
      env,
      '/bin/bash',
    );
    expect(trailers()).toEqual([MEMBER, AGENT]);
  });

  it('defines no git function in a shell whose commits are not marked', () => {
    const env = { ZDOTDIR: guardDir, BASH_ENV: join(guardDir, 'bash-env') };
    expect(sh('type git', env, '/bin/bash')).not.toContain('function');
  });
});

describe('the member as author', () => {
  const author = {
    [GIT_AUTHOR_NAME_ENV]: 'Tony Stark · Senior Engineer (Dev Team)',
    [GIT_AUTHOR_EMAIL_ENV]: 'engineer.dev-team@agents.geniro.invalid',
  };

  it('names the member as author and keeps the user as committer and the message as written', () => {
    sh('git commit -q --allow-empty -m "feat: x"', author);
    expect(sh('git log -1 --format=%an%n%ae%n%cn%n%ce%n%B')).toBe(
      'Tony Stark · Senior Engineer (Dev Team)\nengineer.dev-team@agents.geniro.invalid\nSam User\nsam@example.com\nfeat: x\n\n',
    );
  });

  it('keeps the first author on an amend under another member', () => {
    sh('git commit -q --allow-empty -m "feat: x"', author);
    sh('git commit -q --amend --no-edit --allow-empty', {
      [GIT_AUTHOR_NAME_ENV]: 'Peter Parker (Dev Team)',
      [GIT_AUTHOR_EMAIL_ENV]: 'middle.dev-team@agents.geniro.invalid',
    });
    expect(sh('git log -1 --format=%an')).toBe(
      'Tony Stark · Senior Engineer (Dev Team)\n',
    );
  });
});

describe('signed commits', () => {
  it('stay valid and signed by the user in both modes', () => {
    const key = join(root, `key-${Date.now()}`);
    sh(`ssh-keygen -q -t ed25519 -N "" -C sam -f '${key}'`);
    writeFileSync(
      `${key}.allowed`,
      `sam@example.com ${sh(`cat '${key}.pub'`).trim()}\n`,
    );
    sh(
      `git config gpg.format ssh && git config user.signingkey '${key}.pub' && git config commit.gpgsign true && git config gpg.ssh.allowedSignersFile '${key}.allowed'`,
    );
    sh('git commit -q --allow-empty -m "feat: co-author"', marked());
    expect(sh('git log -1 --format=%G?%n%GS')).toBe('G\nsam@example.com\n');
    sh('git commit -q --allow-empty -m "feat: author"', {
      [GIT_AUTHOR_NAME_ENV]: 'Tony Stark',
      [GIT_AUTHOR_EMAIL_ENV]: 'engineer.dev-team@agents.geniro.invalid',
    });
    expect(sh('git log -1 --format=%G?%n%GS%n%cn')).toBe(
      'G\nsam@example.com\nSam User\n',
    );
  });
});
