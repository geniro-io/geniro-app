import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { scriptReadRoots } from '../../../agents/utils/read-roots';
import { readablePath } from './readable-path';

const made: string[] = [];
afterEach(async () => {
  await Promise.all(
    made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function dir(): Promise<string> {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'fs-roots-')));
  made.push(path);
  return path;
}

describe('readablePath', () => {
  it('reads a relative path against the first root and answers its real path', async () => {
    const root = await dir();
    await writeFile(join(root, 'a.txt'), 'x');

    expect(await readablePath('a.txt', [root])).toBe(join(root, 'a.txt'));
  });

  it('refuses a path outside the roots, a link leading out of them and a climb out with ..', async () => {
    const root = await dir();
    const outside = await dir();
    await writeFile(join(outside, 'secret.txt'), 'x');
    await symlink(join(outside, 'secret.txt'), join(root, 'link.txt'));

    for (const path of [
      join(outside, 'secret.txt'),
      'link.txt',
      '../x',
      join(outside, 'missing'),
    ]) {
      await expect(readablePath(path, [root])).rejects.toThrow(
        `${path} is outside the folders this chat may read`,
      );
    }
  });

  it('words the refusal for a folder a command runs in as one the chat may use', async () => {
    const root = await dir();
    const outside = await dir();

    await expect(readablePath(outside, [root], 'use')).rejects.toThrow(
      `${outside} is outside the folders this chat may use`,
    );
  });

  it('reads a path in a later root', async () => {
    const root = await dir();
    const other = await dir();
    await writeFile(join(other, 'b.txt'), 'x');

    expect(await readablePath(join(other, 'b.txt'), [root, other])).toBe(
      join(other, 'b.txt'),
    );
  });

  it('says a missing path inside the roots does not exist', async () => {
    const root = await dir();

    await expect(readablePath('gone.txt', [root])).rejects.toThrow(
      'gone.txt does not exist',
    );
  });

  it('refuses every path when the chat has no folder', async () => {
    await expect(readablePath('a.txt', [])).rejects.toThrow(
      'this chat has no folder a script may read',
    );
  });
});

const EVERY = (candidates: string[]): Promise<string[]> =>
  Promise.resolve(candidates);

async function linkWorktree(
  main: string,
  name: string,
  path: string,
): Promise<void> {
  await mkdir(join(main, '.git', 'worktrees', name), { recursive: true });
  await writeFile(
    join(main, '.git', 'worktrees', name, 'gitdir'),
    `${join(path, '.git')}\n`,
  );
  await writeFile(
    join(main, '.git', 'worktrees', name, 'commondir'),
    '../..\n',
  );
  await mkdir(path, { recursive: true });
  await writeFile(
    join(path, '.git'),
    `gitdir: ${join(main, '.git', 'worktrees', name)}\n`,
  );
}

describe('scriptReadRoots', () => {
  it('is the folder alone outside a repository, and nothing without a folder', async () => {
    const root = await dir();

    expect(await scriptReadRoots(root, EVERY)).toEqual([root]);
    expect(await scriptReadRoots(null, EVERY)).toEqual([]);
  });

  it('adds the other worktrees of the repository that the run names, read off its files', async () => {
    const main = await dir();
    const elsewhere = await dir();
    const linked = join(elsewhere, 'feature');
    const sibling = join(elsewhere, 'other');
    await linkWorktree(main, 'feature', linked);
    await linkWorktree(main, 'other', sibling);
    await mkdir(join(main, '.git', 'worktrees', 'gone'), { recursive: true });
    await writeFile(
      join(main, '.git', 'worktrees', 'gone', 'gitdir'),
      join(elsewhere, 'gone', '.git'),
    );
    const asked: string[][] = [];

    expect(
      await scriptReadRoots(linked, (candidates) => {
        asked.push(candidates);
        return Promise.resolve(candidates.filter((path) => path === sibling));
      }),
    ).toEqual([linked, sibling]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toEqual(expect.arrayContaining([main, sibling]));
    expect(asked[0]).not.toContain(linked);
    expect(await scriptReadRoots(main, EVERY)).toEqual([main, linked, sibling]);
  });

  it('leaves out a worktree entry whose folder does not lead back to the repository', async () => {
    const main = await dir();
    const other = await dir();
    const forged = join(await dir(), 'forged');
    await linkWorktree(other, 'forged', forged);
    await mkdir(join(main, '.git', 'worktrees', 'forged'), { recursive: true });
    await writeFile(
      join(main, '.git', 'worktrees', 'forged', 'gitdir'),
      join(forged, '.git'),
    );

    expect(await scriptReadRoots(main, EVERY)).toEqual([main]);
  });

  it('keeps a worktree nested in the folder, or holding it, out of the list', async () => {
    const main = await dir();
    const nested = join(main, '.claude', 'worktrees', 'x');
    await linkWorktree(main, 'x', nested);

    expect(await scriptReadRoots(main, EVERY)).toEqual([main]);
    expect(await scriptReadRoots(nested, EVERY)).toEqual([nested]);
  });

  it('takes a worktree the run named through a link to its folder, and only that one', async () => {
    const real = await dir();
    const link = join(await dir(), 'link');
    await symlink(real, link);
    const main = join(real, 'main');
    const named = join(real, 'named');
    const unnamed = join(real, 'unnamed');
    await mkdir(join(main, '.git'), { recursive: true });
    await linkWorktree(main, 'named', named);
    await linkWorktree(main, 'unnamed', unnamed);
    const asked: string[][] = [];

    const roots = await scriptReadRoots(join(link, 'main'), (candidates) => {
      asked.push(candidates);
      return Promise.resolve(
        candidates.filter((name) => name === join(link, 'named')),
      );
    });

    expect(roots).toEqual([main, named]);
    expect(asked[0]).toEqual(
      expect.arrayContaining([named, join(link, 'named'), unnamed]),
    );
  });
});
