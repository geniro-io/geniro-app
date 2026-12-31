import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle, GitStamp } from '../shared/contracts';
import {
  ScheduleConductor,
  type ScheduleConductorDeps,
} from './schedule-conductor';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

const START_SHA = 'c'.repeat(40);

function dueFire(fireId: string, over: { elsewhere?: boolean } = {}) {
  return {
    fireId,
    scheduleId: 's1',
    scheduleName: 'Nightly',
    projectId: 'p1',
    folder: '/repo',
    dueAt: '2026-12-04T03:00:00.000Z',
    branch: 'geniro/sched-nightly-20261204-0300',
    ...over,
  };
}

function reply(status: number, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  } as Response;
}

/** A stand-in daemon for the due, start and failure routes. */
function daemon(fires: ReturnType<typeof dueFire>[], anyEnabled = true) {
  const starts: { fireId: string; body: Record<string, unknown> }[] = [];
  const failures: { fireId: string; reason: unknown }[] = [];
  const refuseWith = new Map<string, { status: number; body: string }>();
  let dueCalls = 0;
  const fetchMock = vi.fn(
    async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/plugins/schedules/waiting') {
        return reply(200, '{"waiting":true}');
      }
      if (path === '/v1/schedules/due') {
        dueCalls += 1;
        return reply(200, JSON.stringify({ fires, anyEnabled }));
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const failed = /^\/v1\/schedules\/fires\/([^/]+)\/failed$/.exec(path);
      if (failed?.[1] !== undefined) {
        failures.push({ fireId: failed[1], reason: body.reason });
        return reply(204);
      }
      const run = /^\/v1\/schedules\/fires\/([^/]+)\/runs$/.exec(path);
      if (run?.[1] !== undefined) {
        const refusal = refuseWith.get(run[1]);
        if (refusal !== undefined) {
          return reply(refusal.status, refusal.body);
        }
        starts.push({ fireId: run[1], body });
        return reply(201, '{}');
      }
      return reply(404);
    },
  );
  return { fetchMock, starts, failures, refuseWith, dueCalls: () => dueCalls };
}

