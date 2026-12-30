import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { readOffThread } from '../../../db/off-thread-read';
import { idBatches } from '../../agents/utils/id-batches';
import { ToolCallEvent } from '../entity/tool-call-event.entity';
import {
  type CallLedgerRow,
  POLLED_SPEND_SEQ,
  type StageLedgerRow,
  type ThreadOutcomeLedgerRow,
  type ToolCallLedgerRow,
  type ToolCallTally,
} from '../stats.types';
import type {
  ScriptTurnRow,
  TurnCallRow,
  TurnEnd,
} from '../utils/script-turns-fold';
import type { ActivityDatabase } from './usage-activity.dao';

/**
 * The two ledger tables as SQLite stores them, for the typed Kysely reads and writes.
 * Dates are the stored epoch milliseconds and booleans the stored 0/1.
 */
interface MetricDatabase {
  tool_call_events: {
    id: string;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    run_id: ToolCallEvent['runId'];
    seq: ToolCallEvent['seq'];
    occurred_at: number;
    team_slug: ToolCallEvent['teamSlug'];
    member_id: ToolCallEvent['memberId'];
    agent_kind: ToolCallEvent['agentKind'];
    tool: ToolCallEvent['tool'];
    mcp_server: ToolCallEvent['mcpServer'];
    ok: number;
    duration_ms: ToolCallEvent['durationMs'];
    origin: ToolCallEvent['origin'];
  };
  usage_activity: ActivityDatabase['usage_activity'];
  usage_events: {
    run_id: string;
    member_id: string | null;
    seq: number;
    occurred_at: number;
    agent_kind: string | null;
    model: string | null;
    cost_usd: number | null;
    input_tokens: number | null;
    output_tokens: number | null;
    cache_read_tokens: number | null;
    cache_creation_tokens: number | null;
    duration_ms: number | null;
    held_ms: number | null;
    num_turns: number | null;
    deleted_at: number | null;
  };
}

/** Which rows a fold reads: every team run, or one team's, over a period or for good. */
export interface LedgerScope {
  teamSlug?: string;
  from?: Date;
  to?: Date;
}

function flag(value: number | null): boolean | null {
  return value === null ? null : value !== 0;
}

/**
 * The write-time ledgers the thread metrics are counted from: one `tool_call_events`
 * row per finished tool call, and `usage_activity` rows of kind `stage`, `call` and
 * `thread_outcome`. Every write is a native insert keyed so a repeat is ignored (or,
 * for an outcome, moves only forward), never a flush.
 */
@Injectable()
export class MetricLedgerDao extends BaseDao<ToolCallEvent> {
  constructor(em: EntityManager) {
    super(em, ToolCallEvent);
  }

  private db(txEm?: EntityManager) {
    return (txEm ?? this.em.fork()).getKysely<MetricDatabase>({
      convertValues: false,
    });
  }

  async insertToolCall(
    row: ToolCallLedgerRow,
    txEm?: EntityManager,
  ): Promise<void> {
    const now = Date.now();
    await this.db(txEm)
      .insertInto('tool_call_events')
      .values({
        id: randomUUID(),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        run_id: row.runId,
        seq: row.seq,
        occurred_at: row.occurredAt.getTime(),
        team_slug: row.teamSlug,
        member_id: row.memberId,
        agent_kind: row.agentKind,
        tool: row.tool,
        mcp_server: row.mcpServer,
        ok: row.ok ? 1 : 0,
        duration_ms: row.durationMs,
        origin: row.origin ?? null,
      })
      .onConflict((conflict) => conflict.columns(['run_id', 'seq']).doNothing())
      .execute();
  }

  /** When the oldest journaled tool call happened; null for an empty journal. */
  async oldestToolCallAt(txEm?: EntityManager): Promise<number | null> {
    const row = await this.db(txEm)
      .selectFrom('tool_call_events')
      .select((eb) => eb.fn.min('occurred_at').as('oldest'))
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    return row?.oldest === null || row?.oldest === undefined
      ? null
      : Number(row.oldest);
  }

