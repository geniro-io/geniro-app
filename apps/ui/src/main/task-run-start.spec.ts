import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import {
  daemonPost,
  DaemonRefusal,
  readStartPlace,
  refusalLineOf,
  refusalTextOf,
  type RunStartDeps,
  startCardPress,
} from './task-run-start';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

const START_SHA = 'a'.repeat(40);

/** What a read answers: a body, or a status code for a read that fails. */
type Answer = Record<string, unknown> | number;

interface Stand {
  /** What the press's own `GET /v1/tasks/t1` answers. */
  card: Answer;
  /** What a read after a refused start answers; the press's card when absent. */
  cardAfterRefusal?: Answer;
  projectFolder: string | null;
  /** What `GET /v1/tasks/t1/workplace` answers over a worktree in the card's folder, else its project's. */
  workplace?: Record<string, unknown>;
  /** How `POST /v1/tasks/t1/runs` answers. */
  start: { status: number; body?: string };
}

function daemon(stand: Stand) {
  const starts: Record<string, unknown>[] = [];
  const reads: string[] = [];
  const fetchMock = vi.fn(
    async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const path = new URL(String(url)).pathname;
      if (init?.method === 'POST') {
        starts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return {
          ok: stand.start.status < 400,
          status: stand.start.status,
          text: async () => stand.start.body ?? '',
        } as Response;
      }
      reads.push(path);
      const cardReads = reads.filter((read) => read === '/v1/tasks/t1');
      const answer: Answer =
        path === '/v1/tasks/t1'
          ? cardReads.length > 1
            ? (stand.cardAfterRefusal ?? stand.card)
            : stand.card
          : path === '/v1/tasks/t1/workplace'
            ? {
                place: 'worktree',
                folder: stand.projectFolder,
                repository: true,
                branch: 'feature/login',
                mainBranch: false,
                workingThreads: [],
                ...stand.workplace,
              }
            : 404;
      return typeof answer === 'number'
        ? ({ ok: false, status: answer, text: async () => '' } as Response)
        : ({ ok: true, status: 200, json: async () => answer } as Response);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return { starts, reads };
}

function deps(over: Partial<RunStartDeps> = {}): RunStartDeps {
  return {
    prepareWorktree: vi.fn(async ({ taskId }: { taskId: string }) => ({
      path: `/wt/${taskId}`,
      branch: `geniro/task-${taskId}`,
      reused: false,
    })),
    discardWorktree: vi.fn(async () => true),
    repositoryBase: vi.fn(async () => null),
    gitStamp: vi.fn(async () => ({ sha: START_SHA, dirty: false })),
    changedFiles: vi.fn(async () => 0),
    agentOptions: () => ({ claude: { browserTools: true } }),
    customInstructions: () => 'Be brief.',
    replyLanguage: () => 'Russian',
    ...over,
  };
}

const card = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 't1',
  title: 'Ship it',
  projectId: 'p1',
  folder: null,
  status: 'todo',
  ...over,
});

const refusal = (status: number, code: string, message: string) => ({
  status,
  body: JSON.stringify({ statusCode: status, code, message }),
});

