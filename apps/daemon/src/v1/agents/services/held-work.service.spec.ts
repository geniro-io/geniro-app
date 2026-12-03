import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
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
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { tempDir } from '../__tests__/temp-dir';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import type { CardRow } from '../utils/card-holds';
import { USAGE_ITEM_KINDS } from '../utils/usage-figures';
import { AgentEventBus } from './agent-events.bus';
import { HeldWorkService } from './held-work.service';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';
import { RunKindRowsCache } from './run-kind-rows.cache';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-11-28T09:00:00.000Z');

/** The moment `hours` after the run's first row. */
const at = (hours: number): Date => new Date(T0 + hours * HOUR);

interface Where {
  runId?: string;
  memberId?: string | null;
}

/**
 * Real-cache spec: the service reads a run's rows through the actual
 * `RunKindRowsCache`, over the in-memory database, as the run-kind cache spec
 * does.
 */
describe('HeldWorkService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let items: ItemDao;
  let runs: RunDao;
  let nodes: NodeStateDao;
  let cache: RunKindRowsCache;
  let heldWork: HeldWorkService;
  let nextSeq = 0;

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

  beforeEach(async () => {
    await orm.schema.clear();
    const em = orm.em.fork() as EntityManager;
    items = new ItemDao(em);
    runs = new RunDao(em);
    nodes = new NodeStateDao(em);
    const calls = new ItemCallIndexService(
      items,
      new RunDao(em),
      em,
      join(tempDir('held-work-calls-'), 'marker'),
    );
    cache = new RunKindRowsCache(
      items,
      new ItemSeqAllocator(em, items),
      new AgentEventBus(),
      calls,
      em,
    );
    cache.onModuleInit();
    heldWork = new HeldWorkService(cache, runs, nodes);
    nextSeq = 0;
  });

  async function write(
    kind: ItemKind,
    hours: number,
    payload: Record<string, unknown>,
    { runId = 'chat-1', memberId = null }: Where = {},
  ): Promise<number> {
    nextSeq += 1;
    await items.create({
      runId,
      seq: nextSeq,
      kind,
      memberId,
      role: null,
      payload: JSON.stringify(payload),
      createdAt: at(hours),
    });
    return nextSeq;
  }

  /** An approval card raised at `from` and answered at `to`. */
  async function card(
    from: number,
    to: number,
    id: string,
    where: Where = {},
  ): Promise<void> {
    await write('approval_request', from, { id }, where);
    await write('approval_verdict', to, { id }, where);
  }

  /** A turn that ended at `end` after `durationHours` of CLI time. */
  async function turn(
    end: number,
    durationHours: number,
    where: Where = {},
  ): Promise<number> {
    return write(
      'turn_complete',
      end,
      { usage: { durationMs: durationHours * HOUR }, stopReason: 'end_turn' },
      where,
    );
  }

  async function heldOf(runId: string): Promise<number | null> {
    return (await new RunDao(orm.em.fork()).getById(runId))?.heldMs ?? null;
  }

  it("sets a chat's Run.heldMs to the card time its CLI-timed turn held", async () => {
    await runs.create({ id: 'chat-1', teamId: null });
    await card(0.5, 2.5, 'c1');
    await turn(3.5, 3);

    await heldWork.catchUpRun('chat-1');

    expect(await heldOf('chat-1')).toBe(2 * HOUR);
  });

  it("files a team member's card time on its node_state, not on the run", async () => {
    await runs.create({ id: 'team-1', teamId: 'crew' });
    await nodes.createPending('team-1', 'eng');
    const where = { runId: 'team-1', memberId: 'eng' };
    await card(0.5, 2.5, 'c1', where);
    await turn(3.5, 3, where);

    await heldWork.catchUpRun('team-1');

    const node = await new NodeStateDao(orm.em.fork()).getByRunNode(
      'team-1',
      'eng',
    );
    expect(node?.heldMs).toBe(2 * HOUR);
    expect(await heldOf('team-1')).toBeNull();
  });

  it('raises the figure on a later catch-up once a later turn is held', async () => {
    await runs.create({ id: 'chat-1', teamId: null });
    await card(0.5, 2.5, 'c1');
    await turn(3.5, 3);
    await heldWork.catchUpRun('chat-1');
    expect(await heldOf('chat-1')).toBe(2 * HOUR);

    await card(4, 5, 'c2');
    await turn(5.5, 2);
    await heldWork.catchUpRun('chat-1');

    expect(await heldOf('chat-1')).toBe(3 * HOUR);
  });

  it("files a failed turn's own CLI time as unfinished, and its card time as held", async () => {
    await runs.create({ id: 'chat-1', teamId: null });
    await card(0.5, 2.5, 'c1');
    await write('error', 3.5, { usage: { durationMs: 3 * HOUR } });
    await write('turn_cancelled', 5, { usage: { durationMs: HOUR } });

    await heldWork.catchUpRun('chat-1');

    const run = await new RunDao(orm.em.fork()).getById('chat-1');
    expect(run?.heldMs).toBe(2 * HOUR);
    expect(run?.unfinishedMs).toBe(4 * HOUR);
  });

  it('returns only the CLI-timed turns a card held', async () => {
    await card(0.5, 2.5, 'c1');
    const held = await turn(3.5, 3);
    const free = await turn(10, 2);

    const holds = await heldWork.turnHoldsOf('chat-1');

    expect([...holds.keys()]).toEqual([held]);
    expect(holds.get(held)?.heldMs).toBe(2 * HOUR);
    expect(holds.has(free)).toBe(false);
  });

  it('reads no usage row for a run with no answered card', async () => {
    await write('approval_request', 0.5, { id: 'open' });
    await turn(3.5, 3);
    const rowsOf = vi.spyOn(cache, 'rowsOf');

    expect(await heldWork.turnHoldsOf('chat-1')).toEqual(new Map());
    expect(rowsOf.mock.calls.map(([, kinds]) => kinds)).toEqual([
      ['approval_request', 'approval_verdict'],
    ]);
  });

  it('measures a turn written while an earlier read of the same rows was in flight', async () => {
    await runs.create({ id: 'chat-1', teamId: null });
    await card(0.5, 2.5, 'c1');
    let reachedGate = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rowsBetween = items.rowsOfKindsBetween.bind(items);
    vi.spyOn(items, 'rowsOfKindsBetween').mockImplementationOnce(
      async (...args) => {
        const rows = await rowsBetween(...args);
        reachedGate = true;
        await gate;
        return rows;
      },
    );
    const inFlight = cache.rowsOf('chat-1', USAGE_ITEM_KINDS);
    await vi.waitFor(() => expect(reachedGate).toBe(true));
    await turn(3.5, 3);
    const reads = vi.spyOn(cache, 'rowsOf');

    const measuring = heldWork.catchUpRun('chat-1');
    await vi.waitFor(() =>
      expect(
        reads.mock.calls.some(([, kinds]) => kinds.includes('turn_complete')),
      ).toBe(true),
    );
    release();
    await inFlight;
    await measuring;

    expect(await heldOf('chat-1')).toBe(2 * HOUR);
  });

  it('reports the card time that held one usage row', async () => {
    await card(0.5, 2.5, 'c1');
    const seq = await turn(3.5, 3);
    const row: CardRow = {
      seq,
      kind: 'turn_complete',
      payload: JSON.stringify({ usage: { durationMs: 3 * HOUR } }),
      memberId: null,
      createdAt: at(3.5),
    };

    expect(await heldWork.heldOfTurn('chat-1', row)).toBe(2 * HOUR);
  });
});
