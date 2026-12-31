import { BadRequestException } from '@packages/common';
import { Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import { AgentKind } from '../../runs/runs.types';
import { backgroundServices } from '../__tests__/background-services';
import type {
  BackgroundHold,
  BackgroundJob,
  BackgroundJobSource,
} from '../background-jobs.types';

function job(
  id: string,
  startedAt: string,
  status: BackgroundJob['status'] = 'done',
): BackgroundJob {
  return {
    id,
    kind: 'lessons',
    status,
    phase: null,
    step: 'read',
    account: null,
    wait: null,
    runId: null,
    title: null,
    startedAt,
    endedAt: null,
    model: null,
    costUsd: null,
    durationMs: null,
    error: null,
    lessons: null,
  };
}

function source(
  active: BackgroundJob[],
  finished: BackgroundJob[],
): BackgroundJobSource & { changed: Subject<void> } {
  const changed = new Subject<void>();
  return {
    kind: 'lessons',
    changed,
    active: () => Promise.resolve(active),
    finished: ({ notAfter, limit }) =>
      Promise.resolve(
        finished
          .filter(
            (item) =>
              notAfter === null || Date.parse(item.startedAt) <= +notAfter,
          )
          .slice(0, limit),
      ),
    failedSince: () => Promise.resolve([]),
    run: () => Promise.resolve(true),
    changes: () => changed.asObservable(),
  };
}

describe('BackgroundJobsRegistry', () => {
  it('lists running jobs before queued ones and counts every active job', async () => {
    const registry = backgroundServices().registry;
    registry.register(
      source(
        [
          job('q', '2026-11-22T10:05:00.000Z', 'queued'),
          job('r', '2026-11-22T10:00:00.000Z', 'running'),
        ],
        [],
      ),
    );

    const list = await registry.list({ limit: 5 });

    expect(list.active.map((item) => item.id)).toEqual(['r', 'q']);
    expect(list.running).toBe(2);
  });

  it('pages finished jobs newest first and continues from the cursor without repeats', async () => {
    const registry = backgroundServices().registry;
    registry.register(
      source(
        [],
        [
          job('d', '2026-11-22T12:00:00.000Z'),
          job('c', '2026-11-22T11:00:00.000Z'),
          job('b', '2026-11-22T11:00:00.000Z'),
          job('a', '2026-11-22T09:00:00.000Z'),
        ],
      ),
    );

    const first = await registry.list({ limit: 2 });
    expect(first.finished.map((item) => item.id)).toEqual(['d', 'c']);
    expect(first.nextBefore).not.toBeNull();

    const second = await registry.list({
      limit: 2,
      before: first.nextBefore ?? undefined,
    });
    expect(second.finished.map((item) => item.id)).toEqual(['b', 'a']);
    expect(second.nextBefore).toBeNull();
  });

  it.each([
    { cause: 'limit' as const, resetsAt: '2026-11-22T10:00:00.000Z' },
    { cause: 'signed_out' as const, resetsAt: null },
  ])(
    'lists a job whose hold ($cause) is over as waiting for its turn alone',
    async ({ cause, resetsAt }) => {
      const signIns = new AccountSignIns();
      const { registry } = backgroundServices({ signIns });
      const account = { agentKind: AgentKind.Claude, configDir: '/p/spare' };
      const wait: BackgroundHold = {
        account,
        cause,
        window: null,
        usedPercent: null,
        resetsAt,
      };
      signIns.signedIn(account.agentKind, account.configDir);
      registry.register(
        source(
          [{ ...job('q', '2026-11-22T09:00:00.000Z', 'queued'), wait }],
          [],
        ),
      );

      await expect(registry.list({ limit: 5 })).resolves.toMatchObject({
        active: [{ id: 'q', wait: null }],
        holds: [],
      });
    },
  );

  it('names the account a second check waits for while another CLI stands in for its lessons', async () => {
    const { registry, standIns } = backgroundServices();
    const account = { agentKind: AgentKind.Claude, configDir: null };
    const wait: BackgroundHold = {
      account,
      cause: 'limit',
      window: 'weekly',
      usedPercent: 100,
      resetsAt: '2099-01-03T11:00:00.000Z',
    };
    registry.register(
      source(
        [
          {
            ...job('c', '2026-11-22T09:00:00.000Z', 'queued'),
            step: 'check',
            wait,
          },
        ],
        [],
      ),
    );
    await standIns.set({
      account,
      choice: {
        agentKind: AgentKind.Codex,
        model: null,
        effort: null,
        contextWindow: null,
        modelParameters: {},
        configDir: null,
      },
      until: wait.resetsAt,
    });

    await expect(registry.list({ limit: 5 })).resolves.toMatchObject({
      holds: [{ hold: wait, jobIds: ['c'] }],
    });
    standIns.onModuleDestroy();
  });

  it('refuses a cursor it did not hand out', async () => {
    const registry = backgroundServices().registry;

    await expect(registry.list({ limit: 2, before: 'nope' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('announces a change of any source by its kind', () => {
    const registry = backgroundServices().registry;
    const lessons = source([], []);
    registry.register(lessons);
    const seen: string[] = [];
    registry.allChanges().subscribe((change) => seen.push(change.kind));

    lessons.changed.next();

    expect(seen).toEqual(['lessons']);
  });

  it('refuses a second source of the same kind', () => {
    const registry = backgroundServices().registry;
    registry.register(source([], []));

    expect(() => registry.register(source([], []))).toThrow(/twice/);
  });
});
