import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { git } from './__tests__/worktree-service-repo';
import { type ObjectFormat, withFileStats } from './git-index-stats';

const NAMES = ['a.bin', 'dir/a longer name.bin', 'dir/файл.bin', 'z.bin'];

let repo: string;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'geniro-index-'));
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

function commitFiles(format: ObjectFormat, config: string[]): void {
  git(repo, 'init', '-q', '-b', 'main', `--object-format=${format}`);
  git(repo, 'config', 'user.email', 'spec@example.com');
  git(repo, 'config', 'user.name', 'Spec');
  if (config.length > 0) {
    git(repo, 'config', ...config);
  }
  mkdirSync(join(repo, 'dir'));
  for (const name of NAMES) {
    writeFileSync(join(repo, name), name);
  }
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'first');
}

const changed = (): string[] =>
  git(repo, 'diff-files', '--name-only', '-z').split('\0').filter(Boolean);

describe('withFileStats', () => {
  it.each<[string, ObjectFormat, string[]]>([
    ['version 2', 'sha1', []],
    ['version 4', 'sha1', ['index.version', '4']],
    ['no checksum', 'sha1', ['index.skipHash', 'true']],
    ['SHA-256', 'sha256', []],
  ])(
    'makes git take the named files as unchanged and no other: %s',
    (_, format, config) => {
      commitFiles(format, config);
      const listed = git(repo, 'ls-files', '--stage');
      for (const name of NAMES) {
        copyFileSync(join(repo, name), join(repo, 'new'));
        renameSync(join(repo, 'new'), join(repo, name));
      }
      expect(changed()).toEqual(NAMES);

      const path = join(repo, '.git', 'index');
      const named = NAMES.slice(0, 3);
      writeFileSync(
        path,
        withFileStats(
          readFileSync(path),
          format,
          new Map(
            named.map((name) => [
              name,
              lstatSync(join(repo, name), { bigint: true }),
            ]),
          ),
        )!,
      );

      expect(changed()).toEqual(['z.bin']);
      expect(git(repo, 'ls-files', '--stage')).toBe(listed);
      git(repo, 'fsck', '--strict');
    },
  );

  it('leaves an index of a version it does not know alone', () => {
    const index = Buffer.alloc(32);
    index.write('DIRC');
    index.writeUInt32BE(5, 4);

    expect(withFileStats(index, 'sha1', new Map())).toBeNull();
  });
});
