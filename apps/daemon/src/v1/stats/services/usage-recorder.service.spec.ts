import type { EntityManager } from '@mikro-orm/sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { spyOnLogger } from '../../../__tests__/spy-on-logger';
import type { ItemWire, SideSpend } from '../../agents/chat.types';
import type { NodeStateDao } from '../../agents/dao/node-state.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { HeldWorkService } from '../../agents/services/held-work.service';
import type { UsageEventDao } from '../dao/usage-event.dao';
import {
  NO_RUN_ID,
  POLLED_SPEND_SEQ,
  type UsageEventInput,
  type UsageRecordedEvent,
} from '../stats.types';
import { UsageEventBus } from './usage-events.bus';
import { UsageRecorderService } from './usage-recorder.service';

/**
 * The recorder is driven through the REAL `AgentEventBus`, not a stub of it:
 * what this service promises is that publishing a persisted item is enough to
 * get it into the ledger, and a stubbed bus would let that promise hold while
 * the subscription was wired to something no execution path publishes on.
 */
describe('UsageRecorderService', () => {
  let bus: AgentEventBus;
  let usageBus: UsageEventBus;
  /** What the ledger bus announced — the live Stats page's only cue. */
  let announced: UsageRecordedEvent[];
  let recorded: UsageEventInput[];
  let recordOnce: ReturnType<typeof vi.fn>;
  let recordPolledSpend: ReturnType<typeof vi.fn>;
  let polled: UsageEventInput[];
  let warmups: UsageEventInput[];
  let recordSideSpend: ReturnType<typeof vi.fn>;
  let run: {
    id?: string;
    agentKind: string | null;
    model: string | null;
    cwd: string | null;
    teamId?: string | null;
    teamSnapshot?: string | null;
    polledCostCents?: number | null;
    updatedAt?: Date;
  } | null;
  let nodeState: { agentKind: string | null; model: string | null } | null;

  const em = { fork: () => em } as unknown as EntityManager;

  function usageItem(overrides: Partial<ItemWire> = {}): ItemWire {
    return {
      id: 'item-1',
      runId: 'run-a',
      memberId: null,
      seq: 4,
      kind: 'turn_complete',
      role: null,
      payload: {
        usage: {
          costUsd: 0.5,
          inputTokens: 1_200,
          outputTokens: 340,
          cacheReadTokens: 90,
          cacheCreationTokens: 12,
          thinkingTokens: 7,
          durationMs: 8_000,
          apiMs: 6_500,
          ttftMs: 210,
          timeToRequestMs: 40,
          numTurns: 3,
        },
        stopReason: 'end_turn',
      },
      createdAt: '2026-08-14T09:30:00.000Z',
      ...overrides,
    };
  }

  function start(
    shares: {
      memberId: string;
      agentKind: string;
      polledCostCents: number;
    }[] = [],
    adapters?: AgentAdapterRegistry,
    heldWork?: HeldWorkService,
  ): void {
    const service = new UsageRecorderService(
      em,
      bus,
      { getById: async () => run } as unknown as RunDao,
      {
        getByRunNode: async () => nodeState,
        polledSharesForRuns: async () => shares,
      } as unknown as NodeStateDao,
      {
        recordOnce,
        recordPolledSpend,
        recordSideSpend,
        latestReportedModel: async () => null,
      } as unknown as UsageEventDao,
      usageBus,
      adapters,
      heldWork,
    );
    service.onModuleInit();
  }

  beforeEach(() => {
    bus = new AgentEventBus();
    usageBus = new UsageEventBus();
    announced = [];
    usageBus.all().subscribe((event) => announced.push(event));
    recorded = [];
    recordOnce = vi.fn(async (row: UsageEventInput) => {
      recorded.push(row);
      return true;
    });
    warmups = [];
    recordSideSpend = vi.fn(async (row: UsageEventInput) => {
      warmups.push(row);
    });
    polled = [];
    recordPolledSpend = vi.fn(
      async (_runId: string, rows: readonly UsageEventInput[]) => {
        polled.push(...rows);
        return true;
      },
    );
    run = { agentKind: 'claude', model: 'claude-opus-5', cwd: '/work/project' };
    nodeState = null;
  });

  it('records a finished turn published on the bus', async () => {
    start();

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({
      runId: 'run-a',
      memberId: null,
      seq: 4,
      agentKind: 'claude',
      model: 'claude-opus-5',
      cwd: '/work/project',
      costUsd: 0.5,
      inputTokens: 1_200,
      outputTokens: 340,
      cacheReadTokens: 90,
      cacheCreationTokens: 12,
      thinkingTokens: 7,
      durationMs: 8_000,
      apiMs: 6_500,
      // Real pin: these three reach the ledger row only because
      // `MeasuredUsageKey`'s `Extract` names them — dropping them there
      // would silently null every one of these three fields here.
      ttftMs: 210,
      timeToRequestMs: 40,
      numTurns: 3,
    });
  });

  it('records the card time that held the turn, from HeldWorkService', async () => {
    const heldOfTurn = vi.fn(async (..._args: unknown[]) => 7_200_000);
    start([], undefined, { heldOfTurn } as unknown as HeldWorkService);

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]!.heldMs).toBe(7_200_000);
    expect(heldOfTurn).toHaveBeenCalledWith(
      'run-a',
      expect.objectContaining({
        seq: 4,
        kind: 'turn_complete',
        memberId: null,
      }),
    );
  });

  it('records no card time for a turn no card held', async () => {
    start([], undefined, {
      heldOfTurn: async () => null,
    } as unknown as HeldWorkService);

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]!.heldMs).toBeNull();
  });

  it('announces a NEWLY recorded turn, and says nothing for one already held', async () => {
    start();

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(announced).toHaveLength(1));
    expect(announced[0]).toEqual({
      runId: 'run-a',
      memberId: null,
      occurredAt: '2026-08-14T09:30:00.000Z',
      turn: true,
    });

    // A turn the ledger already holds moves no total, so an open Stats page
    // must not be told to re-read for it.
    recordOnce.mockResolvedValueOnce(false);
    bus.publish({ runId: 'run-a', item: usageItem({ seq: 5 }) });

    await vi.waitFor(() => expect(recordOnce).toHaveBeenCalledTimes(2));
    expect(announced).toHaveLength(1);
  });

  it('stamps the turn with the ITEM’s timestamp, not the moment it was recorded', async () => {
    start();

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    // The backfill writes rows long after the fact; a `new Date()` here would
    // bucket a year of recovered history into the day the ledger was added.
    expect(recorded[0]!.occurredAt.toISOString()).toBe(
      '2026-08-14T09:30:00.000Z',
    );
  });

  it('records what a FAILED turn spent, carried on its error row', async () => {
    start();

    bus.publish({
      runId: 'run-a',
      item: usageItem({
        kind: 'error',
        payload: {
          message: "You've hit your session limit",
          usage: { costUsd: 56.69, outputTokens: 193_000 },
        },
      }),
    });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({
      costUsd: 56.69,
      outputTokens: 193_000,
    });
  });

  it('ignores every item kind that is not a finished turn', async () => {
    start();

    bus.publish({
      runId: 'run-a',
      item: usageItem({ kind: 'message', payload: { text: 'hello' } }),
    });
    bus.publish({
      runId: 'run-a',
      item: usageItem({ kind: 'tool_call', payload: { name: 'ls' } }),
    });

    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(recordOnce).not.toHaveBeenCalled();
  });

  it('writes nothing for a turn that reported no usage', async () => {
    start();

    // A turn that ended without a usage block — a zero-filled row here would be
    // indistinguishable from a turn that genuinely cost nothing.
    bus.publish({
      runId: 'run-a',
      item: usageItem({ payload: { stopReason: 'end_turn' } }),
    });

    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(recordOnce).not.toHaveBeenCalled();
  });

  it('writes nothing for a turn that states its context and no spend', async () => {
    start();

    bus.publish({
      runId: 'run-a',
      item: usageItem({
        payload: { usage: { contextOnly: true, contextTokens: 214 } },
      }),
    });

    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(recordOnce).not.toHaveBeenCalled();
  });

  it('attributes a team member’s turn to the member’s own agent and model', async () => {
    // A team run names no single agent — reading the run alone would
    // attribute every member's spend to nothing.
    run = { agentKind: null, model: null, cwd: '/work/project' };
    nodeState = { agentKind: 'cursor-agent', model: 'composer-1' };
    start();

    bus.publish({
      runId: 'run-a',
      item: usageItem({ memberId: 'node-7' }),
    });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({
      memberId: 'node-7',
      agentKind: 'cursor-agent',
      model: 'composer-1',
      // `node_state` stamps no cwd, so it still comes from the run.
      cwd: '/work/project',
    });
  });

  it('files a turn another pool member ran under that member, not the team member’s stamp', async () => {
    // A pooled team member is stamped with member 1; the call ran on member 2, and a
    // failed one names it on its error row too.
    run = { agentKind: null, model: null, cwd: '/work/project' };
    nodeState = { agentKind: 'claude', model: 'opus' };
    start();

    bus.publish({
      runId: 'run-a',
      item: usageItem({
        memberId: 'node-7',
        kind: 'error',
        payload: {
          message: 'boom',
          usage: { costUsd: 1 },
          agentKind: 'codex',
          agentModel: 'gpt-5.5',
        },
      }),
    });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({ agentKind: 'codex', model: 'gpt-5.5' });
  });

  it('records a turn whose run row has already gone, rather than dropping it', async () => {
    // The teardown deletes the run before a straggling write settles. The row
    // is what outlives the run, so an absent run must cost the DIMENSIONS and
    // never the figures.
    run = null;
    start();

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]).toMatchObject({
      agentKind: null,
      model: null,
      cwd: null,
      costUsd: 0.5,
    });
  });

  it('survives a failing write — the accounting is lost, the turn plumbing is not', async () => {
    // A rejection escaping an RxJS subscriber becomes an unhandled rejection
    // and reaches the process-level crash guard. Without the catch this test
    // records the failure as an unhandled rejection instead of a warning.
    recordOnce = vi.fn(async () => {
      throw new Error('disk full');
    });
    const warn = spyOnLogger(UsageRecorderService.name);
    start();

    bus.publish({ runId: 'run-a', item: usageItem() });

    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(String(warn.mock.calls[0]![0])).toContain('disk full');
    // A second publish still lands, so the failure did not tear the
    // subscription down with it.
    bus.publish({ runId: 'run-a', item: usageItem({ seq: 5 }) });
    await vi.waitFor(() => expect(recordOnce).toHaveBeenCalledTimes(2));
  });
  describe('polled spend', () => {
    /** A cursor run the account poll has priced, as its run row reads. */
    function pricedRun(): NonNullable<typeof run> {
      return {
        id: 'run-cursor',
        agentKind: 'cursor-agent',
        model: 'kimi-k3',
        cwd: '/work/project',
        teamId: null,
        teamSnapshot: null,
        polledCostCents: 250,
        updatedAt: new Date('2026-08-14T09:30:00.000Z'),
      };
    }

    /** The announce `PolledSpendService` makes once a run's total moved. */
    function announceSpend(runId = 'run-cursor'): void {
      bus.publishRunStatus({ runId, status: null, spendUpdatedAt: 1 });
    }

    it('files a POOLED team member’s bill under the member that polls, not under its member-1 stamp', async () => {
      // The team member is claude (member 1) with a cursor member: its polled bill is
      // cursor's, though node_state names claude.
      run = {
        ...pricedRun(),
        id: 'run-team',
        agentKind: null,
        model: null,
        teamId: 'team',
        teamSnapshot: JSON.stringify({
          nodes: [
            {
              id: 'qa',
              kind: 'agent',
              agent: 'claude',
              pool: [{ agent: 'cursor-agent' }],
            },
          ],
        }),
      };
      const polls = (kind: string): boolean => kind === 'cursor-agent';
      start([{ memberId: 'qa', agentKind: 'claude', polledCostCents: 250 }], {
        all: () =>
          new Map(
            ['claude', 'cursor-agent'].map((kind) => [
              kind,
              { getConfig: () => ({ usage: { polledSpend: polls(kind) } }) },
            ]),
          ),
      } as unknown as AgentAdapterRegistry);

      announceSpend('run-team');

      await vi.waitFor(() => expect(polled).toHaveLength(1));
      expect(polled[0]).toMatchObject({ agentKind: 'cursor-agent' });
    });

    it('restates the run’s polled total in the ledger when the poll says it moved', async () => {
      // The poll writes `Run.polledCostCents`, which the teardown destroys.
      // Without this copy a deleted cursor chat took its whole bill out of
      // Stats — the one loss the ledger exists to prevent.
      run = pricedRun();
      start();

      announceSpend();

      await vi.waitFor(() => expect(polled).toHaveLength(1));
      expect(polled[0]).toMatchObject({
        runId: 'run-cursor',
        seq: POLLED_SPEND_SEQ,
        agentKind: 'cursor-agent',
        model: 'kimi-k3',
        cwd: '/work/project',
        costUsd: 2.5,
      });
      // …and tells an open Stats page to re-read, dated as the row is.
      await vi.waitFor(() =>
        expect(announced).toEqual([
          {
            runId: 'run-cursor',
            memberId: null,
            occurredAt: '2026-08-14T09:30:00.000Z',
            turn: false,
          },
        ]),
      );
    });

    it('ignores a status announce that says nothing about spend', async () => {
      run = pricedRun();
      start();

      bus.publishRunStatus({ runId: 'run-cursor', status: 'completed' });

      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(recordPolledSpend).not.toHaveBeenCalled();
    });

    it('announces nothing when the ledger already held that total', async () => {
      run = pricedRun();
      recordPolledSpend.mockResolvedValueOnce(false);
      start();

      announceSpend();

      await vi.waitFor(() => expect(recordPolledSpend).toHaveBeenCalled());
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(announced).toEqual([]);
    });

    it('leaves the ledger’s last total alone once the run is gone', async () => {
      // The teardown can land between the poll's write and this read. The row
      // already holds the total before it, which is what must survive — never a
      // row rewritten from a run that no longer says anything.
      run = null;
      start();

      announceSpend();

      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(recordPolledSpend).not.toHaveBeenCalled();
    });

    it('survives a failing write — the accounting is lost, the poll is not', async () => {
      run = pricedRun();
      recordPolledSpend = vi.fn(async () => {
        throw new Error('disk full');
      });
      const warn = spyOnLogger(UsageRecorderService.name);
      start();

      announceSpend();

      await vi.waitFor(() => expect(warn).toHaveBeenCalled());
      expect(String(warn.mock.calls[0]![0])).toContain('disk full');
      announceSpend();
      await vi.waitFor(() =>
        expect(recordPolledSpend).toHaveBeenCalledTimes(2),
      );
    });
  });

  describe('prompt-cache warm-ups', () => {
    function warmupSpend(overrides: Partial<SideSpend> = {}): SideSpend {
      return {
        purpose: 'cache_warmup',
        runId: 'run-a',
        memberId: 'lead',
        agentKind: 'claude',
        model: 'claude-sonnet-5',
        cwd: '/work/project',
        occurredAt: new Date('2026-08-14T09:40:00.000Z'),
        usage: {
          inputTokens: 40,
          outputTokens: 0,
          cacheReadTokens: 105_195,
          cacheCreationTokens: 1_216,
          thinkingTokens: null,
          contextTokens: 106_451,
          contextWindowTokens: 200_000,
          contextModel: 'claude-sonnet-5',
          costUsd: 0.014,
          estimatedCostUsd: 0.014,
          durationMs: null,
          apiMs: null,
          ttftMs: null,
          timeToRequestMs: null,
          numTurns: null,
        },
        ...overrides,
      };
    }

    it('files a suggested reply under its own purpose, on the agent that wrote it', async () => {
      start();

      bus.publishSideSpend(
        warmupSpend({
          purpose: 'suggested_reply',
          memberId: null,
          agentKind: 'codex',
          model: 'gpt-6-luna',
        }),
      );

      await vi.waitFor(() => expect(warmups).toHaveLength(1));
      expect(warmups[0]).toMatchObject({
        memberId: null,
        purpose: 'suggested_reply',
        agentKind: 'codex',
        model: 'gpt-6-luna',
        costUsd: 0.014,
      });
      expect(recorded).toEqual([]);
      expect(announced[0]).toMatchObject({ turn: false });
    });

    it('files a question no thread asked under no run', async () => {
      start();

      bus.publishSideSpend(
        warmupSpend({
          purpose: 'memory_question',
          runId: null,
          memberId: null,
          cwd: null,
        }),
      );

      await vi.waitFor(() => expect(warmups).toHaveLength(1));
      expect(warmups[0]).toMatchObject({
        runId: NO_RUN_ID,
        purpose: 'memory_question',
        cwd: null,
        teamName: null,
        costUsd: 0.014,
      });
      expect(recorded).toEqual([]);
      expect(announced[0]).toMatchObject({ runId: NO_RUN_ID, turn: false });
    });

    it('writes a warm-up as money with no turn: its figures, its purpose, no timing', async () => {
      start();

      bus.publishSideSpend(warmupSpend());

      await vi.waitFor(() => expect(warmups).toHaveLength(1));
      expect(warmups[0]).toMatchObject({
        runId: 'run-a',
        memberId: 'lead',
        occurredAt: new Date('2026-08-14T09:40:00.000Z'),
        agentKind: 'claude',
        model: 'claude-sonnet-5',
        cwd: '/work/project',
        purpose: 'cache_warmup',
        costUsd: 0.014,
        estimatedCostUsd: 0.014,
        inputTokens: 40,
        cacheReadTokens: 105_195,
        cacheCreationTokens: 1_216,
        durationMs: null,
        numTurns: null,
      });
    });

    it('announces the warm-up as a ledger change that moved no turn', async () => {
      start();

      bus.publishSideSpend(warmupSpend());

      await vi.waitFor(() => expect(announced).toHaveLength(1));
      expect(announced[0]).toMatchObject({
        runId: 'run-a',
        memberId: 'lead',
        turn: false,
      });
    });

    it('survives a failing write — the warm-up is lost, the turn plumbing is not', async () => {
      recordSideSpend = vi.fn(async () => {
        throw new Error('disk full');
      });
      const warn = spyOnLogger(UsageRecorderService.name);
      start();

      bus.publishSideSpend(warmupSpend());

      await vi.waitFor(() => expect(warn).toHaveBeenCalled());
      expect(String(warn.mock.calls[0]![0])).toContain('disk full');
      bus.publishSideSpend(warmupSpend());
      await vi.waitFor(() => expect(recordSideSpend).toHaveBeenCalledTimes(2));
    });
  });
});
