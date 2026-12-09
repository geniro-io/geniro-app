import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { UsageCounterDao } from '../dao/usage-counter.dao';
import {
  type OriginRecountRow,
  type ScriptOrigin,
  USAGE_JOURNAL_PASSES,
  type UsageCounterBackfillState,
  type UsageCounterRow,
} from '../stats.types';
import { journaledOrigin, toolCallOrigin } from '../utils/tool-call-origin';
import { UsageCounterBackfillService } from './usage-counter-backfill.service';

/** Journal rows one recount window reads and moves in one transaction. */
export const ORIGIN_RECOUNT_WINDOW = 2000;

const PASS = USAGE_JOURNAL_PASSES.originRecount;

/**
 * Recounts, once, the journaled calls an earlier build counted `direct` that
 * were made inside a script: every `tool_call_events` row before the cutoff
 * written at the first boot of this build, after the counter backfill, read
 * with its result row's call id and classified by `toolCallOrigin` as live
 * counting does. Each window moves its calls off the direct counters, records
 * their origin in the journal and moves its cursor in one transaction, so a
 * pass killed anywhere resumes without moving a call twice. A run whose rows
 * are gone keeps its calls direct.
 */
@Injectable()
export class UsageOriginRecountService implements OnModuleInit {
  private readonly logger = new Logger(UsageOriginRecountService.name);
  private state: UsageCounterBackfillState | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: UsageCounterDao,
    private readonly runs: RunDao,
    private readonly adapters: AgentAdapterRegistry,
    private readonly backfill: UsageCounterBackfillService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.state = await this.dao.ensureBackfill(PASS, Date.now());
  }

  get done(): boolean {
    return this.state?.doneAt !== null && this.state?.doneAt !== undefined;
  }

  /**
   * From when the counters tell a call made inside a script from a direct
   * one: the oldest journal row the recount reached once it is done, else its
   * cutoff; null until the boot read it.
   */
  get originsSince(): number | null {
    const state = this.state;
    if (state === null) {
      return null;
    }
    return state.doneAt === null
      ? state.cutoff
      : Math.min(state.coveredFrom ?? state.cutoff, state.cutoff);
  }

  /** The boot entry point, off the ready path, after the backfill. Never throws. */
  async runQuietly(): Promise<void> {
    if (!this.backfill.done) {
      return;
    }
    try {
      while (await this.moveWindow()) {
        await yieldToEventLoop();
      }
    } catch (err) {
      this.logger.error(
        `tool origin recount stopped at ${JSON.stringify(this.state?.cursor ?? null)}; the tool log is not pruned until it finishes, and it resumes next launch: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /** Recount the next window; false once nothing is left. */
  async moveWindow(): Promise<boolean> {
    const state =
      this.state ?? (await this.dao.ensureBackfill(PASS, Date.now()));
    this.state = state;
    if (state.doneAt !== null) {
      return false;
    }
    const em = this.em.fork();
    const rows = await this.dao.originRecountWindow(
      state.cutoff,
      state.cursor,
      ORIGIN_RECOUNT_WINDOW,
      em,
    );
    const last = rows.at(-1);
    if (last === undefined) {
      const at = Date.now();
      await this.dao.finishBackfill(PASS, at, em);
      this.state = { ...state, doneAt: at };
      return false;
    }
    const found = rows.flatMap((row) => {
      const origin =
        row.callId === null
          ? null
          : journaledOrigin(
              toolCallOrigin(this.adapters, row.agentKind, row.callId, null),
            );
      return origin === null ? [] : [{ row, origin }];
    });
    const projects = new Map(
      (
        await this.runs.usageFacts(
          [...new Set(found.map(({ row }) => row.runId))],
          em,
        )
      ).map((run) => [run.id, run.projectId ?? '']),
    );
    const cursor = { occurredAt: last.occurredAt, id: last.id };
    const coveredFrom = rows[0]?.occurredAt ?? last.occurredAt;
    await em.transactional(async (tx) => {
      await this.dao.moveOrigin(
        found.map(({ row, origin }) => movedCall(row, origin, projects)),
        tx,
      );
      for (const origin of ['script', 'cliScript'] as const) {
        await this.dao.setJournalOrigin(
          found
            .filter((call) => call.origin === origin)
            .map(({ row }) => row.id),
          origin,
          tx,
        );
      }
      await this.dao.moveBackfillCursor(PASS, cursor, coveredFrom, tx);
    });
    this.state = {
      ...state,
      cursor,
      coveredFrom: state.coveredFrom ?? coveredFrom,
    };
    return true;
  }
}

function movedCall(
  row: OriginRecountRow,
  origin: ScriptOrigin,
  projects: ReadonlyMap<string, string>,
): UsageCounterRow {
  const timed = row.durationMs !== null;
  return {
    subjectKind: 'tool',
    subject: row.tool,
    source: row.mcpServer ?? '',
    agentKind: row.agentKind ?? '',
    origin,
    projectId: projects.get(row.runId) ?? '',
    calls: 1,
    errors: row.ok ? 0 : 1,
    refused: 0,
    durationMsTotal: timed ? Math.max(0, row.durationMs ?? 0) : 0,
    timedCalls: timed ? 1 : 0,
    resultCharsTotal: 0,
    sizedCalls: 0,
    offeredSessions: 0,
    firstAt: row.occurredAt,
    lastAt: row.occurredAt,
  };
}
