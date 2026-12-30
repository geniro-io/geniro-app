import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import { accounts, chosen, NO_ACCOUNT } from './__tests__/fake-code-accounts';
import {
  git,
  makeFixtureRepo,
  removeFixtureRepo,
  TIMEOUT_MS,
} from './__tests__/worktree-service-repo';
import { FETCH_TIMEOUT_MS } from './worktree-base';
import { prepareFireWorktree, prepareWorktree } from './worktree-service';

vi.mock('./code-account-env', async (importOriginal) =>
  (await import('./__tests__/fake-code-accounts')).fakeCodeAccounts(
    importOriginal,
  ),
);

let root: string;
/** The server's own copy, where other people's work lands. */
let server: string;
/** The user's folder: a clone the tests let fall behind. */
let folder: string;

const commit = (repo: string, name: string): string => {
  writeFileSync(join(repo, name), `${name}\n`);
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', name);
  return git(repo, 'rev-parse', 'HEAD').trim();
};
const headOf = (repo: string): string => git(repo, 'rev-parse', 'HEAD').trim();
/** Someone pushes to `branch` of the server; the user's folder has not heard. */
const lands = (branch: string, name: string): string => {
  git(server, 'switch', '-q', branch);
  return commit(server, name);
};
const said: string[] = [];
const cut = (
  taskId: string,
): Promise<{ path: string; branch: string | null; reused: boolean }> =>
  prepareWorktree(
    { taskId, folder },
    { log: (level, message) => said.push(`${level} ${message}`) },
  );

beforeEach(() => {
  const fixture = makeFixtureRepo();
  mocks.userData = fixture.userData;
  server = fixture.repo;
  said.length = 0;
  git(server, 'switch', '-q', '-c', 'develop');
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-worktree-base-')));
  folder = join(root, 'folder');
  git(root, 'clone', '-q', server, folder);
  git(folder, 'config', 'user.email', 'spec@example.com');
  git(folder, 'config', 'user.name', 'Spec');
  git(folder, 'switch', '-q', 'main');
});

afterEach(() => {
  removeFixtureRepo({ userData: mocks.userData, repo: server });
  rmSync(root, { recursive: true, force: true });
});

