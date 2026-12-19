import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { UsageCounterDao } from '../dao/usage-counter.dao';
import type { UsageCounterKey, UsageCounterRow } from '../stats.types';
import type { CapabilityId } from '../utils/capability-catalog';
import {
  capabilityKey,
  emptyDelta,
  usageCounterKeyOf,
  useDelta,
} from '../utils/usage-counter-delta';
import { UsageCounterService } from './usage-counter.service';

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
 * Keeps the thread and team analysis counters at least at the analyses the
 * database holds: a build before the one that keyed an analysis by its thread
 * kind counted none, and a launch killed before it flushed a live count loses
 * one. On every start, off the ready path, it reads the analyses created from
 * each known capability's first boot (off the event loop), then in one
 * transaction their counter rows, and adds the shortfall per agent and
 * project. Until it commits, this launch counts no such analysis live: the
 * observer hands each start here ({@link deferLiveUse}), so no counter row it
 * reads can change under it and no start of this launch is left unflushed. Once it commits, each
 * deferred start it did not read is counted live, and one it read is not
 * counted again. Nothing is trusted from an earlier launch, so a kill at any
 * point leaves at most an uncounted stored analysis, which the next start
 * adds. Only ever raised: a counter that holds more than the stored analyses
 * (one counted before its run was deleted) is left as it is.
 */
@Injectable()
export class UsageAnalysisReconcileService {
  private readonly logger = new Logger(UsageAnalysisReconcileService.name);
  private verified = false;
  private readonly deferred = new Map<string, DeferredUse>();
  private readonly read = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: UsageCounterDao,
    private readonly runs: RunDao,
    private readonly counters: UsageCounterService,
  ) {}

  /** Whether this launch's pass has committed. */
  get done(): boolean {
    return this.verified;
  }

  /**
   * Whether the observer leaves a thread or team analysis start to the pass:
   * true until this launch's pass commits; after it, true only for a run the
   * pass itself read and counted. Synchronous, so no pass can commit between
   * the question and the count.
   */
  deferLiveUse(runId: string, key: UsageCounterKey, at: number): boolean {
    if (!this.verified) {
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
    if (this.verified) {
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
      if (known !== undefined) {
        knownSince.set(capability, known.firstKnownAt);
      }
    }
    const counted =
      knownSince.size === 0
        ? []
        : (
            await this.runs.analysisUsageFacts(
              new Date(Math.min(...knownSince.values())),
            )
          ).filter((run) => countsAs(run, knownSince));
    await em.transactional(async (tx) => {
      const held = new Map<string, number>();
      for (const capability of knownSince.keys()) {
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
    });
    for (const run of counted) {
      this.read.add(run.id);
    }
    this.verified = true;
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
