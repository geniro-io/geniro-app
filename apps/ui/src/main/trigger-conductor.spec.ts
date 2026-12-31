import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import {
  TriggerConductor,
  type TriggerConductorDeps,
} from './trigger-conductor';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

const START = {
  startId: 'msg-1',
  triggerId: 'tr1',
  name: 'fix the login',
  projectId: 'p1',
  folder: '/repo',
  branch: 'geniro/slack-fix-the-login-20261229-0800',
};

/** A stand-in daemon handing out `starts`; a start is answered with `refusal` when one is given. */
function daemon(
  starts: unknown[],
  listening = true,
  refusal?: { status: number; code: string },
) {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  let due = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const { pathname } = new URL(url);
      if (pathname === '/v1/triggers/due') {
        due += 1;
        return Response.json({ starts, listening });
      }
      posts.push({
        path: pathname,
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
      });
      return pathname.endsWith('/runs') && refusal !== undefined
        ? Response.json(
            { code: refusal.code, message: 'refused' },
            { status: refusal.status },
          )
        : Response.json({ runId: 'r1' });
    }),
  );
  return { posts, dueCalls: () => due };
}

function deps(over: Partial<TriggerConductorDeps> = {}): TriggerConductorDeps {
  return {
    handle: () => handle,
    holdDaemon: vi.fn(),
    log: vi.fn(),
    prepareFireWorktree: vi.fn(async ({ fireId, branch, folder }) => ({
      path: `/wt/sched-${fireId}`,
      branch,
      reused: false,
      folder,
    })),
    discardFireWorktree: vi.fn(async () => true),
    gitStamp: async () => ({ sha: 'c'.repeat(40), dirty: false }),
    agentOptions: () => ({}),
    customInstructions: () => '',
    replyLanguage: () => '',
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('TriggerConductor', () => {
  it('starts the chat of a message in a worktree cut for it', async () => {
    const { posts } = daemon([START, { startId: 'half a start' }]);
    const d = deps();
    await new TriggerConductor(d).tick();
    expect(d.prepareFireWorktree).toHaveBeenCalledExactlyOnceWith({
      fireId: 'msg-1',
      scheduleId: 'tr1',
      folder: '/repo',
      branch: START.branch,
      projectId: 'p1',
    });
    expect(posts).toEqual([
      {
        path: '/v1/triggers/starts/msg-1/runs',
        body: expect.objectContaining({ branch: START.branch }) as unknown,
      },
    ]);
  });

  it('tells the daemon when no worktree could be cut, so the person who wrote hears of it', async () => {
    const { posts } = daemon([START]);
    await new TriggerConductor(
      deps({
        prepareFireWorktree: async () => {
          throw new Error('the disk is full');
        },
      }),
    ).tick();
    expect(posts).toEqual([
      {
        path: '/v1/triggers/starts/msg-1/failed',
        body: { reason: 'the disk is full' },
      },
    ]);
  });

  it('gives the worktree back only when the start is refused for good', async () => {
    const taken = deps();
    daemon([START], true, { status: 409, code: 'TRIGGER_START_TAKEN' });
    await new TriggerConductor(taken).tick();
    expect(taken.discardFireWorktree).not.toHaveBeenCalled();

    const refused = deps();
    daemon([START], true, { status: 400, code: 'NO_AGENT' });
    await new TriggerConductor(refused).tick();
    expect(refused.discardFireWorktree).toHaveBeenCalledWith('msg-1');
  });

  it('holds the daemon open while a message can come in, and lets it go after', async () => {
    const d = deps();
    const conductor = new TriggerConductor(d);
    daemon([], true);
    await conductor.tick();
    daemon([], false);
    await conductor.tick();
    expect(vi.mocked(d.holdDaemon).mock.calls).toEqual([[true], [false]]);
  });

  it('ticks until it is stopped', async () => {
    vi.useFakeTimers();
    const { dueCalls } = daemon([]);
    const conductor = new TriggerConductor(deps());
    conductor.start();
    await vi.advanceTimersByTimeAsync(60_000);
    const seen = dueCalls();
    expect(seen).toBeGreaterThan(1);
    conductor.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dueCalls()).toBe(seen);
  });
});
