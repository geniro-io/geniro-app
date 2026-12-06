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

import { scriptReadRoots } from './read-roots';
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

describe('scriptReadRoots', () => {
  it('is the folder alone outside a repository, and nothing without a folder', async () => {
    const root = await dir();

    expect(await scriptReadRoots(root)).toEqual([root]);
    expect(await scriptReadRoots(null)).toEqual([]);
  });

  it('adds the main checkout and the other linked worktrees of the repository, read off its files', async () => {
    const main = await dir();
    const elsewhere = await dir();
    const linked = join(elsewhere, 'feature');
    const sibling = join(elsewhere, 'other');
    for (const [name, path] of [
      ['feature', linked],
      ['other', sibling],
    ] as const) {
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
    await mkdir(join(main, '.git', 'worktrees', 'gone'), { recursive: true });
    await writeFile(
      join(main, '.git', 'worktrees', 'gone', 'gitdir'),
      join(elsewhere, 'gone', '.git'),
    );

    expect(await scriptReadRoots(linked)).toEqual([linked, main, sibling]);
    expect(await scriptReadRoots(main)).toEqual([main, linked, sibling]);
  });

  it('keeps a worktree nested in the folder out of the list, the folder already covering it', async () => {
    const main = await dir();
    const nested = join(main, '.claude', 'worktrees', 'x');
    await mkdir(join(main, '.git', 'worktrees', 'x'), { recursive: true });
    await writeFile(
      join(main, '.git', 'worktrees', 'x', 'gitdir'),
      join(nested, '.git'),
    );
    await mkdir(nested, { recursive: true });
    await writeFile(
      join(nested, '.git'),
      `gitdir: ${join(main, '.git', 'worktrees', 'x')}\n`,
    );
    await writeFile(
      join(main, '.git', 'worktrees', 'x', 'commondir'),
      '../..\n',
    );

    expect(await scriptReadRoots(main)).toEqual([main]);
  });
});
