import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle, GitStamp } from '../shared/contracts';
import { AutopilotConductor, type ConductorDeps } from './autopilot-conductor';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

interface QueueBody {
  projectId: string;
  enabled?: boolean;
  breakerOpen?: boolean;
  /**
   * `folder` is what the real route always sends — the card's own resolved
   * against its project's — so the stand-in fills one rather than letting a
   * test omit the field the conductor cuts every worktree from.
   */
  eligible?: {
    id: string;
    title: string;
    status: string;
    folder?: string;
    runAttached?: boolean;
    checkout?: boolean;
    elsewhere?: boolean;
  }[];
  /**
   * The free slots, when a test needs the daemon's narrowing: the handout is
   * then `eligible` minus every card reported as failing to prepare, cut to
   * this many — what the real queue does with a card it holds in `blocked`.
   */
  freeSlots?: number;
  /** Epics whose whole-epic check is due. */
  checks?: string[];
}

/** The folder the stand-in daemon resolves a card to unless a test says. */
const QUEUE_FOLDER = '/repo';

/**
 * A stand-in daemon, answering the two routes a tick uses.
 *
 * It records every start so the tests can assert on what the conductor
 * actually asked for — the approval mode it forces and the starter it names
 * are the whole of what makes an autopilot run different from a person's.
 */
function daemon(queues: Record<string, QueueBody>) {
  const starts: { path: string; body: Record<string, unknown> }[] = [];
  /** Every `POST /v1/tasks/:id/prepare-failed`, kept apart from the starts. */
  const reports: { taskId: string; reason: unknown; cause?: unknown }[] = [];
  const refuse = new Set<string>();
  /** A refusal that carries the daemon's own body, by route. */
  const refuseWith = new Map<string, { status: number; body: string }>();
  /**
   * What `GET /v1/tasks/:id` answers after a refused start — a card's status,
   * or a status code for a read that fails. A card not named here is gone.
   */
  const cards = new Map<string, string | number>();
  const fetchMock = vi.fn(
    async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const path = new URL(String(url)).pathname;
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        const refusal = refuseWith.get(path);
        if (refusal !== undefined) {
          return {
            ok: false,
            status: refusal.status,
            text: async () => refusal.body,
          } as Response;
        }
        if (refuse.has(path)) {
          return { ok: false, status: 409 } as Response;
        }
        const reported = /^\/v1\/tasks\/([^/]+)\/prepare-failed$/.exec(path);
        if (reported?.[1] !== undefined) {
          reports.push({
            taskId: reported[1],
            reason: body.reason,
            ...(body.cause === undefined ? {} : { cause: body.cause }),
          });
          return { ok: true, status: 200 } as Response;
        }
        starts.push({ path, body });
        return { ok: true, status: 201 } as Response;
      }
      const cardId = /^\/v1\/tasks\/([^/]+)$/.exec(path)?.[1];
      if (cardId !== undefined) {
        const card = cards.get(cardId);
        if (card === undefined || typeof card === 'number') {
          return { ok: false, status: card ?? 404 } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: cardId, status: card }),
        } as Response;
      }
      if (path === '/v1/epics/due-checks') {
        const projectId = new URL(String(url)).searchParams.get('projectId');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            epicIds: queues[projectId ?? '']?.checks ?? [],
          }),
        } as Response;
      }
      if (path.endsWith('/workplace')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ place: 'worktree', folder: QUEUE_FOLDER }),
        } as Response;
      }
      const id = /\/v1\/projects\/([^/]+)\/queue/.exec(path)?.[1] ?? '';
      const queue = queues[id];
      if (!queue) {
        return { ok: false, status: 404 } as Response;
      }
      const held = new Set(reports.map((report) => report.taskId));
      const handout =
        queue.freeSlots === undefined
          ? (queue.eligible ?? [])
          : (queue.eligible ?? [])
              .filter((task) => !held.has(task.id))
              .slice(0, queue.freeSlots);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          enabled: true,
          breakerOpen: false,
          ...queue,
          eligible: handout.map((task) => ({
            folder: QUEUE_FOLDER,
            ...task,
          })),
        }),
      } as Response;
    },
  );
  return { fetchMock, starts, reports, refuse, refuseWith, cards };
}

/** The commit the stub reports every worktree standing on. */
const START_SHA = 'a'.repeat(40);

