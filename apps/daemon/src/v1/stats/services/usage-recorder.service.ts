import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';

import type { ItemWire, SideSpend, TurnMember } from '../../agents/chat.types';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { HeldWorkService } from '../../agents/services/held-work.service';
import { pollsSpendFor } from '../../agents/utils/polled-spend';
import {
  carriesUsage,
  reportedModelOf,
  turnMemberOf,
  usageFiguresFrom,
} from '../../agents/utils/usage-figures';
import type { AgentKind } from '../../runs/runs.types';
import { UsageEventDao } from '../dao/usage-event.dao';
import { NO_RUN_ID, type UsageEventInput } from '../stats.types';
import { polledAgentKind, polledSpendRows } from '../utils/polled-spend';
import {
  type UsageDimensions,
  usageDimensions,
} from '../utils/usage-dimensions';
import { UsageEventBus } from './usage-events.bus';

const LEDGER_TABLES = [
  'usage_events',
  'usage_activity',
  'tool_call_events',
  'member_commits',
];

/**
 * Copies every finished turn's usage into the ledger as it happens — and every
 * change to a run's POLLED spend, which no turn reports.
 *
 * **It observes the agent plane and never drives it** — the same direction, and
 * for the same reason, as `DiagnosticsModule`: the bus is where BOTH execution
 * paths converge (a chat turn and the team executor publish through the one
 * `persistItemAndEmit`), so a single subscription covers both and neither has to
 * remember that a ledger exists. Nothing in `v1/agents` imports this module, so
 * the dependency is one-way — though not zero: `ItemDao.allUsageRows` and
 * `Item`'s `kind` index were added there for the boot sweep and serve nothing
 * else.
 *
 * The bus publishes AFTER the row is durable (persist-then-emit), so a recorded
 * event always has a transcript row behind it. The reverse is not guaranteed: a
 * daemon that dies between the item write and this write leaves that one turn
 * unrecorded, which is what the boot backfill exists to repair.
 *
 * Polled spend arrives the same way, one level over: `PolledSpendService`
 * announces a `run_status` carrying `spendUpdatedAt` after it has written a
 * run's new total, and only when that total MOVED. That announce is the whole
 * trigger — the poll stays in `v1/agents` knowing nothing of this ledger. The
 * one window it leaves is a run deleted between the poll's write and this read
 * of it, which costs that run the latest poll's increment (the row still holds
 * the total before it); every other gap is the boot sweep's to close.
 */
@Injectable()
export class UsageRecorderService implements OnModuleInit {
  private readonly logger = new Logger(UsageRecorderService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly bus: AgentEventBus,
    private readonly runDao: RunDao,
    private readonly nodeStateDao: NodeStateDao,
    private readonly usageDao: UsageEventDao,
    private readonly usageBus: UsageEventBus,
    /** Which CLIs poll their spend — absent in a spec that prices no pool. */
    @Optional() private readonly adapters?: AgentAdapterRegistry,
    @Optional() private readonly heldWork?: HeldWorkService,
  ) {}

