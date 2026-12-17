import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isGeniroOwnData } from './geniro-own-data';

let data: string;

beforeEach(() => {
  data = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-data-')));
  mkdirSync(join(data, 'worktrees', 'card-1'), { recursive: true });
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

  it('leaves a work folder under the data folder readable, but never the data folder itself', () => {
    const worktree = join(data, 'worktrees', 'card-1');

    expect(isGeniroOwnData(join(worktree, 'report.md'), data, [worktree])).toBe(
      false,
    );
    expect(isGeniroOwnData(join(data, 'daemon.json'), data, [data])).toBe(true);
    expect(isGeniroOwnData(join(data, 'daemon.json'), data, [worktree])).toBe(
      true,
    );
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