  /** Every finished turn in `[from, to)`; money with no turn behind it is left out. */
  async turnsBetween(
    from: number,
    to: number,
    txEm?: EntityManager,
  ): Promise<ScriptTurnRow[]> {
    const rows = await this.db(txEm)
      .selectFrom('usage_events')
      .select([
        'run_id',
        'member_id',
        'seq',
        'agent_kind',
        'model',
        'cost_usd',
        'input_tokens',
        'output_tokens',
        'cache_read_tokens',
        'cache_creation_tokens',
        'duration_ms',
        'held_ms',
        'num_turns',
      ])
      .where('deleted_at', 'is', null)
      .where('occurred_at', '>=', from)
      .where('occurred_at', '<', to)
      .where('seq', '>', POLLED_SPEND_SEQ)
      .execute();
    return rows.map((row) => ({
      runId: row.run_id,
      memberId: row.member_id,
      seq: Number(row.seq),
      agentKind: row.agent_kind,
      model: row.model,
      costUsd: row.cost_usd,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      cacheReadTokens: row.cache_read_tokens,
      cacheCreationTokens: row.cache_creation_tokens,
      durationMs: row.duration_ms,
      heldMs: row.held_ms,
      numTurns: row.num_turns,
    }));
  }

  /** Where every finished turn of these runs ended, whenever it happened. */
  async turnEnds(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<TurnEnd[]> {
    if (runIds.length === 0) {
      return [];
    }
    const rows = await this.db(txEm)
      .selectFrom('usage_events')
      .select(['run_id', 'member_id', 'seq'])
      .where('deleted_at', 'is', null)
      .where('run_id', 'in', [...runIds])
      .where('seq', '>', POLLED_SPEND_SEQ)
      .execute();
    return rows.map((row) => ({
      runId: row.run_id,
      memberId: row.member_id,
      seq: Number(row.seq),
    }));
  }

  /**
   * Every journaled tool call of these runs. A window of runs holds hundreds
   * of thousands of journal rows on a large profile, so it is read off the
   * event loop.
   */
  async turnCalls(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<TurnCallRow[]> {
    if (runIds.length === 0) {
      return [];
    }
    const query = this.db(txEm)
      .selectFrom('tool_call_events')
      .select([
        'run_id',
        'member_id',
        'seq',
        'tool',
        'mcp_server',
        'ok',
        'origin',
      ])
      .where('deleted_at', 'is', null)
      .where('run_id', 'in', [...runIds]);
    const rows = await readOffThread(txEm ?? this.em, query);
    return rows.map((row) => ({
      runId: row.run_id,
      memberId: row.member_id,
      seq: Number(row.seq),
      tool: row.tool,
      mcpServer: row.mcp_server,
      ok: row.ok !== 0,
      origin: row.origin,
    }));
  }

  async insertStage(row: StageLedgerRow, txEm?: EntityManager): Promise<void> {
    const now = Date.now();
    await this.db(txEm)
      .insertInto('usage_activity')
      .values({
        id: randomUUID(),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        kind: 'stage',
        run_id: row.runId,
        occurred_at: row.occurredAt.getTime(),
        dedup_key: `stage:${row.runId}:${row.seq}`,
        team_slug: row.teamSlug,
        source_seq: row.seq,
        member_id: row.memberId,
        peer_member_id: row.lead,
        stage_id: row.stageId,
        stage_action: row.action,
        entered_at: row.enteredAt?.getTime() ?? null,
        duration_ms: row.durationMs,
        cost_usd: null,
        turns: null,
        ok: null,
        outcome_kind: null,
      })
      .onConflict((conflict) => conflict.column('dedup_key').doNothing())
      .execute();
  }

  /** When the run's newest stage move before `seq` happened, or null when none is recorded. */
  async lastStageMoveAt(
    runId: string,
    seq: number,
    txEm?: EntityManager,
  ): Promise<Date | null> {
    const row = await this.db(txEm)
      .selectFrom('usage_activity')
      .select('occurred_at')
      .where('kind', '=', 'stage')
      .where('run_id', '=', runId)
      .where('source_seq', '<', seq)
      .where('stage_action', 'in', ['complete', 'skip', 'reopen'])
      .orderBy('source_seq', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : new Date(Number(row.occurred_at));
  }

  async insertCall(row: CallLedgerRow, txEm?: EntityManager): Promise<void> {
    const now = Date.now();
    await this.db(txEm)
      .insertInto('usage_activity')
      .values({
        id: randomUUID(),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        kind: 'call',
        run_id: row.runId,
        occurred_at: row.occurredAt.getTime(),
        dedup_key: `call:${row.runId}:${row.callId}`,
        team_slug: row.teamSlug,
        source_seq: row.seq,
        member_id: row.caller,
        peer_member_id: row.callee,
        stage_id: null,
        stage_action: null,
        entered_at: null,
        duration_ms: row.durationMs,
        cost_usd: row.costUsd,
        turns: row.turns,
        ok: row.ok ? 1 : 0,
        outcome_kind: null,
      })
      .onConflict((conflict) => conflict.column('dedup_key').doNothing())
      .execute();
  }

  /** One run's thread outcome, moved only forward by its source row's seq. */
  async upsertThreadOutcome(
    row: ThreadOutcomeLedgerRow,
    txEm?: EntityManager,
  ): Promise<void> {
    const now = Date.now();
    await this.db(txEm)
      .insertInto('usage_activity')
      .values({
        id: randomUUID(),
        created_at: now,
        updated_at: now,
        deleted_at: null,
        kind: 'thread_outcome',
        run_id: row.runId,
        occurred_at: row.occurredAt.getTime(),
        dedup_key: `thread-outcome:${row.runId}`,
        team_slug: row.teamSlug,
        source_seq: row.seq,
        member_id: row.memberId,
        peer_member_id: null,
        stage_id: null,
        stage_action: null,
        entered_at: null,
        duration_ms: null,
        cost_usd: null,
        turns: null,
        ok: null,
        outcome_kind: row.kind,
      })
      .onConflict((conflict) =>
        conflict
          .column('dedup_key')
          .doUpdateSet((eb) => ({
            updated_at: now,
            occurred_at: eb.ref('excluded.occurred_at'),
            source_seq: eb.ref('excluded.source_seq'),
            member_id: eb.ref('excluded.member_id'),
            outcome_kind: eb.ref('excluded.outcome_kind'),
          }))
          .where((eb) =>
            eb('usage_activity.source_seq', '<', eb.ref('excluded.source_seq')),
          ),
      )
      .execute();
  }

  /**
   * The finished tool calls of a scope, counted per run, member and tool. The
   * journal holds millions of rows, so it is aggregated inside the engine and
   * off the event loop.
   */
  async toolCallTallies(
    scope: LedgerScope,
    txEm?: EntityManager,
  ): Promise<ToolCallTally[]> {
    const query = this.toolCallsIn(scope, txEm)
      .select((eb) => [
        'run_id',
        'member_id',
        'tool',
        'mcp_server',
        eb.fn.countAll<number>().as('calls'),
        eb.fn
          .sum<number>(eb.case().when('ok', '=', 0).then(1).else(0).end())
          .as('errors'),
        eb.fn.count<number>('duration_ms').as('timed_calls'),
        eb.fn.sum<number | null>('duration_ms').as('timed_ms'),
      ])
      .groupBy(['run_id', 'member_id', 'tool', 'mcp_server']);
    return (await readOffThread(txEm ?? this.em, query)).map((row) => ({
      runId: row.run_id,
      memberId: row.member_id,
      tool: row.tool,
      mcpServer: row.mcp_server,
      calls: Number(row.calls),
      errors: Number(row.errors),
      timedCalls: Number(row.timed_calls),
      timedMs: Number(row.timed_ms ?? 0),
    }));
  }

  /**
   * How many tool calls a scope finished, or the runs of one based team in it:
   * a bare count, which the index answers in a fraction of the time one by run
   * or tool takes.
   */
  async toolCallCount(
    scope: LedgerScope & { teamSlug: string; child: string | null },
    txEm?: EntityManager,
  ): Promise<number> {
    let query = this.toolCallsIn(scope, txEm).select((eb) =>
      eb.fn.countAll<number>().as('calls'),
    );
    if (scope.child !== null) {
      query = query.where('run_id', 'in', (eb) =>
        eb
          .selectFrom('usage_activity')
          .select('usage_activity.run_id')
          .where('usage_activity.kind', '=', 'thread')
          .where('usage_activity.team_slug', '=', scope.teamSlug)
          .where('usage_activity.team_child', '=', scope.child),
      );
    }
    const [row] = await readOffThread(txEm ?? this.em, query);
    return Number(row?.calls ?? 0);
  }

  /** When the oldest tool call still in the journal finished, of any team; null while it holds none. */
  async earliestToolCallAt(txEm?: EntityManager): Promise<Date | null> {
    const row = await this.toolCallsIn({}, txEm)
      .select('occurred_at')
      .orderBy('occurred_at', 'asc')
      .limit(1)
      .executeTakeFirst();
    return row === undefined ? null : new Date(Number(row.occurred_at));
  }

  private toolCallsIn(scope: LedgerScope, txEm?: EntityManager) {
    let query = this.db(txEm)
      .selectFrom('tool_call_events')
      .where('deleted_at', 'is', null);
    if (scope.teamSlug !== undefined) {
      query = query.where('team_slug', '=', scope.teamSlug);
    }
    if (scope.from !== undefined) {
      query = query.where('occurred_at', '>=', scope.from.getTime());
    }
    if (scope.to !== undefined) {
      query = query.where('occurred_at', '<', scope.to.getTime());
    }
    return query;
  }

  /** The failed tool calls of `[from, to)`: which run, its result row, which tool on which server. */
  async failedToolCalls(
    from: Date,
    to: Date,
    txEm?: EntityManager,
  ): Promise<
    { runId: string; seq: number; tool: string; mcpServer: string | null }[]
  > {
    const rows = await readOffThread(
      txEm ?? this.em,
      this.db(txEm)
        .selectFrom('tool_call_events')
        .select(['run_id', 'seq', 'tool', 'mcp_server'])
        .where('deleted_at', 'is', null)
        .where('ok', '=', 0)
        .where('occurred_at', '>=', from.getTime())
        .where('occurred_at', '<', to.getTime()),
    );
    return rows.map((row) => ({
      runId: row.run_id,
      seq: row.seq,
      tool: row.tool,
      mcpServer: row.mcp_server,
    }));
  }

  async stages(
    scope: LedgerScope,
    txEm?: EntityManager,
  ): Promise<StageLedgerRow[]> {
    return (await this.activity('stage', scope, txEm)).map((row) => ({
      runId: row.run_id,
      seq: row.source_seq ?? 0,
      occurredAt: new Date(Number(row.occurred_at)),
      teamSlug: row.team_slug,
      memberId: row.member_id,
      lead: row.peer_member_id,
      stageId: row.stage_id ?? '',
      action: row.stage_action ?? 'complete',
      enteredAt:
        row.entered_at === null ? null : new Date(Number(row.entered_at)),
      durationMs: row.duration_ms,
    }));
  }

  async calls(
    scope: LedgerScope,
    txEm?: EntityManager,
  ): Promise<CallLedgerRow[]> {
    return (await this.activity('call', scope, txEm)).map((row) => ({
      runId: row.run_id,
      seq: row.source_seq ?? 0,
      callId: row.dedup_key.slice(`call:${row.run_id}:`.length),
      occurredAt: new Date(Number(row.occurred_at)),
      teamSlug: row.team_slug,
      caller: row.member_id ?? '',
      callee: row.peer_member_id ?? '',
      durationMs: row.duration_ms,
      costUsd: row.cost_usd,
      turns: row.turns,
      ok: flag(row.ok) ?? false,
    }));
  }

  /** The recorded outcomes of these runs, or of the runs a scope names. */
  async threadOutcomes(
    scope: LedgerScope | { runIds: readonly string[] },
    txEm?: EntityManager,
  ): Promise<ThreadOutcomeLedgerRow[]> {
    const rows =
      'runIds' in scope
        ? (
            await Promise.all(
              idBatches(scope.runIds).map((batch) =>
                this.db(txEm)
                  .selectFrom('usage_activity')
                  .selectAll()
                  .where('kind', '=', 'thread_outcome')
                  .where('deleted_at', 'is', null)
                  .where('run_id', 'in', batch)
                  .execute(),
              ),
            )
          ).flat()
        : await this.activity('thread_outcome', scope, txEm);
    return rows.flatMap((row) =>
      row.outcome_kind === null
        ? []
        : [
            {
              runId: row.run_id,
              seq: row.source_seq ?? 0,
              occurredAt: new Date(Number(row.occurred_at)),
              teamSlug: row.team_slug,
              memberId: row.member_id,
              kind: row.outcome_kind,
            },
          ],
    );
  }

  private async activity(
    kind: 'stage' | 'call' | 'thread_outcome',
    scope: LedgerScope,
    txEm?: EntityManager,
  ) {
    let query = this.db(txEm)
      .selectFrom('usage_activity')
      .selectAll()
      .where('kind', '=', kind)
      .where('deleted_at', 'is', null);
    if (scope.teamSlug !== undefined) {
      query = query.where('team_slug', '=', scope.teamSlug);
    }
    if (scope.from !== undefined) {
      query = query.where('occurred_at', '>=', scope.from.getTime());
    }
    if (scope.to !== undefined) {
      query = query.where('occurred_at', '<', scope.to.getTime());
    }
    return query.orderBy('occurred_at', 'asc').execute();
  }
}
