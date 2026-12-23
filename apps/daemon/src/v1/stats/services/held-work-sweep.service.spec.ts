import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { Logger } from '@nestjs/common';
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
import { tempDir } from '../../agents/__tests__/temp-dir';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { HeldWorkService } from '../../agents/services/held-work.service';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import { ItemSeqAllocator } from '../../agents/services/item-seq.allocator';
import { RunKindRowsCache } from '../../agents/services/run-kind-rows.cache';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { UsageEventDao } from '../dao/usage-event.dao';
import { UsageEvent } from '../entity/usage-event.entity';
import type { UsageEventInput } from '../stats.types';
import {
  HELD_WORK_VERSION,
  HeldWorkSweepService,
} from './held-work-sweep.service';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-11-28T09:00:00.000Z');

const at = (hours: number): Date => new Date(T0 + hours * HOUR);

/** One CLI-timed turn of `runId`, as the ledger recorded it. */
function usageRow(
  seq: number,
  heldMs: number | null = null,
  runId = 'chat-1',
): UsageEventInput {
  return {
    runId,
    memberId: null,
    seq,
    occurredAt: at(0),
    agentKind: 'claude',
    model: 'claude-opus-5',
    cwd: '/work/project',
    teamName: null,
    costUsd: 0.25,
    estimatedCostUsd: null,
    inputTokens: 1_000,
    outputTokens: 200,
    cacheReadTokens: 50,
    cacheCreationTokens: 10,
    thinkingTokens: 5,
    durationMs: 3 * HOUR,
    apiMs: 3_000,
    ttftMs: null,
    timeToRequestMs: null,
    numTurns: null,
    heldMs,
  };
}

/**
 * Boot sweep over the real card-hold measure: an answered card inside a turn
 * is filed on the run's ledger rows, once, and the marker keeps a later launch
 * from measuring again.
 */
