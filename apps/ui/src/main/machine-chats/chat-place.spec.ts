import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import type { DaemonHandle } from '../../shared/contracts';
import { chatPlaceSchema, placeChat, releaseChat } from './chat-place';

const TIMEOUT_MS = 30_000;
const RUN = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

let root: string;
let author: string;
const servers: Server[] = [];
const daemon = {
  projects: [] as { id: string; name: string; folder: string }[],
  archived: [] as string[],
  unknown: [] as string[],
};

async function served(
  answer: Parameters<typeof createServer>[1],
): Promise<number> {
  const server = createServer(answer);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return (server.address() as AddressInfo).port;
}

let handle: DaemonHandle;
let repositoryUrl: string;

function publish(file: string, text: string): string {
  writeFileSync(join(author, file), text);
  git(author, 'add', '.');
  git(author, 'commit', '-qm', file);
  git(author, 'push', '-q', 'origin', 'HEAD');
  git(join(root, 'shelf.git'), 'update-server-info');
  return git(author, 'rev-parse', 'HEAD');
}

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-chat-place-')));
  mocks.userData = join(root, 'data');
  mkdirSync(mocks.userData);
  const home = join(root, 'home');
  mkdirSync(home);
  vi.stubEnv('HOME', home);
  writeFileSync(
    join(home, '.gitconfig'),
    '[user]\n  name = Spec\n  email = spec@example.invalid\n',
  );
  Object.assign(daemon, { projects: [], archived: [], unknown: [] });

  git(root, 'init', '-q', '--bare', '-b', 'main', 'shelf.git');
  author = join(root, 'author');
  git(root, 'clone', '-q', 'shelf.git', author);
  git(author, 'checkout', '-qB', 'main');
  const files = await served((req, res) => {
    const path = join(root, new URL(req.url ?? '/', 'http://x').pathname);
    if (existsSync(path)) {
      res.end(readFileSync(path));
    } else {
      res.writeHead(404).end();
    }
  });
  repositoryUrl = `http://127.0.0.1:${files}/shelf.git`;
  const port = await served((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString() || 'null');
      if (req.url === '/v1/machine-exchange/chats/finished') {
        res.end(JSON.stringify(daemon));
        return;
      }
      if (req.method === 'POST') {
        const made = { id: `p${daemon.projects.length + 1}`, ...body };
        daemon.projects.push(made);
        res.end(JSON.stringify(made));
        return;
      }
      res.end(JSON.stringify(daemon.projects));
    });
  });
  handle = { host: '127.0.0.1', port, token: 't' } as DaemonHandle;
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  rmSync(root, { recursive: true, force: true });
});

const place = (over: Record<string, string> = {}) =>
  placeChat(
    chatPlaceSchema.parse({
      runId: RUN,
      repositoryUrl,
      ref: 'main',
      folder: '',
      ...over,
    }),
    handle,
  );

describe('a chat of another Geniro on this machine', () => {
  it(
    'gets a folder and a branch of its own, in a clone made when the machine has none',
    async () => {
      const first = publish('a', 'a');

      const placed = await place();

      expect(placed).toEqual({
        cwd: join(mocks.userData, 'worktrees', `chat-${RUN}`),
        projectId: 'p1',
        startSha: first,
      });
      expect(git(placed.cwd, 'branch', '--show-current')).toBe(
        `geniro/chat-${RUN}`,
      );
      expect(daemon.projects).toEqual([
        { id: 'p1', name: 'shelf', folder: join(root, 'home/Geniro/shelf') },
      ]);

      await expect(place()).resolves.toEqual(placed);
      expect(daemon.projects).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'starts from what is published now, and leaves the checkout of the project alone',
    async () => {
      publish('a', 'a');
      const mine = join(root, 'mine');
      git(root, 'clone', '-q', 'shelf.git', mine);
      git(mine, 'remote', 'set-url', 'origin', repositoryUrl);
      git(mine, 'switch', '-qc', 'busy');
      writeFileSync(join(mine, 'draft'), 'not committed');
      daemon.projects.push({ id: 'mine', name: 'Shelf', folder: mine });
      mkdirSync(join(author, 'apps'));
      const newest = publish('apps/b', 'b');

      const placed = await place({ folder: 'apps' });

      expect(placed).toMatchObject({ projectId: 'mine', startSha: newest });
      expect(placed.cwd.endsWith(`chat-${RUN}/apps`)).toBe(true);
      expect(git(mine, 'branch', '--show-current')).toBe('busy');
      expect(readFileSync(join(mine, 'draft'), 'utf8')).toBe('not committed');
    },
    TIMEOUT_MS,
  );

  it(
    'takes no folder that holds something else, and says so',
    async () => {
      publish('a', 'a');
      const taken = join(root, 'home/Geniro/shelf');
      mkdirSync(taken, { recursive: true });
      writeFileSync(join(taken, 'mine'), 'mine');

      await expect(place()).rejects.toThrow('holds something else');
      expect(readFileSync(join(taken, 'mine'), 'utf8')).toBe('mine');
      expect(daemon.projects).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'keeps its folder while the chat is open there, and leaves unfinished work on its branch once it is over',
    async () => {
      publish('a', 'a');
      const { cwd } = await place();
      writeFileSync(join(cwd, 'unfinished'), 'half');

      await releaseChat(RUN, () => handle);
      expect(existsSync(cwd)).toBe(true);

      daemon.archived = [RUN];
      await releaseChat(RUN, () => handle);
      expect(existsSync(cwd)).toBe(false);

      const again = await place();
      expect(readFileSync(join(again.cwd, 'unfinished'), 'utf8')).toBe('half');
    },
    TIMEOUT_MS,
  );

  it.each([
    ['a program for an address', { repositoryUrl: 'ext::sh -c id' }],
    ['a folder of the machine for an address', { repositoryUrl: '/etc' }],
    ['a login in the address', { repositoryUrl: 'https://a:b@x.example/c' }],
    ['an option for a branch', { ref: '--upload-pack=id' }],
    ['a folder outside the repository', { folder: '../../etc' }],
    ['a run id that is a path', { runId: '../x' }],
  ])('refuses %s', (_what, over) => {
    expect(
      chatPlaceSchema.safeParse({
        runId: RUN,
        repositoryUrl: 'https://github.com/acme/shelf.git',
        ref: 'main',
        folder: '',
        ...over,
      }).success,
    ).toBe(false);
  });
});