describe('startCardPress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cuts the worktree from the folder the daemon answers, and starts the run as the user's press", async () => {
    const { starts } = daemon({
      card: card(),
      projectFolder: '/repo',
      start: { status: 201 },
    });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo', prompt: '  the tests still fail ' },
      () => undefined,
    );

    expect(result).toEqual({ ok: true });
    expect(d.prepareWorktree).toHaveBeenCalledWith({
      taskId: 't1',
      folder: '/repo',
    });
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({
      branch: 'geniro/task-t1',
      from: 'todo',
      startedBy: 'user',
      prompt: 'the tests still fail',
      startSha: START_SHA,
      startDirty: false,
      agentOptions: { claude: { browserTools: true } },
      customInstructions: 'Be brief.',
      replyLanguage: 'Russian',
    });
    expect(starts[0]).not.toHaveProperty('cwd');
    expect(starts[0]).not.toHaveProperty('approval');
  });

  it('sends no prompt when the press said nothing', async () => {
    const { starts } = daemon({
      card: card(),
      projectFolder: '/repo',
      start: { status: 201 },
    });

    await startCardPress(
      deps(),
      handle,
      { taskId: 't1', from: 'todo', prompt: '   ' },
      () => undefined,
    );

    expect(starts[0]).not.toHaveProperty('prompt');
  });

  it("answers git's line and starts nothing when the worktree cannot be made", async () => {
    const { starts } = daemon({
      card: card(),
      projectFolder: '/repo',
      start: { status: 201 },
    });

    const result = await startCardPress(
      deps({
        prepareWorktree: vi.fn(async () => {
          throw new Error('fatal: not a git repository');
        }),
      }),
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({ ok: false, error: 'fatal: not a git repository' });
    expect(starts).toHaveLength(0);
  });

  it("answers the daemon's own sentence and gives back the worktree it made when nothing else holds the card", async () => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      start: refusal(400, 'NO_RUN_TARGET', 'no agent or team for this card'),
    });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({
      ok: false,
      error: 'no agent or team for this card',
    });
    expect(d.discardWorktree).toHaveBeenCalledWith('t1');
  });

  it('keeps the worktree when the refusal names another start of the card', async () => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      start: refusal(
        409,
        'TASK_RUN_STARTING',
        'task t1 is already starting a run',
      ),
    });
    const d = deps();

    await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(d.discardWorktree).not.toHaveBeenCalled();
  });

  it('keeps the text behind a refusal apart from its sentence', async () => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      start: {
        status: 400,
        body: JSON.stringify({
          statusCode: 400,
          code: 'TEAM_OVERLAY_UNREADABLE',
          message: 'Project “Web”: team “Dev” settings can’t be read.',
          fields: [
            {
              name: 'detail',
              path: 'detail',
              message: '~/overlays/dev/p1.overlay.yaml\nYAML parse error: x',
            },
          ],
        }),
      },
    });

    const result = await startCardPress(
      deps(),
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({
      ok: false,
      error: 'Project “Web”: team “Dev” settings can’t be read.',
      detail: '~/overlays/dev/p1.overlay.yaml\nYAML parse error: x',
    });
  });

  it("leaves the task's OWN worktree alone when the start is refused", async () => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      start: refusal(400, 'TASK_STATUS_CONFLICT', 'task t1 moved'),
    });
    const d = deps({
      prepareWorktree: vi.fn(async () => ({
        path: '/wt/t1',
        branch: 'geniro/task-t1',
        reused: true,
      })),
    });

    await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(d.discardWorktree).not.toHaveBeenCalled();
  });

  it('answers a card the daemon no longer has, and makes no worktree', async () => {
    daemon({ card: 404, projectFolder: '/repo', start: { status: 201 } });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({
      ok: false,
      error: 'GET /v1/tasks/t1 answered 404',
    });
    expect(d.prepareWorktree).not.toHaveBeenCalled();
  });

  it('gives back the worktree it made when the card is gone after the refusal', async () => {
    daemon({
      card: card(),
      cardAfterRefusal: 404,
      projectFolder: '/repo',
      start: refusal(400, 'TASK_STATUS_CONFLICT', 'task t1 moved'),
    });
    const d = deps();

    await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(d.discardWorktree).toHaveBeenCalledWith('t1');
  });

  it('keeps the worktree when the card is being worked after the refusal', async () => {
    daemon({
      card: card(),
      cardAfterRefusal: card({ status: 'in_progress' }),
      projectFolder: '/repo',
      start: refusal(400, 'TASK_STATUS_CONFLICT', 'task t1 is in in_progress'),
    });
    const d = deps();

    await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(d.discardWorktree).not.toHaveBeenCalled();
  });

  it('keeps the worktree when the card cannot be read after the refusal', async () => {
    daemon({
      card: card(),
      cardAfterRefusal: 500,
      projectFolder: '/repo',
      start: refusal(400, 'TASK_STATUS_CONFLICT', 'task t1 moved'),
    });
    const d = deps();

    await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(d.discardWorktree).not.toHaveBeenCalled();
  });

  it('keeps the worktree when the daemon has not answered the start in time, though the card is nobody’s yet', async () => {
    daemon({ card: card(), projectFolder: '/repo', start: { status: 201 } });
    const answered = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        throw new DOMException('The operation timed out', 'TimeoutError');
      }
      return answered(url, init);
    });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result.ok).toBe(false);
    expect(d.discardWorktree).not.toHaveBeenCalled();
  });

  it('logs a worktree it could not give back, and still answers the refusal', async () => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      start: refusal(400, 'NO_RUN_TARGET', 'no agent or team for this card'),
    });
    const log = vi.fn();

    const result = await startCardPress(
      deps({
        discardWorktree: vi.fn(async () => {
          throw new Error('EBUSY');
        }),
      }),
      handle,
      { taskId: 't1', from: 'todo' },
      log,
    );

    expect(result).toEqual({
      ok: false,
      error: 'no agent or team for this card',
    });
    expect(log).toHaveBeenCalledWith(
      'could not release the worktree for "Ship it": EBUSY',
    );
  });

  it('makes no worktree for an attached card, and posts its start with no branch', async () => {
    const { starts } = daemon({
      card: card({
        folder: '/repo',
        runAttached: true,
        worktreePath: '/thread',
      }),
      projectFolder: '/repo',
      workplace: { place: 'thread' },
      start: { status: 201 },
    });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo', prompt: 'keep going' },
      () => undefined,
    );

    expect(result).toEqual({ ok: true });
    expect(d.prepareWorktree).not.toHaveBeenCalled();
    expect(d.gitStamp).toHaveBeenCalledWith('/thread');
    expect(starts).toHaveLength(1);
    expect(starts[0]).not.toHaveProperty('branch');
    expect(starts[0]).toMatchObject({
      from: 'todo',
      startedBy: 'user',
      prompt: 'keep going',
      startSha: START_SHA,
    });
  });

  it('makes no worktree for a card whose agent works on another machine, and sends what it starts from', async () => {
    const { starts } = daemon({
      card: card(),
      projectFolder: '/repo',
      workplace: { place: 'machine' },
      start: { status: 201 },
    });
    const repositorySource = {
      repositoryUrl: 'https://github.com/acme/shelf',
      ref: 'main',
      pushed: true,
      folder: '',
    };
    const d = deps({ repositoryBase: vi.fn(async () => repositorySource) });

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({ ok: true });
    expect(d.prepareWorktree).not.toHaveBeenCalled();
    expect(starts[0]).toMatchObject({ repositorySource });
    expect(starts[0]).not.toHaveProperty('branch');
  });

  it('gives nothing back when the start of an attached card is refused', async () => {
    const { reads } = daemon({
      card: card({
        folder: '/thread',
        runAttached: true,
        worktreePath: '/thread',
      }),
      projectFolder: '/repo',
      workplace: { place: 'thread' },
      start: refusal(400, 'TASK_STATUS_CONFLICT', 'task t1 moved'),
    });
    const d = deps();

    const result = await startCardPress(
      d,
      handle,
      { taskId: 't1', from: 'todo' },
      () => undefined,
    );

    expect(result).toEqual({ ok: false, error: 'task t1 moved' });
    expect(d.prepareWorktree).not.toHaveBeenCalled();
    expect(d.discardWorktree).not.toHaveBeenCalled();
    expect(reads).toEqual(['/v1/tasks/t1', '/v1/tasks/t1/workplace']);
  });

  describe('a card that works in the current checkout', () => {
    const checkout = {
      place: 'checkout',
      folder: '/repo',
      workingThreads: [],
    };

    it('makes no worktree, names no branch, and says what git found in the folder', async () => {
      const { starts } = daemon({
        card: card(),
        projectFolder: '/repo',
        workplace: checkout,
        start: { status: 201 },
      });
      const d = deps({ changedFiles: vi.fn(async () => 2) });

      const result = await startCardPress(
        d,
        handle,
        { taskId: 't1', from: 'todo' },
        () => undefined,
      );

      expect(result).toEqual({ ok: true });
      expect(d.prepareWorktree).not.toHaveBeenCalled();
      expect(d.gitStamp).toHaveBeenCalledWith('/repo');
      expect(starts[0]).toMatchObject({
        checkout: true,
        startedBy: 'user',
        startSha: START_SHA,
        startDirty: true,
      });
      expect(starts[0]).not.toHaveProperty('branch');
      expect(starts[0]).not.toHaveProperty('checkoutConfirmed');
    });

    it('says the presser confirmed only when they did, and nothing of a tree git could not read', async () => {
      const { starts } = daemon({
        card: card(),
        projectFolder: '/repo',
        workplace: checkout,
        start: { status: 201 },
      });

      await startCardPress(
        deps({ changedFiles: vi.fn(async () => null) }),
        handle,
        { taskId: 't1', from: 'todo', confirmed: true },
        () => undefined,
      );

      expect(starts[0]).toMatchObject({ checkoutConfirmed: true });
      expect(starts[0]).not.toHaveProperty('startDirty');
    });

    it('takes nothing down when its start is refused', async () => {
      daemon({
        card: card(),
        projectFolder: '/repo',
        workplace: checkout,
        start: refusal(409, 'TASK_CHECKOUT_BUSY', '"Fix login" works there'),
      });
      const d = deps();

      const result = await startCardPress(
        d,
        handle,
        { taskId: 't1', from: 'todo' },
        () => undefined,
      );

      expect(result).toEqual({ ok: false, error: '"Fix login" works there' });
      expect(d.discardWorktree).not.toHaveBeenCalled();
    });
  });
});

