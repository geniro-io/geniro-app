import { describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../../agents/dao/run.dao';
import type { ProjectQueueService } from '../../projects/services/project-queue.service';
import type { CommandCenterCard } from '../command-center.types';
import type { CommandCenterDoneDismissalDao } from '../dao/command-center-done-dismissal.dao';
import type { CommandCenterService } from './command-center.service';
import { CommandCenterSlotHolds } from './command-center-slot-holds.service';

const deciding = (
  id: string,
  needsYou: string,
  flaggedAt?: string,
): CommandCenterCard =>
  ({
    run: {
      id,
      status: 'completed',
      flag:
        flaggedAt === undefined ? null : { message: 'Ship?', at: flaggedAt },
      outcome: { needsYou },
      attentionAt: '2026-12-17T18:00:00.000Z',
    },
    column: 'done',
    finishKey: `finish-${id}`,
    reply: null,
    outcomeOutdated: false,
  }) as unknown as CommandCenterCard;

describe('CommandCenterSlotHolds', () => {
  it.each(['manager', null])(
    'installs a reader that names the asked runs whose thread waits on a decision, dismissals applied (manager %s)',
    async (manager) => {
      let reader:
        ((runIds: readonly string[]) => Promise<ReadonlySet<string>>) | null =
        null;
      const queue = {
        useDecisionHolds: (next: typeof reader) => {
          reader = next;
        },
      } as unknown as ProjectQueueService;
      const activeThreads = vi.fn(async () => ({
        managerRunId: manager,
        runs: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      }));
      const board = {
        activeThreads,
        finishesOf: async () => [
          deciding('a', 'Pick the date'),
          deciding('b', 'Approve the copy'),
          deciding('c', ''),
          deciding('d', '', '2026-12-17T18:06:00.000Z'),
        ],
      } as unknown as CommandCenterService;
      const rows = [
        {
          runId: 'b',
          finishKey: 'finish-b',
          dismissedAt: new Date('2026-12-17T18:05:00.000Z'),
        },
        {
          runId: 'd',
          finishKey: 'older',
          dismissedAt: new Date('2026-12-17T18:05:00.000Z'),
        },
      ];
      const list = vi.fn(async () => rows);
      const of = vi.fn(
        async (_manager: string | null, runId: string) =>
          rows.find((row) => row.runId === runId) ?? null,
      );
      const dismissals = {
        list,
        of,
      } as unknown as CommandCenterDoneDismissalDao;

      const outcome = (needsYou: string): string =>
        JSON.stringify({
          kind: 'success',
          summary: null,
          source: 'recorded',
          seq: 1,
          needsYou,
        });
      const runDao = {
        askedFactsOf: vi.fn(async () => [
          { id: 'a', userFlag: null, threadOutcome: outcome('Pick the date') },
          { id: 'b', userFlag: null, threadOutcome: outcome('Approve') },
          {
            id: 'd',
            userFlag: JSON.stringify({
              message: 'Ship?',
              seq: 3,
              at: '2026-12-17T18:06:00.000Z',
              memberId: null,
            }),
            threadOutcome: null,
          },
          { id: 'e', userFlag: null, threadOutcome: outcome(' ') },
        ]),
      } as unknown as RunDao;

      new CommandCenterSlotHolds(
        queue,
        board,
        dismissals,
        runDao,
      ).onModuleInit();
      const held = await reader!(['a', 'b', 'c', 'd', 'e', 'f']);

      expect(activeThreads).toHaveBeenCalledWith(['a', 'b', 'd']);
      expect([...held]).toEqual(['a', 'd']);
      expect(list).toHaveBeenCalledExactlyOnceWith(manager, [
        'a',
        'b',
        'c',
        'd',
      ]);
      expect(of).not.toHaveBeenCalled();
    },
  );

  it('reads no board card when none of the finished threads asks the user for anything', async () => {
    const activeThreads = vi.fn();
    const holds = new CommandCenterSlotHolds(
      {} as ProjectQueueService,
      { activeThreads } as unknown as CommandCenterService,
      {} as CommandCenterDoneDismissalDao,
      { askedFactsOf: async () => [] } as unknown as RunDao,
    );

    expect(await holds.deciding(['a', 'b'])).toEqual(new Set());

    expect(activeThreads).not.toHaveBeenCalled();
  });
});
