import { execFileSync } from 'node:child_process';
import { chmodSync, symlinkSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pluginFiles } from '../__tests__/plugin-files';
import {
  PLUGIN_FILE_MAX_BYTES,
  PLUGIN_FILES_MAX,
  PLUGIN_FOLDER_MAX_BYTES,
} from '../plugins.types';
import {
  comparePluginFiles,
  copyPluginFiles,
  pluginFilesHash,
  type PluginFolderReading,
  readPluginFolder,
  removePluginFolder,
  replacePluginFiles,
} from './plugin-folder';

describe('plugin folder', () => {
  let root: string;
  let dir: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'geniro-plugin-folder-'));
    dir = join(root, 'deploys');
    await mkdir(dir);
    await writeFile(join(dir, 'plugin.yaml'), 'name: Deploys');
  });

  afterEach(async () => {
    await removePluginFolder(root);
  });

  async function reading(at = dir): Promise<PluginFolderReading> {
    const folder = await readPluginFolder(at);
    if (folder === null) {
      throw new Error('no folder');
    }
    return folder;
  }

  describe('its version', () => {
    it('is the same whatever order its files are written in, and the one its files alone give', async () => {
      await writeFile(join(dir, 'b.js'), 'b');
      await mkdir(join(dir, 'a'));
      await writeFile(join(dir, 'a', 'c.js'), 'c');
      const files = {
        'plugin.yaml': 'name: Deploys',
        'a/c.js': 'c',
        'b.js': 'b',
      };

      const { hash } = await reading();

      expect(pluginFilesHash(pluginFiles(files))).toBe(hash);
      expect(pluginFilesHash(new Map([...pluginFiles(files)].reverse()))).toBe(
        hash,
      );
    });

    it('ignores .DS_Store and a mode, and moves with every other byte, name, added and removed file', async () => {
      await writeFile(join(dir, 'app.js'), 'one');
      const { hash } = await reading();

      await writeFile(join(dir, '.DS_Store'), 'finder');
      chmodSync(join(dir, 'app.js'), 0o755);
      expect((await reading()).hash).toBe(hash);
      expect((await reading()).files.has('.DS_Store')).toBe(false);

      const seen = new Set([hash]);
      await writeFile(join(dir, 'app.js'), 'onE');
      seen.add((await reading()).hash);
      await writeFile(join(dir, 'notes.txt'), '');
      seen.add((await reading()).hash);
      seen.add(
        pluginFilesHash(
          pluginFiles({ 'plugin.yaml': 'name: Deploys', 'App.js': 'one' }),
        ),
      );
      seen.add(pluginFilesHash(pluginFiles('name: Deploys')));
      expect(seen.size).toBe(5);
    });
  });

  describe('what it may not hold', () => {
    it('names a symbolic link, never reads through it, and gives the folder another version', async () => {
      const { hash } = await reading();
      await writeFile(join(root, 'secret.txt'), 'secret');
      symlinkSync(join(root, 'secret.txt'), join(dir, 'app.js'));

      const linked = await reading();

      expect(linked.error).toMatch(/^app\.js: a symbolic link/);
      expect(linked.files.has('app.js')).toBe(false);
      expect(linked.hash).not.toBe(hash);
    });

    it('names a link to a folder, and a plugin that is itself one', async () => {
      await mkdir(join(root, 'elsewhere'));
      await writeFile(join(root, 'elsewhere', 'plugin.yaml'), 'name: x');
      symlinkSync(join(root, 'elsewhere'), join(dir, 'lib'));
      symlinkSync(join(root, 'elsewhere'), join(root, 'linked'));

      expect((await reading()).error).toMatch(/^lib: a symbolic link/);
      const linked = await reading(join(root, 'linked'));
      expect(linked.error).toContain('not a link');
      expect(linked.files.size).toBe(0);
    });

    it('names a pipe instead of waiting on it for ever', async () => {
      execFileSync('/usr/bin/mkfifo', [join(dir, 'pipe')]);

      expect((await reading()).error).toMatch(/^pipe: /);
    });

    it('takes a file of exactly 2 MB and names a larger one', async () => {
      await writeFile(join(dir, 'big.js'), Buffer.alloc(PLUGIN_FILE_MAX_BYTES));
      expect((await reading()).error).toBeNull();

      await writeFile(
        join(dir, 'big.js'),
        Buffer.alloc(PLUGIN_FILE_MAX_BYTES + 1),
      );
      expect((await reading()).error).toBe('big.js: larger than 2 MB');
    });

    it('refuses more than 5 MB in all', async () => {
      const part = Buffer.alloc(PLUGIN_FILE_MAX_BYTES);
      await writeFile(join(dir, 'a.js'), part);
      await writeFile(join(dir, 'b.js'), part);
      const left =
        PLUGIN_FOLDER_MAX_BYTES -
        2 * PLUGIN_FILE_MAX_BYTES -
        'name: Deploys'.length;
      await writeFile(join(dir, 'c.js'), Buffer.alloc(left));
      expect((await reading()).error).toBeNull();

      await writeFile(join(dir, 'c.js'), Buffer.alloc(left + 1));
      expect((await reading()).error).toBe('more than 5 MB in all');
    });

    it('takes 50 files and refuses the 51st, in whatever folder it lies', async () => {
      await mkdir(join(dir, 'lib'));
      for (let i = 1; i < PLUGIN_FILES_MAX; i += 1) {
        await writeFile(join(dir, 'lib', `${i}.js`), '');
      }
      expect((await reading()).error).toBeNull();

      await writeFile(join(dir, 'zz.js'), '');
      expect((await reading()).error).toBe('more than 50 files');
    });

    it('needs a plugin.yaml, and is null when there is no folder at all', async () => {
      await mkdir(join(root, 'empty'));

      expect((await reading(join(root, 'empty'))).error).toBe(
        'plugin.yaml: no such file',
      );
      expect(await readPluginFolder(join(root, 'gone'))).toBeNull();
    });
  });

  it('says what became of each file against an earlier version', () => {
    const before = pluginFiles({ 'a.js': '1', 'b.js': '1', 'c.js': '1' });
    const after = pluginFiles({ 'a.js': '1', 'b.js': '2', 'd.js': '1' });

    expect(comparePluginFiles(before, after)).toEqual([
      { path: 'a.js', change: 'unchanged' },
      { path: 'b.js', change: 'changed' },
      { path: 'c.js', change: 'removed' },
      { path: 'd.js', change: 'new' },
    ]);
    expect(
      comparePluginFiles(null, before).map(({ change }) => change),
    ).toEqual(['new', 'new', 'new']);
  });

  it.each([
    [
      'a name that changes only its case',
      { 'App.js': 'one' },
      { 'app.js': 'two' },
    ],
    ['a file that becomes a folder', { lib: 'one' }, { 'lib/a.js': 'two' }],
    ['a folder that becomes a file', { 'lib/a.js': 'one' }, { lib: 'two' }],
  ])('replaces %s', async (_what, before, after) => {
    await copyPluginFiles(dir, pluginFiles(before));

    await replacePluginFiles(
      dir,
      pluginFiles({ 'plugin.yaml': 'name: Deploys', ...after }),
    );

    const { files, error } = await reading();
    expect(error).toBeNull();
    expect(
      Object.fromEntries(
        [...files].map(([path, { bytes }]) => [path, bytes.toString()]),
      ),
    ).toEqual({ 'plugin.yaml': 'name: Deploys', ...after });
  });

  it('replaces a folder with exactly the files given, folders left empty gone and .DS_Store kept', async () => {
    await copyPluginFiles(
      dir,
      pluginFiles({ 'lib/old.js': 'old', 'img/a.png': 'a' }),
    );
    await writeFile(join(dir, '.DS_Store'), 'finder');
    await writeFile(join(dir, 'lib', '.DS_Store'), 'finder');
    symlinkSync(root, join(dir, 'link'));

    await replacePluginFiles(
      dir,
      pluginFiles({ 'plugin.yaml': 'name: New', 'img/b.png': 'b' }),
    );

    expect((await readdir(dir)).sort()).toEqual([
      '.DS_Store',
      'img',
      'plugin.yaml',
    ]);
    expect(await readdir(join(dir, 'img'))).toEqual(['b.png']);
    expect(await readFile(join(dir, 'plugin.yaml'), 'utf8')).toBe('name: New');
    expect(await readdir(root)).toEqual(['deploys']);
  });
});