function deps(
  over: Partial<ScheduleConductorDeps> = {},
): ScheduleConductorDeps {
  return {
    handle: () => handle,
    prepareFireWorktree: vi.fn(async ({ fireId }: { fireId: string }) => ({
      path: `/wt/sched-${fireId}`,
      branch: 'geniro/sched-nightly-20261204-0300',
      reused: false,
      folder: '/repo',
    })),
    discardFireWorktree: vi.fn(async () => true),
    settleFireWorktree: vi.fn(async () => ({ removed: true })),
    standingFireIds: () => [],
    finishedFires: vi.fn(async () => new Set<string>()),
    gitStamp: vi.fn(async (): Promise<GitStamp> => ({
      sha: START_SHA,
      dirty: false,
    })),
    agentOptions: () => ({ claude: { browserTools: true } }),
    customInstructions: () => '',
    replyLanguage: () => '',
    twelveHourClock: () => true,
    holdDaemon: vi.fn(),
    holdForPlugins: vi.fn(),
    log: vi.fn(),
    intervalMs: 5,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Lets the starts the sweep did not wait for go on. */
const begun = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('ScheduleConductor', () => {
  it('starts the next run while a server still answers for the one before, and begins neither twice', async () => {
    const { fetchMock, starts } = daemon([
      dueFire('there', { elsewhere: true }),
      dueFire('here'),
    ]);
    const clone = Promise.withResolvers<void>();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/schedules/fires/there/runs')) {
        await clone.promise;
      }
      return fetchMock(url, init);
    });
    const conductor = new ScheduleConductor(deps());

    await conductor.tick();
    expect(starts.map(({ fireId }) => fireId)).toEqual(['here']);
    await conductor.tick();

    clone.resolve();
    await begun();
    expect(starts.filter(({ fireId }) => fireId === 'there')).toHaveLength(1);
  });

  it('holds the daemon up for a plugin’s schedule with no schedule of a project, and through an unread answer', async () => {
    const { fetchMock } = daemon([], false);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();
    const conductor = new ScheduleConductor(d);

    await conductor.tick();
    fetchMock.mockRejectedValue(new Error('busy'));
    await conductor.tick();

    expect(d.holdDaemon).toHaveBeenLastCalledWith(false);
    expect(vi.mocked(d.holdForPlugins).mock.calls).toEqual([[true]]);
  });

  it('prepares a worktree and starts the claimed fire on its branch with the snapshot', async () => {
    const { fetchMock, starts } = daemon([dueFire('f1')]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();

    await new ScheduleConductor(d).tick();

    expect(d.prepareFireWorktree).toHaveBeenCalledWith({
      fireId: 'f1',
      scheduleId: 's1',
      folder: '/repo',
      branch: 'geniro/sched-nightly-20261204-0300',
      projectId: 'p1',
    });
    expect(d.gitStamp).toHaveBeenCalledWith('/wt/sched-f1');
    expect(starts).toEqual([
      {
        fireId: 'f1',
        body: expect.objectContaining({
          branch: 'geniro/sched-nightly-20261204-0300',
          startSha: START_SHA,
          startDirty: false,
          folder: '/repo',
          elsewhere: false,
          twelveHourClock: true,
        }),
      },
    ]);
  });

  it('sends a null branch for a folder that is no repository', async () => {
    const { fetchMock, starts } = daemon([dueFire('f1')]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps({
      prepareFireWorktree: vi.fn(async () => ({
        path: '/repo',
        branch: null,
        reused: false,
        folder: '/repo',
      })),
    });

    await new ScheduleConductor(d).tick();

    expect(starts[0]?.body.branch).toBeNull();
  });

  it('starts a fire of an agent on another machine with no worktree to make or give back', async () => {
    const { fetchMock, starts, failures, refuseWith } = daemon([
      dueFire('f1', { elsewhere: true }),
      dueFire('f2', { elsewhere: true }),
    ]);
    refuseWith.set('f2', { status: 400, body: '{"description":"No key"}' });
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();

    await new ScheduleConductor(d).tick();
    await begun();

    expect(d.prepareFireWorktree).not.toHaveBeenCalled();
    expect(starts).toEqual([
      {
        fireId: 'f1',
        body: expect.objectContaining({ branch: null, folder: '/repo' }),
      },
    ]);
    expect(failures).toMatchObject([
      { fireId: 'f2', reason: expect.stringContaining('No key') },
    ]);
    expect(d.discardFireWorktree).not.toHaveBeenCalled();
  });

  it('names the folder a standing worktree was cut from, not the one its project has by now', async () => {
    const { fetchMock, starts } = daemon([dueFire('f1')]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps({
      prepareFireWorktree: vi.fn(async () => ({
        path: '/wt/sched-f1',
        branch: 'geniro/sched-nightly-20261204-0300',
        reused: true,
        folder: '/repo-before',
      })),
    });

    await new ScheduleConductor(d).tick();

    expect(starts[0]?.body.folder).toBe('/repo-before');
  });

  it('reports a failed prepare and starts nothing', async () => {
    const { fetchMock, starts, failures } = daemon([dueFire('f1')]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps({
      prepareFireWorktree: vi.fn(async () => {
        throw new Error('fatal: not a git repository');
      }),
    });

    await new ScheduleConductor(d).tick();

    expect(starts).toEqual([]);
    expect(failures).toEqual([
      { fireId: 'f1', reason: 'fatal: not a git repository' },
    ]);
  });

  it('reports a 4xx refusal as failed and discards the fire worktree', async () => {
    const { fetchMock, failures, refuseWith } = daemon([dueFire('f1')]);
    refuseWith.set('f1', {
      status: 400,
      body: JSON.stringify({ code: 'SCHEDULE_INVALID', message: 'bad' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();

    await new ScheduleConductor(d).tick();

    expect(failures).toHaveLength(1);
    expect(d.discardFireWorktree).toHaveBeenCalledWith('f1');
  });

  it('reports the file and the parser line behind a start refused for broken team settings', async () => {
    const { fetchMock, failures, refuseWith } = daemon([dueFire('f1')]);
    refuseWith.set('f1', {
      status: 400,
      body: JSON.stringify({
        code: 'TEAM_OVERLAY_UNREADABLE',
        description: 'Project “Web”: team “Dev” settings can’t be read.',
        fields: [
          {
            name: 'detail',
            path: 'detail',
            message: '~/overlays/dev/p1.overlay.yaml\nYAML parse error: x',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await new ScheduleConductor(deps()).tick();

    expect(String(failures[0]?.reason)).toMatch(
      /settings can’t be read\.\n~\/overlays\/dev\/p1\.overlay\.yaml\nYAML parse error: x$/,
    );
  });

  it('leaves a fire another pass took, or one the daemon failed on', async () => {
    const { fetchMock, failures, refuseWith } = daemon([
      dueFire('taken'),
      dueFire('down'),
    ]);
    refuseWith.set('taken', {
      status: 409,
      body: JSON.stringify({ code: 'SCHEDULE_FIRE_TAKEN', message: 'taken' }),
    });
    refuseWith.set('down', { status: 503, body: '' });
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();

    await new ScheduleConductor(d).tick();

    expect(failures).toEqual([]);
    expect(d.discardFireWorktree).not.toHaveBeenCalled();
  });

  it('holds the daemon while any schedule is enabled and lets go when none is', async () => {
    const enabled = daemon([], true);
    vi.stubGlobal('fetch', enabled.fetchMock);
    const d = deps();
    await new ScheduleConductor(d).tick();
    expect(d.holdDaemon).toHaveBeenLastCalledWith(true);

    const none = daemon([], false);
    vi.stubGlobal('fetch', none.fetchMock);
    await new ScheduleConductor(d).tick();
    expect(d.holdDaemon).toHaveBeenLastCalledWith(false);
  });

  it('settles only the standing fires the daemon calls finished', async () => {
    const { fetchMock } = daemon([]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps({
      standingFireIds: () => ['done', 'live'],
      finishedFires: vi.fn(async () => new Set(['done'])),
    });

    await new ScheduleConductor(d).tick();

    expect(d.finishedFires).toHaveBeenCalledWith(handle, ['done', 'live']);
    expect(d.settleFireWorktree).toHaveBeenCalledTimes(1);
    expect(d.settleFireWorktree).toHaveBeenCalledWith('done');
  });

  it('settles nothing when the daemon cannot say which are finished', async () => {
    const { fetchMock } = daemon([]);
    vi.stubGlobal('fetch', fetchMock);
    const d = deps({
      standingFireIds: () => ['f1'],
      finishedFires: vi.fn(async () => null),
    });

    await new ScheduleConductor(d).tick();

    expect(d.settleFireWorktree).not.toHaveBeenCalled();
  });

  it('does not run two ticks at once', async () => {
    const { fetchMock, dueCalls } = daemon([]);
    vi.stubGlobal('fetch', fetchMock);
    const conductor = new ScheduleConductor(deps());

    await Promise.all([conductor.tick(), conductor.tick()]);

    expect(dueCalls()).toBe(1);
  });

  it('ticks on its interval until stopped', async () => {
    vi.useFakeTimers();
    const { fetchMock, dueCalls } = daemon([]);
    vi.stubGlobal('fetch', fetchMock);
    const conductor = new ScheduleConductor(deps());

    conductor.start();
    await vi.advanceTimersByTimeAsync(12);
    conductor.stop();
    const seen = dueCalls();
    await vi.advanceTimersByTimeAsync(50);

    expect(seen).toBeGreaterThan(0);
    expect(dueCalls()).toBe(seen);
  });
});