describe('HeldWorkSweepService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let items: ItemDao;
  let usage: UsageEventDao;
  let heldWork: HeldWorkService;
  let sweep: HeldWorkSweepService;
  let markerPath: string;
  let nextSeq = 0;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState, UsageEvent],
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
    usage = new UsageEventDao(em);
    const runs = new RunDao(em);
    const calls = new ItemCallIndexService(
      items,
      runs,
      em,
      join(tempDir('held-work-sweep-calls-'), 'marker'),
    );
    const cache = new RunKindRowsCache(
      items,
      new ItemSeqAllocator(em, items),
      new AgentEventBus(),
      calls,
      em,
    );
    cache.onModuleInit();
    heldWork = new HeldWorkService(cache, runs, new NodeStateDao(em));
    markerPath = join(tempDir('held-work-sweep-'), 'held-work-measured');
    sweep = new HeldWorkSweepService(heldWork, usage, items, em, markerPath);
    await runs.create({ id: 'chat-1', teamId: null });
    nextSeq = 0;
  });

  async function write(
    kind: ItemKind,
    hours: number,
    payload: Record<string, unknown>,
    runId = 'chat-1',
  ): Promise<number> {
    nextSeq += 1;
    await items.create({
      runId,
      seq: nextSeq,
      kind,
      memberId: null,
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
    runId = 'chat-1',
  ): Promise<void> {
    await write('approval_request', from, { id }, runId);
    await write('approval_verdict', to, { id }, runId);
  }

  /** A turn that ended at `end` after `durationHours` of CLI time. */
  async function turn(
    end: number,
    durationHours: number,
    runId = 'chat-1',
  ): Promise<number> {
    return write(
      'turn_complete',
      end,
      { usage: { durationMs: durationHours * HOUR }, stopReason: 'end_turn' },
      runId,
    );
  }

  async function ledgerHeld(seq: number): Promise<number | null> {
    const event = (await new UsageEventDao(orm.em.fork()).getAll({})).find(
      (row) => row.seq === seq,
    );
    return event?.heldMs ?? null;
  }

  it("files each held turn's card time on its ledger row, and writes the marker", async () => {
    await card(0.5, 2.5, 'c1');
    const seq = await turn(3.5, 3);
    await usage.recordOnce(usageRow(seq));

    await sweep.sweepAllQuietly();

    expect(await ledgerHeld(seq)).toBe(2 * HOUR);
    expect(readFileSync(markerPath, 'utf8')).toBe(String(HELD_WORK_VERSION));
  });

  it('leaves a ledger row that already holds a figure as it is', async () => {
    await card(0.5, 2.5, 'c1');
    const first = await turn(3.5, 3);
    await card(4, 5, 'c2');
    const second = await turn(5.5, 2);
    await usage.recordOnce(usageRow(first));
    await usage.recordOnce(usageRow(second, 500));

    await sweep.sweepAllQuietly();

    expect(await ledgerHeld(first)).toBe(2 * HOUR);
    expect(await ledgerHeld(second)).toBe(500);
  });

  it('fills the other runs and leaves the marker unwritten when one run fails', async () => {
    await new RunDao(orm.em.fork()).create({ id: 'chat-2', teamId: null });
    await card(0.5, 2.5, 'c1');
    const first = await turn(3.5, 3);
    await card(0.5, 2.5, 'c2', 'chat-2');
    const second = await turn(3.5, 3, 'chat-2');
    await usage.recordOnce(usageRow(first));
    await usage.recordOnce(usageRow(second, null, 'chat-2'));
    const measure = heldWork.catchUpRun.bind(heldWork);
    vi.spyOn(heldWork, 'catchUpRun').mockImplementation(async (runId, txEm) => {
      if (runId === 'chat-2') {
        throw new Error('disk full');
      }
      return measure(runId, txEm);
    });

    await sweep.sweepAllQuietly();

    expect(await ledgerHeld(first)).toBe(2 * HOUR);
    expect(await ledgerHeld(second)).toBeNull();
    expect(existsSync(markerPath)).toBe(false);
  });

  it('lets a waiting callback run between runs', async () => {
    await new RunDao(orm.em.fork()).create({ id: 'chat-2', teamId: null });
    await card(0.5, 2.5, 'c1');
    await turn(3.5, 3);
    await card(0.5, 2.5, 'c2', 'chat-2');
    await turn(3.5, 3, 'chat-2');
    // Time passes between runs only, so no run's own reads give way.
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const measure = heldWork.catchUpRun.bind(heldWork);
    const ranBeforeRun: boolean[] = [];
    let ran = false;
    vi.spyOn(heldWork, 'catchUpRun').mockImplementation((runId, txEm) => {
      clock += 60;
      ranBeforeRun.push(ran);
      setImmediate(() => {
        ran = true;
      });
      return measure(runId, txEm);
    });

    await sweep.sweepAllQuietly();

    expect(ranBeforeRun).toEqual([false, true]);
  });

  it('files each hold once when a launch ends in the middle and the next runs it again', async () => {
    await new RunDao(orm.em.fork()).create({ id: 'chat-2', teamId: null });
    await card(0.5, 2.5, 'c1');
    const first = await turn(3.5, 3);
    await card(0.5, 2.5, 'c2', 'chat-2');
    const second = await turn(3.5, 3, 'chat-2');
    await usage.recordOnce(usageRow(first));
    await usage.recordOnce(usageRow(second, null, 'chat-2'));
    const measure = heldWork.catchUpRun.bind(heldWork);
    vi.spyOn(heldWork, 'catchUpRun').mockImplementationOnce(measure);
    vi.mocked(heldWork.catchUpRun).mockImplementation(async () => {
      throw new Error('killed');
    });
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await sweep.sweepAllQuietly();
    vi.restoreAllMocks();

    await sweep.sweepAllQuietly();

    expect(await ledgerHeld(first)).toBe(2 * HOUR);
    expect(await ledgerHeld(second)).toBe(2 * HOUR);
    const run = await new RunDao(orm.em.fork()).getById(
      'chat-2',
      orm.em.fork(),
    );
    expect(run?.heldMs).toBe(2 * HOUR);
    expect(existsSync(markerPath)).toBe(true);
  });

  it('does nothing on a launch once the marker holds this version', async () => {
    writeFileSync(markerPath, String(HELD_WORK_VERSION));
    await card(0.5, 2.5, 'c1');
    const seq = await turn(3.5, 3);
    await usage.recordOnce(usageRow(seq));
    const catchUp = vi.spyOn(heldWork, 'catchUpRun');

    await sweep.sweepAllQuietly();

    expect(catchUp).not.toHaveBeenCalled();
    expect(await ledgerHeld(seq)).toBeNull();
  });
});
