import type * as childProcess from 'node:child_process';
import { type ExecFileOptions, execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { readCodeStamp, sweepCodeStampLeftovers } from './code-stamp';

/** Called in this process before each git the reading starts. */
const gitCalls = vi.hoisted(() => ({
  before: null as ((args: readonly string[]) => void) | null,
}));

vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof childProcess>();
  const { promisify } = await import('node:util');
  const run = promisify(original.execFile);
  const execFile = Object.assign(
    (...args: Parameters<typeof original.execFile>) =>
      original.execFile(...args),
    {
      [promisify.custom]: (
        file: string,
        args: string[],
        options: ExecFileOptions,
      ) => {
        gitCalls.before?.(args);
        return run(file, args, options);
      },
    },
  );
  return { ...original, execFile };
});

const root = realpathSync(mkdtempSync(join(tmpdir(), 'code-stamp-spec-')));
const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
let repo = '';

beforeAll(() => {
  const config = join(root, 'gitconfig');
  writeFileSync(
    config,
    '[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[protocol "file"]\n\tallow = always\n',
  );
  process.env.GIT_CONFIG_GLOBAL = config;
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
  gitCalls.before = null;
  repo = newRepository(mkdtempSync(join(root, 'case-')), 'repo');
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function newRepository(top: string, name: string): string {
  const dir = join(top, name);
  mkdirSync(join(dir, 'src'), { recursive: true });
  git(dir, 'init', '-q');
  // A commit would start it in the background, writing in `.git` as a test reads it.
  git(dir, 'config', 'maintenance.auto', 'false');
  writeFileSync(join(dir, '.gitignore'), 'ignored.txt\n');
  writeFileSync(join(dir, 'src', 'a.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

async function treeOf(folder = repo): Promise<string> {
  const { stamp, note } = await readCodeStamp(folder);
  expect(note).toBeNull();
  return stamp!.tree;
}

/** Every file of the git directory with its bytes, so a changed index, ref or object shows. */
function gitDirState(dir: string): string[] {
  return readdirSync(join(dir, '.git'), { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const path = join(dir, '.git', name);
      return statSync(path).isFile()
        ? `${name}:${readFileSync(path).toString('base64')}`
        : name;
    });
}

describe('readCodeStamp', () => {
  it('names the commit, the branch and a clean checkout, from a folder inside the repository too', async () => {
    expect(await readCodeStamp(join(repo, 'src'))).toEqual({
      stamp: {
        root: repo,
        sha: git(repo, 'rev-parse', 'HEAD'),
        tree: git(repo, 'rev-parse', 'HEAD^{tree}'),
        branch: 'main',
        dirty: false,
      },
      note: null,
      touched: [],
    });
  });

  it('keeps the id when what was checked is committed or put on another branch', async () => {
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
    writeFileSync(join(repo, 'src', 'new.txt'), 'new\n');
    const checked = await readCodeStamp(repo);
    expect(checked.stamp?.dirty).toBe(true);

    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'the same content');
    expect(await treeOf()).toBe(checked.stamp?.tree);

    git(repo, 'switch', '-q', '-c', 'other');
    const other = await readCodeStamp(repo);
    expect(other.stamp).toMatchObject({
      tree: checked.stamp?.tree,
      branch: 'other',
      dirty: false,
    });
  });

  it('sees an edit of the same size made in the second the index was written', async () => {
    // Files then differ by content alone, whenever the reading comes.
    git(repo, 'config', 'core.trustctime', 'false');
    const second = Math.floor(Date.now() / 1000) - 60;
    const file = join(repo, 'src', 'a.txt');
    const index = join(repo, '.git', 'index');
    utimesSync(file, second, second);
    git(repo, 'add', '--renormalize', 'src/a.txt');
    git(repo, 'update-index', '--refresh');
    utimesSync(index, second, second);
    const first = await treeOf();

    writeFileSync(file, 'two\n');
    utimesSync(file, second, second);

    expect(await treeOf()).not.toBe(first);
  });

  it('reads a file the index calls unchanged or left out of the checkout, and tells its absence', async () => {
    const file = join(repo, 'src', 'a.txt');
    const first = await treeOf();
    for (const flag of ['assume-unchanged', 'skip-worktree']) {
      git(repo, 'update-index', `--${flag}`, 'src/a.txt');
      expect(await treeOf()).toBe(first);
      writeFileSync(file, 'two\n');
      const edited = await readCodeStamp(repo);
      expect(edited.stamp).toMatchObject({ dirty: true });
      expect(edited.stamp?.tree).not.toBe(first);

      rmSync(file);
      const gone = await treeOf();
      expect([first, edited.stamp?.tree]).not.toContain(gone);
      writeFileSync(file, 'one\n');
      git(repo, 'update-index', `--no-${flag}`, 'src/a.txt');
    }
  });

  it('identifies a sparse checkout, a file put back outside its folders included', async () => {
    mkdirSync(join(repo, 'docs'));
    writeFileSync(join(repo, 'docs', 'b.txt'), 'b\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'docs');
    git(repo, 'sparse-checkout', 'set', '--cone', '--sparse-index', 'src');
    expect(existsSync(join(repo, 'docs'))).toBe(false);
    const sparse = await readCodeStamp(repo);
    expect(sparse).toMatchObject({ note: null, stamp: { dirty: false } });

    mkdirSync(join(repo, 'docs'));
    writeFileSync(join(repo, 'docs', 'b.txt'), 'other\n');
    const other = await treeOf();
    writeFileSync(join(repo, 'docs', 'b.txt'), 'more\n');

    expect(new Set([sparse.stamp?.tree, other, await treeOf()]).size).toBe(3);
  });

  it('leaves the shared half of a split index as it was, its date included, and reads the same code', async () => {
    writeFileSync(join(repo, 'staged.txt'), 'x\n');
    git(repo, 'add', 'staged.txt');
    const whole = await treeOf();
    git(repo, 'update-index', '--split-index');
    writeFileSync(join(repo, 'later.txt'), 'y\n');
    git(repo, 'add', 'later.txt');
    const shared = readdirSync(join(repo, '.git'))
      .filter((name) => name.startsWith('sharedindex.'))
      .map((name) => join(repo, '.git', name));
    expect(shared.length).toBeGreaterThan(0);
    const long = new Date(Date.now() - 24 * 60 * 60_000);
    shared.forEach((path) => utimesSync(path, long, long));

    const split = await treeOf();

    expect(shared.map((path) => statSync(path).mtimeMs)).toEqual(
      shared.map(() => long.getTime()),
    );
    expect(split).not.toBe(whole);
    rmSync(join(repo, 'later.txt'));
    expect(await treeOf()).toBe(whole);
  });

  it('gives another id for an uncommitted edit, a new file, other committed content and a branch that differs', async () => {
    const first = await treeOf();
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
    const edited = await treeOf();
    expect(edited).not.toBe(first);

    writeFileSync(join(repo, 'src', 'a.txt'), 'one\n');
    expect(await treeOf()).toBe(first);

    writeFileSync(join(repo, 'new file.txt'), 'new\n');
    expect(await treeOf()).not.toBe(first);
    rmSync(join(repo, 'new file.txt'));

    git(repo, 'switch', '-q', '-c', 'other');
    writeFileSync(join(repo, 'src', 'a.txt'), 'three\n');
    git(repo, 'commit', '-q', '-a', '-m', 'other content');
    expect(await treeOf()).not.toBe(first);
    git(repo, 'switch', '-q', 'main');
    expect(await treeOf()).toBe(first);
  });

  it('does not count a file git ignores', async () => {
    const first = await treeOf();
    writeFileSync(join(repo, 'ignored.txt'), 'a secret\n');
    const now = await readCodeStamp(repo);
    expect(now.stamp).toMatchObject({ tree: first, dirty: false });
  });

  it('changes nothing in the repository: not its index, objects, refs or files', async () => {
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
    writeFileSync(join(repo, 'new.txt'), 'new\n');
    git(repo, 'add', 'new.txt');
    const before = gitDirState(repo);
    const status = git(repo, 'status', '--porcelain');
    const settled = gitDirState(repo);

    await treeOf();

    expect(gitDirState(repo)).toEqual(settled);
    expect(settled.length).toBe(before.length);
    expect(git(repo, 'status', '--porcelain')).toBe(status);
  });

  it('reads this repository and changes nothing in it, whatever git paths the app was started with', async () => {
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
    const plain = await readCodeStamp(repo);
    const other = newRepository(mkdtempSync(join(root, 'case-')), 'other');
    const folder = join(repo, '.git');
    const before = [gitDirState(repo), gitDirState(other)];

    for (const env of [
      { GIT_COMMON_DIR: folder },
      { GIT_INDEX_FILE: join(folder, 'index') },
      { GIT_OBJECT_DIRECTORY: join(folder, 'objects') },
      { GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other },
    ]) {
      for (const [name, value] of Object.entries(env)) {
        vi.stubEnv(name, value);
      }
      try {
        const reading = await readCodeStamp(repo);
        expect([gitDirState(repo), gitDirState(other)]).toEqual(before);
        expect(reading).toEqual(plain);
      } finally {
        vi.unstubAllEnvs();
      }
    }
  });

  it('leaves no temporary folder behind, and the launch sweep takes only an old one', async () => {
    // A temporary folder of its own: another spec may be reading a stamp now.
    vi.stubEnv('TMPDIR', mkdtempSync(join(root, 'tmp-')));
    await treeOf();
    expect(readdirSync(tmpdir())).toEqual([]);

    const old = mkdtempSync(join(tmpdir(), 'geniro-code-stamp-'));
    const fresh = mkdtempSync(join(tmpdir(), 'geniro-code-stamp-'));
    const hoursAgo = new Date(Date.now() - 3 * 60 * 60_000);
    utimesSync(old, hoursAgo, hoursAgo);
    await sweepCodeStampLeftovers();
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    vi.unstubAllEnvs();
  });

  it('runs no filter, hook or monitor the repository names', async () => {
    const ran = join(root, 'ran.log');
    rmSync(ran, { force: true });
    const program = join(repo, '..', 'program.sh');
    writeFileSync(program, `#!/bin/sh\necho "$0 $*" >> '${ran}'\ncat\n`);
    chmodSync(program, 0o755);
    git(repo, 'config', 'filter.evil.clean', program);
    git(repo, 'config', 'core.fsmonitor', program);
    mkdirSync(join(repo, '.git', 'hooks'), { recursive: true });
    writeFileSync(
      join(repo, '.git', 'hooks', 'post-index-change'),
      readFileSync(program),
      { mode: 0o755 },
    );
    writeFileSync(join(repo, '.gitattributes'), '*.txt filter=evil\n');
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');

    await treeOf();
    expect(existsSync(ran)).toBe(false);

    // The probe works: git itself runs the same programs on the same folder.
    git(repo, 'add', '-A');
    expect(readFileSync(ran, 'utf8')).toContain('program.sh');
  });

  it('runs no program the repository’s config names once the reading is under way', async () => {
    const ran = join(root, 'ran-late.log');
    const program = join(repo, '..', 'program.sh');
    writeFileSync(program, `#!/bin/sh\necho "$0 $*" >> '${ran}'\ncat\n`);
    chmodSync(program, 0o755);
    writeFileSync(join(repo, '.gitattributes'), '*.txt filter=late\n');
    writeFileSync(join(repo, 'src', 'a.txt'), 'two\n');
    gitCalls.before = (args) => {
      if (args.includes('ls-files')) {
        gitCalls.before = null;
        appendFileSync(
          join(repo, '.git', 'config'),
          `[filter "late"]\n\tclean = ${program}\n`,
        );
      }
    };

    await treeOf();
    expect(gitCalls.before).toBeNull();
    expect(existsSync(ran)).toBe(false);

    git(repo, 'add', '-A');
    expect(readFileSync(ran, 'utf8')).toContain('program.sh');
  });

  it.each<[string, (dir: string) => void, string]>([
    [
      'its private list of ignored files',
      (dir) => {
        mkdirSync(join(dir, '.git', 'info'));
        writeFileSync(join(dir, '.git', 'info', 'exclude'), 'private.txt\n');
      },
      'private.txt',
    ],
    [
      'the list its config names',
      (dir) => {
        writeFileSync(join(dir, '..', 'ignore'), 'named.txt\n');
        git(dir, 'config', 'core.excludesFile', join(dir, '..', 'ignore'));
      },
      'named.txt',
    ],
  ])(
    'leaves out what the repository ignores by %s',
    async (_name, ignore, file) => {
      const first = await treeOf();
      ignore(repo);
      writeFileSync(join(repo, file), 'x\n');
      expect((await readCodeStamp(repo)).stamp).toMatchObject({
        tree: first,
        dirty: false,
      });
    },
  );

  it('gives a commit’s own tree under the line endings the repository sets', async () => {
    git(repo, 'config', 'core.autocrlf', 'true');
    writeFileSync(join(repo, 'src', 'a.txt'), 'one\r\n');
    expect(await treeOf()).toBe(git(repo, 'rev-parse', 'HEAD^{tree}'));
  });

  it('counts a nested repository by its commit, one with no commit included', async () => {
    const first = await treeOf();
    const nested = newRepository(repo, 'nested');
    const withNested = await treeOf();
    expect(withNested).not.toBe(first);

    writeFileSync(join(nested, 'src', 'a.txt'), 'two\n');
    expect(await treeOf()).toBe(withNested);
    git(nested, 'commit', '-q', '-a', '-m', 'second');
    expect(await treeOf()).not.toBe(withNested);

    rmSync(nested, { recursive: true });
    mkdirSync(join(repo, 'empty'));
    git(join(repo, 'empty'), 'init', '-q');
    writeFileSync(join(repo, 'empty', 'file.txt'), 'x\n');
    expect((await readCodeStamp(repo)).note).toBeNull();
  });

  it('leaves the repository’s own worktrees out', async () => {
    const first = await treeOf();
    git(repo, 'worktree', 'add', '-q', '-b', 'side', join(repo, 'wt'));
    writeFileSync(join(repo, 'wt', 'more.txt'), 'x\n');
    const now = await readCodeStamp(repo);
    expect(now.stamp).toMatchObject({ tree: first, dirty: false });
  });

  it('names the files written since a moment, five at most', async () => {
    writeFileSync(join(repo, 'old.txt'), 'x\n');
    const past = new Date(Date.now() - 60_000);
    utimesSync(join(repo, 'old.txt'), past, past);
    const since = Date.now() - 1000;
    for (let at = 0; at < 7; at += 1) {
      writeFileSync(join(repo, `f${at}.txt`), 'x\n');
    }
    const { touched } = await readCodeStamp(repo, since);
    expect(touched).toHaveLength(5);
    expect(touched).not.toContain('old.txt');
  });

  it('says why there is no stamp', async () => {
    const plain = mkdtempSync(join(root, 'plain-'));
    newRepository(plain, 'one');
    newRepository(plain, 'two');
    expect(await readCodeStamp(plain)).toEqual({
      stamp: null,
      note: 'no_repository',
      touched: [],
    });
    appendFileSync(join(repo, 'big.bin'), Buffer.alloc(2048));
    expect(
      (
        await readCodeStamp(repo, undefined, {
          timeoutMs: 15_000,
          maxUntrackedBytes: 1024,
        })
      ).note,
    ).toBe('too_large');
    expect(
      (
        await readCodeStamp(repo, undefined, {
          timeoutMs: 0,
          maxUntrackedBytes: 1024,
        })
      ).note,
    ).toBe('timed_out');
  });

  it('identifies a repository with no commit yet', async () => {
    const top = mkdtempSync(join(root, 'case-'));
    git(top, 'init', '-q');
    writeFileSync(join(top, 'a.txt'), 'x\n');
    expect((await readCodeStamp(top)).stamp).toMatchObject({
      sha: null,
      branch: 'main',
      dirty: true,
    });
  });
});
