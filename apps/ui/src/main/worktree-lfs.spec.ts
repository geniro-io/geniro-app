import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  userData: '',
  canCloneFiles: vi.fn<() => Promise<boolean>>(),
  cloneFilesInto:
    vi.fn<(directory: string, files: readonly string[]) => Promise<void>>(),
}));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));
vi.mock('./file-clone', () => ({
  canCloneFiles: mocks.canCloneFiles,
  cloneFilesInto: mocks.cloneFilesInto,
}));

import { addLfsFiles, type LfsRepo } from './__tests__/lfs-repo';
import {
  git,
  makeFixtureRepo,
  removeFixtureRepo,
  TIMEOUT_MS,
} from './__tests__/worktree-service-repo';
import { gitFailureLine } from './git-failure';
import { UNFINISHED_COPY } from './worktree-lfs';
import {
  type PreparedWorktree,
  prepareWorktree,
  WORKTREES_DIR_NAME,
} from './worktree-service';

const FILES = {
  'art/дракон 1.bin': 'dragon',
  'art/twin.bin': 'dragon',
  'sound.bin': 'roar',
};

let repo: string;
let lfs: LfsRepo;

const prepare = (): Promise<PreparedWorktree> =>
  prepareWorktree({ taskId: 't1', folder: repo });

const contentsIn = (copy: string): Record<string, string> =>
  Object.fromEntries(
    Object.keys(FILES).map((name) => [
      name,
      readFileSync(join(copy, name), 'utf8'),
    ]),
  );

beforeEach(() => {
  // A git-lfs of this machine's own would run ahead of the stand-in.
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  const fixture = makeFixtureRepo();
  mocks.userData = fixture.userData;
  repo = fixture.repo;
  mocks.canCloneFiles.mockResolvedValue(true);
  mocks.cloneFilesInto.mockImplementation(async (directory, files) => {
    for (const file of files) {
      const { atime, mtime } = statSync(file);
      copyFileSync(file, join(directory, basename(file)));
      utimesSync(join(directory, basename(file)), atime, mtime);
    }
  });
  lfs = addLfsFiles(repo, FILES);
});

afterEach(() => {
  removeFixtureRepo({ userData: mocks.userData, repo });
  vi.unstubAllEnvs();
});