function deps(over: Partial<ConductorDeps> = {}): ConductorDeps {
  return {
    handle: () => handle,
    armedProjects: async () => [{ id: 'p1' }],
    prepareWorktree: vi.fn(async ({ taskId }: { taskId: string }) => ({
      path: `/wt/${taskId}`,
      branch: `geniro/${taskId}`,
      reused: false,
    })),
    discardWorktree: vi.fn(async () => true),
    gitStamp: vi.fn(async () => ({ sha: START_SHA, dirty: false })),
    changedFiles: vi.fn(async () => 0),
    agentOptions: () => ({ claude: { browserTools: true } }),
    customInstructions: () => '',
    replyLanguage: () => '',
    log: () => undefined,
    intervalMs: 5,
    ...over,
  };
}

/** Lets the starts the sweep did not wait for go on. */
const begun = () => vi.advanceTimersByTimeAsync(0);

describe('AutopilotConductor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts exactly what the daemon handed out, in order', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [
          { id: 't1', title: 'first', status: 'todo' },
          { id: 't2', title: 'second', status: 'todo' },
        ],
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await new AutopilotConductor(deps()).tick();

    expect(starts.map((start) => start.path)).toEqual([
      '/v1/tasks/t1/runs',
      '/v1/tasks/t2/runs',
    ]);
  });

  it('starts the check of an epic the daemon says is due, as the autopilot', async () => {
    const { fetchMock, starts } = daemon({
      p1: { projectId: 'p1', eligible: [], checks: ['e1'] },
    });
    vi.stubGlobal('fetch', fetchMock);

    const d = deps();
    await new AutopilotConductor(d).tick();

    const [cut] = vi.mocked(d.prepareWorktree).mock.calls[0]!;
    expect(cut).toEqual({
      taskId: expect.stringMatching(/^check-[0-9a-f-]{36}$/),
      folder: QUEUE_FOLDER,
      owner: { taskId: 'e1' },
    });
    expect(starts).toEqual([
      {
        path: '/v1/epics/e1/runs',
        body: expect.objectContaining({
          kind: 'check',
          startedBy: 'autopilot',
          startSha: START_SHA,
          worktree: cut.taskId,
          folder: QUEUE_FOLDER,
        }),
      },
    ]);
  });

  it('gives back the worktree of a refused check, and cuts no other for a while', async () => {
    const { fetchMock, refuse } = daemon({
      p1: { projectId: 'p1', eligible: [], checks: ['e1'] },
    });
    refuse.add('/v1/epics/e1/runs');
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();
    const conductor = new AutopilotConductor(d);

    await conductor.tick();
    await conductor.tick();

    expect(d.prepareWorktree).toHaveBeenCalledOnce();
    expect(vi.mocked(d.discardWorktree).mock.calls).toEqual([
      [vi.mocked(d.prepareWorktree).mock.calls[0]![0].taskId],
    ]);

    vi.setSystemTime(Date.now() + 6 * 60_000);
    await conductor.tick();
    expect(d.prepareWorktree).toHaveBeenCalledTimes(2);
  });

  // Any mode that can ASK parks forever: no approval expires, and a turn's
  // silence deadline is suspended while it waits on a verdict. That included
  // `acceptEdits`, which this used to send — it auto-accepts EDITS and routes
  // every Bash call to the approval seam, so an unattended run stopped at the
  // first command it wanted to run.
  it('forces auto-approval and names itself as the starter', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await new AutopilotConductor(deps()).tick();

    expect(starts[0]?.body).toMatchObject({
      approval: 'auto',
      startedBy: 'autopilot',
      from: 'todo',
      branch: 'geniro/t1',
      // The user's per-CLI switches, as a hand-pressed Run sends them — a
      // run snapshots them, so an autopilot start without them would run with
      // every option at its default.
      agentOptions: { claude: { browserTools: true } },
    });
    // The daemon finds the card's worktree itself; the start names no folder.
    expect(starts[0]?.body).not.toHaveProperty('cwd');
  });

  // A hand-pressed Run sends the user's standing instructions; an autopilot
  // start that did not would run the same card under different rules
  // depending on who pressed it. And the conductor is built ONCE, at launch,
  // so both settings have to be read afresh at each start — a value read once
  // would go on sending text the user has since changed.
  it('reads the user’s custom instructions and switches afresh on every start', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    let instructions = 'Always run pnpm full-check.';
    let options = { claude: { browserTools: true } };
    const conductor = new AutopilotConductor(
      deps({
        customInstructions: () => instructions,
        agentOptions: () => options,
      }),
    );

    await conductor.tick();
    instructions = 'Never push to main.';
    options = { claude: { browserTools: false } };
    await conductor.tick();

    expect(starts.map((start) => start.body)).toMatchObject([
      {
        customInstructions: 'Always run pnpm full-check.',
        agentOptions: { claude: { browserTools: true } },
      },
      {
        customInstructions: 'Never push to main.',
        agentOptions: { claude: { browserTools: false } },
      },
    ]);
  });

  it('records the commit the run starts from, as a hand-pressed Run does', async () => {
    // Without it the run has no "changed since this chat started" view — and
    // an unattended run is the one whose changes nobody watched being made.
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    const gitStamp = vi.fn(async () => ({ sha: START_SHA, dirty: true }));

    await new AutopilotConductor(deps({ gitStamp })).tick();

    expect(gitStamp).toHaveBeenCalledWith('/wt/t1');
    expect(starts[0]?.body).toMatchObject({
      startSha: START_SHA,
      startDirty: true,
    });
  });

  it('starts a card of an agent on another machine with no worktree', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo', elsewhere: true }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();

    await new AutopilotConductor(d).tick();
    await begun();

    expect(d.prepareWorktree).not.toHaveBeenCalled();
    expect(starts).toHaveLength(1);
    expect(starts[0]?.body).not.toHaveProperty('branch');
  });

  it('starts the next card while a server still answers for the one before, and begins neither twice', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [
          { id: 'there', title: 'x', status: 'todo', elsewhere: true },
          { id: 'here', title: 'y', status: 'todo' },
        ],
      },
    });
    const clone = Promise.withResolvers<void>();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/v1/tasks/there/runs')) {
        await clone.promise;
      }
      return fetchMock(url, init);
    });
    const conductor = new AutopilotConductor(deps());

    await conductor.tick();
    expect(starts.map(({ path }) => path)).toEqual(['/v1/tasks/here/runs']);
    await conductor.tick();

    clone.resolve();
    await begun();
    expect(
      starts.filter(({ path }) => path === '/v1/tasks/there/runs'),
    ).toHaveLength(1);
  });

  // `readGitStamp` answers nulls rather than rejecting, and the daemon refuses
  // a null `startSha` — so both shapes must leave the fields out, not only one.
  it.each<[string, () => Promise<GitStamp>]>([
    ['refuses', async () => Promise.reject(new Error('no git'))],
    ['has no answer', async () => ({ sha: null, dirty: null })],
  ])(
    'still starts the run when git %s about where the worktree stands',
    async (_case, gitStamp) => {
      const { fetchMock, starts } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'x', status: 'todo' }],
        },
      });
      vi.stubGlobal('fetch', fetchMock);

      await new AutopilotConductor(deps({ gitStamp })).tick();

      expect(starts).toHaveLength(1);
      expect(starts[0]?.body).not.toHaveProperty('startSha');
      expect(starts[0]?.body).not.toHaveProperty('startDirty');
    },
  );

  it('sends the reply language trimmed, and none when the setting is blank', async () => {
    const run = async (language: string): Promise<unknown> => {
      const { fetchMock, starts } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'x', status: 'todo' }],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      await new AutopilotConductor(
        deps({ replyLanguage: () => language }),
      ).tick();
      return starts[0]?.body;
    };

    expect(await run(' Russian ')).toMatchObject({ replyLanguage: 'Russian' });
    expect(await run('  ')).not.toHaveProperty('replyLanguage');
  });

  // A card may name a checkout of its own, and the project's folder is only
  // its default — resolved by the daemon, which holds both rows. The conductor
  // used to read the PROJECT's, which is the same answer right up until a task
  // names one, and then runs every autopilot start in the wrong repository.
  it('cuts the worktree from the folder the HANDOUT names, and tells the daemon which', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [
          { id: 't1', title: 'elsewhere', status: 'todo', folder: '/other' },
        ],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    const prepareWorktree = vi.fn(async () => ({
      path: '/wt/t1',
      branch: 'geniro/t1',
      reused: false,
    }));

    await new AutopilotConductor(deps({ prepareWorktree })).tick();

    expect(prepareWorktree).toHaveBeenCalledWith({
      taskId: 't1',
      folder: '/other',
    });
    expect(starts[0]?.body).toMatchObject({ folder: '/other' });
  });

  it('starts nothing while the breaker is open', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        breakerOpen: true,
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await new AutopilotConductor(deps()).tick();

    expect(starts).toEqual([]);
  });

  it('starts nothing for a project that has been disarmed', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        enabled: false,
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await new AutopilotConductor(deps()).tick();

    expect(starts).toEqual([]);
  });

  // A refusal is the ordinary case — another window got there first — so the
  // worktree has to go back, or every lost race leaves a checkout on disk for
  // a run that never began.
  it('gives the worktree back when the daemon refuses the start', async () => {
    const { fetchMock, refuse, cards } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    refuse.add('/v1/tasks/t1/runs');
    cards.set('t1', 'todo');
    vi.stubGlobal('fetch', fetchMock);
    const discardWorktree = vi.fn(async () => true);

    await new AutopilotConductor(deps({ discardWorktree })).tick();

    expect(discardWorktree).toHaveBeenCalledWith('t1');
  });

  // The worktree lives at ONE path per task, so a person pressing Run on the
  // same card is handed the directory this tick just made, as `reused`. When
  // THAT start is the one the daemon took, this refusal is the loser's — and
  // removing the clean tree takes the cwd out from under the winner's agent.
  describe('a worktree it made, when another start of the card won', () => {
    const queue = {
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    };

    it('keeps it when the refusal names another start of the card', async () => {
      // That start may not have moved the card yet, so the card alone could
      // not say so — it still reads `todo` here.
      const { fetchMock, refuseWith, cards } = daemon(queue);
      refuseWith.set('/v1/tasks/t1/runs', {
        status: 409,
        body: JSON.stringify({
          statusCode: 409,
          code: 'TASK_RUN_STARTING',
          message: 'task t1 is already starting a run',
        }),
      });
      cards.set('t1', 'todo');
      vi.stubGlobal('fetch', fetchMock);
      const discardWorktree = vi.fn(async () => true);

      await new AutopilotConductor(deps({ discardWorktree })).tick();

      expect(discardWorktree).not.toHaveBeenCalled();
    });

    it('keeps it when the card is being worked once the refusal lands', async () => {
      const { fetchMock, refuseWith, cards } = daemon(queue);
      refuseWith.set('/v1/tasks/t1/runs', {
        status: 400,
        body: JSON.stringify({
          statusCode: 400,
          code: 'TASK_STATUS_CONFLICT',
          message: 'task t1 is in in_progress, not todo',
        }),
      });
      cards.set('t1', 'in_progress');
      vi.stubGlobal('fetch', fetchMock);
      const discardWorktree = vi.fn(async () => true);

      await new AutopilotConductor(deps({ discardWorktree })).tick();

      expect(discardWorktree).not.toHaveBeenCalled();
    });

    it('gives it back when the card is gone', async () => {
      const { fetchMock, refuse } = daemon(queue);
      refuse.add('/v1/tasks/t1/runs');
      vi.stubGlobal('fetch', fetchMock);
      const discardWorktree = vi.fn(async () => true);

      await new AutopilotConductor(deps({ discardWorktree })).tick();

      expect(discardWorktree).toHaveBeenCalledWith('t1');
    });

    it('keeps it when the card cannot be read', async () => {
      const { fetchMock, refuse, cards } = daemon(queue);
      refuse.add('/v1/tasks/t1/runs');
      cards.set('t1', 500);
      vi.stubGlobal('fetch', fetchMock);
      const discardWorktree = vi.fn(async () => true);

      await new AutopilotConductor(deps({ discardWorktree })).tick();

      expect(discardWorktree).not.toHaveBeenCalled();
    });
  });

  // Unless it was the task's OWN, already standing: a refusal may then mean
  // the run that made it is still working in it, and giving it back would take
  // that run's cwd away.
  it('keeps a worktree it did not make when the daemon refuses the start', async () => {
    const { fetchMock, refuse } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    refuse.add('/v1/tasks/t1/runs');
    vi.stubGlobal('fetch', fetchMock);
    const discardWorktree = vi.fn(async () => true);
    const prepareWorktree = vi.fn(async () => ({
      path: '/wt/t1',
      branch: 'geniro/t1',
      reused: true,
    }));

    await new AutopilotConductor(
      deps({ discardWorktree, prepareWorktree }),
    ).tick();

    expect(discardWorktree).not.toHaveBeenCalled();
  });

  it('does not start a task whose worktree could not be made', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    const prepareWorktree = vi.fn(async () => {
      throw new Error('uncommitted changes');
    });

    await new AutopilotConductor(deps({ prepareWorktree })).tick();

    expect(starts).toEqual([]);
  });

  describe('a card attached to a running thread', () => {
    const attached = {
      p1: {
        projectId: 'p1',
        eligible: [
          {
            id: 't1',
            title: 'thread card',
            status: 'todo',
            folder: '/thread',
            runAttached: true,
          },
        ],
      },
    };

    it('is continued in its thread with no worktree and no branch', async () => {
      const { fetchMock, starts } = daemon(attached);
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = vi.fn(async () => ({
        path: '/wt/t1',
        branch: 'geniro/t1',
        reused: false,
      }));
      const gitStamp = vi.fn(async () => ({ sha: START_SHA, dirty: false }));
      const log = vi.fn();

      await new AutopilotConductor(
        deps({ prepareWorktree, gitStamp, log }),
      ).tick();

      expect(prepareWorktree).not.toHaveBeenCalled();
      expect(gitStamp).toHaveBeenCalledWith('/thread');
      expect(starts).toHaveLength(1);
      expect(starts[0]?.body).not.toHaveProperty('branch');
      expect(starts[0]?.body).toMatchObject({
        from: 'todo',
        approval: 'auto',
        startedBy: 'autopilot',
        startSha: START_SHA,
      });
      expect(log).toHaveBeenCalledWith(
        'autopilot continued "thread card" in its attached thread',
      );
    });

    it('is refused without anything given back', async () => {
      const { fetchMock, refuse, reports } = daemon(attached);
      refuse.add('/v1/tasks/t1/runs');
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = vi.fn(async () => ({
        path: '/wt/t1',
        branch: 'geniro/t1',
        reused: false,
      }));
      const discardWorktree = vi.fn(async () => true);
      const log = vi.fn();

      await new AutopilotConductor(
        deps({ prepareWorktree, discardWorktree, log }),
      ).tick();

      expect(prepareWorktree).not.toHaveBeenCalled();
      expect(discardWorktree).not.toHaveBeenCalled();
      expect(reports).toEqual([]);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('autopilot did not start "thread card"'),
      );
    });

    it('starts it beside an ordinary card whose worktree cannot be made', async () => {
      const { fetchMock, starts, reports } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [
            {
              id: 't1',
              title: 'thread card',
              status: 'todo',
              runAttached: true,
            },
            { id: 't2', title: 'ordinary', status: 'todo' },
          ],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = vi.fn(async ({ taskId }: { taskId: string }) => {
        if (taskId === 't2') {
          throw new Error('fatal: not a git repository');
        }
        return {
          path: `/wt/${taskId}`,
          branch: `geniro/${taskId}`,
          reused: false,
        };
      });

      await new AutopilotConductor(deps({ prepareWorktree })).tick();

      expect(prepareWorktree).toHaveBeenCalledTimes(1);
      expect(starts.map((start) => start.path)).toEqual(['/v1/tasks/t1/runs']);
      expect(reports.map((report) => report.taskId)).toEqual(['t2']);
    });
  });

  describe('a card that works in the current checkout', () => {
    const inCheckout = {
      p1: {
        projectId: 'p1',
        eligible: [
          {
            id: 't1',
            title: 'plain card',
            status: 'todo',
            folder: '/repo',
            checkout: true,
          },
        ],
      },
    };
    const refusal = (code: string) => ({
      status: 409,
      body: JSON.stringify({ code, message: 'not free' }),
    });

    it('is started in its folder with no worktree and no branch, and never as confirmed', async () => {
      const { fetchMock, starts } = daemon(inCheckout);
      vi.stubGlobal('fetch', fetchMock);
      const d = deps();

      await new AutopilotConductor(d).tick();

      expect(d.prepareWorktree).not.toHaveBeenCalled();
      expect(d.gitStamp).toHaveBeenCalledWith('/repo');
      expect(starts[0]?.body).toMatchObject({
        checkout: true,
        startDirty: false,
        startedBy: 'autopilot',
        approval: 'auto',
      });
      expect(starts[0]?.body).not.toHaveProperty('branch');
      expect(starts[0]?.body).not.toHaveProperty('checkoutConfirmed');
    });

    it.each<[number | null, RegExp]>([
      [3, /3 files with uncommitted changes/],
      [null, /git could not say/],
    ])(
      'is reported with what holds it when its folder has %s changed files',
      async (changed, reason) => {
        const { fetchMock, refuseWith, reports } = daemon(inCheckout);
        refuseWith.set('/v1/tasks/t1/runs', refusal('TASK_CHECKOUT_NOT_CLEAN'));
        vi.stubGlobal('fetch', fetchMock);
        const d = deps({ changedFiles: vi.fn(async () => changed) });

        await new AutopilotConductor(d).tick();

        expect(reports).toEqual([
          {
            taskId: 't1',
            reason: expect.stringMatching(reason),
            cause: 'checkout',
          },
        ]);
        expect(d.discardWorktree).not.toHaveBeenCalled();
      },
    );

    it('is left for the next sweep while another thread works in its folder', async () => {
      const { fetchMock, refuseWith, reports } = daemon(inCheckout);
      refuseWith.set('/v1/tasks/t1/runs', refusal('TASK_CHECKOUT_BUSY'));
      vi.stubGlobal('fetch', fetchMock);

      await new AutopilotConductor(deps()).tick();

      expect(reports).toEqual([]);
    });
  });

  describe('a card whose start the daemon refuses', () => {
    const TASK = { id: 't1', title: 'head', status: 'todo' };
    const refused = (status: number, code: string, message: string) => ({
      status,
      body: JSON.stringify({ code, message }),
    });

    it('is reported once with the daemon’s sentence, so no sweep cuts another worktree for it', async () => {
      const { fetchMock, refuseWith, reports, cards } = daemon({
        p1: { projectId: 'p1', freeSlots: 1, eligible: [TASK] },
      });
      refuseWith.set(
        '/v1/tasks/t1/runs',
        refused(400, 'TEAM_NOT_READY', 'claude is not installed.'),
      );
      cards.set('t1', 'todo');
      vi.stubGlobal('fetch', fetchMock);
      const d = deps();
      const conductor = new AutopilotConductor(d);

      for (let sweep = 0; sweep < 5; sweep += 1) {
        await conductor.tick();
      }

      expect(reports).toEqual([
        { taskId: 't1', reason: 'claude is not installed.', cause: 'start' },
      ]);
      expect(d.prepareWorktree).toHaveBeenCalledOnce();
      expect(d.discardWorktree).toHaveBeenCalledOnce();
    });

    it('is reported when it works in the current checkout too', async () => {
      const { fetchMock, refuseWith, reports } = daemon({
        p1: { projectId: 'p1', eligible: [{ ...TASK, checkout: true }] },
      });
      refuseWith.set(
        '/v1/tasks/t1/runs',
        refused(400, 'CONFIG_DIR_MISSING', 'the profile folder is gone'),
      );
      vi.stubGlobal('fetch', fetchMock);

      await new AutopilotConductor(deps()).tick();

      expect(reports).toEqual([
        { taskId: 't1', reason: 'the profile folder is gone', cause: 'start' },
      ]);
    });

    it.each([409, 500, 503])(
      'is left for the next sweep, unreported, on a %i',
      async (status) => {
        const { fetchMock, refuseWith, reports, cards } = daemon({
          p1: { projectId: 'p1', eligible: [TASK] },
        });
        refuseWith.set('/v1/tasks/t1/runs', refused(status, 'BUSY', 'busy'));
        cards.set('t1', 'todo');
        vi.stubGlobal('fetch', fetchMock);

        await new AutopilotConductor(deps()).tick();

        expect(reports).toEqual([]);
      },
    );
  });

  it.each(['TimeoutError', 'TypeError'])(
    'keeps the worktree of a start the daemon never answered (%s), and reports nothing',
    async (name) => {
      const { fetchMock, reports, cards } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'head', status: 'todo' }],
        },
      });
      cards.set('t1', 'todo');
      vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
        if (init?.method === 'POST' && String(url).endsWith('/runs')) {
          throw Object.assign(new Error('no answer'), { name });
        }
        return fetchMock(url, init);
      });
      const d = deps();

      await new AutopilotConductor(d).tick();

      expect(d.discardWorktree).not.toHaveBeenCalled();
      expect(reports).toEqual([]);
    },
  );

  describe('a card whose worktree could not be made', () => {
    /** What `execFile` throws for a failed `git worktree add`: stderr kept. */
    const gitError = (stderr: string): Error =>
      Object.assign(new Error('Command failed: git worktree add'), { stderr });
    const ALREADY_USED =
      "fatal: 'geniro/task-t1' is already used by worktree at '/tmp/x'";
    /** The stub `deps()` makes, except that `id`'s worktree cannot be made. */
    const failsFor = (id: string) =>
      vi.fn(async ({ taskId }: { taskId: string; folder: string }) => {
        if (taskId === id) {
          throw gitError(ALREADY_USED);
        }
        return {
          path: `/wt/${taskId}`,
          branch: `geniro/${taskId}`,
          reused: false,
        };
      });

    it('reports git’s own line to the daemon, not “Command failed”', async () => {
      const { fetchMock, reports, starts } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'head', status: 'todo' }],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = vi.fn(async () => {
        throw gitError(
          `Preparing worktree (checking out 'geniro/task-t1')\n${ALREADY_USED}\n`,
        );
      });

      await new AutopilotConductor(deps({ prepareWorktree })).tick();

      expect(reports).toEqual([{ taskId: 't1', reason: ALREADY_USED }]);
      expect(starts).toEqual([]);
    });

    it('starts the card behind it on the next tick, against a daemon that holds what was reported', async () => {
      // Cap 1, the failing card at the head. The stand-in daemon holds a
      // reported card the way the real queue does (pinned in
      // `task-queue.service.spec.ts`); this pins the conductor's half — the
      // report lands within the tick, before the next queue read.
      const { fetchMock, starts } = daemon({
        p1: {
          projectId: 'p1',
          freeSlots: 1,
          eligible: [
            { id: 't1', title: 'head', status: 'todo' },
            { id: 't2', title: 'behind', status: 'todo' },
          ],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = failsFor('t1');
      const conductor = new AutopilotConductor(deps({ prepareWorktree }));

      await conductor.tick();
      expect(starts).toEqual([]);
      await conductor.tick();

      expect(starts.map((start) => start.path)).toEqual(['/v1/tasks/t2/runs']);
    });

    it('cuts a reason past the daemon’s cap rather than have the report refused', async () => {
      const { fetchMock, reports } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'head', status: 'todo' }],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const long = `fatal: ${'x'.repeat(2_000)}`;
      const prepareWorktree = vi.fn(async () => {
        throw gitError(long);
      });

      await new AutopilotConductor(deps({ prepareWorktree })).tick();

      expect(reports).toEqual([{ taskId: 't1', reason: long.slice(0, 1000) }]);
    });

    it('sends a fixed line when the failure says nothing, rather than an empty reason the daemon refuses', async () => {
      const { fetchMock, reports } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [{ id: 't1', title: 'head', status: 'todo' }],
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const prepareWorktree = vi.fn(async () => {
        throw new Error('');
      });

      await new AutopilotConductor(deps({ prepareWorktree })).tick();

      expect(reports).toEqual([
        { taskId: 't1', reason: 'git failed without saying why' },
      ]);
    });

    it('logs a report the daemon refused and goes on to the next card', async () => {
      const { fetchMock, refuseWith, starts } = daemon({
        p1: {
          projectId: 'p1',
          eligible: [
            { id: 't1', title: 'head', status: 'todo' },
            { id: 't2', title: 'behind', status: 'todo' },
          ],
        },
      });
      refuseWith.set('/v1/tasks/t1/prepare-failed', {
        status: 404,
        body: JSON.stringify({ code: 'TASK_NOT_FOUND', message: 'gone' }),
      });
      vi.stubGlobal('fetch', fetchMock);
      const log = vi.fn();
      const prepareWorktree = failsFor('t1');

      await new AutopilotConductor(deps({ prepareWorktree, log })).tick();

      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(
          'could not report why it did not start "head": POST /v1/tasks/t1/prepare-failed answered 404: TASK_NOT_FOUND — gone',
        ),
      );
      expect(starts.map((start) => start.path)).toEqual(['/v1/tasks/t2/runs']);
    });
  });

  // Nobody is watching a timer, so one bad project must not end the sweep.
  it('sweeps the remaining projects after one fails', async () => {
    const { fetchMock, starts } = daemon({
      p2: {
        projectId: 'p2',
        eligible: [{ id: 't9', title: 'later', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    await new AutopilotConductor(
      deps({
        armedProjects: async () => [{ id: 'missing' }, { id: 'p2' }],
      }),
    ).tick();

    expect(starts.map((start) => start.path)).toEqual(['/v1/tasks/t9/runs']);
  });

  it('ticks on its own timer once started, and stops on stop()', async () => {
    const { fetchMock } = daemon({ p1: { projectId: 'p1' } });
    vi.stubGlobal('fetch', fetchMock);
    const conductor = new AutopilotConductor(deps({ intervalMs: 5 }));

    conductor.start();
    await vi.advanceTimersByTimeAsync(12);
    const ticked = fetchMock.mock.calls.length;
    expect(ticked).toBeGreaterThan(0);

    conductor.stop();
    await vi.advanceTimersByTimeAsync(50);
    expect(fetchMock.mock.calls.length).toBe(ticked);
  });

  it('sweeps soon after a nudge instead of waiting out its tick, one sweep per burst', async () => {
    const { fetchMock } = daemon({ p1: { projectId: 'p1' } });
    vi.stubGlobal('fetch', fetchMock);
    const conductor = new AutopilotConductor(
      deps({ intervalMs: 20_000, nudgeDelayMs: 1_000 }),
    );
    conductor.start();

    conductor.nudge();
    conductor.nudge();
    conductor.nudge();
    await vi.advanceTimersByTimeAsync(1_100);

    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/queue')),
    ).toHaveLength(1);
    conductor.stop();
  });

  it('sweeps again after a nudge that came while a sweep was reading the board', async () => {
    const { fetchMock } = daemon({ p1: { projectId: 'p1' } });
    vi.stubGlobal('fetch', fetchMock);
    let release: (() => void) | undefined;
    let reads = 0;
    const conductor = new AutopilotConductor(
      deps({
        intervalMs: 20_000,
        nudgeDelayMs: 10,
        armedProjects: () => {
          reads += 1;
          return reads === 1
            ? new Promise((resolve) => {
                release = () => resolve([{ id: 'p1' }]);
              })
            : Promise.resolve([{ id: 'p1' }]);
        },
      }),
    );
    conductor.start();

    const first = conductor.tick();
    conductor.nudge();
    await vi.advanceTimersByTimeAsync(20);
    release?.();
    await first;
    await vi.advanceTimersByTimeAsync(0);

    expect(reads).toBe(2);
    conductor.stop();
  });

  // A slow tick overlapping the next one would read the same queue twice and
  // start the same card twice — refused daemon-side, but each refusal costs a
  // worktree made and given back.
  it('does not let one tick overlap the next', async () => {
    const { fetchMock, starts } = daemon({
      p1: {
        projectId: 'p1',
        eligible: [{ id: 't1', title: 'x', status: 'todo' }],
      },
    });
    vi.stubGlobal('fetch', fetchMock);
    let release: (() => void) | undefined;
    const conductor = new AutopilotConductor(
      deps({
        armedProjects: () =>
          new Promise((resolve) => {
            release = () => {
              resolve([{ id: 'p1' }]);
            };
          }),
      }),
    );

    const first = conductor.tick();
    await conductor.tick();
    release?.();
    await first;

    expect(starts).toHaveLength(1);
  });

  // A refusal mocked as `{ ok: false, status }` with no `text()` makes
  // `describeFailure`'s `res.text()` throw before `detailOf` is reached, so
  // these cases supply a real body. This is the daemon's own debug JSONL, and
  // the reader exists so a refused autopilot start names its CAUSE instead of
  // repeating a bare status code for hours.
  describe('reading what a refused start actually said', () => {
    const eligible = [{ id: 't1', title: 'Feedback', status: 'todo' }];

    /** A stand-in daemon whose task-start route answers with a REAL body. */
    function daemonRefusingWithBody(
      status: number,
      body: string,
    ): ReturnType<typeof vi.fn> {
      return vi.fn(
        async (_url: string | URL, init?: RequestInit): Promise<Response> => {
          if (init?.method === 'POST') {
            return { ok: false, status, text: async () => body } as Response;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              enabled: true,
              breakerOpen: false,
              eligible: eligible.map((task) => ({
                folder: QUEUE_FOLDER,
                ...task,
              })),
            }),
          } as Response;
        },
      );
    }

    it('names the daemon’s error code and sentence for a JSON refusal', async () => {
      const fetchMock = daemonRefusingWithBody(
        400,
        JSON.stringify({
          errorCode: 'TASK_RUN_NO_AGENT',
          description: 'this project has no agent configured to run it',
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const log = vi.fn();

      await new AutopilotConductor(deps({ log })).tick();

      expect(log).toHaveBeenCalledWith(
        'autopilot did not start "Feedback": POST /v1/tasks/t1/runs answered ' +
          '400: TASK_RUN_NO_AGENT — this project has no agent configured to run it',
      );
    });

    it('truncates a body past the cap rather than logging it whole', async () => {
      // Mirrors `MAX_DETAIL_CHARS` in autopilot-conductor.ts (300) — that
      // constant is not exported, so the cap is pinned here by its effect.
      const longBody = 'x'.repeat(400);
      const fetchMock = daemonRefusingWithBody(500, longBody);
      vi.stubGlobal('fetch', fetchMock);
      const log = vi.fn();

      await new AutopilotConductor(deps({ log })).tick();

      const truncated = `${'x'.repeat(300)}…`;
      expect(log).toHaveBeenCalledWith(
        `autopilot did not start "Feedback": POST /v1/tasks/t1/runs answered 500: ${truncated}`,
      );
      const [line] = log.mock.calls[0] as [string];
      expect(line).not.toContain(longBody);
    });
  });
});
