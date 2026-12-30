import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { readWithTexts } from './__tests__/git-changes-repo';
import { readCodeStamp } from './code-stamp';
import {
  readChangesBase,
  readChangesSince,
  readChangesTotals,
  readChangeTexts,
  readLinkedWorktrees,
} from './git-changes';
import { readCommits } from './git-commits';
import {
  countChangedFiles,
  readGitHead,
  readGitInfo,
  readGitStamp,
} from './git-info';
import { readSafeConfig } from './git-safe-config';
import { readFileLines } from './read-file-lines';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'git-safe-config-')));
const previousGlobal = process.env.GIT_CONFIG_GLOBAL;

let top = '';
let repo = '';
let base = '';

beforeAll(() => {
  const globalConfig = join(root, 'gitconfig');
  writeFileSync(
    globalConfig,
    '[user]\n\tname = Test\n\temail = test@example.com\n' +
      '[init]\n\tdefaultBranch = main\n' +
      '[protocol "file"]\n\tallow = always\n',
  );
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
});

afterAll(() => {
  if (previousGlobal === undefined) {
    delete process.env.GIT_CONFIG_GLOBAL;
  } else {
    process.env.GIT_CONFIG_GLOBAL = previousGlobal;
  }
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  top = mkdtempSync(join(root, 'case-'));
  repo = makeRepository('repo');
  base = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
  git(repo, 'commit', '-q', '-a', '-m', 'second');
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function gitWhateverItAnswers(cwd: string, ...args: string[]): void {
  try {
    git(cwd, ...args);
  } catch {
    return;
  }
}

function makeRepository(name: string): string {
  const dir = join(top, name);
  mkdirSync(join(dir, 'src'), { recursive: true });
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'src', 'a.txt'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

/** A program that leaves a mark each time it runs, and that mark. */
function markedProgram(): { program: string; marker: string } {
  const marker = join(top, 'ran');
  const program = join(top, 'program.sh');
  writeFileSync(program, `#!/bin/sh\n: > '${marker}'\nexit 1\n`, {
    mode: 0o755,
  });
  return { program, marker };
}

let touches = 0;
/** Moves a file's time, so the next read has something to refresh. */
function touch(dir: string): void {
  touches += 1;
  const moved = new Date(Date.UTC(2001, 0, touches));
  utimesSync(join(dir, 'src', 'a.txt'), moved, moved);
}

const READERS: Record<string, (dir: string) => Promise<unknown>> = {
  readGitInfo,
  readGitStamp,
  readGitHead,
  readCodeStamp,
  countChangedFiles,
  readLinkedWorktrees: (dir) => readLinkedWorktrees(dir),
  readChangesSince: (dir) => readChangesSince(dir, base),
  readChangesBase: (dir) => readChangesBase(dir, base),
  readChangeTexts: (dir) =>
    readChangeTexts({
      dir,
      base,
      files: [{ path: 'src/a.txt', oldPath: null, status: 'modified' }],
    }),
  readChangesTotals: (dir) => readChangesTotals(dir, base),
  readCommits: (dir) => readCommits(dir, base),
  readFileLines: (dir) =>
    readFileLines({
      dir,
      path: 'src/a.txt',
      at: { sha: base },
      from: 1,
      to: 1,
    }),
};

/** The readers that ran the marked program, each asked of a freshly touched tree. */
async function readersThatRan(marker: string): Promise<string[]> {
  const ran: string[] = [];
  for (const [name, read] of Object.entries(READERS)) {
    touch(repo);
    rmSync(marker, { force: true });
    await read(repo);
    if (existsSync(marker)) {
      ran.push(name);
    }
  }
  return ran;
}

describe('a folder being read runs no program its own git config names', () => {
  it('checks no signature through the repository’s program', async () => {
    const { program, marker } = markedProgram();
    const signed = readFileSync(
      join(repo, '.git', 'refs', 'heads', 'main'),
      'utf8',
    ).trim();
    const commit = git(repo, 'cat-file', 'commit', signed).replace(
      /\n\n/,
      '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQ==\n -----END PGP SIGNATURE-----\n\n',
    );
    const sha = execFileSync(
      'git',
      ['hash-object', '-t', 'commit', '-w', '--stdin'],
      { cwd: repo, input: `${commit}\n`, encoding: 'utf8' },
    ).trim();
    git(repo, 'update-ref', 'refs/heads/main', sha);
    git(repo, 'config', 'gpg.program', program);
    git(repo, 'config', 'log.showSignature', 'true');
    gitWhateverItAnswers(repo, 'log', '-1');
    expect(existsSync(marker)).toBe(true);

    expect(await readersThatRan(marker)).toEqual([]);
    expect((await readCommits(repo, base)).commits).toHaveLength(1);
  });

  it('does not diff inside a submodule under the submodule’s own config', async () => {
    const { program, marker } = markedProgram();
    const source = makeRepository('source');
    git(repo, 'submodule', 'add', '-q', source, 'sub');
    git(repo, 'commit', '-q', '-m', 'add the submodule');
    base = git(repo, 'rev-parse', 'HEAD');
    const sub = join(repo, 'sub');
    writeFileSync(join(sub, 'src', 'a.txt'), 'three\n');
    git(sub, 'commit', '-q', '-a', '-m', 'inside');
    git(repo, 'commit', '-q', '-a', '-m', 'move the submodule');
    git(sub, 'config', 'diff.external', program);
    git(repo, 'config', 'diff.submodule', 'diff');
    gitWhateverItAnswers(repo, 'diff', '--no-ext-diff', base);
    expect(existsSync(marker)).toBe(true);

    expect(await readersThatRan(marker)).toEqual([]);
    const { changes } = await readWithTexts(repo, base);
    expect(changes).toMatchObject([
      { path: 'sub', diff: expect.stringContaining('Subproject commit') },
    ]);
  });

  it('stamps a submodule’s files without running the submodule’s own filter', async () => {
    const { program, marker } = markedProgram();
    const source = makeRepository('source');
    git(repo, 'submodule', 'add', '-q', source, 'sub');
    git(repo, 'commit', '-q', '-m', 'add the submodule');
    const sub = join(repo, 'sub');
    git(sub, 'config', 'filter.evil.clean', program);
    git(sub, 'config', 'filter.evil.process', program);
    writeFileSync(join(sub, '.gitattributes'), '* filter=evil\n');
    // The same size as before, so git has to read the content to compare it.
    writeFileSync(join(sub, 'src', 'a.txt'), 'six\n');
    gitWhateverItAnswers(repo, 'status', '--porcelain');
    expect(existsSync(marker)).toBe(true);

    expect(await readersThatRan(marker)).toEqual([]);
  });

  it.each([
    ['core.sshCommand', 'ssh://host.invalid/r', (p: string) => p],
    ['core.gitProxy', 'git://host.invalid/r', (p: string) => p],
    ['remote.origin.uploadpack', '.', (p: string) => p],
    ['remote.origin.url', '.', (p: string) => `ext::${p} x`],
  ])(
    'fetches nothing for an object the repository lacks, so %s never runs',
    async (key, url, value) => {
      const { program, marker } = markedProgram();
      const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
      rmSync(join(repo, '.git', 'objects', tree.slice(0, 2), tree.slice(2)));
      git(repo, 'config', 'core.repositoryformatversion', '1');
      git(repo, 'config', 'extensions.partialClone', 'origin');
      git(repo, 'config', 'remote.origin.promisor', 'true');
      git(repo, 'config', 'protocol.ext.allow', 'always');
      git(repo, 'config', 'remote.origin.url', url);
      git(repo, 'config', key, value(program));
      gitWhateverItAnswers(repo, 'status', '--porcelain');
      expect(existsSync(marker)).toBe(true);

      expect(await readersThatRan(marker)).toEqual([]);
    },
  );

  it('turns off a hook the repository writes in its config', async () => {
    const { program, marker } = markedProgram();
    git(repo, 'config', 'hook.a.b.event', 'post-index-change');
    git(repo, 'config', 'hook.a.b.command', program);

    expect(await readersThatRan(marker)).toEqual([]);
    // Git before 2.54 has no such hooks and passes the line above without this.
    expect(await readSafeConfig(repo)).toContain('hook.a.b.enabled=false');
  });

  it('reads no repository whose hook name `-c` cannot address', async () => {
    git(repo, 'config', 'hook.a=b.event', 'post-index-change');

    expect(await readSafeConfig(repo)).toBeNull();
  });

  it('takes a git directory committed as plain files for an ordinary folder', async () => {
    const origin = makeRepository('origin');
    const embedded = join(origin, 'packages', 'tool');
    mkdirSync(join(origin, 'packages'));
    cpSync(join(repo, '.git'), embedded, { recursive: true });
    writeFileSync(join(embedded, 'refs', 'keep'), '');
    git(embedded, 'config', '--file', 'config', 'core.worktree', '.');
    git(origin, 'add', '-f', '.');
    git(origin, 'commit', '-q', '-m', 'vendor a tool');
    const clone = join(top, 'clone');
    git(top, 'clone', '-q', origin, clone);
    const opened = join(clone, 'packages', 'tool');
    expect(git(opened, 'rev-parse', '--is-inside-work-tree')).toBe('true');

    expect((await readGitInfo(opened)).isRepo).toBe(false);
    expect(await readGitHead(opened)).toBeNull();
    expect(await readGitInfo(clone)).toMatchObject({
      isRepo: true,
      branch: 'main',
      dirty: false,
    });
  });
});

describe('repositories that read as they always did', () => {
  it('reads a worktree of a bare repository', async () => {
    const bare = join(top, 'project.git');
    git(top, 'clone', '-q', '--bare', repo, bare);
    const tree = join(top, 'tree');
    git(bare, 'worktree', 'add', '-q', '-b', 'work', tree);
    writeFileSync(join(tree, 'src', 'a.txt'), 'three\n');

    expect(await readGitInfo(tree)).toMatchObject({
      isRepo: true,
      branch: 'work',
      dirty: true,
    });
    expect((await readChangesSince(tree, base)).changes).toMatchObject([
      { path: 'src/a.txt', added: 1, removed: 1 },
    ]);
  });

  it('reads a checkout whose `.git` file points at a bare repository beside it', async () => {
    const project = join(top, 'project');
    mkdirSync(project);
    git(top, 'clone', '-q', '--bare', repo, join(project, '.bare'));
    writeFileSync(join(project, '.git'), 'gitdir: ./.bare\n');
    git(project, 'config', 'core.bare', 'false');

    expect(await readGitInfo(project)).toMatchObject({
      isRepo: true,
      branch: 'main',
    });
  });

  it('reads a partial clone, and names the files whose old text was never fetched', async () => {
    const first = base;
    writeFileSync(join(repo, 'src', 'a.txt'), 'three\n');
    git(repo, 'commit', '-q', '-a', '-m', 'third');
    const skipped = git(repo, 'rev-parse', 'HEAD~1');
    git(repo, 'config', 'uploadpack.allowFilter', 'true');
    const clone = join(top, 'partial');
    git(top, 'clone', '-q', '--filter=blob:none', `file://${repo}`, clone);
    const head = git(clone, 'rev-parse', 'HEAD');
    writeFileSync(join(clone, 'src', 'a.txt'), 'four\n');

    expect(await readGitInfo(clone)).toMatchObject({
      isRepo: true,
      dirty: true,
    });
    expect((await readCommits(clone, first)).commits).toHaveLength(2);
    expect((await readChangesSince(clone, head)).changes).toMatchObject([
      { path: 'src/a.txt', added: 1, removed: 1 },
    ]);
    git(clone, 'checkout', '-q', '--', '.');
    git(clone, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(await readWithTexts(clone, skipped)).toMatchObject({
      unavailableReason: null,
      changes: [{ path: 'src/a.txt', diff: null }],
    });
  });
});
