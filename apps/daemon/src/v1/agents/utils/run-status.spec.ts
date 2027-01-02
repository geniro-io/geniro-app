import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { lostWhenClearedMidWrite } from '../__tests__/clear-while-writing';
import type { RunAwaiting } from '../chat.types';
import { RunDao } from '../dao/run.dao';
import type { WallTurnDao } from '../dao/wall-turn.dao';
import type { AgentEventBus } from '../services/agent-events.bus';
import { writeRunStatus } from './run-status';

describe('writeRunStatus', () => {
  it("announces a settle's worked time net of the card time that held it, plus the wall turns", async () => {
    const announced: Record<string, unknown>[] = [];
    const deps = {
      runDao: {
        setStatus: async () => undefined,
        getById: async () => null,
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
            setStatus: async () => undefined,
            getById: async () => null,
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

describe('writeRunStatus time (in-memory sqlite)', () => {
  let orm: MikroORM;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  const announcedAt = async (
    id: string,
    from: 'completed' | 'running',
    to: 'completed',
  ): Promise<{ at: unknown; stored: string }> => {
    const old = new Date('2026-01-01T00:00:00.000Z');
    await new RunDao(orm.em.fork()).create({
      id,
      status: from,
      createdAt: old,
      updatedAt: old,
    });
    const announced: { at?: string }[] = [];
    const em = orm.em.fork();
    await writeRunStatus(
      {
        runDao: new RunDao(em),
        bus: {
          publishRunStatus: (event: { at?: string }) => {
            announced.push(event);
          },
        } as unknown as AgentEventBus,
        wallTurns: {
          chatSums: async () => new Map(),
        } as unknown as WallTurnDao,
        awaitingOf: () => null,
      },
      em,
      id,
      to,
    );
    const row = await new RunDao(orm.em.fork()).getById(id);
    return { at: announced[0]?.at, stored: row!.updatedAt.toISOString() };
  };

  it('announces exactly the time it wrote on the row', async () => {
    const { at, stored } = await announcedAt('changed', 'running', 'completed');

    expect(at).toBe(stored);
  });

  it('stores the status it announces while another row of the run is written beside it, so a working thread never reads Done', async () => {
    await new RunDao(orm.em.fork()).create({
      id: 'woken',
      status: 'completed',
    });
    const statusAt = (turn: number): 'running' | 'completed' =>
      turn % 2 === 0 ? 'running' : 'completed';

    const lost = await lostWhenClearedMidWrite(
      () => orm.em.fork(),
      (em, turn) =>
        writeRunStatus(
          {
            runDao: new RunDao(em),
            bus: {
              publishRunStatus: () => undefined,
            } as unknown as AgentEventBus,
            wallTurns: {
              chatSums: async () => new Map(),
            } as unknown as WallTurnDao,
            awaitingOf: () => null,
          },
          em,
          'woken',
          statusAt(turn),
        ),
      async (turn) =>
        (await new RunDao(orm.em.fork()).getById('woken'))?.status ===
        statusAt(turn),
    );

    expect(lost).toEqual([]);
  });

  it('announces the time on the row when the write changed nothing', async () => {
    const { at, stored } = await announcedAt('same', 'completed', 'completed');

    expect(at).toBe(stored);
  });
});
