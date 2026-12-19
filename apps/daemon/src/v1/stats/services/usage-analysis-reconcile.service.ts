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
  useDelta,
} from '../utils/usage-counter-delta';
import { UsageCounterService } from './usage-counter.service';

const PASS = USAGE_JOURNAL_PASSES.analysisRuns;

/** The analyses a build before the one that keyed an analysis by its thread kind counted none of. */
const CAPABILITIES = [
  'thread_analysis',
  'team_analysis',
] as const satisfies readonly CapabilityId[];

type ReconciledCapability = (typeof CAPABILITIES)[number];

interface StoredUses {
  key: UsageCounterKey;
  runs: number;
  firstAt: number;
  lastAt: number;
}

interface DeferredUse {
  key: UsageCounterKey;
  at: number;
}

export function isReconciledCapability(
  capability: string,
): capability is ReconciledCapability {
  return (CAPABILITIES as readonly string[]).includes(capability);
}

/**
 * Raises, once, the thread and team analysis counters an earlier build left
 * at zero: a build before the one that keyed an analysis by its thread kind
 * counted none. For every capability, agent and project, the counter is
 * brought up to the number of those analyses the database holds from that
 * capability's first boot. Until the pass is done, this build counts no such
 * analysis live: the observer hands each start here instead
 * ({@link deferLiveUse}), so the counter rows the pass reads hold only what
 * earlier builds wrote. The pass reads the analyses and the counters and
 * writes the shortfall with its done mark in one transaction, which the
 * connection runs alone; once it commits, each deferred start the pass did not
 * read is counted live, and one it read is not counted again. A failure leaves
 * nothing written and the pass not done, and the next pass reads every stored
 * analysis again, so any order of starts, failures and repeats ends at the
 * same counters. Only ever raised: a counter that holds more than the stored
 * analyses (one counted before its run was deleted) is left as it is.
 */
@Injectable()
export class UsageAnalysisReconcileService implements OnModuleInit {
  private readonly logger = new Logger(UsageAnalysisReconcileService.name);
  private state: UsageCounterBackfillState | null = null;
  private readonly deferred = new Map<string, DeferredUse>();
  private readonly read = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: UsageCounterDao,
    private readonly runs: RunDao,
    private readonly counters: UsageCounterService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.state = await this.dao.ensureBackfill(PASS, Date.now());
    if (this.done) {
      this.countDeferred();
    }
  }

  get done(): boolean {
    return this.state?.doneAt !== null && this.state?.doneAt !== undefined;
  }

  /**
   * Whether the observer leaves a thread or team analysis start to the pass:
   * true until the pass is done; after it, true only for a run the pass
   * itself read and counted. Synchronous, so no pass can finish between the
   * question and the count.
   */
  deferLiveUse(runId: string, key: UsageCounterKey, at: number): boolean {
    if (!this.done) {
      this.deferred.set(runId, { key, at });
      return true;
    }
    return this.read.has(runId);
  }

  /** The boot entry point, off the ready path. Never throws. */
  async runQuietly(): Promise<void> {
    try {
      await this.reconcile();
    } catch (err) {
      this.logger.error(
        `thread and team analyses were not reconciled with their usage counters; it retries next launch: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async reconcile(): Promise<void> {
    const state =
      this.state ?? (await this.dao.ensureBackfill(PASS, Date.now()));
    this.state = state;
    if (state.doneAt !== null) {
      this.countDeferred();
      return;
    }
    const em = this.em.fork();
    const subjects = await this.dao.subjects(em);
    const knownSince = new Map<ReconciledCapability, number>();
    for (const capability of CAPABILITIES) {
      const known = subjects.find(
        (subject) =>
          subject.subjectKind === 'capability' &&
          subject.subject === capability &&
          subject.source === '',
      );
      if (known === undefined) {
        return;
      }
      knownSince.set(capability, known.firstKnownAt);
    }
    const at = Date.now();
    const readIds = await em.transactional(async (tx) => {
      const facts = await this.runs.analysisUsageFacts(
        new Date(Math.min(...knownSince.values())),
        new Date(at + 1),
        tx,
      );
      const counted = facts.filter((run) => countsAs(run, knownSince));
      const held = new Map<string, number>();
      for (const capability of CAPABILITIES) {
        for (const row of await this.dao.rowsOfSubject(
          { subjectKind: 'capability', subject: capability, source: '' },
          tx,
        )) {
          held.set(usageCounterKeyOf(row), row.calls);
        }
      }
      const missing: UsageCounterRow[] = [];
      for (const uses of usesOf(counted)) {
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
      return counted.map((run) => run.id);
    });
    for (const id of readIds) {
      this.read.add(id);
    }
    this.state = { ...state, doneAt: at };
    this.countDeferred();
  }

  /** Counts the deferred starts the pass did not read, once it is done. */
  private countDeferred(): void {
    for (const [runId, use] of this.deferred) {
      if (!this.read.has(runId)) {
        this.counters.add(use.key, useDelta(use.at, true));
      }
    }
    this.deferred.clear();
  }
}

type AnalysisFacts = Awaited<ReturnType<RunDao['analysisUsageFacts']>>[number];

function countsAs(
  run: AnalysisFacts,
  knownSince: ReadonlyMap<ReconciledCapability, number>,
): run is AnalysisFacts & { kind: ReconciledCapability } {
  const since = isReconciledCapability(run.kind)
    ? knownSince.get(run.kind)
    : undefined;
  return since !== undefined && run.createdAt.getTime() >= since;
}

function usesOf(
  runs: readonly (AnalysisFacts & { kind: ReconciledCapability })[],
): StoredUses[] {
  const byKey = new Map<string, StoredUses>();
  for (const run of runs) {
    const at = run.createdAt.getTime();
    const key = capabilityKey(run.kind, run.agentKind, run.projectId);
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
