import type { EntityManager } from '@mikro-orm/sqlite';
import { describe, expect, it } from 'vitest';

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
    };

    await writeRunStatus(
      deps as unknown as {
        runDao: RunDao;
        bus: AgentEventBus;
        wallTurns: WallTurnDao;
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
});
