import type { FilterValue } from '@mikro-orm/core';
import {
  EntityManager,
  UniqueConstraintViolationException,
} from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { idBatches } from '../../agents/utils/id-batches';
import { UsageEvent } from '../entity/usage-event.entity';
import {
  POLLED_SPEND_SEQ,
  PROMPT_CACHE_WARMUP_SEQ,
  type UsageEventInput,
  type UsagePurpose,
} from '../stats.types';

const PROMPT_CACHE_WARMUP_INSERT_ATTEMPTS = 5;

/** Runs per {@link UsageEventDao.rowsByRuns} statement: a long team run holds hundreds of rows. */
const RUNS_PER_READ = 25;

/** Rows per {@link UsageEventDao.inRange} statement. */
const RANGE_PAGE_ROWS = 2_000;

/** One ledger row as {@link UsageEventDao.rowsByRuns} reads it: all but its own identity and its team's name. */
export type UsageRunRow = Omit<
  UsageEvent,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'teamName'
>;

/** `usage_events` as SQLite stores it, its dates as epoch milliseconds. */
interface UsageEventDatabase {
  usage_events: {
    run_id: UsageEvent['runId'];
    member_id: UsageEvent['memberId'];
    seq: UsageEvent['seq'];
    occurred_at: number;
    agent_kind: UsageEvent['agentKind'];
    model: UsageEvent['model'];
    cwd: UsageEvent['cwd'];
    purpose: UsageEvent['purpose'];
    cost_usd: UsageEvent['costUsd'];
    estimated_cost_usd: UsageEvent['estimatedCostUsd'];
    input_tokens: UsageEvent['inputTokens'];
    output_tokens: UsageEvent['outputTokens'];
    cache_read_tokens: UsageEvent['cacheReadTokens'];
    cache_creation_tokens: UsageEvent['cacheCreationTokens'];
    thinking_tokens: UsageEvent['thinkingTokens'];
    duration_ms: UsageEvent['durationMs'];
    held_ms: UsageEvent['heldMs'];
    api_ms: UsageEvent['apiMs'];
    ttft_ms: UsageEvent['ttftMs'];
    time_to_request_ms: UsageEvent['timeToRequestMs'];
    num_turns: UsageEvent['numTurns'];
    deleted_at: number | null;
  };
}

function polledSeqRange(): { $gt: number; $lte: number } {
  return { $gt: PROMPT_CACHE_WARMUP_SEQ, $lte: POLLED_SPEND_SEQ };
}

@Injectable()
export class UsageEventDao extends BaseDao<UsageEvent> {
  constructor(em: EntityManager) {
    super(em, UsageEvent);
  }

  /**
   * Write one turn's usage, or do nothing if that turn is already recorded.
   * Answers whether the row was NEW, which is what lets the backfill report how
   * much history it actually recovered.
   *
   * The check is a read followed by a write rather than a caught constraint
   * violation, because the two writers are a bus subscriber and a boot-time
   * sweep that never run concurrently within one daemon, and one daemon per
   * userData directory is enforced by the instance lock. The unique index is
   * still there as the backstop — if that assumption ever stops holding, the
   * database refuses the duplicate instead of the ledger quietly double-counting
   * someone's spend.
   */
  async recordOnce(
    row: UsageEventInput,
    txEm?: EntityManager,
  ): Promise<boolean> {
    const existing = await this.getRepo(txEm).findOne(
      { runId: row.runId, seq: row.seq },
      { fields: ['id'], disableIdentityMap: true },
    );
    if (existing) {
      return false;
    }
    await this.insertRow(row, txEm);
    return true;
  }

  /**
   * File each turn's card hold (`UsageEvent.heldMs`) on the run's ledger rows
   * that hold none yet, by seq. A row that already holds one keeps it, so the
   * boot sweep never overwrites what the live recorder wrote. Returns how many
   * rows it filled.
   */
  async fillHeld(
    runId: string,
    heldBySeq: ReadonlyMap<number, number>,
    txEm?: EntityManager,
  ): Promise<number> {
    let filled = 0;
    for (const [seq, heldMs] of heldBySeq) {
      filled += await this.getRepo(txEm).nativeUpdate(
        { runId, seq, heldMs: null },
        { heldMs },
      );
    }
    return filled;
  }

