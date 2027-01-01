import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

const mocks = vi.hoisted(() => ({
  userData: '',
  /** What taking a bundle into a repository waits for, told the refs it goes under. */
  beforeTaking: (_place: string): Promise<unknown> => Promise.resolve(),
  /** Makes the copy of a chat in place of git, told what it would be. */
  makeCopy: null as
    | ((
        project: string,
        path: string,
        checkout: readonly string[],
      ) => Promise<void>)
    | null,
}));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

vi.mock('../code-account-env', async (importOriginal) =>
  (await import('../__tests__/fake-code-accounts')).fakeCodeAccounts(
    importOriginal,
  ),
);

vi.mock('./code-store', async (importOriginal) => {
  const real = await importOriginal<typeof CodeStoreModule>();
  return {
    ...real,
    takeBundle: async (...args: Parameters<typeof real.takeBundle>) => {
      await mocks.beforeTaking(args[2]);
      return real.takeBundle(...args);
    },
  };
});

vi.mock('../worktree-lfs', async (importOriginal) => {
  const real = await importOriginal<typeof WorktreeLfsModule>();
  return {
    ...real,
    addFullCopy: (...args: Parameters<typeof real.addFullCopy>) =>
      mocks.makeCopy === null
        ? real.addFullCopy(...args)
        : mocks.makeCopy(args[0], args[1], args[2]),
  };
});

import { accounts, NO_ACCOUNT } from '../__tests__/fake-code-accounts';
import { guardProfileFolders, hideDataFolder } from '../key-files';
import { placeChat } from '../machine-chats/chat-place';
import type * as WorktreeLfsModule from '../worktree-lfs';
import { UNFINISHED_COPY } from '../worktree-lfs';
import { git, MacAndServer, OTHER_RUN, RUN } from './__tests__/mac-and-server';
import { takeChatCode } from './chat-code';
import type * as CodeStoreModule from './code-store';
import { codeFolderOf } from './code-store';
import { placeSchema } from './code-wire';
import { localFilesOf, localFilesSchema } from './local-files';
import { codeDir, putPiece } from './pieces';
import { Turns } from './turns';

/** Dozens of git processes on both sides. */
const TIMEOUT_MS = 30_000;

let two: MacAndServer;
beforeEach(async () => {
  two = new MacAndServer();
  await two.open();
  mocks.userData = two.data;
  vi.stubEnv('HOME', two.home);
});
afterEach(() => {
  mocks.makeCopy = null;
  vi.unstubAllEnvs();
  two.close();
});

const read = (...path: string[]) => readFileSync(join(...path), 'utf8');

