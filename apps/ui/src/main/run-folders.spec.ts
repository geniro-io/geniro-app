import { describe, expect, it, vi } from 'vitest';

import {
  isThreadFolder,
  readFoldersInUse,
  readProjectFolders,
  readRunFolders,
} from './run-folders';

const handle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

const run = (id: string, cwd: string | null) => ({
  id,
  createdAt: '2026-01-01T00:00:00.000Z',
  cwd,
});

function answering(
  routes: Record<string, unknown[][]>,
): ReturnType<typeof vi.fn<typeof fetch>> {
  const served: Record<string, number> = {};
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const pages = routes[url.pathname] ?? [[]];
    const at = served[url.pathname] ?? 0;
    served[url.pathname] = at + 1;
    return Response.json(pages[at] ?? []);
  });
}

describe('readRunFolders', () => {
  it('answers the folder of every thread and team run, archived and system ones included', async () => {
    const fetchRuns = answering({
      '/v1/chats': [[run('a', '/work/a'), run('b', null)]],
      '/v1/teams/runs': [[run('t', '/work/team')]],
    });

    expect(await readRunFolders(handle, fetchRuns)).toEqual([
      '/work/a',
      '/work/team',
    ]);
    const chatsUrl = new URL(String(fetchRuns.mock.calls[0]?.[0]));
    expect(chatsUrl.searchParams.get('scope')).toBe('all');
    expect(chatsUrl.searchParams.get('includeSystem')).toBe('true');
    expect(fetchRuns.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: 'Bearer tok',
    });
  });

  it('reads every page, not just the first', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => run(`r${i}`, null));
    const fetchRuns = answering({
      '/v1/chats': [full, [run('late', '/work/late')]],
      '/v1/teams/runs': [[]],
    });

    expect(await readRunFolders(handle, fetchRuns)).toEqual(['/work/late']);
    const second = fetchRuns.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.pathname === '/v1/chats')[1];
    expect(second?.searchParams.get('beforeId')).toBe('r999');
  });

  it.each([
    ['a refused listing', async () => new Response('no', { status: 500 })],
    ['a body that is not a list', async () => Response.json({ runs: [] })],
    ['a row with no folder field', async () => Response.json([{ id: 'x' }])],
    [
      'an unreachable daemon',
      async () => {
        throw new TypeError('fetch failed');
      },
    ],
  ])('answers null on %s', async (_case, reply) => {
    expect(await readRunFolders(handle, vi.fn<typeof fetch>(reply))).toBeNull();
  });
});

describe('readProjectFolders', () => {
  const project = (id: string, folder: string) => ({ id, name: id, folder });

  it('answers the folder of every live project', async () => {
    const fetchProjects = answering({
      '/v1/projects': [
        [project('p1', '/work/shop'), project('p2', '/work/blog')],
      ],
    });

    expect(await readProjectFolders(handle, fetchProjects)).toEqual([
      '/work/shop',
      '/work/blog',
    ]);
    expect(String(fetchProjects.mock.calls[0]?.[0])).toBe(
      'http://127.0.0.1:47615/v1/projects',
    );
    expect(fetchProjects.mock.calls[0]?.[1]?.headers).toEqual({
      authorization: 'Bearer tok',
    });
  });

  it('answers null when the listing is refused', async () => {
    const refused = vi.fn<typeof fetch>(
      async () => new Response('no', { status: 500 }),
    );

    expect(await readProjectFolders(handle, refused)).toBeNull();
  });

  it('answers null when a row carries no folder', async () => {
    const malformed = answering({
      '/v1/projects': [[project('p1', '/work/shop'), { id: 'p2' }]],
    });

    expect(await readProjectFolders(handle, malformed)).toBeNull();
  });
});

describe('readFoldersInUse', () => {
  it('answers the folders of runs and of live projects together', async () => {
    const fetchAll = answering({
      '/v1/chats': [[run('a', '/work/a')]],
      '/v1/teams/runs': [[]],
      '/v1/projects': [[{ id: 'p', name: 'p', folder: '/work/shop' }]],
    });

    expect(await readFoldersInUse(handle, fetchAll)).toEqual([
      '/work/a',
      '/work/shop',
    ]);
  });

  it.each([
    ['the run listing', '/v1/chats'],
    ['the project listing', '/v1/projects'],
  ])('answers null when %s is refused', async (_case, refusedPath) => {
    const fetchAll = vi.fn<typeof fetch>(async (input) =>
      new URL(String(input)).pathname === refusedPath
        ? new Response('no', { status: 500 })
        : Response.json([]),
    );

    expect(await readFoldersInUse(handle, fetchAll)).toBeNull();
  });
});

describe('isThreadFolder', () => {
  it('knows the folder here a chat of a server was started from, never the path it has there', async () => {
    const chats = [
      run('a', '/work/a'),
      {
        ...run('b', '/there/copy'),
        location: 'machine:dev',
        machine: { folder: '/work/b' },
      },
      { ...run('c', '/there/own'), location: 'machine:dev', machine: null },
    ];
    const daemon = vi.fn<typeof fetch>(async (input) => {
      const { pathname, searchParams } = new URL(String(input));
      const cwd = searchParams.get('cwd');
      return Response.json(
        pathname === '/v1/chats'
          ? chats.filter((chat) => cwd === null || chat.cwd === cwd)
          : [],
      );
    });
    const held = (folder: string) => isThreadFolder(handle, folder, daemon);

    expect(await held('/work/a')).toBe(true);
    expect(await held('/work/b')).toBe(true);
    for (const folder of ['/there/copy', '/there/own', '/work/saved']) {
      expect(await held(folder)).toBe(false);
    }
  });
});
