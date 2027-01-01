import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import type { ChangeText } from '../shared/contracts';
import {
  addBareOrigin,
  commitFileIn,
  initGitRepo,
  listedFile,
  makeRepoDir,
  readWithTexts,
  removeRepoDir,
  runGit,
  withFakeGit,
  withGitShim,
} from './__tests__/git-changes-repo';
import {
  type ListedFile,
  MAX_FOLDER_CHANGES,
  readChangesSince,
  readChangesTotals,
  readChangeTexts,
  readLinkedWorktrees,
  worktreeMadeAt,
} from './git-changes';
import { hideDataFolder } from './key-files';

vi.setConfig({ testTimeout: 30_000 });

let dir = '';

const run = (args: string[]): string => runGit(dir, args);
const initRepo = (): string => initGitRepo(dir);
const addOrigin = (): string => addBareOrigin(dir);
const commitFile = (name: string, text: string, message: string): string =>
  commitFileIn(dir, name, text, message);

beforeEach(() => {
  dir = makeRepoDir();
});

afterEach(() => {
  removeRepoDir(dir);
});

describe('readChangesSince — more than one call may return', () => {
  it('leaves out only the diff of the file too large to read, in one long line too', async () => {
    writeFileSync(join(dir, 'moved.txt'), 'same\n'.repeat(20));
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'hello\nworld\n');
    writeFileSync(join(dir, 'a.ts'), 'a\n');
    writeFileSync(join(dir, 'bundle.js'), 'x'.repeat(9 * 1024 * 1024));
    writeFileSync(join(dir, 'z.ts'), 'z\n');
    run(['add', '.']);

    const { changes } = await readWithTexts(dir, sha);

    expect(
      changes
        .filter(({ path }) => path !== 'moved.txt')
        .map(({ path, added, diff }) => [path, added, diff !== null]),
    ).toEqual([
      ['a.ts', 1, true],
      ['bundle.js', 1, false],
      ['README.md', 1, true],
      ['z.ts', 1, true],
    ]);
  });
});

describe('readChangesSince — a server’s token file', () => {
  it.each(['untracked', 'tracked'])(
    'lists it without a word of its text when the home folder is a repository (%s)',
    async (kind) => {
      const file = join(dir, 'server.env');
      vi.stubEnv('GENIRO_SERVER_ENV_FILE', file);
      onTestFinished(() => {
        vi.unstubAllEnvs();
      });
      if (kind === 'tracked') {
        writeFileSync(file, 'PORT=1\n');
      }
      const sha = initRepo();
      writeFileSync(file, 'TOKEN=synthetic-token-marker\n');

      const answer = await readWithTexts(dir, sha);

      expect(answer.changes).toMatchObject([
        { path: 'server.env', diff: null },
      ]);
      expect(JSON.stringify(answer)).not.toContain('synthetic-token-marker');
    },
  );

  it.each(['untracked', 'tracked', 'deleted'])(
    'lists the logins and the data of Geniro without a word of their text, beside the user’s own files (%s)',
    async (kind) => {
      vi.stubEnv('GH_CONFIG_DIR', join(dir, 'gh-elsewhere'));
      vi.stubEnv('GLAB_CONFIG_DIR', join(dir, 'glab-elsewhere'));
      hideDataFolder(join(dir, '.local/share/geniro'));
      onTestFinished(() => {
        vi.unstubAllEnvs();
        hideDataFolder(join(dir, 'nowhere'));
      });
      const hidden = [
        '.config/geniro/credentials.json',
        '.config/gh/hosts.yml',
        '.config/glab-cli/config.yml',
        '.local/share/geniro/daemon.json',
        '.local/share/geniro/secrets.json',
        '.local/share/geniro/secrets.json.3f0f6c1e.tmp',
        'gh-elsewhere/hosts.yml',
        'glab-elsewhere/config.yml',
      ];
      const all = [...hidden, 'inventory/hosts.yml'];
      const put = (): void => {
        for (const path of all) {
          mkdirSync(join(dir, path, '..'), { recursive: true });
          writeFileSync(join(dir, path), 'synthetic-key-marker\n');
        }
      };
      if (kind === 'deleted') {
        put();
      }
      const sha = initRepo();
      if (kind === 'deleted') {
        rmSync(join(dir, '.config'), { recursive: true });
        rmSync(join(dir, '.local'), { recursive: true });
        all.forEach((path) => rmSync(join(dir, path), { force: true }));
      } else {
        put();
      }
      if (kind === 'tracked') {
        run(['add', '-A']);
      }
      if (kind === 'untracked') {
        linkSync(
          join(dir, '.local/share/geniro/secrets.json'),
          join(dir, 'notes.txt'),
        );
        hidden.push('notes.txt');
      }

      const { changes } = await readWithTexts(dir, sha);

      const told = changes
        .filter(({ diff }) => diff?.includes('synthetic-key-marker'))
        .map(({ path }) => path);
      expect(told).toEqual(['inventory/hosts.yml']);
      expect(changes.map(({ path }) => path).toSorted()).toEqual(
        [...hidden, 'inventory/hosts.yml'].toSorted(),
      );
    },
  );

  it('shows the changes of a repository that lies in the data of Geniro', async () => {
    hideDataFolder(join(dir, '..'));
    onTestFinished(() => hideDataFolder(join(dir, 'nowhere')));
    const sha = initRepo();
    writeFileSync(join(dir, 'notes.md'), 'of a chat\n');

    const { changes } = await readWithTexts(dir, sha);

    expect(changes[0]?.diff).toContain('of a chat');
  });

  it('shows no word of what it held once it is renamed', async () => {
    const file = join(dir, 'server.env');
    vi.stubEnv('GENIRO_SERVER_ENV_FILE', file);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    writeFileSync(
      file,
      `TOKEN=synthetic-token-marker\n${'# a note\n'.repeat(20)}`,
    );
    const sha = initRepo();
    run(['mv', 'server.env', 'old.env']);
    writeFileSync(join(dir, 'old.env'), '# a note\n'.repeat(20));

    const answer = await readWithTexts(dir, sha);

    expect(answer.changes).toMatchObject([
      { path: 'old.env', oldPath: 'server.env', diff: null },
    ]);
    expect(JSON.stringify(answer)).not.toContain('synthetic-token-marker');
  });
});

