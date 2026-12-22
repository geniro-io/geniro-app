import { readFileSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createPracticeFolder,
  PRACTICE_DIR_NAME,
  PRACTICE_SAMPLE_FOLDER_NAME,
  practiceFolderNames,
  practiceFolderPath,
  removePracticeFolder,
} from './practice-folder';

describe('the practice folder', () => {
  let base: string;
  let realData: string;
  let userData: string;
  let resolvedDir: string;

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), 'geniro-practice-')));
    realData = join(base, 'data');
    await mkdir(realData);
    userData = join(base, 'link');
    await symlink(realData, userData);
    resolvedDir = join(realData, 'practice', 'shop-website');
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  const noThreads = async (): Promise<string[]> => [];

  it('creates <userData>/practice/shop-website with a README and answers its path', async () => {
    const made = await createPracticeFolder(userData);

    expect(made).toEqual({ ok: true, path: resolvedDir });
    expect((await stat(resolvedDir)).isDirectory()).toBe(true);
    expect(await readFile(join(resolvedDir, 'README.md'), 'utf8')).toContain(
      'Nothing of yours is here',
    );
  });

  it('keeps a folder that is already there, with what it holds', async () => {
    await createPracticeFolder(userData);
    const dir = practiceFolderPath(userData);
    await writeFile(join(dir, 'README.md'), 'edited');
    await writeFile(join(dir, 'notes.txt'), 'kept');

    expect(await createPracticeFolder(userData)).toEqual({
      ok: true,
      path: resolvedDir,
    });
    expect(await readFile(join(dir, 'README.md'), 'utf8')).toBe('edited');
    expect(await readFile(join(dir, 'notes.txt'), 'utf8')).toBe('kept');
  });

  it.each([
    ['the practice folder', (root: string) => join(root, 'practice')],
    ['the sample folder', (root: string) => practiceFolderPath(root)],
  ])(
    'answers one plain sentence, with no system error, when a file stands where %s goes',
    async (_name, fileAt) => {
      await mkdir(join(userData, 'practice'), { recursive: true }).catch(
        () => undefined,
      );
      const target = fileAt(userData);
      await rm(target, { recursive: true, force: true });
      await writeFile(target, 'a file');

      expect(await createPracticeFolder(userData)).toEqual({
        ok: false,
        error:
          'The sample folder could not be made because a file is in its place.',
      });
    },
  );

  it('removes only the sample folder when no thread works in it, and a missing one is no error', async () => {
    await createPracticeFolder(userData);
    const sibling = join(userData, 'practice', 'other.txt');
    await writeFile(sibling, 'stays');

    expect(await removePracticeFolder(userData, noThreads)).toBe('removed');
    expect(await removePracticeFolder(userData, noThreads)).toBe('removed');

    await expect(stat(practiceFolderPath(userData))).rejects.toThrow();
    expect(await readFile(sibling, 'utf8')).toBe('stays');
  });

  it.each([
    ['in the folder itself', ''],
    ['in a folder inside it', '/src'],
  ])(
    'keeps the folder, with what it holds, while a thread works %s',
    async (_where, suffix) => {
      await createPracticeFolder(userData);
      const dir = practiceFolderPath(userData);
      await writeFile(join(dir, 'made-by-a-thread.txt'), 'kept');
      const readRunFolders = vi.fn(async () => ['/work', `${dir}${suffix}`]);

      expect(await removePracticeFolder(userData, readRunFolders)).toBe(
        'in-use',
      );
      expect(readRunFolders).toHaveBeenCalledTimes(1);
      expect(await readFile(join(dir, 'made-by-a-thread.txt'), 'utf8')).toBe(
        'kept',
      );
    },
  );

  it('keeps the folder while a thread works in it under its resolved spelling, as the daemon records it', async () => {
    await createPracticeFolder(userData);

    expect(
      await removePracticeFolder(userData, async () => [`${resolvedDir}/src`]),
    ).toBe('in-use');
    expect((await stat(resolvedDir)).isDirectory()).toBe(true);
  });

  it('names the folder both as spelled under userData and as resolved on disk', async () => {
    expect(await practiceFolderNames(userData)).toEqual([
      practiceFolderPath(userData),
    ]);
    await createPracticeFolder(userData);

    expect(await practiceFolderNames(userData)).toEqual([
      practiceFolderPath(userData),
      resolvedDir,
    ]);
  });

  it('keeps the folder when it cannot learn which threads work in it', async () => {
    await createPracticeFolder(userData);

    expect(await removePracticeFolder(userData, async () => null)).toBe(
      'unchecked',
    );
    expect((await stat(practiceFolderPath(userData))).isDirectory()).toBe(true);
  });

  it('removes the folder when only a sibling sharing its name prefix is in use', async () => {
    await createPracticeFolder(userData);
    const dir = practiceFolderPath(userData);

    expect(
      await removePracticeFolder(userData, async () => [`${dir}-copy`]),
    ).toBe('removed');
    await expect(stat(dir)).rejects.toThrow();
  });
});

describe('the practice folder the daemon knows as geniro’s own', () => {
  it('is the one main makes', () => {
    const daemon = readFileSync(
      join(
        __dirname,
        '../../../daemon/src/v1/agents/utils/own-work-folders.ts',
      ),
      'utf8',
    );

    expect(daemon).toContain(
      `export const PRACTICE_DIR_NAME = '${PRACTICE_DIR_NAME}';`,
    );
    expect(daemon).toContain(
      `export const PRACTICE_SAMPLE_FOLDER_NAME = '${PRACTICE_SAMPLE_FOLDER_NAME}';`,
    );
  });
});