describe(
  'the code of a chat started on a server',
  { timeout: TIMEOUT_MS },
  () => {
    it('is the folder as it stands here, unpushed commits and uncommitted changes with it', async () => {
      two.clone();
      two.write('unpushed.txt', 'unpushed');
      const head = two.commit('not pushed');
      two.write('a.txt', 'changed');
      two.write('staged.txt', 'staged');
      git(two.mac, 'add', 'staged.txt');
      two.write('new/naïve file.txt', 'new');
      git(two.mac, 'rm', '-q', '--cached', 'gone.txt');
      execRemove(join(two.mac, 'gone.txt'));
      const before = two.standing();
      const objects = git(two.mac, 'count-objects', '-v');

      const placed = await two.send();

      expect(placed.cwd).toBe(join(two.data, 'worktrees', `chat-${RUN}`));
      expect(placed.branch).toBe(`geniro/chat-${RUN}`);
      expect(placed.left).toEqual([]);
      expect(git(placed.cwd, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(placed.cwd, 'branch', '--show-current')).toBe(
        `geniro/chat-${RUN}`,
      );
      expect(read(placed.cwd, 'a.txt')).toBe('changed');
      expect(read(placed.cwd, 'unpushed.txt')).toBe('unpushed');
      expect(
        git(
          placed.cwd,
          '-c',
          'core.quotePath=false',
          'status',
          '--porcelain',
          '-uall',
        )
          .split('\n')
          .toSorted(),
      ).toEqual([
        ' D gone.txt',
        ' M a.txt',
        '?? "new/naïve file.txt"',
        '?? staged.txt',
      ]);
      expect(two.standing()).toEqual(before);
      expect(git(two.mac, 'count-objects', '-v')).toBe(objects);
    });

    describe('once a start of it was cut short', () => {
      const branch = `geniro/chat-${RUN}`;
      const path = () => join(two.data, 'worktrees', `chat-${RUN}`);
      const project = () => two.projects[0]!.folder;
      const listed = () => git(project(), 'worktree', 'list', '--porcelain');

      /** A chat of another run first, so the project stands there. */
      const changed = async (): Promise<void> => {
        two.clone();
        await two.send({ runId: OTHER_RUN });
        two.write('a.txt', 'changed');
      };

      /** Never comes back from making the copy, which it leaves as `leave` does. */
      const stopWhileMaking = async (leave: () => void): Promise<void> => {
        await new Promise<void>((stopped) => {
          mocks.makeCopy = (folder, _to, checkout) => {
            git(
              folder,
              'worktree',
              'add',
              '-q',
              '--lock',
              '--reason',
              UNFINISHED_COPY,
              ...checkout,
            );
            leave();
            stopped();
            return Promise.withResolvers<void>().promise;
          };
          void two.send();
        });
        mocks.makeCopy = null;
      };

      /** What the app does as it opens again, with nothing of before in memory, and what clears up after a start its Mac gave up. */
      const open = async (): Promise<void> => {
        vi.resetModules();
        const [places, worktrees] = await Promise.all([
          import('../machine-chats/chat-place'),
          import('../worktree-service'),
        ]);
        two.placing = places.placeChat;
        await worktrees.reapFinishedWorktrees({
          chat: async (ids) => new Set(ids.filter((id) => id === RUN)),
        });
      };

      const unlock = () => git(project(), 'worktree', 'unlock', path());

      it.each<[string, () => void]>([
        [
          'as the copy was half filled',
          () => {
            rmSync(join(path(), 'a.txt'));
            writeFileSync(join(path(), 'half'), '');
          },
        ],
        [
          'with the folder of the copy gone and git still holding it',
          () => rmSync(path(), { recursive: true }),
        ],
        [
          'with nothing but the branch left',
          () =>
            git(project(), 'worktree', 'remove', '--force', '--force', path()),
        ],
      ])('%s, is all there on the next', async (_when, leave) => {
        await changed();
        await stopWhileMaking(leave);
        two.write('later.txt', 'later');
        git(two.mac, 'add', 'later.txt');
        git(two.mac, 'commit', '-qm', 'later');
        await open();

        const placed = await two.send();

        expect(placed.branch).toBe(branch);
        expect(read(placed.cwd, 'a.txt')).toBe('changed');
        expect(git(placed.cwd, 'status', '--porcelain')).toBe(' M a.txt');
        expect(git(placed.cwd, 'log', '-1', '--format=%s')).toBe('later');
        expect(listed()).not.toContain('locked');
        expect(git(project(), 'config', '--local', '--list')).not.toContain(
          'unfinished',
        );
      });

      it('with a whole copy the changes are not in, refuses and keeps it, and is all there once the user removed it', async () => {
        await changed();
        await stopWhileMaking(unlock);
        two.write('mine', 'saved by hand', path());
        await open();

        for (let tries = 0; tries < 2; tries += 1) {
          await expect(two.send()).rejects.toThrow('already exists');
        }
        expect(read(path(), 'mine')).toBe('saved by hand');

        rmSync(path(), { recursive: true });
        const placed = await two.send();
        expect(git(placed.cwd, 'status', '--porcelain')).toBe(' M a.txt');
      });

      it('is all there after its project could not be reached for a while', async () => {
        await changed();
        await stopWhileMaking(() => undefined);
        const away = join(two.root, 'away');
        renameSync(project(), away);
        await open();
        renameSync(away, project());

        const placed = await two.send();

        expect(read(placed.cwd, 'a.txt')).toBe('changed');
        expect(git(placed.cwd, 'status', '--porcelain')).toBe(' M a.txt');
      });

      it('refuses over a branch that holds a commit of its own, and keeps it', async () => {
        await changed();
        await stopWhileMaking(() => {
          two.write('mine', 'mine', path());
          two.commit('by hand', path());
          git(project(), 'worktree', 'remove', '--force', '--force', path());
        });
        await open();

        await expect(two.send()).rejects.toThrow(branch);

        expect(existsSync(path())).toBe(false);
        expect(git(project(), 'log', '-1', '--format=%s', branch)).toBe(
          'by hand',
        );
      });

      it('is all there when it is tried again after its copy could not be made', async () => {
        await changed();
        mocks.makeCopy = async (folder, _to, [, , name, , head]) => {
          git(folder, 'branch', name!, head!);
          throw new Error('no space left on the disk');
        };
        await expect(two.send()).rejects.toThrow('no space left on the disk');
        mocks.makeCopy = null;

        const placed = await two.send();

        expect(git(placed.cwd, 'status', '--porcelain')).toBe(' M a.txt');
      });

      it('keeps the folder, the file its post-checkout hook wrote and the branch when that hook fails', async () => {
        await changed();
        const hook = join(project(), '.git', 'hooks', 'post-checkout');
        two.write(
          'post-checkout',
          '#!/bin/sh\necho why > hook.log\nexit 3\n',
          dirname(hook),
        );
        chmodSync(hook, 0o755);

        await expect(two.send()).rejects.toThrow();
        rmSync(hook);
        await open();
        await expect(two.send()).rejects.toThrow('already exists');

        expect(read(path(), 'hook.log')).toBe('why\n');
        expect(git(path(), 'branch', '--show-current')).toBe(branch);
      });
    });

    it('comes from where the server can clone it, and only what is missing there from here', async () => {
      two.clone();
      two.write('apps/ui/page.txt', 'mine');

      const placed = await two.send({ folder: join(two.mac, 'apps', 'ui') });

      expect(placed.cwd.endsWith(`chat-${RUN}/apps/ui`)).toBe(true);
      expect(read(placed.cwd, 'page.txt')).toBe('mine');
      expect(two.projects).toEqual([
        { id: 'p1', name: 'shelf', folder: join(two.home, 'Geniro', 'shelf') },
      ]);
      expect(git(two.projects[0]!.folder, 'remote', 'get-url', 'origin')).toBe(
        two.shelfUrl,
      );
      expect(git(two.projects[0]!.folder, 'status', '--porcelain')).toBe('');
    });

    describe('at a GitLab of the user’s own that the Mac reaches by SSH', () => {
      const OLD = 'git.acme.test';
      const NEW = 'git.acme.test:8443';
      const web = (host: string) => `https://${host}/team/shelf.git`;
      const origin = 'ssh://git@git.acme.test:2222/team/shelf.git';
      const asked = () => read(two.home, 'asked.log');
      /** `glab` of the server is signed in to these, each with the SSH address of its projects, and keeps what it was asked. */
      const signedInTo = (hosts: Record<string, string>) => {
        for (const host of Object.keys(hosts)) {
          const config = (key: string, value: string) =>
            git(two.home, 'config', '--global', '--add', key, value);
          config(`url.${two.shelfUrl}.insteadOf`, web(host));
          config(`credential.https://${host}.helper`, '');
          config(
            `credential.https://${host}.helper`,
            '!/home/me/.local/bin/glab auth git-credential',
          );
        }
        two.write(
          '.local/bin/glab',
          [
            '#!/bin/sh',
            `echo "$GITLAB_HOST $*" >> '${join(two.home, 'asked.log')}'`,
            '[ "$*" = "api projects?membership=true&simple=true&per_page=1" ] || exit 1',
            'case "$GITLAB_HOST" in',
            ...Object.entries(hosts).map(
              ([host, ssh]) =>
                `'${host}') echo '${JSON.stringify([
                  {
                    ssh_url_to_repo: `${ssh}tools/first.git`,
                    http_url_to_repo: `https://${host}/tools/first.git`,
                  },
                ])}' ;;`,
            ),
            'esac',
            '',
          ].join('\n'),
          two.home,
        );
        chmodSync(join(two.home, '.local/bin/glab'), 0o755);
        two.clone();
        git(two.mac, 'remote', 'set-url', 'origin', origin);
      };
      const originThere = () =>
        git(
          two.projects[0]!.folder,
          'config',
          '--local',
          '--get',
          'remote.origin.url',
        );

      it('is cloned over HTTPS from the one that answers at the SSH address of the Mac, though another has the same name, and is named to neither', async () => {
        signedInTo({
          [OLD]: 'git@git.acme.test:',
          [NEW]: 'ssh://git@git.acme.test:2222/',
        });
        await two.send();
        expect(originThere()).toBe(web(NEW));
        expect(asked()).toContain(NEW);
        expect(asked()).not.toContain('shelf');

        // Another Geniro window of the server knows nothing of the first start.
        two.projects = [];
        await two.send({ runId: OTHER_RUN });
        expect(two.projects).toMatchObject([
          { folder: join(two.home, 'Geniro', 'shelf') },
        ]);
      });

      it.each([
        ['none of them answers there', { [OLD]: 'git@git.acme.test:' }],
        [
          'more than one does',
          {
            [OLD]: 'ssh://git@git.acme.test:2222/',
            [NEW]: 'ssh://git@git.acme.test:2222/',
          },
        ],
      ])(
        'keeps the address of the Mac where %s, and has its code from here',
        async (_, hosts) => {
          signedInTo(hosts);
          const placed = await two.send();
          expect(originThere()).toBe(origin);
          expect(read(placed.cwd, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
          expect(asked()).not.toContain('shelf');
        },
      );

      it('is named to no GitLab when it is a private one of GitHub', async () => {
        signedInTo({ [OLD]: 'git@git.acme.test:' });
        const secret = 'git@github.com:acme-corp/secret.git';
        git(two.mac, 'remote', 'set-url', 'origin', secret);
        const web = 'https://github.com/acme-corp/secret.git';
        const nearby = `url.${two.shelfUrl}.insteadOf`;
        git(two.home, 'config', '--global', '--add', nearby, web);
        two.write('bin/ssh', '#!/bin/sh\nexit 255\n', two.home);
        chmodSync(join(two.home, 'bin/ssh'), 0o755);
        vi.stubEnv('PATH', `${join(two.home, 'bin')}:${process.env.PATH}`);

        const placed = await two.send();

        expect(originThere()).toBe(web);
        expect(read(placed.cwd, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
        expect(asked()).not.toMatch(/acme-corp|secret/u);
      });

      it('is the same project by either form of its SSH address', async () => {
        signedInTo({ [NEW]: 'git@ssh.acme.test:' });
        git(
          two.mac,
          'remote',
          'set-url',
          'origin',
          'ssh://git@ssh.acme.test/team/shelf.git',
        );
        await two.send();
        expect(originThere()).toBe(web(NEW));
      });
    });

    it('takes a change made in the same second as the last commit, of the same length', async () => {
      two.clone();
      const at = Math.floor(Date.now() / 1000) - 60;
      git(two.mac, 'config', 'core.trustctime', 'false');
      utimesSync(join(two.mac, 'gone.txt'), at, at);
      git(two.mac, 'update-index', '-q', '--refresh');
      two.write('gone.txt', 'here');
      for (const path of ['gone.txt', '.git/index']) {
        utimesSync(join(two.mac, path), at, at);
      }

      const placed = await two.send();

      expect(read(placed.cwd, 'gone.txt')).toBe('here');
    });

    it('comes from here whole when the server is not let in at its address', async () => {
      two.clone();
      two.isShut = true;

      const placed = await two.send();

      expect(read(placed.cwd, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
      expect(git(placed.cwd, 'log', '--format=%s')).toBe('first');
    });

    it('comes from here when the clone here is shallow and the server is not let in', async () => {
      two.clone();
      two.write('b.txt', 'b');
      two.commit('second');
      git(two.root, 'clone', '-q', '--depth', '1', `file://${two.mac}`, 'thin');
      git(join(two.root, 'thin'), 'remote', 'set-url', 'origin', two.shelfUrl);
      two.isShut = true;

      const placed = await two.send({ folder: join(two.root, 'thin') });

      expect(git(placed.cwd, 'log', '--format=%s')).toBe('second');
      expect(read(placed.cwd, 'b.txt')).toBe('b');
    });

    it('hides none of the history the server has when the clone here is shallow', async () => {
      two.clone();
      two.write('b.txt', 'b');
      two.commit('second');
      two.publish();
      await two.send();
      const project = two.projects[0]!.folder;
      git(two.mac, 'checkout', '-q', '-b', 'side', 'HEAD~1');
      two.write('side.txt', 'side');
      two.commit('on the side');
      const bare = join(two.root, 'shelf.git');
      git(two.mac, 'push', '-q', bare, 'side');
      const thin = join(two.root, 'thin');
      git(two.root, 'clone', '-q', '--depth', '1', `file://${bare}`, 'thin');
      git(thin, 'fetch', '-q', '--depth', '1', 'origin', 'side:side');
      git(thin, 'remote', 'set-url', 'origin', two.shelfUrl);
      two.write('a.txt', 'changed', thin);

      const placed = await two.send({ folder: thin, runId: OTHER_RUN });

      expect(read(placed.cwd, 'a.txt')).toBe('changed');
      expect(git(project, 'log', '--format=%s', 'origin/main')).toBe(
        'second\nfirst',
      );
      expect(existsSync(join(project, '.git', 'shallow'))).toBe(false);
    });

    it('leaves no cut in the history there when the code could not be taken', async () => {
      two.clone();
      await two.send();
      const project = two.projects[0]!.folder;
      const missing = 'c'.repeat(40);
      await putPiece(codeDir(OTHER_RUN), 'code', 0, Buffer.from('broken'));

      await expect(
        takeChatCode(project, OTHER_RUN, {
          head: missing,
          work: null,
          isSent: true,
          shallow: [missing],
        }),
      ).rejects.toThrow();

      expect(existsSync(join(project, '.git', 'shallow'))).toBe(false);
    });

    /** A project there with what is published, and a shallow clone here whose history begins where that one has nothing. */
    async function thinClone(): Promise<{ thin: string; project: string }> {
      two.clone();
      two.write('b.txt', 'b');
      two.commit('second');
      two.publish();
      await two.send();
      two.write('c.txt', 'c');
      two.commit('third');
      two.write('d.txt', 'd');
      two.commit('fourth');
      const thin = join(two.root, 'thin');
      git(two.root, 'clone', '-q', '--depth', '1', `file://${two.mac}`, 'thin');
      git(thin, 'remote', 'set-url', 'origin', two.shelfUrl);
      return { thin, project: two.projects[0]!.folder };
    }

    const refsOfChat = (project: string, runId: string) =>
      git(project, 'for-each-ref', `refs/geniro/chats/${runId}`);
    /** Something in the way of a chat's folder. */
    const occupy = (runId: string) =>
      two.write('x', 'x', join(two.data, 'worktrees', `chat-${runId}`));

    it('takes back the cut and the refs of code it could make no folder for', async () => {
      const { thin, project } = await thinClone();
      occupy(OTHER_RUN);

      await expect(
        two.send({ folder: thin, runId: OTHER_RUN }),
      ).rejects.toThrow('already exists');

      expect(existsSync(join(project, '.git', 'shallow'))).toBe(false);
      expect(refsOfChat(project, OTHER_RUN)).toBe('');
      expect(git(project, 'rev-list', '--count', 'origin/main')).toBe('2');
      git(project, 'fsck', '--connectivity-only');

      rmSync(join(two.data, 'worktrees', `chat-${OTHER_RUN}`), {
        recursive: true,
      });
      const again = await two.send({ folder: thin, runId: OTHER_RUN });
      expect(git(again.cwd, 'log', '--format=%s')).toBe('fourth');
      git(project, 'fsck', '--connectivity-only');
    });

    it('keeps the cut a branch it did make stands on, with the history whole to git', async () => {
      const { thin, project } = await thinClone();
      two.write('.env', 'KEY=1', thin);
      two.mayTake = true;
      const exclude = join(project, '.git', 'info', 'exclude');
      rmSync(exclude, { force: true });
      mkdirSync(exclude, { recursive: true });

      await expect(
        two.send({ folder: thin, runId: OTHER_RUN }),
      ).rejects.toThrow();

      expect(refsOfChat(project, OTHER_RUN)).toBe('');
      git(project, 'fsck', '--connectivity-only');
      expect(
        git(project, 'log', '--format=%s', `geniro/chat-${OTHER_RUN}`),
      ).toBe('fourth');
    });

    it('keeps the history of a chat whose code came with another’s that then failed', async () => {
      const { thin, project } = await thinClone();
      const failingRun = OTHER_RUN;
      const keptRun = '5b0e2c9a-7d14-4f6b-8a3e-1c2d9f4b6a70';
      occupy(failingRun);
      const arrived = new Map<string, () => Promise<unknown>>();
      two.placing = (input, handle) => {
        const done =
          Promise.withResolvers<Awaited<ReturnType<typeof placeChat>>>();
        arrived.set((input as { runId: string }).runId, () => {
          const placing = placeChat(input, handle);
          placing.then(done.resolve, done.reject);
          return placing;
        });
        return done.promise;
      };
      const failing = two.send({ folder: thin, runId: failingRun });
      const kept = two.send({ folder: thin, runId: keptRun });
      await vi.waitFor(() => expect(arrived.size).toBe(2));

      // The first is held with its cut written until the second has come as far
      // as it can: behind it in the queue, or on to a bundle of its own.
      const queued = vi.spyOn(Turns.prototype, 'run');
      const release = Promise.withResolvers<void>();
      const taking = new Set<string>();
      mocks.beforeTaking = async (place) => {
        taking.add(place);
        await (place === `chats/${failingRun}` ? release.promise : failed);
      };
      onTestFinished(() => {
        mocks.beforeTaking = () => Promise.resolve();
        queued.mockRestore();
      });
      const failed = arrived.get(failingRun)!().catch(() => undefined);
      await vi.waitFor(() => expect(taking).toContain(`chats/${failingRun}`));
      void arrived.get(keptRun)!();
      await vi.waitFor(() =>
        expect(
          taking.has(`chats/${keptRun}`) ||
            queued.mock.calls.filter(([name]) => name === project).length === 2,
        ).toBe(true),
      );
      release.resolve();

      await expect(failing).rejects.toThrow('already exists');
      const placed = await kept;
      expect(git(placed.cwd, 'log', '--format=%s')).toBe('fourth');
      expect(read(project, '.git', 'shallow')).toBe(
        `${git(thin, 'rev-parse', 'HEAD')}\n`,
      );
      git(project, 'fsck', '--connectivity-only');
    });

    it('keeps what a chat that stands was started from when placing it again fails', async () => {
      two.clone();
      two.write('config/.env', 'KEY=1');
      two.mayTake = true;
      const { cwd, place } = await two.send();
      const project = two.projects[0]!.folder;
      const refs = refsOfChat(project, RUN);
      rmSync(join(cwd, 'config'), { recursive: true });
      writeFileSync(join(cwd, 'config'), 'a file now');

      await expect(two.send({ again: place })).rejects.toThrow();

      expect(refs).not.toBe('');
      expect(refsOfChat(project, RUN)).toBe(refs);
    });

    it('works in the very folder that was picked, empty here or gone from the branch since', async () => {
      two.clone();
      mkdirSync(join(two.mac, 'apps', 'new'));

      const empty = await two.send({ folder: join(two.mac, 'apps', 'new') });
      expect(empty.cwd.endsWith(`chat-${RUN}/apps/new`)).toBe(true);
      expect(statSync(empty.cwd).isDirectory()).toBe(true);

      const picked = await two.send({
        folder: join(two.mac, 'apps', 'ui'),
        runId: OTHER_RUN,
      });
      rmSync(picked.cwd, { recursive: true });
      two.archived = [OTHER_RUN];
      await two.release(OTHER_RUN);
      const again = await two.send({ again: picked.place, runId: OTHER_RUN });
      expect(again.cwd).toBe(picked.cwd);
      expect(statSync(again.cwd).isDirectory()).toBe(true);
    });

    it('needs no address: a repository made here is made there once, and the next chat sends only what is new', async () => {
      two.clone();
      git(two.mac, 'remote', 'remove', 'origin');
      writeFileSync(
        join(two.mac, 'large.bin'),
        Buffer.alloc(300_000, 'geniro-'),
      );
      two.write(
        'noise.txt',
        Array.from({ length: 40_000 }, (_, at) => `${at * 7919}`).join(' '),
      );
      two.commit('large');
      await two.send();
      const first = two.sent;

      two.write('small.txt', 'small');
      const placed = await two.send({ runId: OTHER_RUN });

      expect(read(placed.cwd, 'small.txt')).toBe('small');
      expect(two.projects).toHaveLength(1);
      expect(first).toBeGreaterThan(50_000);
      expect(two.sent - first).toBeLessThan(5_000);
    });

    it('is never mixed with another project of that name there', async () => {
      two.clone();
      git(two.mac, 'remote', 'remove', 'origin');
      const theirs = join(two.home, 'Geniro', 'shelf');
      mkdirSync(theirs, { recursive: true });
      writeFileSync(join(theirs, 'theirs.txt'), 'theirs');

      await two.send();

      expect(two.projects[0]?.folder).toBe(`${theirs}-2`);
      expect(read(theirs, 'theirs.txt')).toBe('theirs');
      expect(existsSync(join(theirs, '.git'))).toBe(false);
    });

    it('takes nothing away that came to stand under its name while it was cloned', async () => {
      two.clone();
      two.isShut = true;
      const theirs = join(two.home, 'Geniro', 'shelf');
      two.whenAsked = () => two.write('theirs.txt', 'theirs', theirs);

      const { cwd } = await two.send();

      expect(read(theirs, 'theirs.txt')).toBe('theirs');
      expect(two.projects[0]?.folder).toBe(`${theirs}-2`);
      expect(read(cwd, 'gone.txt')).toBe('gone');
      expect(readdirSync(dirname(theirs)).toSorted()).toEqual([
        'shelf',
        'shelf-2',
      ]);
    });

    it('needs no repository either', async () => {
      const notes = join(two.root, 'notes');
      two.write('plan.md', 'plan', notes);
      two.write('.env', 'KEY=1', notes);

      const placed = await two.send({ folder: notes });

      expect(read(placed.cwd, 'plan.md')).toBe('plan');
      expect(git(placed.cwd, 'status', '--porcelain')).toBe('');
      expect(placed.left).toEqual(['.env']);
      expect(existsSync(join(placed.cwd, '.env'))).toBe(false);
      expect(existsSync(join(notes, '.git'))).toBe(false);
      expect(placed.branch).toBeNull();
    });

    it('is the base as its server holds it for a card with a copy of its own', async () => {
      two.clone();
      const other = join(two.root, 'other');
      git(two.root, 'clone', '-q', 'shelf.git', other);
      two.write('newest.txt', 'newest', other);
      const newest = two.commit('newest', other);
      two.publish(other);
      two.write('a.txt', 'half done');

      const asked = vi.fn(() => NO_ACCOUNT);
      accounts.of = asked;
      const placed = await two.send({ freshCopy: true, projectId: 'shop' });
      expect(asked).toHaveBeenCalledWith(expect.any(String), {
        projectId: 'shop',
      });

      expect(git(placed.cwd, 'rev-parse', 'HEAD')).toBe(newest);
      expect(git(placed.cwd, 'status', '--porcelain')).toBe('');
      expect(read(two.mac, 'a.txt')).toBe('half done');
    });

    it('leaves settings files here until the user lets them go, and says which', async () => {
      two.clone();
      two.write('.gitignore', '.env*\n!.env.example\nlocal/\n');
      two.write('.worktreeinclude', 'local/tool.json\n');
      two.commit('ignore');
      two.write('.env', 'KEY=1');
      two.write('apps/ui/.env.local', 'KEY=2');
      two.write('.env.example', 'KEY=');
      two.write('local/tool.json', '{}');
      two.write('local/cache.bin', 'cache');

      const without = await two.send();
      expect(without.left).toEqual([
        '.env',
        'apps/ui/.env.local',
        'local/tool.json',
      ]);
      expect(existsSync(join(without.cwd, '.env'))).toBe(false);
      expect(read(without.cwd, '.env.example')).toBe('KEY=');

      two.mayTake = true;
      const placed = await two.send({ runId: OTHER_RUN });
      expect(placed.left).toEqual([]);
      expect(read(placed.cwd, 'apps/ui/.env.local')).toBe('KEY=2');
      expect(read(placed.cwd, 'local/tool.json')).toBe('{}');
      expect(existsSync(join(placed.cwd, 'local/cache.bin'))).toBe(false);
      expect(git(placed.cwd, 'log', '--all', '--format=%s', '--', '.env')).toBe(
        '',
      );
      expect(existsSync(join(two.data, 'machine-code', OTHER_RUN))).toBe(false);
    });

    it('leaves a settings file here that is only in the index, and takes one the project has in its history as it stands', async () => {
      two.clone();
      two.write('config/.env', 'KEY=shared');
      two.commit('shared');
      two.write('config/.env', 'KEY=changed');
      two.write('.env', 'KEY=1');
      two.write('config/.env.local', 'KEY=2');
      two.write('code.ts', 'code');
      git(two.mac, 'add', '-f', '.');
      const before = two.standing();

      const without = await two.send();
      expect(without.left).toEqual(['.env', 'config/.env.local']);
      expect(existsSync(join(without.cwd, '.env'))).toBe(false);
      expect(read(without.cwd, 'code.ts')).toBe('code');
      expect(read(without.cwd, 'config/.env')).toBe('KEY=changed');
      expect(
        git(without.cwd, 'log', '--all', '--format=%s', '--', '.env'),
      ).toBe('');
      expect(two.standing()).toEqual(before);

      two.mayTake = true;
      const placed = await two.send({ runId: OTHER_RUN });
      expect(placed.left).toEqual([]);
      expect(read(placed.cwd, '.env')).toBe('KEY=1');
      expect(git(placed.cwd, 'log', '--all', '--format=%s', '--', '.env')).toBe(
        '',
      );
    });

    it('leaves one in the index of a repository with no commit yet', async () => {
      const young = join(two.root, 'young');
      two.write('.env', 'KEY=1', young);
      two.write('code.ts', 'code', young);
      git(young, 'init', '-q');
      git(young, 'add', '-f', '.');

      const placed = await two.send({ folder: young });

      expect(placed.left).toEqual(['.env']);
      expect(read(placed.cwd, 'code.ts')).toBe('code');
      expect(existsSync(join(placed.cwd, '.env'))).toBe(false);
    });

    it('stands on the server until its settings files are as they came, and is put away then', async () => {
      two.clone();
      two.write('.env', 'KEY=1');
      two.write('config/.env.local', 'KEY=2');
      two.mayTake = true;
      const { cwd } = await two.send();
      writeFileSync(join(cwd, 'made.txt'), 'made');
      writeFileSync(join(cwd, '.env'), 'KEY=made there');
      two.archived = [RUN];

      await two.release();
      await two.release();
      expect(read(cwd, '.env')).toBe('KEY=made there');
      expect(read(cwd, 'made.txt')).toBe('made');

      const again = await two.send();
      expect(again.cwd).toBe(cwd);
      expect(read(cwd, '.env')).toBe('KEY=made there');
      await two.release();
      expect(existsSync(cwd)).toBe(true);

      writeFileSync(join(cwd, '.env'), 'KEY=1');
      rmSync(join(cwd, 'config/.env.local'));
      await two.release();
      expect(existsSync(cwd)).toBe(false);
    });

    it('is put away though the project there had a settings file of its own in the place', async () => {
      two.clone();
      two.write('.gitignore', '.env\n');
      two.write('.worktreeinclude', '.env\n');
      two.commit('ignore');
      two.write('.env', 'KEY=1');
      two.mayTake = true;
      await two.send();
      const project = join(two.home, 'Geniro', 'shelf');
      writeFileSync(join(project, '.env'), 'KEY=of the server');
      writeFileSync(join(project, '.worktreeinclude'), '.env\n');
      const { cwd } = await two.send({ runId: OTHER_RUN });
      expect(read(cwd, '.env')).toBe('KEY=of the server');
      two.archived = [OTHER_RUN];

      await two.release(OTHER_RUN);

      expect(existsSync(cwd)).toBe(false);
    });

    it('stands on the server while git calls it clean and a settings file was changed there', async () => {
      two.clone();
      two.write('.env', 'KEY=1');
      two.mayTake = true;
      const { cwd } = await two.send();
      writeFileSync(join(cwd, '.env'), 'KEY=made there');
      expect(git(cwd, 'status', '--porcelain')).toBe('');
      two.archived = [RUN];

      await two.release();

      expect(read(cwd, '.env')).toBe('KEY=made there');
    });

    it('keeps the settings files it was let take out of every commit there', async () => {
      two.clone();
      two.write('.env', 'KEY=1');
      two.write('apps/[id] copy/.env', 'KEY=2');
      writeFileSync(join(two.mac, '.git', 'info', 'exclude'), '.env\n');
      two.mayTake = true;

      const { cwd } = await two.send();
      writeFileSync(join(cwd, 'made.txt'), 'made');
      git(cwd, 'add', '-A');

      expect(read(cwd, 'apps/[id] copy/.env')).toBe('KEY=2');
      expect(git(cwd, 'diff', '--cached', '--name-only')).toBe('made.txt');
    });

    it('finds them in a folder git ignores whole and in one without git, and says which are too large', async () => {
      two.clone();
      two.write('.gitignore', 'config/\nnode_modules/\n');
      two.commit('ignore');
      two.write('config/deep/.env.local', 'KEY=1');
      two.write('config/other.txt', 'other');
      two.write('node_modules/x/.env', 'KEY=2');
      two.write('.env', '');
      truncateSync(join(two.mac, '.env'), 21 * 1024 * 1024);
      const notes = join(two.root, 'notes');
      two.write('apps/api/.env.local', 'KEY=3', notes);
      two.write('node_modules/x/.env', 'KEY=4', notes);
      two.mayTake = true;

      expect(await localFilesOf(await codeFolderOf(two.mac))).toEqual({
        files: ['config/deep/.env.local'],
        over: ['.env'],
      });
      const placed = await two.send();
      expect(placed.left).toEqual(['.env']);
      expect(read(placed.cwd, 'config/deep/.env.local')).toBe('KEY=1');
      const other = await two.send({ folder: notes, runId: OTHER_RUN });
      expect(read(other.cwd, 'apps/api/.env.local')).toBe('KEY=3');
      expect(other.settings).toEqual(['apps/api/.env.local']);
    });

    it('is refused by the server when more settings files come than may', () => {
      const file = { mode: 0o600, data: 'A'.repeat(16 * 1024 * 1024) };

      expect(
        localFilesSchema.safeParse([{ ...file, path: '.env' }]).success,
      ).toBe(true);
      expect(
        localFilesSchema.safeParse([
          { ...file, path: '.env' },
          { ...file, path: 'a/.env' },
        ]).success,
      ).toBe(false);
    });

    it('leaves nothing on either side of a start that broke off a day ago', async () => {
      two.clone();
      const cut = join(two.data, 'machine-code', OTHER_RUN);
      const kept = join(two.data, 'machine-code', `${OTHER_RUN}.git`);
      for (const dir of [cut, kept]) {
        mkdirSync(dir, { recursive: true });
      }
      two.write('.env', 'KEY=1');
      two.mayTake = true;
      await two.send();
      expect(existsSync(cut)).toBe(true);
      const longAgo = Date.now() / 1000 - 25 * 60 * 60;
      for (const dir of [cut, kept]) {
        utimesSync(dir, longAgo, longAgo);
      }

      await two.send();

      expect(existsSync(cut)).toBe(false);
      expect(existsSync(kept)).toBe(true);
    });

    it('counts what is staged into what a chat can take along', async () => {
      two.clone();
      two.write('build.img', '');
      truncateSync(join(two.mac, 'build.img'), 501 * 1024 * 1024);
      git(two.mac, 'add', 'build.img');

      await expect(two.send()).rejects.toThrow('build.img, 501 MB');
    });

    it('keeps those files out of the branch and of what comes back when git stops ignoring them', async () => {
      two.clone();
      two.write('.gitignore', '*.json\n.env\n');
      two.write('.worktreeinclude', 'tool.json\n');
      two.commit('ignore');
      two.write('.env', 'KEY=1');
      two.write('tool.json', '{"key":2}');
      two.mayTake = true;
      const { cwd, place, settings } = await two.send();
      expect(settings.toSorted()).toEqual(['.env', 'tool.json']);
      writeFileSync(join(cwd, '.gitignore'), '');
      git(cwd, 'add', '-A');
      expect(git(cwd, 'diff', '--cached', '--name-only')).toBe('.gitignore');
      writeFileSync(join(cwd, '.gitignore'), '!.env\n!tool.json\n');
      git(cwd, 'add', '-A');
      two.write('made.txt', 'made', cwd);

      rmSync(join(two.mac, 'tool.json'));
      const brought = await two.bring(place);
      expect(brought.left).toEqual(['tool.json']);
      expect(existsSync(join(two.mac, 'tool.json'))).toBe(false);
      two.archived = [RUN];
      await two.release();

      expect(existsSync(cwd)).toBe(false);
      const [project] = two.projects;
      const branch = `geniro/chat-${RUN}`;
      expect(
        git(project!.folder, 'ls-tree', '--name-only', branch).split('\n'),
      ).toContain('made.txt');
      for (const root of [project!.folder, two.mac]) {
        expect(
          git(root, 'log', '--all', '--format=%s', '--', '.env', 'tool.json'),
        ).toBe('');
      }
    });

    it('never takes a sign-in or a key along, however git holds it, and names it', async () => {
      two.clone();
      two.write('.ssh/config', 'Host shelf');
      two.write('.codex/config.toml', 'model = "x"');
      two.commit('dotfiles');
      two.publish();
      symlinkSync(join(two.mac, '.ssh'), join(two.home, '.ssh'));
      const secrets = {
        '.codex/auth.json': 'untracked',
        'home/.claude/.credentials.json': 'staged',
        '.ssh/id_ed25519': 'worktree include',
        '.ssh/config': 'changed since the commit',
      };
      for (const [path, text] of Object.entries(secrets)) {
        two.write(path, text);
      }
      git(two.mac, 'add', 'home/.claude/.credentials.json');
      two.write('.worktreeinclude', '.ssh/id_ed25519\n');
      writeFileSync(join(two.mac, '.git/info/exclude'), 'id_ed25519\n');
      two.mayTake = true;

      const placed = await two.send();

      expect(placed.left).toEqual([
        '.codex/auth.json',
        '.ssh/config',
        'home/.claude/.credentials.json',
      ]);
      expect(read(placed.cwd, '.codex/config.toml')).toBe('model = "x"');
      expect(read(placed.cwd, '.ssh/config')).toBe('Host shelf');
      expect(existsSync(join(placed.cwd, '.ssh/id_ed25519'))).toBe(false);
      const project = two.projects[0]!.folder;
      const everything = git(
        project,
        'rev-list',
        '--objects',
        '--all',
        '--no-object-names',
      );
      for (const text of Object.values(secrets)) {
        const blob = execFileSync('git', ['hash-object', '--stdin'], {
          cwd: project,
          input: text,
          encoding: 'utf8',
        }).trim();
        expect(everything).not.toContain(blob);
      }
    });

    it('leaves the sign-in of an agent app here when the chat starts in its own folder', async () => {
      const own = join(two.home, '.codex');
      two.write('auth.json', 'mine', own);
      two.write('AGENTS.md', 'rules', own);
      two.write('site/auth.json', 'no key', own);

      const placed = await two.send({ folder: own });

      expect(placed.left).toEqual(['auth.json']);
      expect(existsSync(join(placed.cwd, 'auth.json'))).toBe(false);
      expect(read(placed.cwd, 'site/auth.json')).toBe('no key');
    });

    it('leaves the sign-ins of config folders kept in the project, by a link or by the user’s choice', async () => {
      two.clone();
      two.write('codex/auth.json', 'linked');
      two.write('work/auth.json', 'chosen');
      two.write('site/auth.json', 'no key');
      symlinkSync(join(two.mac, 'codex'), join(two.home, '.codex'));
      guardProfileFolders(() => [join(two.mac, 'work')]);
      onTestFinished(() => guardProfileFolders(() => []));

      const placed = await two.send();
      expect(placed.left).toEqual(['codex/auth.json', 'work/auth.json']);
      expect(read(placed.cwd, 'site/auth.json')).toBe('no key');

      two.commit('by mistake');
      await expect(two.send({ runId: OTHER_RUN })).rejects.toThrow(
        'codex/auth.json is a file with a sign-in or a key',
      );
    });

    it('does not start with commits that hold a sign-in, unless the server has them already', async () => {
      two.clone();
      two.write('.codex/auth.json', '{}');
      two.commit('by mistake');
      rmSync(join(two.mac, '.codex'), { recursive: true });
      two.commit('gone again');

      await expect(two.send()).rejects.toThrow(
        '.codex/auth.json is a file with a sign-in or a key',
      );
      expect(two.sent).toBe(0);
      two.publish();
      expect((await two.send()).left).toEqual([]);
    });

    it('knows a sign-in in the commits by its own name, though a file of the same text stands before it', async () => {
      two.clone();
      two.write('a.json', '{"same":1}');
      two.write('z/.codex/auth.json', '{"same":1}');
      two.commit('by mistake');

      await expect(two.send()).rejects.toThrow('z/.codex/auth.json is a file');
      expect(two.sent).toBe(0);
    });

    it.each(['the folder of its own data', 'a folder of keys', 'one in it'])(
      'does not start in %s',
      async (what) => {
        two.write('.ssh/work/config', 'Host shelf', two.home);
        two.write('geniro.db', 'every chat', two.data);
        hideDataFolder(two.data);
        const folder = {
          'the folder of its own data': two.data,
          'a folder of keys': join(two.home, '.ssh'),
          'one in it': join(two.home, '.ssh', 'work'),
        }[what]!;
        try {
          await expect(two.send({ folder })).rejects.toThrow(
            'so no chat takes it to another computer',
          );
        } finally {
          hideDataFolder(join(two.root, 'nowhere'));
        }
        expect(two.sent).toBe(0);
      },
    );

    it('tells the server an address without the key in it', async () => {
      two.clone();
      git(
        two.mac,
        'remote',
        'set-url',
        'origin',
        `${two.shelfUrl}?token=secret`,
      );

      const { place } = await two.send();

      expect(place.project.url).toBe(two.shelfUrl);
    });

    it('names a repository inside the folder, which git keeps apart', async () => {
      two.clone();
      const inner = join(two.mac, 'inner');
      git(two.root, 'init', '-q', inner);
      two.write('b.txt', 'b', inner);
      two.commit('inner', inner);

      const placed = await two.send();

      expect(placed.left).toEqual(['inner/']);
    });

    it('does not start with more than a chat can take along, and names the largest file', async () => {
      two.clone();
      two.write('build.img', '');
      truncateSync(join(two.mac, 'build.img'), 501 * 1024 * 1024);

      await expect(two.send()).rejects.toThrow(
        'The largest file is build.img, 501 MB',
      );
      expect(two.projects).toEqual([]);
    });

    it('keeps its folder while the chat is open, and has it again after an archive with what was unfinished', async () => {
      two.clone();
      two.write('.gitignore', '.env\n');
      two.write('.env', 'KEY=1');
      two.mayTake = true;
      const { cwd, place } = await two.send();
      writeFileSync(join(cwd, 'unfinished'), 'half');

      await two.release();
      expect(existsSync(cwd)).toBe(true);
      two.archived = [RUN];
      await two.release();
      expect(existsSync(cwd)).toBe(false);

      const again = await two.send({ again: place });
      expect(again.cwd).toBe(cwd);
      expect(read(cwd, 'unfinished')).toBe('half');
      expect(read(cwd, '.env')).toBe('KEY=1');
      expect(statSync(join(cwd, '.env')).mode & 0o777).toBe(0o644);
    });
  },
);

function execRemove(path: string): void {
  git(join(path, '..'), 'clean', '-fdq', '--', path);
}

const PLACE = {
  project: {
    url: 'https://github.com/acme/shelf.git',
    id: 'a'.repeat(64),
    name: 'shelf',
  },
  folder: '',
  head: 'b'.repeat(40),
  work: null,
};

it.each([
  [
    'a program for an address',
    { project: { ...PLACE.project, url: 'ext::sh -c id' } },
  ],
  [
    'a folder of the machine for an address',
    { project: { ...PLACE.project, url: '/etc' } },
  ],
  [
    'a login in the address',
    { project: { ...PLACE.project, url: 'https://a:b@x.example/c' } },
  ],
  ['a name that is a path', { project: { ...PLACE.project, name: '../etc' } }],
  ['a name that is an option', { project: { ...PLACE.project, name: '-x' } }],
  ['an option for a commit', { head: '--upload-pack=id' }],
  ['a folder outside the project', { folder: '../../etc' }],
])('a server is never asked for %s', (_what, over) => {
  expect(placeSchema.safeParse(PLACE).success).toBe(true);
  expect(placeSchema.safeParse({ ...PLACE, ...over }).success).toBe(false);
});