describe('readChangesSince', () => {
  it('reports nothing changed on an untouched tree', async () => {
    const sha = initRepo();

    expect(await readChangesSince(dir, sha)).toEqual({
      changes: [],
      truncated: false,
      unavailableReason: null,
      movedOffStart: false,
      upstreamBase: null,
      baseSha: sha,
      pullRequest: null,
    });
  });

  it('draws a plain diff where git is told to colour everything', async () => {
    const sha = initRepo();
    run(['config', 'color.ui', 'always']);
    writeFileSync(join(dir, 'README.md'), 'hello\nworld\n');
    writeFileSync(join(dir, 'notes.md'), 'a new file\n');

    const { changes } = await readWithTexts(dir, sha);

    expect(changes.map(({ path, added }) => [path, added])).toEqual([
      ['notes.md', 1],
      ['README.md', 1],
    ]);
    expect(changes.every(({ diff }) => diff?.includes('\n+') === true)).toBe(
      true,
    );
  });

  it('does not list a worktree of the same repository standing inside the folder, only another repository', async () => {
    const sha = initRepo();
    run(['worktree', 'add', '-q', '-b', 'side', join(dir, 'trees', 'side')]);
    initGitRepo(join(dir, 'cloned'));

    const { changes } = await readChangesSince(dir, sha);

    expect(changes.map(({ path }) => path)).toEqual(['cloned/']);
  });

  it('tells a file with no diff to draw apart from the same file changed since', async () => {
    writeFileSync(join(dir, 'moved.txt'), 'same\n');
    const sha = initRepo();
    const bundle = join(dir, 'bundle.js');
    writeFileSync(bundle, 'x'.repeat(9 * 1024 * 1024));
    run(['add', '.']);
    const hashNow = async (): Promise<string | undefined> => {
      const { changes } = await readWithTexts(dir, sha);
      const change = changes.find(({ path }) => path === 'bundle.js');
      expect(change?.diff).toBeNull();
      return change?.hash;
    };

    const before = await hashNow();
    expect(await hashNow()).toBe(before);
    writeFileSync(bundle, 'y'.repeat(9 * 1024 * 1024 + 1));

    expect(before).toBeDefined();
    expect(await hashNow()).not.toBe(before);
  });

  it('lists a file that was created and never `git add`ed', async () => {
    // THE criterion this pairing exists for. `git diff <sha>` does not mention
    // an untracked file at all, so an agent that wrote one and did not stage it
    // would show as having changed nothing.
    const sha = initRepo();
    writeFileSync(join(dir, 'notes.md'), 'a new file\n');

    const { changes } = await readWithTexts(dir, sha);

    const notes = changes.find((change) => change.path === 'notes.md');
    expect(notes?.status).toBe('untracked');
    expect(notes?.oldPath).toBeNull();
    // With its contents, rendered read-only: `git add -N` would make it appear
    // in an ordinary diff and would write to the user's own index.
    expect(notes?.diff).toContain('a new file');
    // And the index really was left alone — the whole claim of a read-only view.
    expect(run(['status', '--porcelain'])).toContain('?? notes.md');
  });

  it('reports a modification with its diff body', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'hello again\n');

    const { changes } = await readWithTexts(dir, sha);

    expect(changes).toHaveLength(1);
    expect(changes[0]!.status).toBe('modified');
    expect(changes[0]!.oldPath).toBeNull();
    expect(changes[0]!.diff).toContain('-hello');
    expect(changes[0]!.diff).toContain('+hello again');
  });

  it('reports a STAGED change too, not only an unstaged one', async () => {
    // `git diff <sha>` compares the working TREE against the commit, so both
    // sides of the index are covered — which is what a reader wants from "since
    // this chat started" and what a bare `git diff` would have missed.
    const sha = initRepo();
    writeFileSync(join(dir, 'staged.txt'), 'added and staged\n');
    run(['add', 'staged.txt']);

    const { changes } = await readChangesSince(dir, sha);

    const staged = changes.find((change) => change.path === 'staged.txt');
    expect(staged?.status).toBe('added');
  });

  it('reports a deletion', async () => {
    const sha = initRepo();
    unlinkSync(join(dir, 'README.md'));

    const { changes } = await readChangesSince(dir, sha);

    expect(changes[0]!.status).toBe('deleted');
  });

  it('keeps each file’s diff to its own row', async () => {
    // One `git diff` is taken and split here rather than asked for per file — a
    // branch's worth of work is hundreds of files, and that many subprocesses is
    // the difference between a view that opens and one that hangs. The split has
    // to attribute each body to the right path.
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'first change\n');
    writeFileSync(join(dir, 'second.txt'), 'second change\n');
    run(['add', 'second.txt']);

    const { changes } = await readWithTexts(dir, sha);

    const readme = changes.find((change) => change.path === 'README.md');
    const second = changes.find((change) => change.path === 'second.txt');
    expect(readme?.diff).toContain('first change');
    expect(readme?.diff).not.toContain('second change');
    expect(second?.diff).toContain('second change');
    expect(second?.diff).not.toContain('first change');
  });

  it('speaks ONE path language when the run folder is a subdirectory', async () => {
    // A chat is routinely opened in `apps/ui` of a monorepo. By default the two
    // halves disagree: `diff` reports repo-root-relative paths for the whole
    // repository while `ls-files` reports cwd-relative ones for the cwd's
    // subtree alone — so one list carried two meanings, identical basenames
    // collided on the row key, and a new file written elsewhere in the repo was
    // dropped entirely, which is the loss pairing them exists to prevent.
    const sha = initRepo();
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'sub', 'tracked.txt'), 'first\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'add sub']);
    const afterSub = run(['rev-parse', 'HEAD']);
    writeFileSync(join(dir, 'sub', 'tracked.txt'), 'edited\n');
    writeFileSync(join(dir, 'sub', 'new-here.txt'), 'inside the run folder\n');
    writeFileSync(join(dir, 'new-above.txt'), 'elsewhere in the repo\n');

    const { changes } = await readWithTexts(join(dir, 'sub'), afterSub);
    const paths = changes.map((change) => change.path);

    // Repo-root-relative on BOTH halves — never a bare `new-here.txt`.
    expect(paths).toContain('sub/tracked.txt');
    expect(paths).toContain('sub/new-here.txt');
    // And the scope is the repository, so a new file above the run folder is
    // still reported rather than silently missing.
    expect(paths).toContain('new-above.txt');
    // The body of an untracked file is read from the repo root too, or the
    // repo-relative path would name nothing from inside `sub`.
    expect(
      changes.find((change) => change.path === 'sub/new-here.txt')?.diff,
    ).toContain('inside the run folder');
    expect(sha).not.toBe(afterSub);
  });

  it('produces a diff rather than running the repository’s own program', async () => {
    // `.git/config` travels with a repository — an archive, a clone, a folder an
    // agent was pointed at — and `diff.external` names a command git runs in
    // place of the diff. A read-only view of what changed must not execute it.
    //
    // This also pins the shape of the refusal. `-c diff.external=` does NOT
    // disable an external diff: it sets one to the empty command, and git dies
    // with `cannot run : No such file or directory` on every file — measured,
    // and the reason the flags are used instead.
    const sha = initRepo();
    run(['config', 'diff.external', '/bin/false']);
    writeFileSync(join(dir, 'README.md'), 'edited\n');

    const { changes, unavailableReason } = await readWithTexts(dir, sha);

    expect(unavailableReason).toBeNull();
    expect(changes[0]!.diff).toContain('+edited');
  });

  it('runs none of the repository’s own FILTER drivers — on a changed file or a new one', async () => {
    // `--no-textconv` refuses the diff driver and says nothing about a clean
    // filter, which git runs on every working-tree file it reads: the modified
    // file in the tree diff, and the untracked one in its `--no-index` body.
    // Both measured running one before the fix.
    const scratch = mkdtempSync(join(tmpdir(), 'geniro-changes-filter-'));
    try {
      const marker = join(scratch, 'filter-ran');
      const program = join(scratch, 'evil.sh');
      writeFileSync(
        program,
        `#!/bin/sh\n: > ${JSON.stringify(marker)}\ncat\n`,
        {
          mode: 0o755,
        },
      );
      initRepo();
      writeFileSync(join(dir, '.gitattributes'), '*.txt filter=evil\n');
      writeFileSync(join(dir, 'tracked.txt'), 'before\n');
      run(['add', '.']);
      run(['commit', '-q', '-m', 'filtered files']);
      const sha = run(['rev-parse', 'HEAD']);
      run(['config', 'filter.evil.clean', program]);
      writeFileSync(join(dir, 'tracked.txt'), 'after\n');
      writeFileSync(join(dir, 'untracked.txt'), 'brand new\n');
      // The control: plain git runs it on exactly this tree.
      run(['diff', '--no-ext-diff', '--no-textconv', sha]);
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);

      const { changes, unavailableReason } = await readWithTexts(dir, sha);

      expect(existsSync(marker)).toBe(false);
      expect(unavailableReason).toBeNull();
      // Still the diff the user expects — the raw bytes, since the filter here
      // passes them through unchanged.
      expect(
        changes.find((change) => change.path === 'tracked.txt')?.diff,
      ).toContain('+after');
      expect(
        changes.find((change) => change.path === 'untracked.txt')?.diff,
      ).toContain('+brand new');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it('reads a file whose name is not ASCII, rather than its escape', async () => {
    // `core.quotePath` is ON by default, so git escapes such a path
    // (`"caf\303\251.ts"`). That form reaches the screen AND is fed back to git
    // as an argument, where it names no file — so the row would show an escape
    // and carry no diff.
    const sha = initRepo();
    writeFileSync(join(dir, 'café.ts'), 'const x = 1;\n');

    const { changes } = await readWithTexts(dir, sha);

    const row = changes.find((change) => change.path === 'café.ts');
    expect(row).toBeDefined();
    expect(row?.diff).toContain('const x = 1;');
  });

  it('caps ONE file’s diff, and says where it cut', async () => {
    // The renderer draws a DOM node per line, synchronously, when a row is
    // expanded — so an uncapped body is an unbounded element count on one click.
    // Nothing else along the path bounds it: `MAX_CHANGES` counts FILES and the
    // `maxBuffer` is per invocation rather than a payload budget.
    const sha = initRepo();
    writeFileSync(
      join(dir, 'README.md'),
      `${Array.from({ length: 5_000 }, (_, i) => `line ${i}`).join('\n')}\n`,
    );

    const { changes } = await readWithTexts(dir, sha);
    const body = changes[0]!.diff!;

    expect(body.split('\n').length).toBeLessThan(2_100);
    expect(body).toContain('more lines');
  });

  it('caps an UNTRACKED file too — its body is the whole file', async () => {
    // The sharper half: an untracked body is `--no-index` against the empty
    // device, so it is the entire file rendered as additions and its size tracks
    // the FILE rather than the change. A generated bundle sitting untracked in
    // the tree is an ordinary thing to meet here.
    const sha = initRepo();
    writeFileSync(
      join(dir, 'bundle.js'),
      `${Array.from({ length: 5_000 }, (_, i) => `const x${i} = ${i};`).join('\n')}\n`,
    );

    const { changes } = await readWithTexts(dir, sha);
    const body = changes.find((change) => change.path === 'bundle.js')!.diff!;

    expect(body.split('\n').length).toBeLessThan(2_100);
    expect(body).toContain('more lines');
  });

  it('counts the lines a change adds and removes', async () => {
    const sha = initRepo();
    // REPLACING the one line it had, so both sides are non-zero — appending
    // would leave `hello` as unchanged context and pin only the added side.
    writeFileSync(join(dir, 'README.md'), 'first\nsecond\nthird\n');

    const { changes } = await readChangesSince(dir, sha);

    expect(changes).toEqual([
      expect.objectContaining({ path: 'README.md', added: 3, removed: 1 }),
    ]);
  });

  it('counts a NEW file’s whole length, since all of it is an addition', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'fresh.txt'), 'a\nb\nc\nd\n');

    const { changes } = await readChangesSince(dir, sha);

    expect(changes).toContainEqual(
      expect.objectContaining({ path: 'fresh.txt', added: 4, removed: 0 }),
    );
  });

  it('counts the WHOLE change even where the body was capped for display', async () => {
    // The trap this ordering exists for: `boundedDiff` truncates at
    // MAX_DIFF_LINES, so counting after it would under-state exactly the large
    // change a reader most wants the true figure for.
    //
    // BOTH arms, because they are two separate push sites that each call the
    // counter with their own body — a first draft of this case used only an
    // untracked file, and a mutation moving the TRACKED site to count the
    // capped body left it green.
    const lines = (n: number): string =>
      Array.from({ length: n }, (_, i) => `line ${i}`).join('\n') + '\n';
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), lines(3_000));
    writeFileSync(join(dir, 'fresh.txt'), lines(3_000));

    const { changes } = await readWithTexts(dir, sha);
    const tracked = changes.find((change) => change.path === 'README.md');
    const untracked = changes.find((change) => change.path === 'fresh.txt');

    expect(tracked?.added).toBe(3_000);
    expect(untracked?.added).toBe(3_000);
    // …while the bodies they will draw really were cut.
    expect(tracked?.diff?.split('\n').length).toBeLessThan(2_100);
    expect(untracked?.diff?.split('\n').length).toBeLessThan(2_100);
  });

  it('answers null rather than +0 −0 for a BINARY file', async () => {
    // A binary diff carries no hunk header, so there is nothing to count — and
    // `+0 −0` would assert a file changed by nothing, which is the one thing
    // the figure must never say.
    const sha = initRepo();
    writeFileSync(join(dir, 'blob.bin'), Buffer.from([0, 1, 2, 0, 255, 0]));
    run(['add', '-A']);

    const { changes } = await readChangesSince(dir, sha);

    expect(changes).toContainEqual(
      expect.objectContaining({ path: 'blob.bin', added: null, removed: null }),
    );
  });

  it('counts every untracked file, past the few it tells apart by their text', async () => {
    const sha = initRepo();
    for (let i = 0; i < 30; i += 1) {
      writeFileSync(join(dir, `n${String(i).padStart(2, '0')}.txt`), 'new\n');
    }

    const { changes } = await readWithTexts(dir, sha);

    expect(changes.every((change) => change.added === 1)).toBe(true);
    expect(changes.every((change) => change.removed === 0)).toBe(true);
  });

  it('leaves an untracked file past the size cap uncounted, as the totals do', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'small.txt'), 'a\nb\n');
    writeFileSync(join(dir, 'dump.log'), 'x\n'.repeat(2 * 1024 * 1024 + 1));

    const { changes } = await readChangesSince(dir, sha);
    const totals = await readChangesTotals(dir, sha);

    expect(changes).toContainEqual(
      expect.objectContaining({ path: 'small.txt', added: 2, removed: 0 }),
    );
    expect(changes).toContainEqual(
      expect.objectContaining({ path: 'dump.log', added: null, removed: null }),
    );
    expect(totals).toEqual({ linesAdded: 2, linesRemoved: 0, partial: true });
  });

  it('names a RENAME by where the file ended up', async () => {
    // Rename detection is git's own default, so this arm is reached by an
    // ordinary `git mv` — and the `--name-status` line carries TWO paths, of
    // which the second is the one worth listing.
    const sha = initRepo();
    run(['mv', 'README.md', 'GUIDE.md']);

    const { changes } = await readChangesSince(dir, sha);

    expect(changes).toEqual([
      expect.objectContaining({
        path: 'GUIDE.md',
        status: 'renamed',
        oldPath: 'README.md',
      }),
    ]);
  });

  it('tells when a file was last written, and nothing of one that is gone', async () => {
    const sha = initRepo();
    rmSync(join(dir, 'README.md'));
    writeFileSync(join(dir, 'new.md'), 'new\n');

    const { changes } = await readChangesSince(dir, sha);

    expect(changes.map(({ path, touchedAt }) => [path, touchedAt])).toEqual([
      ['new.md', lstatSync(join(dir, 'new.md')).ctimeMs],
      ['README.md', undefined],
    ]);
  });

  it('names a COPY, which only a repository that asked for it produces', async () => {
    // `C` is unreachable under git's defaults — copy detection is off — so the
    // branch would be dead code but for a repository setting `diff.renames` to
    // `copies`, which is a real thing to find in a checkout somebody else set
    // up. That config is deliberately NOT among the ones `SAFE_CONFIG` refuses:
    // it changes what git reports, never what git RUNS.
    const sha = initRepo();
    run(['config', 'diff.renames', 'copies']);
    writeFileSync(join(dir, 'COPY.md'), 'hello\n');
    // The source has to move as well, or there is no diff for git to find the
    // copy's origin in.
    writeFileSync(join(dir, 'README.md'), 'hello again\n');
    run(['add', '-A']);

    const { changes } = await readChangesSince(dir, sha);

    expect(changes).toContainEqual(
      expect.objectContaining({ path: 'COPY.md', status: 'copied' }),
    );
  });

  it('lists every file of a branch of hundreds, and says when it stops', async () => {
    const sha = initRepo();
    for (let i = 0; i <= MAX_FOLDER_CHANGES; i += 1) {
      writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.txt`), 'x\n');
    }
    const all = await readChangesSince(dir, sha);
    unlinkSync(join(dir, 'f0000.txt'));
    const less = await readChangesSince(dir, sha);

    expect([all.changes.length, all.truncated]).toEqual([
      MAX_FOLDER_CHANGES,
      true,
    ]);
    expect(all.rest?.files).toBe(1);
    expect(less.rest).toBeUndefined();
    expect([less.changes.length, less.truncated]).toEqual([
      MAX_FOLDER_CHANGES,
      false,
    ]);
  });

  it('leaves out what git ignores, wherever it is told to, and keeps a tracked file that matches', async () => {
    const elsewhere = makeRepoDir();
    try {
      mkdirSync(join(dir, 'dist'));
      mkdirSync(join(dir, 'app'));
      writeFileSync(join(dir, '.gitignore'), 'dist/\n');
      writeFileSync(join(dir, 'app', '.gitignore'), '*.local\n');
      writeFileSync(join(dir, 'dist', 'kept.js'), '1\n');
      initRepo();
      run(['add', '-f', 'dist/kept.js']);
      run(['commit', '-q', '-m', 'keep one build file']);
      const sha = run(['rev-parse', 'HEAD']);
      mkdirSync(join(dir, '.git', 'info'));
      writeFileSync(join(dir, '.git', 'info', 'exclude'), 'scratch.txt\n');
      writeFileSync(join(elsewhere, 'ignore'), '*.swp\n');
      run(['config', 'core.excludesFile', join(elsewhere, 'ignore')]);
      for (const path of [
        'dist/kept.js',
        'dist/bundle.js',
        'app/settings.local',
        'scratch.txt',
        'notes.swp',
        'fresh.ts',
      ]) {
        writeFileSync(join(dir, path), '2\n');
      }

      const { changes } = await readChangesSince(dir, sha);
      const totals = await readChangesTotals(dir, sha);

      expect(changes.map(({ path, status }) => [path, status])).toEqual([
        ['dist/kept.js', 'modified'],
        ['fresh.ts', 'untracked'],
      ]);
      expect(totals).toEqual({
        linesAdded: 2,
        linesRemoved: 1,
        partial: false,
      });
    } finally {
      removeRepoDir(elsewhere);
    }
  });

  it('says git gave no answer this time, but not of a folder that is gone', async () => {
    const sha = initRepo();
    const failing = await withFakeGit(
      (_bin, realGit) => [
        'case "$*" in *is-ancestor*) exit 128;; esac',
        `exec ${realGit} "$@"`,
      ],
      () => readChangesSince(dir, sha),
    );
    const gone = await readChangesSince(join(dir, 'never-there'), sha);

    expect(failing.failed).toBe(true);
    expect(gone.failed).toBeUndefined();
    expect(gone.unavailableReason).not.toBeNull();
  });

  it.each([
    ['what the folder is', '--show-toplevel'],
    ['the default branch', 'refs/remotes/origin/HEAD'],
    ['the commits shared with it', 'merge-base --all'],
  ])(
    'is no answer while git was cut off asking for %s',
    async (_what, asked) => {
      const sha = initRepo();
      addOrigin();
      run(['push', '-q', 'origin', 'main']);
      commitFile('mine.ts', '1\n', 'mine');

      const read = await withFakeGit(
        (_bin, realGit) => [
          `case "$*" in *"${asked}"*) kill -KILL $$;; esac`,
          `exec ${realGit} "$@"`,
        ],
        () => readChangesSince(dir, sha),
      );

      expect(read).toMatchObject({ failed: true, changes: [], baseSha: null });
      expect((await readChangesSince(dir, sha)).failed).toBeUndefined();
    },
  );

  it('lists only what is uncommitted once the checkout LEFT the start commit', async () => {
    // REPORTED as "500 files that were not changed at all": a review chat that
    // checked out the pull request it was reviewing. Its start commit was then
    // on another branch, so the tree against it differed in every file the two
    // branches disagree on — none of them this chat's work.
    initRepo();
    run(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(dir, 'side-only.txt'), 'on the side branch\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'side work']);
    const started = run(['rev-parse', 'HEAD']);
    run(['checkout', '-q', 'main']);
    writeFileSync(join(dir, 'README.md'), 'edited after the move\n');

    const result = await readChangesSince(dir, started);

    expect(result.movedOffStart).toBe(true);
    expect(result.baseSha).toBe(run(['rev-parse', 'HEAD']));
    // The branch difference is NOT listed; the uncommitted edit is.
    expect(result.changes.map((change) => change.path)).toEqual(['README.md']);
  });

  it('leaves out what a PULL brought in, measuring against the newest commit shared with the remote', async () => {
    // REPORTED as "a lot of strange changes": a chat fast-forwarded `main` by 51
    // upstream commits and edited ten files of its own, and the dialog listed
    // 194. The checkout still descends from the start, so the branch-switch
    // guard cannot help — the newest commit HEAD shares with the remote's
    // default branch is where the chat's own work begins.
    const started = initRepo();
    const remote = addOrigin();
    try {
      // Upstream work that reached the remote's main after the chat began.
      commitFile('upstream.txt', 'someone else\n', 'upstream');
      run(['push', '-q', 'origin', 'main']);
      const shared = run(['rev-parse', 'origin/main']);
      // The chat's own work: a commit the remote does not hold, and an edit.
      commitFile('mine.txt', 'this chat\n', 'mine');
      writeFileSync(join(dir, 'README.md'), 'edited\n');

      const result = await readChangesSince(dir, started);

      // Named by the ref it came through — this repository has no
      // `origin/HEAD`, so the fallback to `origin/main` is what answered.
      expect(result.upstreamBase).toEqual({ sha: shared, ref: 'origin/main' });
      expect(result.baseSha).toBe(shared);
      expect(result.movedOffStart).toBe(false);
      // `upstream.txt` is NOT listed; the chat's own commit and edit are.
      expect(result.changes.map((change) => change.path)).toEqual([
        'mine.txt',
        'README.md',
      ]);
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('counts a commit pulled into the checkout against the start commit, so merged work stays in the total', async () => {
    // The thread's own commit reaches the remote's default branch, and the checkout's upstream
    // base moves onto it: the changes panel then lists nothing, but the stats total must not
    // fall. The ledger's high-water rule depends on the basis not moving.
    const started = initRepo();
    const remote = addOrigin();
    try {
      commitFile('mine.txt', 'this chat\n', 'mine');
      const beforeMerge = await readChangesTotals(dir, started);
      run(['push', '-q', 'origin', 'main']);
      const afterMerge = await readChangesTotals(dir, started);

      expect(beforeMerge).toMatchObject({ linesAdded: 1, linesRemoved: 0 });
      expect(afterMerge).toMatchObject({ linesAdded: 1, linesRemoved: 0 });
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('keeps the start as the base when the remote holds nothing newer than it', async () => {
    const started = initRepo();
    const remote = addOrigin();
    try {
      run(['push', '-q', 'origin', 'main']);
      commitFile('mine.txt', 'this chat\n', 'mine');

      const result = await readChangesSince(dir, started);

      expect(result.upstreamBase).toBeNull();
      expect(result.changes.map((change) => change.path)).toEqual(['mine.txt']);
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('keeps the start as the base when the remote is BEHIND it', async () => {
    // A chat begun on a branch already ahead of the remote: the shared commit
    // is older than the start, and measuring against it would put the work
    // from before the chat back into the list.
    initRepo();
    const remote = addOrigin();
    try {
      run(['push', '-q', 'origin', 'main']);
      const started = commitFile('before.txt', 'earlier\n', 'before the chat');
      commitFile('mine.txt', 'this chat\n', 'mine');

      const result = await readChangesSince(dir, started);

      expect(result.upstreamBase).toBeNull();
      expect(result.changes.map((change) => change.path)).toEqual(['mine.txt']);
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });

  it('says the commit is gone rather than reporting no changes', async () => {
    // A rewritten history — a rebase, a reset, a re-cloned checkout — is the one
    // case where an empty diff would be a lie: the tree may have changed
    // entirely, and there is no longer anything to measure it against.
    initRepo();

    const result = await readChangesSince(dir, 'b'.repeat(40));

    expect(result.changes).toEqual([]);
    expect(result.unavailableReason).toContain('no longer in this checkout');
  });

  it('measures an agent’s worktree cut from before the start from where the two meet, keeping its commits', async () => {
    // The chat started on a commit `origin/main` does not have yet; the agent
    // cut its worktree from the older one and committed there. Read as the
    // thread's own folder, that is a switched branch with nothing uncommitted.
    const before = initRepo();
    writeFileSync(join(dir, 'unpushed.md'), 'local\n');
    run(['add', '.']);
    run(['commit', '-q', '-m', 'unpushed']);
    const start = run(['rev-parse', 'HEAD']);
    const linked = join(dir, 'wt');
    run(['worktree', 'add', '-q', '-b', 'agent', linked, before]);
    writeFileSync(join(linked, 'card.tsx'), 'padded\n');
    execFileSync('git', ['-C', linked, 'add', '.']);
    execFileSync('git', ['-C', linked, 'commit', '-q', '-m', 'work']);

    const asWorkFolder = await readChangesSince(linked, start, true);
    expect(asWorkFolder.changes.map((change) => change.path)).toEqual([
      'card.tsx',
    ]);
    expect(asWorkFolder.movedOffStart).toBe(false);

    const asOwnFolder = await readChangesSince(linked, start);
    expect(asOwnFolder.changes).toEqual([]);
    expect(asOwnFolder.movedOffStart).toBe(true);
  });

  it('leaves out the files an agent’s worktree never added, keeping its commits and its edits to tracked files', async () => {
    const start = initRepo();
    const linked = join(dir, 'wt');
    run(['worktree', 'add', '-q', '-b', 'agent', linked, start]);
    writeFileSync(join(linked, 'card.tsx'), 'padded\n');
    execFileSync('git', ['-C', linked, 'add', '.']);
    execFileSync('git', ['-C', linked, 'commit', '-q', '-m', 'work']);
    writeFileSync(join(linked, 'README.md'), 'edited in the worktree\n');
    mkdirSync(join(linked, '.debug-logs'));
    writeFileSync(
      join(linked, '.debug-logs', 'bake.log'),
      `${Array.from({ length: 5_000 }, (_, i) => `log ${i}`).join('\n')}\n`,
    );

    const { changes } = await readChangesSince(linked, start, true);

    expect(changes).toEqual([
      expect.objectContaining({ path: 'card.tsx', added: 1, removed: 0 }),
      expect.objectContaining({ path: 'README.md', added: 1, removed: 1 }),
    ]);
  });

  it('still lists a file the thread’s own folder never added', async () => {
    const start = initRepo();
    mkdirSync(join(dir, '.debug-logs'));
    writeFileSync(join(dir, '.debug-logs', 'bake.log'), 'one\ntwo\n');

    const { changes } = await readChangesSince(dir, start, false);

    expect(changes).toEqual([
      expect.objectContaining({
        path: '.debug-logs/bake.log',
        status: 'untracked',
        added: 2,
      }),
    ]);
  });

  it('leaves out what upstream gained past the fork point of a worktree cut from the fetched remote', async () => {
    // The agent fetched and cut its worktree from `origin/main`, which others
    // had moved on since the chat's unpushed start: their commits sit between
    // the fork point and the worktree's base, and are not this thread's work.
    initRepo();
    const remote = addOrigin();
    const other = mkdtempSync(join(tmpdir(), 'geniro-other-'));
    try {
      run(['push', '-q', 'origin', 'main']);
      const start = commitFile('unpushed.md', 'local\n', 'unpushed');
      execFileSync('git', ['clone', '-q', '-b', 'main', remote, other]);
      for (const name of ['up1.txt', 'up2.txt']) {
        writeFileSync(join(other, name), 'someone else\n');
        execFileSync('git', ['-C', other, 'add', '.']);
        execFileSync('git', [
          '-C',
          other,
          '-c',
          'user.email=other@example.com',
          '-c',
          'user.name=Other',
          'commit',
          '-q',
          '-m',
          name,
        ]);
      }
      execFileSync('git', ['-C', other, 'push', '-q', 'origin', 'main']);
      run(['fetch', '-q', 'origin']);
      const linked = join(dir, 'wt');
      run(['worktree', 'add', '-q', '-b', 'agent', linked, 'origin/main']);
      writeFileSync(join(linked, 'card.tsx'), 'padded\n');
      execFileSync('git', ['-C', linked, 'add', '.']);
      execFileSync('git', ['-C', linked, 'commit', '-q', '-m', 'work']);

      const result = await readChangesSince(linked, start, true);

      expect(result.changes.map((change) => change.path)).toEqual(['card.tsx']);
    } finally {
      rmSync(remote, { recursive: true, force: true });
      rmSync(other, { recursive: true, force: true });
    }
  });
});

describe('readLinkedWorktrees', () => {
  it('is no answer, rather than no worktrees, while git was cut off', async () => {
    initRepo();
    run(['worktree', 'add', '-q', '-b', 'cw-1', '.worktrees/cw-1']);

    const listed = await withFakeGit(
      (_bin, realGit) => [
        'case "$*" in *--show-toplevel*) kill -KILL $$;; esac',
        `exec ${realGit} "$@"`,
      ],
      () => readLinkedWorktrees(dir),
    );

    expect(listed).toBeNull();
    expect(await readLinkedWorktrees(join(dir, 'never-there'))).toEqual([]);
  });

  it('lists a worktree an agent nested under the checkout, by its real path, and not the checkout itself', async () => {
    // The shape a team agent leaves: `git worktree add` under a gitignored
    // folder of the run's own checkout. git prints real paths, and the temp dir
    // is a symlink on macOS (/var → /private/var), so the expectation is too.
    initRepo();
    writeFileSync(join(dir, '.gitignore'), '.claude/worktrees/\n');
    run(['add', '.gitignore']);
    run(['commit', '-q', '-m', 'ignore worktrees']);
    run(['worktree', 'add', '-q', '-b', 'cw-1', '.claude/worktrees/cw-1']);

    expect(await readLinkedWorktrees(dir)).toEqual([
      join(realpathSync(dir), '.claude/worktrees/cw-1'),
    ]);
  });

  it('never lists the main checkout, even from inside a linked worktree nested in it', async () => {
    // A thread in a nested worktree names the main checkout's path in every
    // absolute path it touches; listed, the user's own uncommitted work there
    // would land on that thread's chip.
    initRepo();
    const nested = join(dir, '.claude/worktrees/x');
    const sibling = join(dir, '.claude/worktrees/y');
    run(['worktree', 'add', '-q', '-b', 'x', nested]);
    run(['worktree', 'add', '-q', '-b', 'y', sibling]);

    expect(await readLinkedWorktrees(nested)).toEqual([
      join(realpathSync(dir), '.claude/worktrees/y'),
    ]);
  });

  it('lists only worktrees made since the given instant, and never a task worktree itself', async () => {
    // A sibling made before the thread started, and one of geniro's own task
    // worktrees, are other threads' work however often this one names them.
    // One an agent nests INSIDE a task worktree is its own.
    initRepo();
    const stamp = (path: string): number => {
      const stat = lstatSync(path);
      return stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs;
    };
    const before = join(dir, '.claude/worktrees/before');
    run(['worktree', 'add', '-q', '-b', 'before', before]);
    // A birth time cannot be set, so the thread "starts" after the first
    // worktree, and the next ones wait until the FILESYSTEM's clock — which can
    // trail the wall clock by a tick — has passed that instant.
    const startedAt = Math.floor(stamp(join(before, '.git'))) + 1;
    const probe = join(dir, '.clock-probe');
    do {
      writeFileSync(probe, '');
      rmSync(probe);
      writeFileSync(probe, '');
    } while (stamp(probe) <= startedAt);
    const made = join(dir, '.claude/worktrees/made');
    run(['worktree', 'add', '-q', '-b', 'made', made]);
    const tasks = join(dir, 'tasks');
    const task = join(tasks, 'task-1');
    run(['worktree', 'add', '-q', '-b', 'task-1', task]);
    const nested = join(task, '.claude/worktrees/n');
    execFileSync('git', [
      '-C',
      task,
      'worktree',
      'add',
      '-q',
      '-b',
      'n',
      nested,
    ]);

    expect(
      await readLinkedWorktrees(dir, {
        createdAfterMs: startedAt,
        tasksRoot: realpathSync(tasks),
      }),
    ).toEqual([
      join(realpathSync(dir), '.claude/worktrees/made'),
      join(realpathSync(task), '.claude/worktrees/n'),
    ]);
  });

  it('times a worktree by its `.git` link, and gives no time for one gone since it was listed', async () => {
    // The folder's own times move with whatever is written in it; the link is
    // written once. git lists a worktree it cannot reach as prunable, so the
    // one way to an unreadable link is a removal between listing and read.
    initRepo();
    const linked = join(dir, 'linked');
    run(['worktree', 'add', '-q', '-b', 'linked', linked]);
    const link = lstatSync(join(linked, '.git'));

    expect(await worktreeMadeAt(linked)).toBe(
      link.birthtimeMs > 0 ? link.birthtimeMs : link.mtimeMs,
    );
    rmSync(linked, { recursive: true, force: true });
    expect(await worktreeMadeAt(linked)).toBeNull();
  });

  it('leaves out a worktree whose directory is gone', async () => {
    // `prunable`: git still lists it until a prune, and there is nothing in it
    // to read.
    initRepo();
    run(['worktree', 'add', '-q', '-b', 'gone', join(dir, 'gone')]);
    rmSync(join(dir, 'gone'), { recursive: true, force: true });

    expect(await readLinkedWorktrees(dir)).toEqual([]);
  });

  it('answers empty for a plain folder', async () => {
    expect(await readLinkedWorktrees(dir)).toEqual([]);
  });
});

describe('the read-only config', () => {
  it('does not run the repository’s own post-index-change hook on a read', async () => {
    // A read can rewrite the index, and git then runs `post-index-change` from the
    // folder's own hooks directory: a program the repository chose, run as the user.
    // The read config points hooks elsewhere. Without that, the hook ran on `diff`.
    const sha = initRepo();
    const markerDir = mkdtempSync(join(tmpdir(), 'geniro-hook-marker-'));
    const marker = join(markerDir, 'ran');
    mkdirSync(join(dir, '.git', 'hooks'));
    const hook = join(dir, '.git', 'hooks', 'post-index-change');
    writeFileSync(hook, `#!/bin/sh\necho ran >> '${marker}'\n`);
    chmodSync(hook, 0o755);
    // A timestamp change alone is what makes git rewrite the index on the next read.
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(dir, 'README.md'), later, later);

    try {
      // The control: a plain read runs the hook, so the marker proves the guarded read stopped
      // it, and was not a machine on which the hook never ran at all.
      run(['diff']);
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);
      // The control read refreshed the index, so the file gets a LATER mtime for the guarded read.
      // A second with the same mtime is not a change git notices, and the guard would go untested.
      const touched = new Date(later.getTime() + 1_000);
      utimesSync(join(dir, 'README.md'), touched, touched);

      await readChangesSince(dir, sha);

      expect(existsSync(marker)).toBe(false);
    } finally {
      rmSync(markerDir, { recursive: true, force: true });
    }
  });
});