  /**
   * Write one run's POLLED spend — its whole set of rows (`polledSpendRows`,
   * one per day and model) — replacing whatever the ledger held for it, or
   * write nothing when nothing moved. Answers whether anything changed, which
   * is what decides whether an open Stats page is told to re-read.
   *
   * An upsert where {@link recordOnce} refuses a second write, because the two
   * mean different things: a turn happens once, while the poll restates the
   * same run's bill every time the account bills it again. The run's rows are
   * keyed `(runId, seq)` within the polled range and the SET is replaced — a row
   * whose bucket no longer exists is deleted — which is what lets the ledger
   * hold that bill without ever holding it twice. Every row is forced into the
   * polled range here rather than trusted from the caller, since a polled row
   * filed under a turn's seq would be read as that turn.
   */
  async recordPolledSpend(
    runId: string,
    rows: readonly UsageEventInput[],
    txEm?: EntityManager,
    /**
     * The run's polled rows as a caller already read them
     * ({@link polledSpendRows}) — a sweep over every priced run asks once.
     */
    known?: readonly UsageEvent[],
  ): Promise<boolean> {
    const held =
      known ??
      (await this.getRepo(txEm).find(
        { runId, seq: polledSeqRange() },
        { disableIdentityMap: true },
      ));
    const bySeq = new Map(held.map((row) => [row.seq, row]));
    let changed = false;
    const kept = new Set<number>();
    for (const input of rows) {
      const row: UsageEventInput = {
        ...input,
        runId,
        seq: Math.min(input.seq, POLLED_SPEND_SEQ),
      };
      kept.add(row.seq);
      const existing = bySeq.get(row.seq);
      if (existing === undefined) {
        await this.insertRow(row, txEm);
        changed = true;
        continue;
      }
      const moved = (Object.keys(row) as (keyof UsageEventInput)[]).some(
        (key) => {
          const next = row[key];
          const was = existing[key];
          return next instanceof Date && was instanceof Date
            ? next.getTime() !== was.getTime()
            : next !== was;
        },
      );
      if (moved) {
        await this.getRepo(txEm).nativeUpdate({ id: existing.id }, row);
        changed = true;
      }
    }
    const stale = held.filter((row) => !kept.has(row.seq)).map((row) => row.id);
    if (stale.length > 0) {
      await this.getRepo(txEm).nativeDelete({ id: { $in: stale } });
      changed = true;
    }
    return changed;
  }

