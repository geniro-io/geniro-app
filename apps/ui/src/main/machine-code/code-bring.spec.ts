import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import type * as fsPromises from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  userData: '',
  /** Called right before a file is put where nothing stood. */
  beforeLink: (_place: string): void => undefined,
  /** Called right before a file is moved, with where it is from and where to. */
  beforeRename: (_from: string, _to: string): void => undefined,
  afterGit: (_args: readonly string[]): void => undefined,
}));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));
vi.mock('./code-git', async (importOriginal) => {
  const real = await importOriginal<typeof codeGit>();
  return {
    ...real,
    runGit: async (...asked: Parameters<typeof real.runGit>) => {
      const said = await real.runGit(...asked);
      mocks.afterGit(asked[0]);
      return said;
    },
  };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof fsPromises>();
  return {
    ...real,
    link: async (from: string, to: string) => {
      mocks.beforeLink(to);
      return real.link(from, to);
    },
    rename: async (from: string, to: string) => {
      mocks.beforeRename(from, to);
      return real.rename(from, to);
    },
  };
});

import { git, MacAndServer, OTHER_RUN, RUN } from './__tests__/mac-and-server';
import { forgetBrought, moveBranch } from './code-bring';
import type * as codeGit from './code-git';

/** Dozens of git processes on both sides. */
const TIMEOUT_MS = 30_000;
const BRANCH = `geniro/chat-${RUN.slice(0, 8)}`;

let two: MacAndServer;
beforeEach(async () => {
  two = new MacAndServer();
  await two.open();
  mocks.userData = two.data;
  vi.stubEnv('HOME', two.home);
});
afterEach(() => {
  vi.unstubAllEnvs();
  mocks.beforeLink = () => undefined;
  mocks.beforeRename = () => undefined;
  two.close();
});

const read = (...path: string[]) => readFileSync(join(...path), 'utf8');