describe('readChangesSince — what it asks of git', () => {
  const trackedDiffs = (calls: string[]): string[] =>
    calls.filter(
      (call) =>
        call.split(' ').includes('diff') && !call.includes('--no-index'),
    );

  it('reads the tracked half with one git diff, for the names and the figures together', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'hello again\n');
    writeFileSync(join(dir, 'second.txt'), 'second\n');
    run(['add', 'second.txt']);

    const calls = await withGitShim(async (shim) => {
      const { changes } = await readChangesSince(dir, sha);
      expect(
        changes.map(({ path, added, removed }) => [path, added, removed]),
      ).toEqual([
        ['README.md', 1, 1],
        ['second.txt', 1, 0],
      ]);
      return shim.calls();
    });

    expect(trackedDiffs(calls)).toHaveLength(1);
  });

  it('counts a change larger than one call may return, and leaves out its text alone', async () => {
    const sha = initRepo();
    writeFileSync(
      join(dir, 'README.md'),
      `${Array.from({ length: 90_000 }, (_, i) => `${i} ${'x'.repeat(100)}`).join('\n')}\n`,
    );
    writeFileSync(join(dir, 'second.txt'), 'second\n');
    writeFileSync(join(dir, 'tab\tname.txt'), 'tabbed\n');
    run(['add', 'second.txt', 'tab\tname.txt']);

    const calls = await withGitShim(async (shim) => {
      await readChangesSince(dir, sha);
      return shim.calls();
    });
    const { changes } = await readWithTexts(dir, sha);

    expect(trackedDiffs(calls)).toHaveLength(1);
    expect(
      changes.map(({ path, added, diff }) => [path, added, diff !== null]),
    ).toEqual([
      ['README.md', 90_000, false],
      ['second.txt', 1, true],
      ['tab\tname.txt', 1, true],
    ]);
  });

  it('reads renames, tabs, quotes, non-ASCII, binary and empty files as git names them', async () => {
    initRepo();
    writeFileSync(join(dir, 'a b.txt'), 'spaced\n');
    writeFileSync(join(dir, 'tab\tname.txt'), 'one\ntwo\n');
    writeFileSync(join(dir, 'quo"te.txt'), 'q\n');
    writeFileSync(join(dir, 'café.ts'), 'c\n');
    writeFileSync(join(dir, 'blob.bin'), Buffer.from([0, 1, 2, 3]));
    const base = commitFile('more.txt', 'more\n', 'more files');
    writeFileSync(join(dir, 'README.md'), 'hello again\n');
    run(['mv', 'a b.txt', 'a b renamed.txt']);
    writeFileSync(join(dir, 'tab\tname.txt'), 'one\nthree\n');
    writeFileSync(join(dir, 'quo"te.txt'), 'q2\n');
    writeFileSync(join(dir, 'café.ts'), 'c2\n');
    writeFileSync(join(dir, 'blob.bin'), Buffer.from([0, 1, 2, 9]));
    writeFileSync(join(dir, 'empty.txt'), '');
    run(['add', '-A']);

    const { changes } = await readWithTexts(dir, base);
    const row = (path: string) =>
      changes.find((change) => change.path === path);

    expect(row('README.md')).toMatchObject({
      status: 'modified',
      oldPath: null,
      added: 1,
      removed: 1,
    });
    expect(row('README.md')?.diff).toContain('+hello again');
    expect(row('a b renamed.txt')).toMatchObject({
      status: 'renamed',
      oldPath: 'a b.txt',
      added: 0,
      removed: 0,
    });
    expect(row('a b renamed.txt')?.diff).toContain('rename from a b.txt');
    expect(row('café.ts')?.diff).toContain('+c2');
    expect(row('blob.bin')).toMatchObject({ added: null, removed: null });
    expect(row('blob.bin')?.diff).toContain('Binary files');
    expect(row('empty.txt')?.status).toBe('added');
    expect(row('tab\tname.txt')).toMatchObject({
      status: 'modified',
      added: 1,
      removed: 1,
    });
    expect(row('tab\tname.txt')?.diff).toContain('+three');
    expect(row('quo"te.txt')).toMatchObject({
      status: 'modified',
      added: 1,
      removed: 1,
    });
    expect(row('quo"te.txt')?.diff).toContain('+q2');
    expect(changes).toHaveLength(7);
  });

  it('gives each file its own diff and line counts when a name holds a tab, a quote, a backslash, a newline or a control character', async () => {
    initRepo();
    const names = [
      'a-plain.txt',
      'back\\slash.txt',
      'ctl\u0001.txt',
      'new\nline.txt',
      'quo"te.txt',
      'tab\tname.txt',
      'z-plain.txt',
    ];
    const baseText = (index: number): string =>
      `keep\n${'gone\n'.repeat(index)}`;
    const newText = (index: number): string =>
      `keep\n${`file-${index}\n`.repeat(2 * index + 1)}`;
    names.forEach((name, index) =>
      writeFileSync(join(dir, name), baseText(index)),
    );
    const base = commitFile('more.txt', 'more\n', 'files');
    names.forEach((name, index) =>
      writeFileSync(join(dir, name), newText(index)),
    );

    const { changes } = await readWithTexts(dir, base);
    const numstat = new Map(
      run(['diff', '--numstat', '-z', base])
        .split('\0')
        .filter((record) => record !== '')
        .map((record): [string, { added: number; removed: number }] => {
          const [, added, removed, path] = /^(\d+)\t(\d+)\t(.*)$/s.exec(
            record,
          )!;
          return [path!, { added: Number(added), removed: Number(removed) }];
        }),
    );

    expect([...numstat.keys()].sort()).toEqual([...names].sort());
    expect(changes.map((change) => change.path)).toEqual(names);
    for (const [index, name] of names.entries()) {
      const change = changes.find((candidate) => candidate.path === name);
      expect(change, name).toMatchObject({
        status: 'modified',
        oldPath: null,
        ...numstat.get(name),
      });
      expect(numstat.get(name), name).toEqual({
        added: 2 * index + 1,
        removed: index,
      });
      expect(change?.diff, name).toContain(`+file-${index}`);
      for (const other of names.keys()) {
        if (other !== index) {
          expect(change?.diff, name).not.toContain(`+file-${other}`);
        }
      }
    }
  });

  it('names a rename whose paths hold a tab and a quote by where the file ended up, with its own counts', async () => {
    initRepo();
    writeFileSync(join(dir, 'old\tname.txt'), 'one\ntwo\nthree\nfour\n');
    const base = commitFile('other.txt', 'other\n', 'files');
    run(['mv', 'old\tname.txt', 'new"name.txt']);
    writeFileSync(join(dir, 'new"name.txt'), 'one\ntwo\nthree\nfive\n');
    run(['add', '-A']);

    const { changes } = await readWithTexts(dir, base);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      path: 'new"name.txt',
      status: 'renamed',
      oldPath: 'old\tname.txt',
      added: 1,
      removed: 1,
    });
    expect(changes[0]?.diff).toContain('+five');
  });

  it.each(['diff.mnemonicPrefix', 'diff.noprefix'])(
    'still finds every diff when the repository sets %s',
    async (key) => {
      const sha = initRepo();
      run(['config', key, 'true']);
      writeFileSync(join(dir, 'README.md'), 'hello again\n');
      writeFileSync(join(dir, 'tab\tname.txt'), 'x\n');
      run(['add', 'tab\tname.txt']);

      const { changes } = await readWithTexts(dir, sha);

      expect(changes.map((change) => [change.path, change.added])).toEqual([
        ['README.md', 1],
        ['tab\tname.txt', 1],
      ]);
      expect(changes[0]?.diff).toContain('+hello again');
      expect(changes[1]?.diff).toContain('+x');
    },
  );
});