describe('readStartPlace', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<[string, Record<string, unknown>, number | null]>([
    ['a checkout', { place: 'checkout' }, 3],
    ['a folder in no repository', { place: 'checkout', repository: false }, 0],
    ['a worktree', { place: 'worktree' }, 0],
  ])('counts the changed files of %s only', async (_, workplace, expected) => {
    daemon({
      card: card(),
      projectFolder: '/repo',
      workplace,
      start: { status: 201 },
    });

    await expect(
      readStartPlace({ changedFiles: async () => 3 }, handle, 't1'),
    ).resolves.toMatchObject({ folder: '/repo', changedFiles: expected });
  });
});

describe('refusalTextOf', () => {
  it('is the daemon’s sentence, then the text behind it, with no request in front', () => {
    expect(
      refusalTextOf(
        new DaemonRefusal(
          'POST /v1/tasks/t1/runs answered 400: TEAM_OVERLAY_UNREADABLE — Settings can’t be read.',
          400,
          'TEAM_OVERLAY_UNREADABLE',
          'Settings can’t be read.',
          '~/p1.overlay.yaml\nYAML parse error: x',
        ),
      ),
    ).toBe('Settings can’t be read.\n~/p1.overlay.yaml\nYAML parse error: x');
  });
});

describe('a daemon that answers nothing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const timedOut = new DOMException('The operation timed out', 'TimeoutError');

  it.each<[string, Error, () => Promise<unknown>, string]>([
    [
      'a refused read',
      new TypeError('fetch failed'),
      () => readStartPlace({ changedFiles: async () => 0 }, handle, 't1'),
      "Geniro isn't responding. It usually comes back by itself; try again in a moment.",
    ],
    [
      'a slow read',
      timedOut,
      () => readStartPlace({ changedFiles: async () => 0 }, handle, 't1'),
      "Geniro didn't answer in time. Try again in a moment.",
    ],
    [
      'a slow write',
      timedOut,
      () => daemonPost(handle, '/v1/tasks/t1/runs', {}),
      "Geniro didn't answer in time, so it may still have happened. Try again in a moment.",
    ],
  ])(
    'says %s in words, and keeps the cause for the log',
    async (_, cause, call, said) => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(cause));

      const error = await call().catch((err: unknown) => err);

      expect(refusalTextOf(error)).toBe(said);
      expect(refusalLineOf(error)).toBe(cause.message);
    },
  );
});

describe('refusalLineOf', () => {
  it('puts the text behind a refusal’s sentence on the lines after the log line', () => {
    const refusal = new DaemonRefusal(
      'POST /v1/tasks/t1/runs answered 400: TEAM_OVERLAY_UNREADABLE — Project “Web”: team “Dev” settings can’t be read.',
      400,
      'TEAM_OVERLAY_UNREADABLE',
      'Project “Web”: team “Dev” settings can’t be read.',
      '~/overlays/dev/p1.overlay.yaml\nYAML parse error: x',
    );

    expect(refusalLineOf(refusal)).toBe(
      'POST /v1/tasks/t1/runs answered 400: TEAM_OVERLAY_UNREADABLE — Project “Web”: team “Dev” settings can’t be read.\n~/overlays/dev/p1.overlay.yaml\nYAML parse error: x',
    );
  });
});
