import type * as Fs from 'node:fs';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isGeniroOwnData } from './geniro-own-data';

/** A second name the disk opens the same files under, as macOS has for every folder. */
const OTHER_NAME = '/other-name-of-the-disk';

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  return {
    ...fs,
    statSync: (path: string, options?: { bigint: true }) =>
      fs.statSync(
        path.startsWith(`${OTHER_NAME}/`)
          ? path.slice(OTHER_NAME.length)
          : path,
        options,
      ),
  };
});

let data: string;

beforeEach(() => {
  data = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-data-')));
  mkdirSync(join(data, 'worktrees', 'card-1'), { recursive: true });
  mkdirSync(join(data, 'stand-folders', 'thread'), { recursive: true });
});

afterEach(() => {
  rmSync(data, { recursive: true, force: true });
});

describe('isGeniroOwnData', () => {
  it('names the launch token, the settings and the database', () => {
    for (const name of ['daemon.json', 'settings.json', 'geniro.db']) {
      expect(isGeniroOwnData(join(data, name), data, [])).toBe(true);
    }
    expect(isGeniroOwnData(join(data, 'logs', 'debug.jsonl'), data, [])).toBe(
      true,
    );
  });

  it('leaves the files chats and cards show readable', () => {
    for (const folder of [
      'attachments',
      'artifacts',
      'task-attachments',
      'chat-uploads',
    ]) {
      expect(isGeniroOwnData(join(data, folder, 'r', 'a.png'), data, [])).toBe(
        false,
      );
    }
  });

  it("leaves the thread's own work folder under the data folder readable, but never the data folder itself", () => {
    const folder = join(data, 'stand-folders', 'thread');

    expect(isGeniroOwnData(join(folder, 'report.md'), data, [folder])).toBe(
      false,
    );
    expect(isGeniroOwnData(join(folder, 'report.md'), data, [])).toBe(true);
    expect(isGeniroOwnData(join(data, 'daemon.json'), data, [data])).toBe(true);
    expect(isGeniroOwnData(join(data, 'daemon.json'), data, [folder])).toBe(
      true,
    );
  });

  it("does not count another card's worktree or the practice project as Geniro's own data", () => {
    expect(
      isGeniroOwnData(join(data, 'worktrees', 'card-1', 'a.txt'), data, []),
    ).toBe(false);
    expect(
      isGeniroOwnData(
        join(data, 'practice', 'shop-website', 'README.md'),
        data,
        [],
      ),
    ).toBe(false);
    expect(
      isGeniroOwnData(join(data, 'plugins', 'a.plugin.yaml'), data, []),
    ).toBe(true);
  });

  it('reads a work folder the same under another spelling of the data folder', () => {
    const alias = join(
      realpathSync(mkdtempSync(join(tmpdir(), 'geniro-alias-'))),
      'data',
    );
    symlinkSync(data, alias);
    const folder = join(data, 'stand-folders', 'thread');

    try {
      expect(
        isGeniroOwnData(
          join(alias, 'stand-folders', 'thread', 'a.txt'),
          alias,
          [folder],
        ),
      ).toBe(false);
      expect(isGeniroOwnData(join(alias, 'daemon.json'), alias, [folder])).toBe(
        true,
      );
    } finally {
      rmSync(join(alias, '..'), { recursive: true, force: true });
    }
  });

  it('knows the data folder under a name its real path does not give away', () => {
    const other = join(OTHER_NAME, data);
    const folder = join(data, 'stand-folders', 'thread');

    expect(isGeniroOwnData(join(other, 'daemon.json'), data, [])).toBe(true);
    expect(isGeniroOwnData(join(other, 'logs', 'a.jsonl'), data, [])).toBe(
      true,
    );
    expect(isGeniroOwnData(join(other, 'daemon.json'), data, [other])).toBe(
      true,
    );
    expect(
      isGeniroOwnData(join(other, 'worktrees', 'card-1', 'a.txt'), data, []),
    ).toBe(false);
    expect(
      isGeniroOwnData(join(other, 'stand-folders', 'thread', 'a.txt'), data, [
        folder,
      ]),
    ).toBe(false);
  });

  it('says nothing of a path outside the data folder', () => {
    expect(isGeniroOwnData('/etc/shells', data, [])).toBe(false);
  });

  it('counts a path that climbs out of a shown folder back into the data folder', () => {
    expect(
      isGeniroOwnData(join(data, 'attachments', '..', 'daemon.json'), data, []),
    ).toBe(true);
  });
});