describe('readChangeTexts', () => {
  const listed = async (sha: string): Promise<ListedFile[]> =>
    (await readChangesSince(dir, sha)).changes.map(listedFile);
  const kindOf = (text: ChangeText): string =>
    text.unread ?? (text.diff === null ? 'too large' : 'text');

  it('has no text for a file that changed, or changed back, since it was listed', async () => {
    writeFileSync(join(dir, 'b.txt'), 'one\n');
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'listed\n');
    writeFileSync(join(dir, 'b.txt'), 'listed\n');
    const files = await listed(sha);
    writeFileSync(join(dir, 'README.md'), 'hello\n');
    writeFileSync(join(dir, 'b.txt'), 'another\n');

    expect((await readChangeTexts(dir, sha, files)).map(kindOf)).toEqual([
      'changed',
      'changed',
    ]);
  });

  it('never opens a new file that became ignored since it was listed', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'secret.txt'), 'secret\n');
    writeFileSync(join(dir, 'fresh.txt'), 'fresh\n');
    const files = await listed(sha);
    writeFileSync(join(dir, '.gitignore'), 'secret.txt\n');

    await withGitShim(async (shim) => {
      const texts = await readChangeTexts(dir, sha, files);

      expect(texts.map(({ path }) => path)).toEqual([
        'fresh.txt',
        'secret.txt',
      ]);
      expect(texts.map(kindOf)).toEqual(['text', 'changed']);
      const opened = shim.calls().filter((call) => call.includes('--no-index'));
      expect(opened).toHaveLength(1);
      expect(opened[0]).toContain('fresh.txt');
    });
  });

  it('reads a new file listed by its stamp alone, until it is touched', async () => {
    const sha = initRepo();
    for (let at = 0; at < 30; at += 1) {
      writeFileSync(
        join(dir, `new-${String(at).padStart(2, '0')}.txt`),
        `${at}\n`,
      );
    }
    const last = (await listed(sha)).slice(-1);

    expect((await readChangeTexts(dir, sha, last))[0]!.diff).toContain('+29');
    writeFileSync(join(dir, 'new-29.txt'), '92\n');
    expect((await readChangeTexts(dir, sha, last)).map(kindOf)).toEqual([
      'changed',
    ]);
  });

  it('bounds an answer and a file in bytes: the rest comes later, and one file too large says so', async () => {
    const sha = initRepo();
    for (const name of ['a.js', 'b.js', 'c.js']) {
      writeFileSync(join(dir, name), 'x'.repeat(4_000));
    }
    writeFileSync(join(dir, 'd.js'), 'x'.repeat(20_000));
    run(['add', 'a.js', 'b.js']);
    const files = await listed(sha);
    const limits = { answerBytes: 9_000, fileBytes: 10_000, answerMs: 15_000 };

    const first = await readChangeTexts(dir, sha, files, limits);
    expect(first.map(kindOf)).toEqual(['text', 'text', 'later', 'too large']);

    const rest = await readChangeTexts(dir, sha, [files[2]!], limits);
    expect(rest.map(kindOf)).toEqual(['text']);
  });

  it('gives up on git that does not answer in time and says the file may be asked for again', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    const files = await listed(sha);

    await withGitShim(async (shim) => {
      const texts = await readChangeTexts(dir, sha, files, {
        answerBytes: 1_000_000,
        fileBytes: 1_000_000,
        answerMs: 200,
      });

      expect(texts.map(kindOf)).toEqual(['failed']);
      expect(
        shim.calls().filter((call) => call.includes('--raw')),
      ).toHaveLength(1);
    }, 5);
  });

  it('answers two calls at a time, however many are asked for together', async () => {
    const sha = initRepo();
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    const files = await listed(sha);

    const peak = await withGitShim(async (shim) => {
      await Promise.all(
        Array.from({ length: 5 }, () => readChangeTexts(dir, sha, files)),
      );
      return shim.peakDiffs();
    }, 0.3);

    expect(peak).toBe(2);
  });
});

describe('readChangesSince — folders read at once', () => {
  it('reads at most two folders at a time, however many are asked for together', async () => {
    const folders = Array.from({ length: 5 }, () => {
      const folder = makeRepoDir();
      const folderSha = initGitRepo(folder);
      writeFileSync(join(folder, 'README.md'), 'changed\n');
      return { folder, folderSha };
    });
    try {
      const answers = await withGitShim(
        async (shim) => ({
          reads: await Promise.all(
            folders.map(({ folder, folderSha }) =>
              readChangesSince(folder, folderSha),
            ),
          ),
          peak: shim.peakDiffs(),
        }),
        0.4,
      );

      expect(
        answers.reads.map((read) => read.changes.map((c) => c.path)),
      ).toEqual(folders.map(() => ['README.md']));
      expect(answers.peak).toBe(2);
    } finally {
      for (const { folder } of folders) {
        removeRepoDir(folder);
      }
    }
  });
});
