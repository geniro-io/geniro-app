import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import {
  git,
  makeFixtureRepo,
  removeFixtureRepo,
} from './__tests__/worktree-service-repo';
import { folderAccount, useCodeAccountDaemon } from './code-account-env';
import type { TaskChange } from './daemon-keepalive';

const socket = vi.hoisted(() => ({
  held: new Set<string>(),
  heard: (_change: { taskId: string; reason: string }): void => undefined,
}));
vi.mock('./daemon-keepalive', () => ({
  DaemonKeepAlive: class {
    useDaemon = vi.fn();
    dispose = vi.fn();
    setArmed = vi.fn();
    hold = (reason: string): void => void socket.held.add(reason);
    onTaskChanged = (listener: (change: TaskChange) => void): void => {
      socket.heard = listener;
    };
  },
}));
const paths = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => paths.userData } }));
vi.mock('./settings', () => ({
  readSettings: () => ({}),
  rememberMergeMethod: vi.fn(),
}));

const { BackgroundWork } = await import('./background-work');
const { onKeptReasonsChanged, prepareWorktree, readKeptReasons } =
  await import('./worktree-service');

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 1,
  token: 'token',
  version: '1.0.0',
  startedAt: '2026-12-29T00:00:00.000Z',
};

let fixture: ReturnType<typeof makeFixtureRepo>;
let finished: string[];

beforeEach(() => {
  fixture = makeFixtureRepo();
  paths.userData = fixture.userData;
  finished = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/v1/tasks/finished')) {
      return Response.json({ taskIds: finished });
    }
    throw new Error('not asked in this spec');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  removeFixtureRepo(fixture);
});

const work = (windowless: boolean) =>
  new BackgroundWork({
    handle: () => HANDLE,
    report: () => undefined,
    windowless,
  });
const windowless = () => work(true);
const worktreeOf = async (taskId: string): Promise<string> =>
  (await prepareWorktree({ taskId, folder: fixture.repo })).path;

it('asks its daemon whose GitHub account to act as, with and without a window', async () => {
  const account = { login: 'work', env: { GH_CONFIG_DIR: '/data/work' } };
  vi.stubGlobal('fetch', async (url: string) =>
    url.endsWith('/v1/code-accounts/resolve')
      ? Response.json({ accounts: [account] })
      : Promise.reject(new Error('not asked in this spec')),
  );
  for (const isWindowless of [true, false]) {
    useCodeAccountDaemon(() => null);
    work(isWindowless);
    expect(await folderAccount('/repo')).toEqual(account);
  }
});

it('asks at once for the chats messages wait to start', async () => {
  const asked = vi.fn(async (_url: string) =>
    Response.json({ starts: [], listening: true }),
  );
  vi.stubGlobal('fetch', asked);
  socket.held.clear();
  work(false).daemonCameUp(HANDLE);
  await vi.waitFor(() => expect(socket.held).toContain('triggers'));
  expect(asked.mock.calls.map(([url]) => url)).toContain(
    'http://127.0.0.1:1/v1/triggers/due',
  );
});

describe('a Geniro no window listens for', () => {
  it('collects the copy of a finished card and of a deleted one, and leaves one an agent works in', async () => {
    windowless().daemonCameUp(HANDLE);
    const [done, deleted, working] = await Promise.all(
      ['done', 'deleted', 'working'].map(worktreeOf),
    );
    writeFileSync(join(done as string, 'unsaved.txt'), 'work\n');
    finished = ['done', 'deleted'];

    socket.heard({ taskId: 'done', reason: 'work-finished' });
    socket.heard({ taskId: 'deleted', reason: 'deleted' });
    socket.heard({ taskId: 'working', reason: 'work-finished' });

    await vi.waitFor(() => {
      expect(existsSync(done as string)).toBe(false);
      expect(existsSync(deleted as string)).toBe(false);
    });
    expect(existsSync(working as string)).toBe(true);
    expect(
      git(fixture.repo, 'show', '--name-only', '--format=', 'geniro/task-done'),
    ).toContain('unsaved.txt');
    expect(socket.held).toContain('windowless');
  });

  it('keeps unsaved work it cannot commit, with the reason for the board to read later', async () => {
    const background = windowless();
    const path = await worktreeOf('done');
    writeFileSync(join(path, 'unsaved.txt'), 'work\n');
    const hooks = join(fixture.repo, '.git', 'hooks');
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', {
      mode: 0o755,
    });
    finished = ['done'];

    socket.heard({ taskId: 'done', reason: 'work-finished' });

    await vi.waitFor(() =>
      expect(readKeptReasons()).toEqual({
        done: 'its unsaved changes could not be committed to its branch',
      }),
    );
    expect(existsSync(join(path, 'unsaved.txt'))).toBe(true);

    const changed = vi.fn();
    const stop = onKeptReasonsChanged(changed);
    rmSync(join(hooks, 'pre-commit'));
    background.daemonCameUp(HANDLE);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    stop();
    expect(readKeptReasons()).toEqual({});
    expect(existsSync(path)).toBe(false);
  });
});

describe('the app on a Mac', () => {
  it('leaves the copy of a card just finished to the open board', async () => {
    work(false);
    const path = await worktreeOf('done');
    finished = ['done'];
    const asked = vi.fn(fetch);
    vi.stubGlobal('fetch', asked);

    socket.heard({ taskId: 'done', reason: 'work-finished' });
    socket.heard({ taskId: 'done', reason: 'deleted' });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(asked).not.toHaveBeenCalled();
    expect(existsSync(path)).toBe(true);
  });
});
