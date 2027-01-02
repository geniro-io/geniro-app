import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
  session: { defaultSession: {} },
}));

import { countWorktrees, measureWithDu, readAppStorage } from './app-storage';

const write = (path: string, bytes: number): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, 'x'.repeat(bytes));
};

beforeEach(() => {
  mocks.userData = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-storage-')));
});

afterEach(() => {
  rmSync(mocks.userData, { recursive: true, force: true });
});

describe('measureWithDu', () => {
  it('counts a hard-linked file once across every path it is asked about', async () => {
    write(join(mocks.userData, 'a', 'big.bin'), 200_000);
    mkdirSync(join(mocks.userData, 'b'));
    linkSync(
      join(mocks.userData, 'a', 'big.bin'),
      join(mocks.userData, 'b', 'big.bin'),
    );

    const sizes = await measureWithDu(mocks.userData, ['a', 'b']);

    expect(sizes.get('a')).toBeGreaterThanOrEqual(200_000);
    expect(sizes.get('b')).toBeLessThan(100_000);
  });

  it('leaves out a path it has no size for instead of failing the rest or calling it empty', async () => {
    write(join(mocks.userData, 'here.bin'), 50_000);

    const sizes = await measureWithDu(mocks.userData, ['gone', 'here.bin']);

    expect(sizes.has('gone')).toBe(false);
    expect(sizes.get('here.bin')).toBeGreaterThanOrEqual(50_000);
  });
});

describe('readAppStorage', () => {
  it('sizes only the names it was handed and lists the worktrees with their cards, not waiting for their size', async () => {
    write(join(mocks.userData, 'Cache', 'data'), 30_000);
    write(join(mocks.userData, 'Cookies'), 10_000);
    write(join(mocks.userData, 'geniro.db'), 10_000);
    write(join(mocks.userData, 'worktrees', 't1', 'file'), 40_000);
    write(join(mocks.userData, 'worktrees', 'loose.log'), 10);
    writeFileSync(
      join(mocks.userData, 'worktrees.json'),
      JSON.stringify([
        {
          taskId: 't1',
          path: join(mocks.userData, 'worktrees', 't1'),
          branch: 'geniro/task-t1',
          folder: '/repo',
          createdAt: '',
        },
      ]),
    );

    const usage = await readAppStorage(
      mocks.userData,
      ['Cache', 'Cookies', 'worktrees', 'worktrees.json', 'missing'],
      (ids) => Promise.resolve(new Set(ids)),
    );

    expect(usage.browserCache.map((entry) => entry.name)).toEqual(['Cache']);
    expect(usage.appData.map((entry) => entry.name)).toEqual([
      'Cookies',
      'worktrees.json',
    ]);
    expect(usage.worktrees).toEqual([
      expect.objectContaining({
        name: 'loose.log',
        bytes: null,
        kind: 'file',
        taskId: null,
        cardFinished: null,
      }),
      expect.objectContaining({
        name: 't1',
        bytes: null,
        kind: 'folder',
        taskId: 't1',
        branch: 'geniro/task-t1',
        cardFinished: true,
      }),
    ]);
    const counted = await countWorktrees(mocks.userData, [
      'loose.log',
      't1',
      'gone',
    ]);
    expect(Object.keys(counted).sort()).toEqual(['loose.log', 't1']);
    expect(counted.t1).toBeGreaterThanOrEqual(40_000);
  });

  it('leaves out a worktree holding a folder it may not read, never calling it empty, and counts the rest', async () => {
    const trees = join(mocks.userData, 'worktrees');
    const closed = join(trees, 'denied', 'nested');
    write(join(closed, 'big.bin'), 200_000);
    write(join(trees, 'open', 'file'), 40_000);
    chmodSync(closed, 0o000);

    const counted = await countWorktrees(mocks.userData, [
      'denied',
      'open',
      'gone',
    ]).finally(() => chmodSync(closed, 0o700));

    expect(Object.keys(counted)).toEqual(['open']);
    expect(counted.open).toBeGreaterThanOrEqual(40_000);
  });

  it('stops a count still under way when another is asked for', async () => {
    write(join(mocks.userData, 'worktrees', 'a', 'file'), 40_000);

    const [stopped, latest] = await Promise.all([
      countWorktrees(mocks.userData, ['a']),
      countWorktrees(mocks.userData, ['a']),
    ]);

    expect(stopped).toEqual({});
    expect(latest.a).toBeGreaterThanOrEqual(40_000);
  });

  it('counts a file hard-linked into two worktrees once', async () => {
    const trees = join(mocks.userData, 'worktrees');
    write(join(trees, 'a', 'big.bin'), 200_000);
    mkdirSync(join(trees, 'b'));
    linkSync(join(trees, 'a', 'big.bin'), join(trees, 'b', 'big.bin'));

    const counted = await countWorktrees(mocks.userData, ['a', 'b']);

    expect(counted.a! + counted.b!).toBeLessThan(300_000);
  });

  it('sizes the search model folder on its own, never among the window data', async () => {
    write(
      join(mocks.userData, 'models', 'embeddinggemma-2-daa72c5', 'model.bin'),
      20_000,
    );
    write(join(mocks.userData, 'Cookies'), 10_000);

    const usage = await readAppStorage(
      mocks.userData,
      ['models', 'Cookies'],
      (ids) => Promise.resolve(new Set(ids)),
    );

    expect(usage.appData.map((entry) => entry.name)).toEqual(['Cookies']);
    expect(usage.searchModel).toEqual({
      name: 'models',
      bytes: expect.any(Number),
    });
    expect(usage.searchModel!.bytes).toBeGreaterThanOrEqual(20_000);
  });

  it('reports no search model when no models folder is on disk', async () => {
    write(join(mocks.userData, 'Cookies'), 10_000);

    const usage = await readAppStorage(
      mocks.userData,
      ['models', 'Cookies'],
      (ids) => Promise.resolve(new Set(ids)),
    );

    expect(usage.searchModel).toBeNull();
  });
});