  async recordPromptCacheWarmup(
    row: Omit<UsageEventInput, 'seq'>,
    txEm?: EntityManager,
  ): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.insertBelowLowestWarmup(row, txEm);
        return;
      } catch (err) {
        if (
          !(err instanceof UniqueConstraintViolationException) ||
          attempt >= PROMPT_CACHE_WARMUP_INSERT_ATTEMPTS
        ) {
          throw err;
        }
      }
    }
  }

  private async insertBelowLowestWarmup(
    row: Omit<UsageEventInput, 'seq'>,
    txEm?: EntityManager,
  ): Promise<void> {
    const lowest = await this.getRepo(txEm).findOne(
      { runId: row.runId, seq: { $lte: PROMPT_CACHE_WARMUP_SEQ } },
      { orderBy: { seq: 'asc' }, fields: ['seq'], disableIdentityMap: true },
    );
    const seq = lowest === null ? PROMPT_CACHE_WARMUP_SEQ : lowest.seq - 1;
    await this.insertRow({ ...row, seq }, txEm);
  }

  /**
   * Every ledger row of these runs — finished turns and polled-spend rows alike — however
   * old. A team's runs hold a hundred thousand of them, so they are read as plain rows, a
   * few runs at a time, with a turn of the event loop between the slices.
   */
  async rowsByRuns(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<UsageRunRow[]> {
    const db = (txEm ?? this.em.fork()).getKysely<UsageEventDatabase>({
      convertValues: false,
    });
    const slice = eventLoopSlicer();
    const rows: UsageRunRow[] = [];
    for (const batch of idBatches(runIds, RUNS_PER_READ)) {
      for (const row of await db
        .selectFrom('usage_events')
        .select([
          'run_id as runId',
          'member_id as memberId',
          'seq',
          'occurred_at as occurredAt',
          'agent_kind as agentKind',
          'model',
          'cwd',
          'purpose',
          'cost_usd as costUsd',
          'estimated_cost_usd as estimatedCostUsd',
          'input_tokens as inputTokens',
          'output_tokens as outputTokens',
          'cache_read_tokens as cacheReadTokens',
          'cache_creation_tokens as cacheCreationTokens',
          'thinking_tokens as thinkingTokens',
          'duration_ms as durationMs',
          'held_ms as heldMs',
          'api_ms as apiMs',
          'ttft_ms as ttftMs',
          'time_to_request_ms as timeToRequestMs',
          'num_turns as numTurns',
        ])
        .where('run_id', 'in', batch)
        .where('deleted_at', 'is', null)
        .execute()) {
        rows.push({ ...row, occurredAt: new Date(row.occurredAt) });
      }
      await slice();
    }
    return rows;
  }

  /** The polled-spend rows of `runIds`, by run, read in ONE query. */
  async polledSpendRows(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, UsageEvent[]>> {
    const out = new Map<string, UsageEvent[]>();
    if (runIds.length === 0) {
      return out;
    }
    const rows = await this.getRepo(txEm).find(
      { runId: { $in: [...runIds] }, seq: polledSeqRange() },
      { disableIdentityMap: true },
    );
    for (const row of rows) {
      out.set(row.runId, [...(out.get(row.runId) ?? []), row]);
    }
    return out;
  }

  /**
   * The model the newest of a run's own TURNS of one CLI reported running on,
   * or null — what that run's POLLED row is filed under, the poll itself
   * knowing nothing but money.
   */
  async latestReportedModel(
    runId: string,
    agentKind: string | null,
    txEm?: EntityManager,
  ): Promise<string | null> {
    if (agentKind === null) {
      return null;
    }
    const row = await this.getRepo(txEm).findOne(
      {
        runId,
        agentKind: agentKind as UsageEvent['agentKind'],
        seq: { $gt: POLLED_SPEND_SEQ },
        model: { $ne: null },
      },
      {
        orderBy: { occurredAt: 'desc' },
        fields: ['model'],
        disableIdentityMap: true,
      },
    );
    return row?.model ?? null;
  }

  /**
   * {@link latestReportedModel} for many runs in ONE query — what the boot
   * sweep over every priced run asks, by run and then by CLI.
   */
  async latestReportedModels(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<Map<string, Map<string, string>>> {
    const out = new Map<string, Map<string, string>>();
    if (runIds.length === 0) {
      return out;
    }
    const rows = await this.getRepo(txEm).find(
      {
        runId: { $in: [...runIds] },
        seq: { $gt: POLLED_SPEND_SEQ },
        agentKind: { $ne: null },
        model: { $ne: null },
      },
      {
        orderBy: { occurredAt: 'asc' },
        fields: ['runId', 'agentKind', 'model'],
        disableIdentityMap: true,
      },
    );
    // Oldest first, so the newest turn of each run and CLI is the one kept.
    for (const row of rows) {
      if (row.agentKind === null || row.model === null) {
        continue;
      }
      const byKind = out.get(row.runId) ?? new Map<string, string>();
      byKind.set(row.agentKind, row.model);
      out.set(row.runId, byKind);
    }
    return out;
  }

  /**
   * Insert one ledger row WITHOUT flushing the caller's unit of work.
   *
   * `BaseDao.create` flushes the whole EntityManager it is handed, and both
   * writers hand one that already holds the RUN they read the row's dimensions
   * from — which a flush writes back. Measured: the flush issued `update runs
   * set created_at = ?, updated_at = ?` for a run nothing had touched, so every
   * ledger write stamped its run's `updatedAt` with the moment of writing. A
   * boot sweep that recovered one turn re-dated every run the machine holds,
   * and a polled row — dated BY that column — moved its own date on each boot.
   * A native insert of a detached entity writes this row and nothing else, and
   * still gets the entity's own defaults (id, timestamps).
   */
  private async insertRow(
    row: UsageEventInput,
    txEm?: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).insert(Object.assign(new UsageEvent(), row));
  }

  /**
   * Every turn recorded in a period, oldest first — the one query the whole
   * stats page is built on. Bounded by the range rather than paged: a row is a
   * handful of integers, and the aggregation needs all of them to bucket.
   *
   * The range is half-open (`from` inclusive, `to` exclusive) so consecutive
   * periods tile without a turn landing in both.
   *
   * Runs' POLLED-spend rows come back too, dated by their run's last activity —
   * a caller that counts turns tells them apart with `isSpendWithoutTurn`.
   */
  /** Every row of these purposes since `from`, polled spend included — the lessons spend readout. */
  async ofPurposesSince(
    purposes: readonly UsagePurpose[],
    from: Date,
    txEm?: EntityManager,
  ): Promise<UsageEvent[]> {
    return this.getRepo(txEm).find(
      { purpose: { $in: [...purposes] }, occurredAt: { $gte: from } },
      { disableIdentityMap: true },
    );
  }

  async inRange(
    from: Date,
    to: Date,
    txEm?: EntityManager,
  ): Promise<UsageEvent[]> {
    const read = (occurredAt: FilterValue<Date>, limit?: number) =>
      this.getRepo(txEm).find(
        { occurredAt },
        {
          orderBy: { occurredAt: 'asc' },
          disableIdentityMap: true,
          ...(limit === undefined ? {} : { limit }),
        },
      );
    const slice = eventLoopSlicer();
    // By id: a polled row is dated again at each poll, so one written while the
    // pages are read could come back under its new time.
    const events = new Map<string, UsageEvent>();
    const keep = (rows: readonly UsageEvent[]): void => {
      for (const row of rows) {
        if (!events.has(row.id)) {
          events.set(row.id, row);
        }
      }
    };
    for (let after = from; ;) {
      const page = await read({ $gte: after, $lt: to }, RANGE_PAGE_ROWS);
      const last = page.at(-1)?.occurredAt;
      if (last === undefined || page.length < RANGE_PAGE_ROWS) {
        keep(page);
        return [...events.values()];
      }
      // The page may end between rows of one instant, so that instant is read whole.
      keep(page.filter((event) => event.occurredAt < last));
      keep(await read({ $eq: last }));
      after = new Date(last.getTime() + 1);
      await slice();
    }
  }

  /**
   * The `(runId, seq)` pairs already recorded, as a set of composite keys — what
   * the backfill filters its candidate items against.
   *
   * One projected query rather than a `findOne` per candidate: a profile with
   * thousands of turns would otherwise pay a round trip each, on every boot,
   * to learn that it has nothing to do.
   */
  async recordedKeys(since?: Date, txEm?: EntityManager): Promise<Set<string>> {
    const rows = await this.getRepo(txEm).find(
      since === undefined ? {} : { occurredAt: { $gte: since } },
      { fields: ['runId', 'seq'], disableIdentityMap: true },
    );
    return new Set(rows.map((row) => `${row.runId}:${row.seq}`));
  }

  /**
   * The most recent TURN the ledger holds, or null when it holds none — the
   * boot sweep's high-water mark.
   *
   * Polled-spend rows are left out: the mark answers "which transcript rows can
   * the ledger already hold", and a polled row is dated by its run's activity
   * rather than by any transcript row, so letting it set the mark could only
   * ever move the sweep's floor past a turn it has not recorded.
   */
  async latestOccurredAt(txEm?: EntityManager): Promise<Date | null> {
    const last = await this.getRepo(txEm).findOne(
      { seq: { $gt: POLLED_SPEND_SEQ } },
      {
        orderBy: { occurredAt: 'desc' },
        fields: ['occurredAt'],
        disableIdentityMap: true,
      },
    );
    return last ? last.occurredAt : null;
  }

  /**
   * When the ledger's history starts, or null when it holds nothing — what an
   * "all time" range resolves its lower bound to.
   */
  async earliestOccurredAt(txEm?: EntityManager): Promise<Date | null> {
    const first = await this.getRepo(txEm).findOne(
      {},
      {
        orderBy: { occurredAt: 'asc' },
        fields: ['occurredAt'],
        disableIdentityMap: true,
      },
    );
    return first ? first.occurredAt : null;
  }
}