describe('a new copy of a repository with LFS files', () => {
  it(
    'is whole and unchanged to git, with no file written or read through the LFS filter',
    async () => {
      const made = await prepare();

      expect(contentsIn(made.path)).toEqual(FILES);
      expect(statSync(join(made.path, 'art/дракон 1.bin')).mode & 0o111).toBe(
        0o111,
      );
      expect(statSync(join(made.path, 'sound.bin')).mode & 0o111).toBe(0);
      expect(git(made.path, 'status', '--porcelain')).toBe('');
      expect(lfs.smudged()).toEqual([]);
      expect(lfs.cleaned()).toEqual([]);
      expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain(
        'locked',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'downloads a file the store does not hold',
    async () => {
      lfs.drop('roar', 'on the server');

      const made = await prepare();

      expect(contentsIn(made.path)).toEqual(FILES);
      expect(lfs.smudged()).toEqual(['sound.bin']);
      expect(git(made.path, 'status', '--porcelain')).toBe('');
    },
    TIMEOUT_MS,
  );

  it(
    'is refused by the name of a file that cannot be downloaded, and leaves nothing behind',
    async () => {
      lfs.drop('roar', 'nowhere');

      const refusal = await prepare().then(
        () => null,
        (error: unknown) => error,
      );

      expect(gitFailureLine(refusal, '')).toMatch(
        /^Git LFS could not download sound\.bin: \[404\] [0-9a-f]{10} does not exist on the server$/,
      );
      const path = join(mocks.userData, WORKTREES_DIR_NAME, 't1');
      expect(existsSync(path)).toBe(false);
      expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain(path);
    },
    TIMEOUT_MS,
  );

  it(
    'is checked out by git where the disk cannot share, or a clone fails',
    async () => {
      mocks.canCloneFiles.mockResolvedValueOnce(false);
      const plain = await prepare();
      expect(contentsIn(plain.path)).toEqual(FILES);
      expect(lfs.smudged()).toEqual(Object.keys(FILES).sort());

      mocks.cloneFilesInto.mockRejectedValue(new Error('no space'));
      const failed = await prepareWorktree({ taskId: 't2', folder: repo });
      expect(contentsIn(failed.path)).toEqual(FILES);
      expect(lfs.smudged()).toEqual(Object.keys(FILES).sort());
      expect(git(failed.path, 'status', '--porcelain')).toBe('');
    },
    TIMEOUT_MS,
  );

  it.each([
    ['the git config', []],
    ['a committed .lfsconfig', ['--file', '.lfsconfig']],
  ])(
    'keeps the pointer of a file that %s leaves out, though the store holds it',
    async (_source, where) => {
      git(repo, 'config', ...where, 'lfs.fetchexclude', 'sound.bin');
      git(repo, 'add', '.');
      git(repo, 'commit', '-q', '--allow-empty', '-m', 'exclude');

      const made = await prepare();

      expect(contentsIn(made.path)).toEqual({
        ...FILES,
        'sound.bin': expect.stringContaining('oid sha256:'),
      });
      expect(git(made.path, 'status', '--porcelain')).toBe('');
    },
    TIMEOUT_MS,
  );

  it(
    'runs the post-checkout hook on the finished files, and stands when the hook fails',
    async () => {
      const seen = join(mocks.userData, 'seen');
      const hook = join(repo, '.git', 'hooks', 'post-checkout');
      mkdirSync(join(repo, '.git', 'hooks'), { recursive: true });
      writeFileSync(
        hook,
        `#!/bin/sh\ncat sound.bin > "${seen}"\necho " $3 [$GIT_LFS_SKIP_SMUDGE]" >> "${seen}"\nexit 3\n`,
      );
      chmodSync(hook, 0o755);

      await expect(prepare()).rejects.toThrow();
      expect(readFileSync(seen, 'utf8')).toBe('roar 1 []\n');

      const again = await prepare();
      expect(again.reused).toBe(true);
      expect(contentsIn(again.path)).toEqual(FILES);
    },
    TIMEOUT_MS,
  );
});

describe('a copy the app was stopped in the middle of making', () => {
  const lockedCopy = (reason: string): string => {
    const path = join(mocks.userData, WORKTREES_DIR_NAME, 't1');
    git(
      repo,
      ...['worktree', 'add', '-q', '--no-checkout', '--lock'],
      ...['--reason', reason, '-b', 'geniro/task-t1', path],
    );
    return path;
  };

  it(
    'is made again on the next start, never handed over half full',
    async () => {
      const path = lockedCopy(UNFINISHED_COPY);

      const made = await prepare();

      expect(made).toEqual({ path, branch: 'geniro/task-t1', reused: false });
      expect(contentsIn(path)).toEqual(FILES);
    },
    TIMEOUT_MS,
  );

  it(
    'can still be made again after it could not be removed',
    async () => {
      const path = lockedCopy(UNFINISHED_COPY);
      const held = join(path, 'held');
      mkdirSync(held);
      writeFileSync(join(held, 'file'), '');
      chmodSync(held, 0o500);

      await expect(prepare()).rejects.toThrow();
      chmodSync(held, 0o700);

      expect((await prepare()).reused).toBe(false);
      expect(contentsIn(path)).toEqual(FILES);
    },
    TIMEOUT_MS,
  );

  it(
    'is not mistaken for a copy somebody locked',
    async () => {
      const path = lockedCopy('mine');
      writeFileSync(join(path, 'work.txt'), 'unsaved\n');

      expect((await prepare()).reused).toBe(true);
      expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('unsaved\n');
    },
    TIMEOUT_MS,
  );
});
