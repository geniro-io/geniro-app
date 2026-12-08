import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

import type { RunAwaiting } from '../chat.types';
import type { RunDao } from '../dao/run.dao';
import type { WallTurnDao } from '../dao/wall-turn.dao';
import type { AgentEventBus } from '../services/agent-events.bus';
import { writeRunStatus } from './run-status';

describe('writeRunStatus', () => {
  it("announces a settle's worked time net of the card time that held it, plus the wall turns", async () => {
    const announced: Record<string, unknown>[] = [];
    const deps = {
      runDao: {
        updateById: async () => undefined,
        readWork: async () => ({
          workedMs: 600_000,
          heldMs: 360_000,
          toolCalls: 3,
          promptCacheExpiresAt: null,
          promptCacheTtlMs: null,
          promptCacheTtlReason: null,
        }),
      },
      bus: {
        publishRunStatus: (event: Record<string, unknown>) => {
          announced.push(event);
        },
      },
      wallTurns: { chatSums: async () => new Map([['run-1', 30_000]]) },
      awaitingOf: () => null,
    };

    await writeRunStatus(
      deps as unknown as {
        runDao: RunDao;
        bus: AgentEventBus;
        wallTurns: WallTurnDao;
        awaitingOf: () => null;
      },
      {} as EntityManager,
      'run-1',
      'completed',
    );

    expect(announced).toEqual([
      expect.objectContaining({
        runId: 'run-1',
        workedMs: 270_000,
        toolCalls: 3,
      }),
    ]);
  });

  describe('awaiting', () => {
    const write = async (
      open: RunAwaiting | null,
      announce: Parameters<typeof writeRunStatus>[4] = {},
    ): Promise<Record<string, unknown>[]> => {
      const announced: Record<string, unknown>[] = [];
      await writeRunStatus(
        {
          runDao: {
            updateById: async () => undefined,
            readWork: async () => null,
          } as unknown as RunDao,
          bus: {
            publishRunStatus: (event: Record<string, unknown>) => {
              announced.push(event);
            },
          } as unknown as AgentEventBus,
          wallTurns: {
            chatSums: async () => new Map(),
          } as unknown as WallTurnDao,
          awaitingOf: () => open,
        },
        {} as EntityManager,
        'run-1',
        'completed',
        announce,
      );
      return announced;
    };

    it('says the card the run is still parked on when its status changes', async () => {
      expect(await write('question')).toEqual([
        expect.objectContaining({ status: 'completed', awaiting: 'question' }),
      ]);
      expect(await write('approval')).toEqual([
        expect.objectContaining({ awaiting: 'approval' }),
      ]);
    });

    it('says null once no card is open', async () => {
      expect(await write(null)).toEqual([
        expect.objectContaining({ status: 'completed', awaiting: null }),
      ]);
    });

    it('takes what the caller states over the open cards', async () => {
      expect(await write('question', { awaiting: null })).toEqual([
        expect.objectContaining({ awaiting: null }),
      ]);
    });
  });
});