describe('the work of a chat on a server', { timeout: TIMEOUT_MS }, () => {
  it('comes into the folder and onto a branch, committed or not, and touches nothing else', async () => {
    two.clone();
    two.write('mine.txt', 'mine');
    const { cwd, place } = await two.send();
    two.write('committed.txt', 'committed', cwd);
    two.commit('the agent’s', cwd);
    two.write('loose.txt', 'loose', cwd);
    rmSync(join(cwd, 'gone.txt'));
    two.write('staged.txt', 'staged');
    git(two.mac, 'add', 'staged.txt');
    const before = two.standing();

    const brought = await two.bring(place);

    expect(brought).toMatchObject({
      branch: BRANCH,
      files: 3,
      left: [],
      nothingNew: false,
      canUndo: true,
    });
    expect(read(two.mac, 'committed.txt')).toBe('committed');
    expect(read(two.mac, 'loose.txt')).toBe('loose');
    expect(read(two.mac, 'mine.txt')).toBe('mine');
    expect(existsSync(join(two.mac, 'gone.txt'))).toBe(false);
    expect(two.standing()).toEqual(before);
    expect(git(two.mac, 'log', '--format=%s', BRANCH)).toBe(
      'Work not committed yet\nthe agent’s\nfirst',
    );
    expect(git(two.mac, 'show', `${BRANCH}:loose.txt`)).toBe('loose');
    expect(git(cwd, 'status', '--porcelain')).toBe(' D gone.txt\n?? loose.txt');
  });

  it('is put together with what the user wrote meanwhile, and leaves what cannot be, by name', async () => {
    two.clone();
    two.write('.gitignore', '*.log\n');
    two.write('both.txt', 'one line\n');
    two.write('removed-here.txt', 'text');
    two.commit('more');
    const { cwd, place } = await two.send();
    two.write('a.txt', '1\n2\n3\n4\n5\n6\nAGENT\n', cwd);
    two.write('both.txt', 'agent\n', cwd);
    two.write('removed-here.txt', 'agent', cwd);
    two.write('new.txt', 'agent', cwd);
    two.write('build.log', 'agent', cwd);
    git(cwd, 'add', '-f', 'build.log');
    two.write('clean.txt', 'agent', cwd);

    two.write('a.txt', 'USER\n2\n3\n4\n5\n6\n7\n');
    two.write('both.txt', 'user\n');
    rmSync(join(two.mac, 'removed-here.txt'));
    two.write('new.txt', 'user');
    two.write('build.log', 'user');

    const brought = await two.bring(place);

    expect(read(two.mac, 'a.txt')).toBe('USER\n2\n3\n4\n5\n6\nAGENT\n');
    expect(read(two.mac, 'clean.txt')).toBe('agent');
    expect(brought.left).toEqual([
      'both.txt',
      'build.log',
      'new.txt',
      'removed-here.txt',
    ]);
    expect(brought.files).toBe(2);
    expect(read(two.mac, 'both.txt')).toBe('user\n');
    expect(read(two.mac, 'new.txt')).toBe('user');
    expect(read(two.mac, 'build.log')).toBe('user');
    expect(existsSync(join(two.mac, 'removed-here.txt'))).toBe(false);
    expect(git(two.mac, 'show', `${BRANCH}:both.txt`)).toBe('agent');
  });

  it('leaves the user’s file where the agent has a folder of that name, and the other way round', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('file/inside.txt', 'agent', cwd);
    two.write('folder', 'agent', cwd);
    two.write('plain.txt', 'agent', cwd);
    two.write('file', 'user');
    two.write('folder/inside.txt', 'user');

    const brought = await two.bring(place);

    expect(brought.left).toEqual(['file/inside.txt', 'folder']);
    expect(read(two.mac, 'file')).toBe('user');
    expect(read(two.mac, 'folder/inside.txt')).toBe('user');
    expect(read(two.mac, 'plain.txt')).toBe('agent');
  });

  it('is taken back, except where the user went on with it, and can be brought again', async () => {
    two.clone();
    two.write('mine.txt', 'mine');
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    two.write('b.txt', 'agent', cwd);
    two.write('c.txt', 'agent', cwd);
    await two.bring(place);
    two.write('b.txt', 'agent and user');

    const undone = await two.undo();

    expect(undone).toMatchObject({ files: 2, left: ['b.txt'], canUndo: false });
    expect(read(two.mac, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
    expect(read(two.mac, 'b.txt')).toBe('agent and user');
    expect(existsSync(join(two.mac, 'c.txt'))).toBe(false);
    expect(read(two.mac, 'mine.txt')).toBe('mine');

    expect(await two.bring(place)).toMatchObject({ files: 2, left: ['b.txt'] });
    expect(read(two.mac, 'c.txt')).toBe('agent');
  });

  it('comes again with only what is new', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    expect(await two.bring(place)).toMatchObject({
      files: 0,
      nothingNew: true,
      branch: null,
    });
    two.write('first.txt', '1', cwd);
    await two.bring(place);
    two.write('first.txt', 'the user went on');
    two.write('second.txt', '2', cwd);

    expect(await two.bring(place)).toMatchObject({
      files: 1,
      left: [],
      branch: BRANCH,
    });
    expect(read(two.mac, 'first.txt')).toBe('the user went on');
    expect(read(two.mac, 'second.txt')).toBe('2');
    expect(git(two.mac, 'show', `${BRANCH}:second.txt`)).toBe('2');
  });

  it('never moves a branch the user made or works on', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('first.txt', '1', cwd);
    await two.bring(place);
    git(two.mac, 'stash', '-q', '-u');
    git(two.mac, 'switch', '-q', BRANCH);
    const theirs = git(two.mac, 'rev-parse', BRANCH);
    two.write('second.txt', '2', cwd);

    expect((await two.bring(place)).branch).toBe(`${BRANCH}-2`);
    expect(git(two.mac, 'rev-parse', BRANCH)).toBe(theirs);
    expect(read(two.mac, 'second.txt')).toBe('2');
  });

  it('comes into a folder that is no repository, and says what stays there', async () => {
    const notes = join(two.root, 'notes');
    two.write('plan.md', 'plan', notes);
    const { cwd, place } = await two.send({ folder: notes });
    two.write('plan.md', 'better plan', cwd);
    two.write('.env', 'KEY=agent', cwd);
    git(two.root, 'init', '-q', join(cwd, 'inner'));

    const brought = await two.bring(place, notes);

    expect(brought).toMatchObject({ branch: null, files: 1 });
    expect(brought.left.toSorted()).toEqual(['.env', 'inner/']);
    expect(read(notes, 'plan.md')).toBe('better plan');
    expect(existsSync(join(notes, '.git'))).toBe(false);
    await two.undo(notes);
    expect(read(notes, 'plan.md')).toBe('plan');
  });

  it('changes nothing when the folder here or the one there is gone', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('first.txt', '1', cwd);
    await expect(two.bring(place, join(two.root, 'moved'))).rejects.toThrow(
      'moved is not there any more',
    );
    two.archived = [RUN];
    await two.release();

    await expect(two.bring(place)).rejects.toThrow('put away there');
    expect(existsSync(join(two.mac, 'first.txt'))).toBe(false);
  });

  it('leaves both names of a rename that cannot be made here', async () => {
    two.clone();
    two.write('.gitignore', '*.local\n');
    two.write('moved.txt', 'moved');
    two.commit('more');
    const { cwd, place } = await two.send();
    git(cwd, 'mv', 'gone.txt', 'GONE.txt');
    git(cwd, 'mv', 'moved.txt', 'mine.local');
    two.write('plain.txt', 'agent', cwd);
    two.commit('renames', cwd);
    two.write('mine.local', 'the user’s');
    const isOneName = existsSync(join(two.mac, 'GONE.txt'));

    const brought = await two.bring(place);

    expect(brought.left).toEqual([
      ...(isOneName ? ['GONE.txt'] : []),
      ...(isOneName ? ['gone.txt'] : []),
      'mine.local',
      'moved.txt',
    ]);
    expect(read(two.mac, isOneName ? 'gone.txt' : 'GONE.txt')).toBe('gone');
    expect(read(two.mac, 'moved.txt')).toBe('moved');
    expect(read(two.mac, 'mine.local')).toBe('the user’s');
    expect(read(two.mac, 'plain.txt')).toBe('agent');
    expect(git(two.mac, 'show', `${BRANCH}:mine.local`)).toBe('moved');
  });

  it('puts a file where a folder was and back, whole or not at all', async () => {
    two.clone();
    two.write('docs/deep/one.txt', 'one');
    two.write('tools/two.txt', 'two');
    two.commit('folders');
    const { cwd, place } = await two.send();
    for (const folder of ['docs', 'tools']) {
      rmSync(join(cwd, folder), { recursive: true });
      two.write(folder, 'a file now', cwd);
    }
    two.write('tools/extra.log', 'the user’s');

    const brought = await two.bring(place);

    expect(read(two.mac, 'docs')).toBe('a file now');
    expect(read(two.mac, 'tools/two.txt')).toBe('two');
    expect(read(two.mac, 'tools/extra.log')).toBe('the user’s');
    expect(brought.left).toEqual(['tools', 'tools/two.txt']);
    await two.undo();
    expect(read(two.mac, 'docs/deep/one.txt')).toBe('one');
  });

  it('is not taken back out of a file the user went on with, wherever in it', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', '1\n2\n3\n4\n5\n6\nAGENT\n', cwd);
    two.write('b.txt', 'agent', cwd);
    await two.bring(place);
    const edited = 'USER\n2\n3\n4\n5\n6\nAGENT\n';
    two.write('a.txt', edited);

    expect(await two.undo()).toMatchObject({ files: 1, left: ['a.txt'] });
    expect(read(two.mac, 'a.txt')).toBe(edited);
    expect(existsSync(join(two.mac, 'b.txt'))).toBe(false);
  });

  it('writes neither a file nor a branch into another folder at the same path', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('first.txt', '1', cwd);
    await two.bring(place);
    two.write('second.txt', '2', cwd);
    const moved = join(two.root, 'moved');
    renameSync(two.mac, moved);
    git(two.root, 'clone', '-q', 'shelf.git', two.mac);
    two.write('first.txt', '1');
    const before = two.standing();

    await expect(two.bring(place)).rejects.toThrow('another one stands there');
    await expect(two.undo()).rejects.toThrow('another one stands there');

    expect(two.standing()).toEqual(before);
    expect(git(two.mac, 'branch', '--list', 'geniro/*')).toBe('');
    expect(git(two.mac, 'status', '--porcelain')).toBe('?? first.txt');
    rmSync(two.mac, { recursive: true });
    symlinkSync(moved, two.mac);
    expect(await two.bring(place)).toMatchObject({ files: 1, left: [] });
    expect(read(moved, 'second.txt')).toBe('2');
  });

  it('stays away from a file that changes while the work is on its way into the folder', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('.gitattributes', 'trigger.txt filter=late\n', cwd);
    two.write('trigger.txt', 'agent', cwd);
    two.write('a.txt', 'agent', cwd);
    two.write('new.txt', 'agent', cwd);
    git(
      two.root,
      'config',
      '--file',
      join(two.home, '.gitconfig'),
      'filter.late.smudge',
      `echo user > '${join(two.mac, 'a.txt')}'; echo user > '${join(two.mac, 'new.txt')}'; cat`,
    );

    const brought = await two.bring(place);

    expect(brought.left).toEqual(['a.txt', 'new.txt']);
    expect(read(two.mac, 'a.txt')).toBe('user\n');
    expect(read(two.mac, 'new.txt')).toBe('user\n');
    expect(read(two.mac, 'trigger.txt')).toBe('agent');
  });

  it('says what it could not write, and takes back what it did', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    two.write('apps/ui/page.txt', 'agent', cwd);
    chmodSync(join(two.mac, 'apps/ui'), 0o555);
    try {
      expect(await two.bring(place)).toMatchObject({
        files: 1,
        left: ['apps/ui/page.txt'],
        canUndo: true,
      });
      expect(read(two.mac, 'apps/ui/page.txt')).toBe('page');
      expect(await two.undo()).toMatchObject({ files: 1, left: [] });
      expect(read(two.mac, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');

      chmodSync(two.mac, 0o555);
      await expect(two.bring(place)).rejects.toThrow('Nothing was changed in');
      expect(git(two.mac, 'show', `${BRANCH}:a.txt`)).toBe('agent');
    } finally {
      chmodSync(two.mac, 0o755);
      chmodSync(join(two.mac, 'apps/ui'), 0o755);
    }
    expect(git(two.mac, 'status', '--porcelain')).toBe('');
  });

  describe('when somebody writes both names of a rename at that very moment', () => {
    const KEPT = `.geniro-kept-${RUN.slice(0, 8)}`;
    const collide = async () => {
      two.clone();
      const { cwd, place } = await two.send();
      two.write('a.txt', 'agent', cwd);
      git(cwd, 'mv', 'gone.txt', 'new.txt');
      mocks.beforeLink = (path) => {
        if (path !== join(two.mac, 'new.txt')) {
          return;
        }
        mocks.beforeLink = () => undefined;
        two.write('new.txt', 'editor');
        two.write('gone.txt', 'editor');
      };
      return { cwd, place, brought: await two.bring(place) };
    };

    it('keeps the original, names it, and tells what was written', async () => {
      const { brought } = await collide();

      expect(brought).toMatchObject({
        files: 1,
        left: ['gone.txt', 'new.txt'],
        originals: join(two.mac, KEPT),
        canUndo: true,
      });
      expect(read(two.mac, 'gone.txt')).toBe('editor');
      expect(read(two.mac, 'new.txt')).toBe('editor');
      expect(read(two.mac, KEPT, 'gone.txt')).toBe('gone');
      expect(existsSync(join(two.mac, `.geniro-${RUN}`))).toBe(false);
    });

    it('takes the rest back, and never the original aside', async () => {
      await collide();

      expect(await two.undo()).toMatchObject({
        files: 1,
        left: ['gone.txt', 'new.txt'],
      });

      expect(read(two.mac, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
      expect(read(two.mac, 'gone.txt')).toBe('editor');
      expect(read(two.mac, KEPT, 'gone.txt')).toBe('gone');
    });
  });

  describe('when the user saves a file at the very moment it is replaced', () => {
    /** The agent changed a.txt; `save` runs after the last look at the one of the user. */
    const replace = async (save: (file: string) => void) => {
      two.clone();
      const { cwd, place } = await two.send();
      two.write('a.txt', 'agent', cwd);
      const file = join(two.mac, 'a.txt');
      mocks.beforeRename = (...moved) => {
        if (moved.includes(file)) {
          mocks.beforeRename = () => undefined;
          save(file);
        }
      };
      return two.bring(place);
    };

    it.each([
      ['in its place', (file: string) => writeFileSync(file, 'saved')],
      [
        'as a new file over it',
        (file: string) => {
          writeFileSync(`${file}.tmp`, 'saved');
          renameSync(`${file}.tmp`, file);
        },
      ],
    ])('leaves what was saved %s', async (_how, save) => {
      expect(await replace(save)).toMatchObject({
        files: 0,
        left: ['a.txt'],
        originals: null,
      });

      expect(read(two.mac, 'a.txt')).toBe('saved');
      expect(existsSync(join(two.mac, `.geniro-${RUN}`))).toBe(false);
      expect(git(two.mac, 'show', `${BRANCH}:a.txt`)).toBe('agent');
    });

    it('leaves what was saved while its place was empty, and keeps the original', async () => {
      mocks.beforeLink = (file) => {
        mocks.beforeLink = () => undefined;
        writeFileSync(file, 'saved');
      };
      const { originals } = await replace(() => undefined);

      expect(read(two.mac, 'a.txt')).toBe('saved');
      expect(read(originals ?? '', 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
    });

    it('keeps what is written into the file it had open before', async () => {
      let open: number | null = null;
      mocks.beforeLink = () => {
        mocks.beforeLink = () => undefined;
        writeSync(open!, 'late');
        closeSync(open!);
      };
      const { originals } = await replace((file) => {
        open = openSync(file, 'r+');
      });

      expect(read(two.mac, 'a.txt')).toBe('agent');
      expect(read(originals ?? '', 'a.txt')).toMatch(/^late/);
    });

    describe('and goes on writing into the file it had open once all is done', () => {
      const KEPT = `.geniro-kept-${RUN.slice(0, 8)}`;
      /** Bring is over, and only then an editor saves into the file that stood there. */
      const writeAfter = async () => {
        let open: number | null = null;
        const brought = await replace((file) => {
          open = openSync(file, 'r+');
        });
        writeSync(open!, 'late');
        closeSync(open!);
        return brought;
      };

      it('keeps that beside what Undo puts back, and says where', async () => {
        expect(await writeAfter()).toMatchObject({ files: 1, originals: null });
        expect(existsSync(join(two.mac, KEPT))).toBe(false);

        expect(await two.undo()).toMatchObject({
          files: 1,
          originals: join(two.mac, KEPT),
        });

        expect(read(two.mac, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
        expect(read(two.mac, KEPT, 'a.txt')).toMatch(/^late/);
      });

      it('leaves that in the folder when the chat is deleted', async () => {
        await writeAfter();
        await forgetBrought(RUN);

        expect(read(two.mac, KEPT, 'a.txt')).toMatch(/^late/);
      });

      it('leaves nothing in the folder when nobody wrote and the chat is deleted', async () => {
        await replace(() => undefined);
        await forgetBrought(RUN);

        expect(existsSync(join(two.mac, KEPT))).toBe(false);
      });

      it('keeps the original in the folder where it cannot be moved to Geniro’s own', async () => {
        const brought = replace(() => {
          mocks.beforeRename = (_from, to) => {
            if (to.startsWith(two.data) && to.includes('originals')) {
              throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
            }
          };
        });

        expect(await brought).toMatchObject({
          files: 1,
          originals: join(two.mac, KEPT),
        });
        expect(read(two.mac, KEPT, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
      });
    });
  });

  it('puts back what was set aside when it was cut off, before anything else', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    await two.bring(place);
    const notes = join(two.data, 'machine-code', `${RUN}.git`, 'geniro.json');
    const noted = JSON.parse(readFileSync(notes, 'utf8')) as {
      undo: { units: unknown[] };
    };
    writeFileSync(
      notes,
      JSON.stringify({
        ...noted,
        brought: null,
        undo: { ...noted.undo, brought: null, isOpen: true },
      }),
    );
    rmSync(join(two.mac, 'gone.txt'));
    two.write(
      `.geniro-${RUN}/old/gone.txt`,
      'gone, with a change of the user’s',
    );
    two.write('b.txt', 'agent', cwd);

    expect(await two.bring(place)).toMatchObject({ files: 1, left: [] });

    expect(read(two.mac, 'gone.txt')).toBe('gone, with a change of the user’s');
    expect(await two.undo()).toMatchObject({ files: 2, left: [] });
    expect(read(two.mac, 'a.txt')).toBe('1\n2\n3\n4\n5\n6\n7\n');
    expect(existsSync(join(two.mac, 'b.txt'))).toBe(false);
  });

  it('offers Undo again for what could not be put back', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    two.write('apps/ui/page.txt', 'agent', cwd);
    await two.bring(place);
    chmodSync(join(two.mac, 'apps/ui'), 0o555);
    try {
      expect(await two.undo()).toMatchObject({
        files: 1,
        left: ['apps/ui/page.txt'],
        canUndo: true,
      });
    } finally {
      chmodSync(join(two.mac, 'apps/ui'), 0o755);
    }
    expect(await two.undo()).toMatchObject({ files: 1, canUndo: false });
    expect(git(two.mac, 'status', '--porcelain')).toBe('');
  });

  it('writes nothing once the chat’s folder leads elsewhere in the same checkout', async () => {
    two.clone();
    const { cwd, place } = await two.send({ folder: join(two.mac, 'apps') });
    two.write('x.txt', 'agent', cwd);
    renameSync(join(two.mac, 'apps'), join(two.mac, 'moved'));
    two.write('other/x.txt', 'x');
    symlinkSync(join(two.mac, 'other'), join(two.mac, 'apps'));

    await expect(two.bring(place, join(two.mac, 'apps'))).rejects.toThrow(
      'another one stands there',
    );
    expect(git(two.mac, 'branch', '--list', 'geniro/*')).toBe('');
  });

  it('makes no branch in a repository that came to its place meanwhile', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    const moved = join(two.root, 'moved');
    mocks.afterGit = (args) => {
      if (args.includes('refs/geniro/tip') && args.includes('fetch')) {
        mocks.afterGit = () => undefined;
        renameSync(two.mac, moved);
        git(two.root, 'clone', '-q', 'shelf.git', two.mac);
      }
    };

    await expect(two.bring(place)).rejects.toThrow('another one stands there');
    expect(git(two.mac, 'branch', '--list', 'geniro/*')).toBe('');
  });

  it('can be taken back when it was cut off half way', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('a.txt', 'agent', cwd);
    two.write('b.txt', 'agent', cwd);
    await two.bring(place);
    // As it stands noted down before the first file is written.
    const notes = join(two.data, 'machine-code', `${RUN}.git`, 'geniro.json');
    const noted = JSON.parse(readFileSync(notes, 'utf8')) as object;
    writeFileSync(notes, JSON.stringify({ ...noted, brought: null }));
    rmSync(join(two.mac, 'b.txt'));
    two.write(`.geniro-${RUN}/new-0`, 'on its way');

    expect(await two.undo()).toMatchObject({ files: 1, left: [] });

    expect(git(two.mac, 'status', '--porcelain')).toBe('');
  });

  it('comes from two chats at once into one folder, one after the other', async () => {
    two.clone();
    const chats = [];
    for (const [at, runId] of [RUN, OTHER_RUN].entries()) {
      const { cwd, place } = await two.send({ runId });
      two.write(`from-${at}.txt`, 'agent', cwd);
      const lines = ['1', '2', '3', '4', '5', '6', '7'];
      lines[at * 6] = `AGENT ${at}`;
      two.write('a.txt', `${lines.join('\n')}\n`, cwd);
      chats.push({ runId, place });
    }

    const brought = await Promise.all(
      chats.map(({ runId, place }) => two.bring(place, two.mac, runId)),
    );

    expect(brought.map(({ files, left }) => ({ files, left }))).toEqual([
      { files: 2, left: [] },
      { files: 2, left: [] },
    ]);
    expect(read(two.mac, 'a.txt')).toBe('AGENT 0\n2\n3\n4\n5\n6\nAGENT 1\n');
  });

  it('moves its branch only from where it was seen', async () => {
    two.clone();
    const first = git(two.mac, 'rev-parse', 'HEAD');
    two.write('next.txt', 'next');
    const second = two.commit('next');
    const ref = 'refs/heads/geniro/chat-x';

    expect(await moveBranch(two.mac, ref, first, second)).toBe(false);
    expect(await moveBranch(two.mac, ref, first, null)).toBe(true);
    expect(await moveBranch(two.mac, ref, second, null)).toBe(false);
    expect(git(two.mac, 'rev-parse', ref)).toBe(first);
  });

  it('does not come with a settings file the agent committed, and comes once it is out', async () => {
    two.clone();
    two.write('.env', 'KEY=1');
    writeFileSync(join(two.mac, '.git', 'info', 'exclude'), '.env\n');
    two.mayTake = true;
    const { cwd, place } = await two.send();
    two.write('made.txt', 'made', cwd);
    git(cwd, 'add', '-f', '.env', 'made.txt');
    git(cwd, 'commit', '-q', '-m', 'all of it');

    await expect(two.bring(place)).rejects.toThrow('The agent committed .env');
    expect(git(two.mac, 'branch', '--list', 'geniro/*')).toBe('');
    expect(existsSync(join(two.mac, 'made.txt'))).toBe(false);

    git(cwd, 'rm', '-q', '--cached', '.env');
    git(cwd, 'commit', '-q', '--amend', '--no-edit');
    await two.bring(place);
    expect(read(two.mac, 'made.txt')).toBe('made');
    expect(git(two.mac, 'log', '--all', '--format=%s', '--', '.env')).toBe('');
  });

  it('offers again what was left, until the folder can take it', async () => {
    two.clone();
    const { cwd, place } = await two.send();
    two.write('new.txt', 'agent', cwd);
    two.write('other.txt', 'agent', cwd);
    two.write('new.txt', 'user');
    expect(await two.bring(place)).toMatchObject({
      files: 1,
      left: ['new.txt'],
    });

    expect(await two.bring(place)).toMatchObject({
      nothingNew: false,
      files: 0,
      left: ['new.txt'],
      branch: BRANCH,
      canUndo: true,
    });
    rmSync(join(two.mac, 'new.txt'));
    expect(await two.bring(place)).toMatchObject({ files: 1, left: [] });
    expect(read(two.mac, 'new.txt')).toBe('agent');
    expect(await two.bring(place)).toMatchObject({
      nothingNew: true,
      left: [],
    });
  });
});
