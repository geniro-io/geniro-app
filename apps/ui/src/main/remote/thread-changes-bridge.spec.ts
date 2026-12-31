import {
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type ChangeText,
  type CommitList,
  type GitChange,
  type GitInfo,
  IPC,
  type Settings,
  type ThreadFolderChanges,
} from '../../shared/contracts';
import {
  REMOTE_CSRF_HEADER,
  type RemoteBridgeResponse,
} from '../../shared/remote';
import {
  initGitRepo,
  makeRepoDir,
  removeRepoDir,
  runGit,
  withFakeGit,
} from '../__tests__/git-changes-repo';
import type { DaemonSupervisor } from '../daemon-supervisor';

const userData = vi.hoisted(() => ({ path: '' }));
vi.mock('electron', () => ({
  app: { getPath: () => userData.path, getSystemLocale: () => 'en-US' },
  dialog: {},
  ipcMain: { handle: () => undefined },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
}));

import { registerIpc } from '../ipc';
import type { IpcRegistry } from '../ipc-registry';
import { DeviceRegistry } from './device-registry';
import { Pairing } from './pairing';
import { RemoteEvents } from './remote-events';
import { createRemoteRoutes } from './remote-routes';

vi.setConfig({ testTimeout: 30_000 });

const RUN = 'run-1';

let repo = '';
let other = '';
let trees = '';
let start = '';
/** The folder the thread works in, its own repository unless a test says. */
let cwd = '';
let named: string[] = [];
let projects: string[] = [];
let daemon: Server;
let down = false;
let deleted = false;
let location: string | null = null;
/** The folder here a chat of a server was started from. */
let startedFrom: string | null = null;
let owner = false;
let registry: IpcRegistry;
let bridge: (
  channel: string,
  ...args: unknown[]
) => Promise<RemoteBridgeResponse>;

/** What the daemon says of one thread: its folder, its start and which folders its tool calls name. */
function startDaemon(): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '', 'http://daemon');
    const answer = (value: unknown): void => {
      res.writeHead(down ? 503 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        const { paths } = JSON.parse(body) as { paths: string[] };
        answer({ named: paths.filter((path) => named.includes(path)) });
      });
      return;
    }
    if (url.pathname === '/v1/projects') {
      answer(projects.map((folder) => ({ folder })));
      return;
    }
    answer(
      !deleted &&
        url.pathname === '/v1/chats' &&
        (url.searchParams.get('runId') ?? RUN) === RUN &&
        (url.searchParams.get('cwd') ?? cwd) === cwd
        ? [
            {
              id: RUN,
              cwd,
              startSha: start,
              createdAt: '2020-01-01T00:00:00.000Z',
              location,
              machine: location === null ? null : { folder: startedFrom },
            },
          ]
        : [],
    );
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

beforeEach(async () => {
  userData.path = mkdtempSync(join(tmpdir(), 'geniro-bridge-'));
  repo = realpathSync(makeRepoDir());
  other = realpathSync(makeRepoDir());
  trees = realpathSync(makeRepoDir());
  start = initGitRepo(repo);
  cwd = repo;
  named = [];
  projects = [];
  down = false;
  deleted = false;
  location = null;
  startedFrom = null;
  owner = false;
  daemon = await startDaemon();
  const supervisor = {
    getHandle: () => ({
      host: '127.0.0.1',
      port: (daemon.address() as AddressInfo).port,
      token: 'token',
    }),
  } as unknown as DaemonSupervisor;
  const pairing = new Pairing();
  const deviceRegistry = new DeviceRegistry({
    filePath: join(userData.path, 'remote-devices.json'),
  });
  registry = registerIpc({
    supervisor,
    updates: {} as never,
    searchModel: {} as never,
    terminals: {} as never,
  });
  const routes = createRemoteRoutes({
    pairing,
    deviceRegistry,
    ipcRegistry: registry,
    events: new RemoteEvents(),
    twelveHourClock: () => false,
    timeZone: () => undefined,
    disconnectDevice: () => undefined,
  });
  const address = { host: '192.168.1.20', home: true };
  const request = {
    headers: { [REMOTE_CSRF_HEADER]: '1' },
    signedIn: null,
    address,
    remoteAddress: '192.168.1.50',
    userAgent: 'iPhone Safari',
  };
  const paired = routes.pair({
    ...request,
    body: { code: pairing.currentCode() },
  });
  const token = /geniro_remote=([^;]+)/.exec(paired.setCookie ?? '')![1]!;
  bridge = async (channel, ...args) =>
    (
      await routes.bridge({
        ...request,
        signedIn: {
          device: {
            ...deviceRegistry.signedIn(token, address)!,
            ...(owner ? { owner: true } : {}),
          },
          token,
        },
        body: { channel, args },
      })
    ).body as RemoteBridgeResponse;
});