describe('readAppStorage — browser jars', () => {
  it('files Partitions/geniro-browser-* as one Browser data entry, apart from any other partition', async () => {
    write(
      join(mocks.userData, 'Partitions', 'geniro-browser-r1', 'Cookies'),
      40_000,
    );
    write(
      join(mocks.userData, 'Partitions', 'geniro-browser-r2', 'Cookies'),
      40_000,
    );
    write(join(mocks.userData, 'Partitions', 'other-thing', 'data'), 30_000);

    const usage = await readAppStorage(mocks.userData, ['Partitions'], () =>
      Promise.resolve(new Set<string>()),
    );

    expect(usage.browserCache).toEqual([]);
    expect(usage.appData.map((entry) => entry.name)).toEqual([
      'Partitions',
      'Browser data',
    ]);
    const [others, browser] = usage.appData;
    expect(browser!.bytes).toBeGreaterThanOrEqual(80_000);
    expect(others!.bytes).toBeGreaterThanOrEqual(30_000);
    expect(others!.bytes).toBeLessThan(browser!.bytes);
  });

  it('counts the tabs of chats as browser data, under no name of a folder', async () => {
    write(join(mocks.userData, 'browser-tabs', 'r1.json'), 20_000);

    const usage = await readAppStorage(mocks.userData, ['browser-tabs'], () =>
      Promise.resolve(new Set()),
    );

    expect(usage.appData.map((entry) => entry.name)).toEqual(['Browser data']);
    expect(usage.appData[0]?.bytes).toBeGreaterThanOrEqual(20_000);
  });

  it('shows no Partitions entry when every partition is a browser jar', async () => {
    write(
      join(mocks.userData, 'Partitions', 'geniro-browser-r1', 'Cookies'),
      20_000,
    );

    const usage = await readAppStorage(mocks.userData, ['Partitions'], () =>
      Promise.resolve(new Set<string>()),
    );

    expect(usage.appData.map((entry) => entry.name)).toEqual(['Browser data']);
  });

  it('keeps a Partitions folder that holds nothing of the browser as it was', async () => {
    write(join(mocks.userData, 'Partitions', 'other-thing', 'data'), 20_000);

    const usage = await readAppStorage(mocks.userData, ['Partitions'], () =>
      Promise.resolve(new Set<string>()),
    );

    expect(usage.appData.map((entry) => entry.name)).toEqual(['Partitions']);
  });
});

describe('readAppStorage — a real worktree', () => {
  it("reads a linked worktree's checked-out branch, not the one it was made on", async () => {
    const repo = realpathSync(
      mkdtempSync(join(tmpdir(), 'geniro-storage-repo-')),
    );
    const git = (cwd: string, ...args: string[]): string =>
      execFileSync('git', args, { cwd, encoding: 'utf8' });
    try {
      git(repo, 'init', '-b', 'main');
      git(repo, 'config', 'user.email', 'spec@example.com');
      git(repo, 'config', 'user.name', 'Spec');
      writeFileSync(join(repo, 'README.md'), '# repo\n');
      git(repo, 'add', '.');
      git(repo, 'commit', '-m', 'first');
      const path = join(mocks.userData, 'worktrees', 't1');
      git(repo, 'worktree', 'add', '-b', 'geniro/task-t1', path);
      git(path, 'switch', '-c', 'feat/renamed');
      writeFileSync(
        join(mocks.userData, 'worktrees.json'),
        JSON.stringify([
          {
            taskId: 't1',
            path,
            branch: 'geniro/task-t1',
            folder: repo,
            createdAt: '',
          },
        ]),
      );

      const usage = await readAppStorage(mocks.userData, ['worktrees'], () =>
        Promise.resolve(new Set<string>()),
      );

      expect(usage.worktrees).toEqual([
        expect.objectContaining({
          name: 't1',
          kind: 'worktree',
          taskId: 't1',
          branch: 'feat/renamed',
          cardFinished: false,
        }),
      ]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
