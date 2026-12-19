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

/**
 * Raises, once, the thread and team analysis counters an earlier build left
 * at zero: a build before the one that keyed an analysis by its thread kind
 * counted none. For every capability, agent and project, the counter is
 * brought up to the number of those analyses the database still holds that
 * were created from that capability's first boot until the pass itself, after
 * the live counts are flushed: one this build counted live, before the pass
 * ran or not, is in the counter already. Only ever raised, never past the runs
 * that exist, so an analysis counted before is not counted again and a repeat
 * pass adds nothing. One transaction holds the read and the write, with its
 * state row's done mark.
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
        `thread and team analyses were not reconciled with their usage counters; it retries next launch: ${err instanceof Error ? err.message : String(err)}`,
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
    await this.counters.flush();
    const stored = usesOf(
      await this.runs.analysisUsageFacts(
        new Date(Math.min(...knownSince.values())),
        new Date(at),
        em,
      ),
      knownSince,
    );
    await em.transactional(async (tx) => {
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

function isReconciled(kind: string): kind is ReconciledCapability {
  return (CAPABILITIES as readonly string[]).includes(kind);
}

function usesOf(
  runs: Awaited<ReturnType<RunDao['analysisUsageFacts']>>,
  knownSince: ReadonlyMap<ReconciledCapability, number>,
): StoredUses[] {
  const byKey = new Map<string, StoredUses>();
  for (const run of runs) {
    const at = run.createdAt.getTime();
    if (!isReconciled(run.kind) || at < (knownSince.get(run.kind) ?? at)) {
      continue;
    }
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
