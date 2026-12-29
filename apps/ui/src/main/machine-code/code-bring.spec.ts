import {
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import { git, MacAndServer, RUN } from './__tests__/mac-and-server';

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
});
