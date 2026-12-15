import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { CallContext } from '../../runs/entity/call-context.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { CallContextDao } from '../dao/call-context.dao';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { AgentEventBus } from './agent-events.bus';
import { InterruptedSpendService } from './interrupted-spend.service';
import type { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';
import { partialOwnerKey } from './partial-stream.service';
import type { ProfileIdentityService } from './profile-identity.service';
import { UnrecordedSpendStore } from './unrecorded-spend.store';

describe('InterruptedSpendService (in-memory sqlite)', () => {
  let orm: MikroORM;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState, CallContext],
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

  beforeEach(async () => {
    await orm.schema.clear();
  });

  const start = (profiles?: Pick<ProfileIdentityService, 'ownedIdsOf'>) => {
    const bus = new AgentEventBus();
    const itemDao = new ItemDao(orm.em);
    const noteSpendRecorded = vi.fn();
    const service = new InterruptedSpendService(
      orm.em,
      new UnrecordedSpendStore(orm.em, new RunDao(orm.em), bus),
      itemDao,
      new NodeStateDao(orm.em),
      new CallContextDao(orm.em),
      bus,
      {
        inCallOf: () => Promise.resolve(''),
      } as unknown as ItemCallIndexService,
      new ItemSeqAllocator(orm.em, itemDao),
      {
        all: () => new Map([['claude', { noteSpendRecorded }]]),
      } as unknown as AgentAdapterRegistry,
      profiles as ProfileIdentityService | undefined,
    );
    return { service, noteSpendRecorded };
  };

  const rowsOf = async (runId: string) =>
    (
      await new ItemDao(orm.em.fork()).getAll(
        { runId },
        { orderBy: { seq: 'asc' } },
      )
    ).map((row) => ({
      kind: row.kind,
      memberId: row.memberId,
      payload: JSON.parse(row.payload) as Record<string, unknown>,
    }));

  const owing = (id: string, spend: Record<string, unknown>) =>
    new RunDao(orm.em.fork()).create({
      id,
      unrecordedSpend: JSON.stringify(spend),
    });

  it('files a chat’s and each team conversation’s money on a row, once', async () => {
    const engineerCall = partialOwnerKey('engineer', 'call-1');
    await owing('chat', { agent: { costUsd: 20, estimatedCostUsd: 5 } });
    await owing('team', { lead: 1.5, [engineerCall]: 3 });
    const nodes = new NodeStateDao(orm.em.fork());
    await nodes.create({
      runId: 'chat',
      memberId: 'agent',
      status: 'running',
      agentSessionId: 's-chat',
    });
    await nodes.create({
      runId: 'team',
      memberId: 'engineer',
      status: 'running',
    });
    await new CallContextDao(orm.em.fork()).rememberSession(
      'team',
      'call-1',
      'engineer',
      's-call',
    );
    const { service, noteSpendRecorded } = start();

    await service.record();

    expect(await rowsOf('chat')).toEqual([
      {
        kind: 'turn_cancelled',
        memberId: null,
        payload: {
          usage: expect.objectContaining({
            costUsd: 20,
            estimatedCostUsd: 5,
          }) as unknown,
          continues: true,
          insideTurn: true,
        },
      },
    ]);
    expect(
      (await rowsOf('team')).map(({ memberId, payload }) => ({
        memberId,
        nodeId: payload.nodeId,
        callId: payload.callId,
        costUsd: (payload.usage as { costUsd: number }).costUsd,
      })),
    ).toEqual(
      expect.arrayContaining([
        { memberId: 'lead', nodeId: 'lead', callId: undefined, costUsd: 1.5 },
        {
          memberId: 'engineer',
          nodeId: 'engineer',
          callId: 'call-1',
          costUsd: 3,
        },
      ]),
    );
    expect(noteSpendRecorded.mock.calls).toEqual(
      expect.arrayContaining([
        ['s-chat', 20],
        ['s-call', 3],
      ]),
    );

    await start().service.record();
    expect(await rowsOf('chat')).toHaveLength(1);
    expect(await rowsOf('team')).toHaveLength(2);
  });

  it('writes nothing into a run copied from another profile, which keeps its figure', async () => {
    await owing('copied', { agent: 20 });

    await start({ ownedIdsOf: () => Promise.resolve([]) }).service.record();

    expect(await rowsOf('copied')).toEqual([]);
    expect(
      await new RunDao(orm.em.fork()).unrecordedSpendOf('copied'),
    ).not.toBeNull();
  });
});
