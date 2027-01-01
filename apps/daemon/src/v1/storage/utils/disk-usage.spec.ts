import { linkSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import type * as FsPromises from 'node:fs/promises';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { measurePath } from './disk-usage';

const asked = vi.hoisted(() => ({ now: 0, most: 0 }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    lstat: async (path: string) => {
      asked.now += 1;
      asked.most = Math.max(asked.most, asked.now);
      try {
        return await real.lstat(path);
      } finally {
        asked.now -= 1;
      }
    },
  };
});

describe('measurePath', () => {
  beforeEach(() => {
    asked.now = 0;
    asked.most = 0;
  });

  it('asks about many files at once, so a busy daemon does not spend a loop turn on each', async () => {
    const root = tempDir('disk-usage-');
    for (let i = 0; i < 200; i += 1) {
      writeFileSync(join(root, `f${i}`), 'x');
    }

    await measurePath(root);

    expect(asked.most).toBeGreaterThan(30);
    expect(asked.most).toBeLessThanOrEqual(64);
  });

  it('adds up every level of the tree and counts a hard-linked file once', async () => {
    const root = tempDir('disk-usage-');
    const deep = join(root, 'a', 'b');
    mkdirSync(deep, { recursive: true });
    writeFileSync(join(deep, 'big'), 'x'.repeat(100_000));
    linkSync(join(deep, 'big'), join(deep, 'same'));
    linkSync(join(deep, 'big'), join(root, 'same'));
    const allocated = (path: string): number => statSync(path).blocks * 512;

    expect(await measurePath(root)).toBe(
      [root, join(root, 'a'), deep, join(deep, 'big')]
        .map(allocated)
        .reduce((sum, bytes) => sum + bytes, 0),
    );
  });
});
