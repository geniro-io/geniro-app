import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { UsageCounterDao } from '../dao/usage-counter.dao';
import {
  USAGE_JOURNAL_PASSES,
  type UsageCounterBackfillState,
  type UsageCounterKey,
  type UsageCounterRow,
} from '../stats.types';
import type { CapabilityId } from '../utils/capability-catalog';
import {
  capabilityKey,
  emptyDelta,
  usageCounterKeyOf,
} from '../utils/usage-counter-delta';
import { UsageCounterService } from './usage-counter.service';

const PASS = USAGE_JOURNAL_PASSES.analysisRuns;

const CAPABILITY: CapabilityId = 'thread_analysis';

interface StoredUses {
  key: UsageCounterKey;
  runs: number;
  firstAt: number;
  lastAt: number;
}

/**
 * Raises, once, the thread analysis counters an earlier build left at zero:
 * a build before the one that keyed an analysis by its thread kind counted
 * none. For every agent and project, the counter is brought up to the number
 * of thread analyses the database still holds that were created from the
 * capability's first boot until the pass itself, after the live counts are
 * flushed: one this build counted live, before the pass ran or not, is in
 * the counter already. Only ever raised, never past the runs that exist, so
 * an analysis counted before is not counted again and a repeat pass adds
 * nothing. One transaction holds the read and the
 * write, with its state row's done mark.
 */
@Injectable()
export class UsageAnalysisReconcileService implements OnModuleInit {
  private readonly logger = new Logger(UsageAnalysisReconcileService.name);
  private state: UsageCounterBackfillState | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: UsageCounterDao,
    private readonly runs: RunDao,
    private readonly counters: UsageCounterService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.state = await this.dao.ensureBackfill(PASS, Date.now());
  }

  get done(): boolean {
    return this.state?.doneAt !== null && this.state?.doneAt !== undefined;
  }

  /** The boot entry point, off the ready path. Never throws. */
  async runQuietly(): Promise<void> {
    try {
      await this.reconcile();
    } catch (err) {
      this.logger.error(
        `thread analyses were not reconciled with their usage counter; it retries next launch: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async reconcile(): Promise<void> {
    const state =
      this.state ?? (await this.dao.ensureBackfill(PASS, Date.now()));
    this.state = state;
    if (state.doneAt !== null) {
      return;
    }
    const em = this.em.fork();
    const known = (await this.dao.subjects(em)).find(
      (subject) =>
        subject.subjectKind === 'capability' &&
        subject.subject === CAPABILITY &&
        subject.source === '',
    );
    if (known === undefined) {
      return;
    }
    const at = Date.now();
    await this.counters.flush();
    const stored = usesOf(
      await this.runs.analysisUsageFacts(
        new Date(known.firstKnownAt),
        new Date(at),
        em,
      ),
    );
    await em.transactional(async (tx) => {
      const held = new Map(
        (
          await this.dao.rowsOfSubject(
            { subjectKind: 'capability', subject: CAPABILITY, source: '' },
            tx,
          )
        ).map((row) => [usageCounterKeyOf(row), row.calls]),
      );
      const missing: UsageCounterRow[] = [];
      for (const uses of stored) {
        const calls = uses.runs - (held.get(usageCounterKeyOf(uses.key)) ?? 0);
        if (calls > 0) {
          missing.push({
            ...uses.key,
            ...emptyDelta(),
            calls,
            firstAt: uses.firstAt,
            lastAt: uses.lastAt,
          });
        }
      }
      await this.dao.add(missing, tx);
      await this.dao.finishBackfill(PASS, at, tx);
    });
    this.state = { ...state, doneAt: at };
  }
}

function usesOf(
  runs: Awaited<ReturnType<RunDao['analysisUsageFacts']>>,
): StoredUses[] {
  const byKey = new Map<string, StoredUses>();
  for (const run of runs) {
    if (run.kind !== 'thread_analysis') {
      continue;
    }
    const key = capabilityKey(CAPABILITY, run.agentKind, run.projectId);
    const at = run.createdAt.getTime();
    const held = byKey.get(usageCounterKeyOf(key));
    byKey.set(
      usageCounterKeyOf(key),
      held === undefined
        ? { key, runs: 1, firstAt: at, lastAt: at }
        : {
            ...held,
            runs: held.runs + 1,
            firstAt: Math.min(held.firstAt, at),
            lastAt: Math.max(held.lastAt, at),
          },
    );
  }
  return [...byKey.values()];
}