describe('the base of a new copy', () => {
  it(
    'is the server’s default branch as it stands now for a card and a schedule run, and the folder is left as it was',
    async () => {
      const fresh = lands('develop', 'theirs.txt');
      const before = headOf(folder);
      writeFileSync(join(folder, 'mine.txt'), 'not committed\n');

      const card = await cut('t1');
      const fire = await prepareFireWorktree({
        fireId: 'f1',
        scheduleId: 's1',
        folder,
        branch: 'geniro/sched-nightly',
      });

      expect(headOf(card.path)).toBe(fresh);
      expect(headOf(fire.path)).toBe(fresh);
      expect(
        git(
          folder,
          'for-each-ref',
          '--format=%(upstream)',
          'refs/heads/geniro',
        ).trim(),
      ).toBe('');
      expect(headOf(folder)).toBe(before);
      expect(git(folder, 'branch', '--show-current').trim()).toBe('main');
      expect(git(folder, 'status', '--porcelain').trim()).toBe('?? mine.txt');
      expect(existsSync(join(folder, '.git', 'FETCH_HEAD'))).toBe(false);
      expect(said).toEqual([
        expect.stringMatching(new RegExp(`^info .*origin/develop, ${fresh}`)),
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    'is the server’s default branch too where main only holds a release merged on the server',
    async () => {
      commit(server, 'feature.txt');
      git(server, 'switch', '-q', 'main');
      git(server, 'merge', '-q', '--no-ff', '-m', 'release', 'develop');
      git(folder, 'pull', '-q', '--ff-only');
      const fresh = lands('develop', 'next.txt');

      expect(headOf((await cut('t1')).path)).toBe(fresh);
    },
    TIMEOUT_MS,
  );

  it(
    'is the folder itself while its main branch holds a commit not pushed yet',
    async () => {
      lands('develop', 'theirs.txt');
      const mine = commit(folder, 'mine.txt');

      expect(headOf((await cut('t1')).path)).toBe(mine);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['a feature branch', ['switch', '-q', '-c', 'feature/x']],
    ['a release branch', ['switch', '-q', '-c', 'release/1.x']],
    ['a detached HEAD', ['switch', '-q', '--detach']],
  ])(
    'is the folder itself on %s, though the server moved on',
    async (_name, args) => {
      git(folder, ...args);
      const before = headOf(folder);
      lands('develop', 'theirs.txt');

      expect(headOf((await cut('t1')).path)).toBe(before);
    },
    TIMEOUT_MS,
  );

  it(
    'is the folder itself on a develop that holds pushed work the default branch lacks',
    async () => {
      const ahead = lands('develop', 'theirs.txt');
      git(server, 'switch', '-q', 'main');
      const other = join(root, 'other');
      git(root, 'clone', '-q', server, other);
      git(other, 'switch', '-q', 'develop');
      folder = other;

      expect(headOf((await cut('t1')).path)).toBe(ahead);
    },
    TIMEOUT_MS,
  );

  it(
    'is the last known state of that branch when the server cannot be reached, and says why',
    async () => {
      const known = lands('develop', 'known.txt');
      git(folder, 'fetch', '-q');
      renameSync(server, `${server}-gone`);
      onTestFinished(() => renameSync(`${server}-gone`, server));

      expect(headOf((await cut('t1')).path)).toBe(known);
      expect(said).toEqual([expect.stringMatching(/^warn .*as last fetched/)]);
    },
    TIMEOUT_MS,
  );

  /** A server at a port of this Mac that handles each connection with `answer`. */
  const serve = async (answer: (socket: Socket) => void): Promise<void> => {
    const sockets: Socket[] = [];
    const listening: Server = createServer((socket) => {
      sockets.push(socket);
      socket.on('error', () => undefined);
      answer(socket);
    });
    await new Promise<void>((resolve) => {
      listening.listen(0, '127.0.0.1', resolve);
    });
    onTestFinished(() => {
      sockets.forEach((socket) => socket.destroy());
      listening.close();
    });
    const { port } = listening.address() as { port: number };
    git(
      folder,
      'remote',
      'set-url',
      'origin',
      `http://127.0.0.1:${port}/r.git`,
    );
  };

  it(
    'waits for a silent server for no longer than its limit',
    async () => {
      const known = lands('develop', 'known.txt');
      git(folder, 'fetch', '-q');
      let asked = (): void => undefined;
      const heard = new Promise<void>((resolve) => {
        asked = resolve;
      });
      await serve(() => asked());
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      onTestFinished(() => {
        vi.useRealTimers();
      });

      const made = cut('t1');
      await heard;
      vi.advanceTimersByTime(FETCH_TIMEOUT_MS);

      expect(headOf((await made).path)).toBe(known);
      expect(said).toEqual([expect.stringContaining('did not answer in 15 s')]);
      vi.runAllTimers();
    },
    TIMEOUT_MS,
  );

  it(
    'asks nobody for a password when the server wants one',
    async () => {
      const prompted = join(root, 'prompted');
      const askpass = join(root, 'askpass.sh');
      writeFileSync(askpass, `#!/bin/sh\ntouch '${prompted}'\n`);
      chmodSync(askpass, 0o755);
      vi.stubEnv('GIT_ASKPASS', askpass);
      vi.stubEnv('SSH_ASKPASS', askpass);
      onTestFinished(() => {
        vi.unstubAllEnvs();
      });
      git(folder, 'config', 'credential.helper', '');
      await serve((socket) =>
        socket.end(
          'HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="r"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
        ),
      );

      const made = await cut('t1');

      expect(headOf(made.path)).toBe(headOf(folder));
      expect(existsSync(prompted)).toBe(false);
      expect(said).toEqual([expect.stringMatching(/^warn /)]);
    },
    TIMEOUT_MS,
  );

  it(
    'is asked for as the account of the card’s or the schedule’s own project, each its own time',
    async () => {
      const asked = join(root, 'asked-as');
      const uploadPack = join(root, 'upload-pack.sh');
      writeFileSync(
        uploadPack,
        `#!/bin/sh\necho "$GH_CONFIG_DIR" >> '${asked}'\nexec git-upload-pack "$@"\n`,
      );
      chmodSync(uploadPack, 0o755);
      git(folder, 'config', 'remote.origin.uploadpack', `'${uploadPack}'`);
      accounts.of = (_folder, owner) =>
        owner?.taskId === 't1'
          ? chosen('work')
          : owner?.projectId === 'p1'
            ? chosen('own')
            : 'unknown';
      onTestFinished(() => {
        accounts.of = () => NO_ACCOUNT;
      });

      await cut('t1');
      await prepareFireWorktree({
        fireId: 'f1',
        scheduleId: 's1',
        folder,
        branch: 'geniro/sched-nightly',
        projectId: 'p1',
      });

      expect(readFileSync(asked, 'utf8')).toBe('/data/work\n/data/own\n');
    },
    TIMEOUT_MS,
  );

  it(
    'is asked for once for cards started together, and never for a card that has its copy or its branch',
    async () => {
      const asked = join(root, 'asked');
      const uploadPack = join(root, 'upload-pack.sh');
      writeFileSync(
        uploadPack,
        `#!/bin/sh\necho asked >> '${asked}'\nexec git-upload-pack "$@"\n`,
      );
      chmodSync(uploadPack, 0o755);
      git(folder, 'config', 'remote.origin.uploadpack', `'${uploadPack}'`);
      const times = (): number =>
        existsSync(asked)
          ? readFileSync(asked, 'utf8').trim().split('\n').length
          : 0;
      const kept = await cut('kept');
      git(folder, 'branch', 'geniro/task-left');
      expect(times()).toBe(1);

      const later = vi.spyOn(Date, 'now');
      onTestFinished(() => later.mockRestore());
      later.mockReturnValue(Date.now() + 3_600_000);
      writeFileSync(join(kept.path, 'half-done.txt'), 'not committed\n');
      expect(await cut('kept')).toMatchObject({
        path: kept.path,
        reused: true,
      });
      expect(existsSync(join(kept.path, 'half-done.txt'))).toBe(true);
      await cut('left');
      expect(times()).toBe(1);

      const fresh = lands('develop', 'theirs.txt');
      const made = await Promise.all(['t1', 't2', 't3'].map(cut));
      expect(made.map(({ path }) => headOf(path))).toEqual([
        fresh,
        fresh,
        fresh,
      ]);
      expect(headOf((await cut('t4')).path)).toBe(fresh);
      expect(times()).toBe(2);
    },
    TIMEOUT_MS,
  );
});
