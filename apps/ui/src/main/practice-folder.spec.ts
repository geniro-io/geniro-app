import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createPracticeFolder,
  practiceFolderPath,
  removePracticeFolder,
} from './practice-folder';

describe('the practice folder', () => {
  let userData: string;

  beforeEach(async () => {
    userData = await mkdtemp(join(tmpdir(), 'geniro-practice-'));
  });

  afterEach(async () => {
    await rm(userData, { recursive: true, force: true });
  });

  it('creates <userData>/practice/shop-website with a README and answers its path', async () => {
    const dir = await createPracticeFolder(userData);

    expect(dir).toBe(join(userData, 'practice', 'shop-website'));
    expect((await stat(dir)).isDirectory()).toBe(true);
    expect(await readFile(join(dir, 'README.md'), 'utf8')).toContain(
      'Nothing of yours is here',
    );
  });

  it('keeps a folder that is already there, with what it holds', async () => {
    const dir = await createPracticeFolder(userData);
    await writeFile(join(dir, 'README.md'), 'edited');
    await writeFile(join(dir, 'notes.txt'), 'kept');

    expect(await createPracticeFolder(userData)).toBe(dir);
    expect(await readFile(join(dir, 'README.md'), 'utf8')).toBe('edited');
    expect(await readFile(join(dir, 'notes.txt'), 'utf8')).toBe('kept');
  });

  it('removes only the sample folder, and a missing one is no error', async () => {
    await createPracticeFolder(userData);
    const sibling = join(userData, 'practice', 'other.txt');
    await writeFile(sibling, 'stays');

    await removePracticeFolder(userData);
    await removePracticeFolder(userData);

    await expect(stat(practiceFolderPath(userData))).rejects.toThrow();
    expect(await readFile(sibling, 'utf8')).toBe('stays');
  });
});