  onModuleInit(): void {
    this.bus.all().subscribe((event) => {
      if (!carriesUsage(event.item.kind)) {
        return;
      }
      // Fire-and-forget with the failure OWNED here: this is an RxJS subscriber,
      // so a rejection escaping it would surface as an unhandled rejection and
      // reach the process-level crash guard — a lost accounting row must not be
      // able to take the daemon's turn plumbing with it.
      void this.record(event.runId, event.item).catch((err: unknown) => {
        this.logger.warn(
          `failed to record usage for run ${event.runId} seq ${event.item.seq}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    });
    // The machine recorded these: the copy only says there is more to read.
    this.bus.allCopiedRows().subscribe(({ runId, tables }) => {
      if (tables.some((table) => LEDGER_TABLES.includes(table))) {
        this.usageBus.publish({
          runId,
          memberId: null,
          occurredAt: new Date().toISOString(),
          turn: false,
        });
      }
    });
    this.bus.allStatuses().subscribe((event) => {
      if (event.spendUpdatedAt === undefined) {
        return;
      }
      // Owned here for the reason the turn subscription above owns its own.
      void this.recordPolledSpend(event.runId).catch((err: unknown) => {
        this.logger.warn(
          `failed to record polled spend for run ${event.runId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    });
    this.bus.allSideSpends().subscribe((spend) => {
      void this.recordSideSpend(spend).catch((err: unknown) => {
        this.logger.warn(
          `failed to record ${spend.purpose} spend for run ${spend.runId ?? 'none'}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    });
  }

  /**
   * Restate one run's polled spend in the ledger from the run row the poll
   * just wrote.
   *
   * Read off the ROW rather than carried by the announce, which states no
   * figure by design (a second copy of a price riding a broadcast is how two
   * surfaces come to disagree about it). A run already gone keeps whatever its
   * ledger row last said — exactly the history this row exists to keep.
   */
  private async recordPolledSpend(runId: string): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return;
    }
    // A team run names no agent, so whose money this is comes off the
    // per-member shares the poll wrote beside the run's total.
    const shares =
      run.agentKind === null && (run.polledCostCents ?? 0) > 0
        ? await this.nodeStateDao.polledSharesForRuns([runId], em)
        : [];
    const pollsSpend = (kind: AgentKind): boolean =>
      pollsSpendFor(this.adapters?.all() ?? new Map(), kind);
    const agentKind = polledAgentKind(run, shares, pollsSpend);
    const rows = polledSpendRows(
      run,
      agentKind,
      await this.usageDao.latestReportedModel(runId, agentKind, em),
      shares,
      pollsSpend,
    );
    const newest = rows.at(-1);
    if (newest === undefined) {
      return;
    }
    // Announced only when a row actually moved, on the turn path's rule: a
    // restatement of an unchanged bill cannot move a figure on the page.
    if (await this.usageDao.recordPolledSpend(runId, rows, em)) {
      this.usageBus.publish({
        runId,
        memberId: null,
        occurredAt: newest.occurredAt.toISOString(),
        turn: false,
      });
    }
  }

  /**
   * Project one `turn_complete` item into a ledger row and write it, unless the
   * ledger already holds that turn.
   *
   * A turn that reported no usage writes nothing at all. A zero-filled row
   * would be indistinguishable from a turn that genuinely cost nothing, and the
   * per-day averages would then be diluted by turns that never reported.
   */
  private async record(runId: string, item: ItemWire): Promise<void> {
    const figures = usageFiguresFrom(item.payload);
    if (!figures) {
      return;
    }
    const em = this.em.fork();
    const occurredAt = new Date(item.createdAt);
    const row: UsageEventInput = {
      runId,
      memberId: item.memberId,
      seq: item.seq,
      occurredAt,
      ...(await this.dimensions(
        runId,
        item.memberId,
        reportedModelOf(item.payload),
        turnMemberOf(item.payload),
        em,
      )),
      ...figures,
      heldMs:
        (await this.heldWork?.heldOfTurn(runId, {
          seq: item.seq,
          kind: item.kind,
          payload: JSON.stringify(item.payload),
          memberId: item.memberId,
          createdAt: occurredAt,
        })) ?? null,
    };
    const written = await this.usageDao.recordOnce(row, em);
    // Announced only for a row that is NEW, and only after the write returned:
    // a re-seen turn changes no total, so telling every open page to re-read
    // the ledger for it would be a refetch that cannot move a single figure.
    if (written) {
      this.usageBus.publish({
        runId,
        memberId: item.memberId,
        occurredAt: row.occurredAt.toISOString(),
        turn: true,
      });
    }
  }

  private async recordSideSpend(spend: SideSpend): Promise<void> {
    const em = this.em.fork();
    const { usage } = spend;
    const runId = spend.runId ?? NO_RUN_ID;
    await this.usageDao.recordSideSpend(
      {
        runId,
        memberId: spend.memberId,
        occurredAt: spend.occurredAt,
        ...(await this.dimensions(
          runId,
          spend.memberId,
          spend.model,
          { agentKind: spend.agentKind, model: spend.model },
          em,
        )),
        cwd: spend.cwd,
        purpose: spend.purpose,
        costUsd: usage.costUsd,
        estimatedCostUsd: usage.estimatedCostUsd ?? null,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
        cacheCreationTokens: usage.cacheCreationTokens,
        thinkingTokens: usage.thinkingTokens,
        durationMs: null,
        apiMs: null,
        ttftMs: null,
        timeToRequestMs: null,
        numTurns: null,
      },
      em,
    );
    this.usageBus.publish({
      runId,
      memberId: spend.memberId,
      occurredAt: spend.occurredAt.toISOString(),
      turn: false,
    });
  }

  /** See {@link usageDimensions} — one reading, shared with the boot sweep. */
  private async dimensions(
    runId: string,
    memberId: string | null,
    reportedModel: string | null,
    member: TurnMember | null,
    em: EntityManager,
  ): Promise<UsageDimensions> {
    const run = await this.runDao.getById(runId, em);
    const node =
      memberId === null
        ? null
        : await this.nodeStateDao.getByRunNode(runId, memberId, em);
    return usageDimensions(run, node, reportedModel, member);
  }
}