afterEach(() => {
  daemon.close();
  for (const dir of [repo, other, trees, userData.path]) {
    removeRepoDir(dir);
  }
});

const writeSettings = (settings: Partial<Settings>): void =>
  writeFileSync(join(userData.path, 'settings.json'), JSON.stringify(settings));

const valueOf = (response: RemoteBridgeResponse): unknown => {
  expect(response).toHaveProperty('value');
  return (response as { value: unknown }).value;
};

async function listed(): Promise<ThreadFolderChanges[]> {
  return valueOf(
    await bridge(IPC.getThreadChanges, { runId: RUN, pullRequests: [] }),
  ) as ThreadFolderChanges[];
}

async function textOf(
  file: Pick<GitChange, 'path' | 'status' | 'hash'>,
  folder = repo,
): Promise<ChangeText> {
  const [text] = valueOf(
    await bridge(IPC.getChangeTexts, { runId: RUN, folder, files: [file] }),
  ) as ChangeText[];
  return text!;
}

const fileIn = (folders: ThreadFolderChanges[], path: string): GitChange =>
  folders[0]!.result.changes.find((change) => change.path === path)!;

describe('what a paired phone may read of the Mac’s folders', () => {
  it('reads the changes of a thread it names and the text of a file they list', async () => {
    writeFileSync(join(repo, 'README.md'), 'mine\n');
    writeFileSync(join(repo, 'fresh.txt'), 'new here\n');

    const folders = await listed();

    expect(folders.map(({ folder }) => folder)).toEqual([repo]);
    expect((await textOf(fileIn(folders, 'README.md'))).diff).toContain(
      '+mine',
    );
    expect((await textOf(fileIn(folders, 'fresh.txt'))).diff).toContain(
      '+new here',
    );
  });

  it('gives no text of a folder the thread does not hold, whatever file and version are named', async () => {
    const base = initGitRepo(other);
    // The same change in both, so the version named is one the other folder holds too.
    for (const dir of [repo, other]) {
      writeFileSync(join(dir, 'README.md'), 'mine\n');
    }
    const own = fileIn(await listed(), 'README.md');

    expect((await textOf(own)).diff).toContain('+mine');
    expect(await textOf(own, other)).toEqual({
      path: 'README.md',
      status: 'modified',
      unread: 'changed',
    });
    writeFileSync(join(other, 'README.md'), 'secret of another project\n');
    // Nor by the shape an older client sent, which named the folder and the base itself.
    const asBefore = await bridge(IPC.getChangeTexts, {
      dir: other,
      base,
      files: [{ path: 'README.md', oldPath: null, status: 'modified' }],
    });
    expect(asBefore).toHaveProperty('error');
    expect(JSON.stringify(asBefore)).not.toContain('secret');
  });

  it.each([
    ['a paired phone', (...asked: [string, unknown]) => bridge(...asked)],
    [
      'the Mac’s window',
      async (channel: string, request: unknown) =>
        registry.get(channel)!.handler({} as never, request),
    ],
  ])(
    'reads nothing here for a chat that works on a server, whoever asks (%s)',
    async (_who, ask) => {
      writeFileSync(join(repo, 'README.md'), 'of the Mac\n');
      const { path, status, hash } = fileIn(await listed(), 'README.md');
      location = 'machine:dev';

      for (const [channel, request] of [
        [IPC.getThreadChanges, { runId: RUN, pullRequests: [] }],
        [
          IPC.getChangeTexts,
          { runId: RUN, folder: repo, files: [{ path, status, hash }] },
        ],
      ] as const) {
        const answer = await Promise.resolve(ask(channel, request)).catch(
          (error: unknown) => ({ error: String(error) }),
        );
        expect(answer).toEqual({
          error: expect.stringContaining('on another machine') as string,
        });
      }
    },
  );

  it('gives no text of a file its lists did not hold: an ignored one, one unchanged, another version', async () => {
    writeFileSync(join(repo, '.gitignore'), '.env\n');
    writeFileSync(join(repo, '.env'), 'secret\n');
    writeFileSync(join(repo, 'fresh.txt'), 'new here\n');
    const folders = await listed();
    expect(fileIn(folders, '.env')).toBeUndefined();
    const { hash } = fileIn(folders, 'fresh.txt');

    for (const file of [
      { path: '.env', status: 'untracked' as const, hash },
      { path: 'README.md', status: 'modified' as const, hash },
      { path: 'fresh.txt', status: 'untracked' as const, hash: 'other' },
    ]) {
      expect(await textOf(file)).toMatchObject({ unread: 'changed' });
    }
  });

  it('gives no text of a listed file that was ignored, rewritten or replaced since', async () => {
    const later = ['ignored.txt', 'rewritten.txt', 'linked.txt'];
    for (const name of later) {
      writeFileSync(join(repo, name), 'listed\n');
    }
    const folders = await listed();
    writeFileSync(join(repo, '.gitignore'), 'ignored.txt\n');
    writeFileSync(join(repo, 'rewritten.txt'), 'secret\n');
    writeFileSync(join(other, 'secret.txt'), 'secret\n');
    rmSync(join(repo, 'linked.txt'));
    symlinkSync(join(other, 'secret.txt'), join(repo, 'linked.txt'));

    for (const name of later) {
      expect(await textOf(fileIn(folders, name))).toEqual({
        path: name,
        status: 'untracked',
        unread: 'changed',
      });
    }
  });

  it('adds only the worktrees the thread’s own tool calls name', async () => {
    const mine = join(trees, 'mine');
    const someone = join(trees, 'someone');
    for (const tree of [mine, someone]) {
      runGit(repo, ['worktree', 'add', '-q', '--detach', tree]);
      writeFileSync(join(tree, 'README.md'), `in ${tree}\n`);
    }
    named = [mine];

    const folders = await listed();
    expect(folders.map(({ folder }) => folder)).toEqual([repo, mine]);
    const change = folders[1]!.result.changes[0]!;

    expect((await textOf(change, mine)).diff).toContain(`+in ${mine}`);
    expect(await textOf(change, someone)).toMatchObject({ unread: 'changed' });
  });

  it('gives no text of a thread deleted since it was listed, nor of a folder the thread no longer names', async () => {
    const mine = join(trees, 'mine');
    runGit(repo, ['worktree', 'add', '-q', '--detach', mine]);
    for (const dir of [repo, mine]) {
      writeFileSync(join(dir, 'README.md'), 'secret\n');
    }
    named = [mine];
    const folders = await listed();
    const own = fileIn(folders, 'README.md');
    const theirs = folders[1]!.result.changes[0]!;
    expect((await textOf(theirs, mine)).diff).toContain('+secret');

    named = [];
    expect(await textOf(theirs, mine)).toMatchObject({ unread: 'changed' });
    expect((await textOf(own)).diff).toContain('+secret');

    deleted = true;
    const answer = await bridge(IPC.getChangeTexts, {
      runId: RUN,
      folder: repo,
      files: [{ path: own.path, status: own.status, hash: own.hash }],
    });
    expect(answer).toHaveProperty('error');
    expect(JSON.stringify(answer)).not.toContain('secret');
  });

  it.each(['deleted', 'out of the folder'] as const)(
    'gives no text git was still reading when the thread was %s',
    async (how) => {
      const mine = join(trees, 'mine');
      runGit(repo, ['worktree', 'add', '-q', '--detach', mine]);
      writeFileSync(join(mine, 'README.md'), 'secret\n');
      named = [mine];
      const { path, status, hash } = (await listed())[1]!.result.changes[0]!;

      const answer = await withFakeGit(
        (bin, realGit) => [
          `case "$*" in *"(top,literal)"*) ${realGit} "$@"; status=$?; : > "${bin}/read"; while [ ! -e "${bin}/go" ]; do sleep 0.05; done; exit $status;; esac`,
          `exec ${realGit} "$@"`,
        ],
        async (bin) => {
          const asked = bridge(IPC.getChangeTexts, {
            runId: RUN,
            folder: mine,
            files: [{ path, status, hash }],
          });
          await vi.waitFor(() =>
            expect(existsSync(join(bin, 'read'))).toBe(true),
          );
          if (how === 'deleted') {
            deleted = true;
          } else {
            named = [];
          }
          writeFileSync(join(bin, 'go'), '');
          return asked;
        },
      );

      expect(JSON.stringify(answer)).not.toContain('secret');
      if (how === 'deleted') {
        expect(answer).toHaveProperty('error');
      } else {
        expect(valueOf(answer)).toEqual([{ path, status, unread: 'changed' }]);
      }
    },
  );

  it('gives each of two versions asked for together its own answer', async () => {
    writeFileSync(join(repo, 'README.md'), 'first\n');
    const first = fileIn(await listed(), 'README.md');
    writeFileSync(join(repo, 'README.md'), 'second\n');
    const second = fileIn(await listed(), 'README.md');

    for (const files of [
      [first, second],
      [second, first],
    ]) {
      const texts = valueOf(
        await bridge(IPC.getChangeTexts, {
          runId: RUN,
          folder: repo,
          files: files.map(({ path, status, hash }) => ({
            path,
            status,
            hash,
          })),
        }),
      ) as ChangeText[];
      expect(texts[files.indexOf(first)]).toEqual({
        path: 'README.md',
        status: 'modified',
        unread: 'changed',
      });
      expect(texts[files.indexOf(second)]!.diff).toContain('+second');
    }
  });

  it.each([
    ['refused', 'exit 128'],
    [
      'was cut off asking what the folder is',
      'case "$*" in *--show-toplevel*) kill -KILL $$;; esac',
    ],
  ])(
    'still gives the texts of the last whole list after git %s many times',
    async (_what, script) => {
      const mine = join(trees, 'mine');
      runGit(repo, ['worktree', 'add', '-q', '--detach', mine]);
      writeFileSync(join(mine, 'README.md'), 'mine\n');
      named = [mine];
      const change = (await listed())[1]!.result.changes[0]!;

      await withFakeGit(
        (_bin, realGit) => [
          `if [ "$PWD" = "${mine}" ]; then ${script}; fi`,
          `exec ${realGit} "$@"`,
        ],
        async () => {
          for (let at = 0; at < 4; at += 1) {
            expect((await listed())[1]!.result.failed).toBe(true);
          }
        },
      );

      expect((await textOf(change, mine)).diff).toContain('+mine');
    },
  );

  it('fails the read rather than passing the folder alone off as the thread when its folders cannot be found', async () => {
    down = true;

    expect(
      await bridge(IPC.getThreadChanges, { runId: RUN, pullRequests: [] }),
    ).toHaveProperty('error');
  });

  describe('the commits of a folder', () => {
    const commitIn = (dir: string, subject: string): void => {
      writeFileSync(join(dir, 'README.md'), subject);
      runGit(dir, ['commit', '-qam', subject]);
    };
    const subjectsOf = (response: RemoteBridgeResponse): string[] =>
      (valueOf(response) as CommitList).commits.map(({ subject }) => subject);

    it('lists those of the thread’s folder and of a worktree its tool calls name', async () => {
      const mine = join(trees, 'mine');
      runGit(repo, ['worktree', 'add', '-q', '--detach', mine]);
      commitIn(repo, 'in the folder');
      commitIn(mine, 'in the worktree');
      named = [mine];

      expect(
        subjectsOf(await bridge(IPC.listCommits, repo, start, RUN)),
      ).toEqual(['in the folder']);
      expect(
        subjectsOf(await bridge(IPC.listCommits, mine, start, RUN)),
      ).toEqual(['in the worktree']);
    });

    it('refuses a folder that is not the thread’s, one of a project or a recent choice included', async () => {
      const base = initGitRepo(other);
      commitIn(other, 'secret of another project');
      const someone = join(trees, 'someone');
      runGit(repo, ['worktree', 'add', '-q', '--detach', someone]);
      commitIn(someone, 'secret of another thread');
      projects = [other];
      writeSettings({ recentFolders: [other] });

      for (const args of [
        [other, base, RUN],
        [someone, start, RUN],
        [`${repo}/../${basename(other)}`, base, RUN],
        [other, base],
        [repo, start],
      ]) {
        const answer = await bridge(IPC.listCommits, ...args);
        expect(answer).toHaveProperty('refusal');
        expect(JSON.stringify(answer)).not.toContain('secret');
      }
    });

    it('fails for a thread that is gone', async () => {
      deleted = true;

      expect(await bridge(IPC.listCommits, repo, start, RUN)).toHaveProperty(
        'error',
      );
    });
  });

  const BY_FOLDER = [IPC.getGitInfo, IPC.getGitStamp, IPC.readProjectCode];
  describe.each(BY_FOLDER)('%s', (channel) => {
    const foreign = async (): Promise<RemoteBridgeResponse> => {
      initGitRepo(other);
      return bridge(channel, other);
    };

    it('reads the folder of a thread', async () => {
      expect(await bridge(channel, repo)).toHaveProperty('value');
    });

    it.each([
      ['recent choices', () => ({ recentFolders: [other] })],
      ['default folder', () => ({ projectFolder: other })],
    ])(
      'refuses a folder of the %s, and lets no device write it there',
      async (_what, patch) => {
        expect(await bridge(IPC.updateSettings, patch())).toHaveProperty(
          'error',
        );
        writeSettings(patch());

        expect(await foreign()).toHaveProperty('refusal');
      },
    );

    it('refuses the folder of a project, which the device may set too', async () => {
      projects = [other];

      expect(await foreign()).toHaveProperty('refusal');
    });

    it('reads the folder here that a chat of a server was started from, never the path it has there', async () => {
      initGitRepo(other);
      location = 'machine:dev';
      startedFrom = other;

      expect(await bridge(channel, other)).toHaveProperty('value');
      expect(await bridge(channel, cwd)).toHaveProperty('refusal');
    });

    it('reads any folder for the owner of a server', async () => {
      owner = true;

      expect(await foreign()).toHaveProperty('value');
    });

    it('refuses any other folder, however it is written', async () => {
      expect(await foreign()).toHaveProperty('refusal');
      expect(
        await bridge(channel, `${repo}/../${basename(other)}`),
      ).toHaveProperty('refusal');
    });

    it('fails rather than answers while the daemon cannot say whose folder it is', async () => {
      down = true;

      expect(await foreign()).toHaveProperty('error');
    });
  });

  it('names the folder’s own branch alone, and the whole repository to the Mac', async () => {
    const elsewhere = join(trees, 'someone');
    runGit(repo, ['worktree', 'add', '-q', '-b', 'private-work', elsewhere]);
    runGit(repo, ['branch', 'private-idea']);

    const told = valueOf(await bridge(IPC.getGitInfo, repo)) as GitInfo;
    expect(told).toEqual({
      isRepo: true,
      branch: told.branch,
      branches: [told.branch],
      dirty: false,
      worktrees: [],
      worktreeOf: null,
    });
    expect(told.branch).not.toBeNull();

    expect(
      await registry.get(IPC.getGitInfo)!.handler({} as never, repo),
    ).toMatchObject({
      branches: expect.arrayContaining(['private-work', 'private-idea']),
      worktrees: [{ branch: 'private-work', path: elsewhere }],
    });
  });

  it('names the whole repository to the owner of a server', async () => {
    runGit(repo, ['branch', 'private-idea']);
    owner = true;

    expect(valueOf(await bridge(IPC.getGitInfo, repo))).toMatchObject({
      branches: expect.arrayContaining(['private-idea']) as string[],
    });
  });

  it('names the checkout a thread’s worktree was cut from without its path', async () => {
    const tree = join(trees, 'card');
    runGit(repo, ['worktree', 'add', '-q', '--detach', tree]);
    cwd = tree;

    const answer = await bridge(IPC.getGitInfo, tree);

    expect(valueOf(answer)).toMatchObject({ worktreeOf: basename(repo) });
    expect(JSON.stringify(answer)).not.toContain(repo);
  });

  it.each([IPC.getChangesBase, IPC.listWorktrees, IPC.readFileLines])(
    'refuses %s, which takes a folder of the caller’s choosing',
    async (channel) => {
      expect(await bridge(channel, repo, start)).toHaveProperty('refusal');
    },
  );
});
