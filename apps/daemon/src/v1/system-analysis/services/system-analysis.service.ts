import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  ANALYSIS_DEFAULT_APPROVAL,
  type RunWire,
} from '../../agents/chat.types';
import { DEFAULT_ANALYSED_RUNS } from '../../agents/dto/chat.dto';
import { ChatService } from '../../agents/services/chat.service';
import {
  beforeDeadline,
  RUN_OUT_OF_TIME,
} from '../../agents/utils/before-deadline';
import {
  systemAnalysisBrief,
  systemAnalysisGuide,
} from '../../agents/utils/thread-analysis-guide';
import { MemoryService } from '../../memory/services/memory.service';
import type { Run } from '../../runs/entity/run.entity';
import { TeamRecommendationDao } from '../../stats/dao/team-recommendation.dao';
import { UsageEventDao } from '../../stats/dao/usage-event.dao';
import type { TeamRecommendationRow } from '../../stats/stats.types';
import {
  type StartSystemAnalysis,
  SYSTEM_DIGEST_REUSE_MS,
  SYSTEM_SCOPE_WAIT_MS,
  type SystemAnalysisList,
  type SystemAnalysisRow,
  type SystemAnalysisScope,
  type SystemAnalysisScopeAnswer,
  type SystemAnalysisStatus,
  type SystemDigest,
  SystemDigestSchema,
} from '../system-analysis.types';
import { ensureSystemAnalysisFolder } from '../utils/system-analysis-folder';
import { SystemAnalysisEventBus } from './system-analysis-events.bus';
import {
  type DigestBuild,
  type DigestGathering,
  type FoldedDigest,
  SystemDigestService,
  systemPeriodOf,
} from './system-digest.service';

interface KeptBuild {
  /** The reading of the store behind it: ranked under another limit, it stays the same one. */
  readingId: string;
  maxThreads: number;
  /** When the store was read: its start while the read runs, then its end. */
  at: number;
  gathered: Promise<DigestGathering>;
  scope: Promise<SystemAnalysisScope>;
  /** The scope is still being read, so the same read joins it. */
  answering: boolean;
  /** Ranked; a start pins its threads, so a read nobody starts from pins nothing. */
  folded: Promise<FoldedDigest>;
}

/**
 * Settings' system analysis: what a period holds, starting an analysis over
 * it, and the analyses run before. Each analysis is a hidden chat of its own,
 * kept like every analysis; nothing here starts one but the user's press.
 */
@Injectable()
export class SystemAnalysisService {
  /** The newest build of each period length, so two devices on two periods never throw out each other's. */
  private readonly kept = new Map<number, KeptBuild>();

  constructor(
    private readonly em: EntityManager,
    private readonly digests: SystemDigestService,
    private readonly chats: ChatService,
    private readonly ledger: TeamRecommendationDao,
    private readonly memory: MemoryService,
    private readonly events: SystemAnalysisEventBus,
    private readonly usage: UsageEventDao,
    /** The analyses' working folder; a test seam. */
    @Optional() private readonly folder?: string,
  ) {}

  /**
   * The period's count and ranked threads, once they are ranked: the threads'
   * snapshots and what only a start freezes are built by the start that takes
   * this reading, so the page's other reads never wait on them. A reading that
   * outlasts `SYSTEM_SCOPE_WAIT_MS` answers no scope yet; it goes on, and a
   * request that names it gets its result. Another thread limit for the same
   * period ranks the kept reading again instead of reading the store.
   */
  async scope(
    days: number,
    maxThreads?: number,
    readingId?: string,
  ): Promise<SystemAnalysisScopeAnswer> {
    const build = this.buildFor(
      days,
      maxThreads ?? DEFAULT_ANALYSED_RUNS,
      readingId,
    );
    const scope = await beforeDeadline(
      () => build.scope,
      Date.now() + SYSTEM_SCOPE_WAIT_MS,
    );
    return {
      readingId: build.readingId,
      scope: scope === RUN_OUT_OF_TIME ? null : scope,
    };
  }

  private buildFor(
    days: number,
    maxThreads: number,
    readingId: string | undefined,
  ): KeptBuild {
    const kept = this.kept.get(days);
    if (kept === undefined) {
      return this.buildFresh(days, maxThreads, null);
    }
    const reusable = Date.now() - kept.at < SYSTEM_DIGEST_REUSE_MS;
    if (kept.maxThreads !== maxThreads) {
      return this.buildFresh(
        days,
        maxThreads,
        reusable || kept.answering ? kept : null,
      );
    }
    return kept.answering || (reusable && kept.readingId === readingId)
      ? kept
      : this.buildFresh(days, maxThreads, null);
  }

  async start(input: StartSystemAnalysis): Promise<RunWire> {
    const { days, maxThreads, ...setup } = input;
    const { digest, runs } = await this.takeBuild(
      days,
      maxThreads ?? DEFAULT_ANALYSED_RUNS,
    );
    if (runs.length === 0) {
      throw new ConflictException(
        'SYSTEM_ANALYSIS_NOTHING',
        'no thread in that period shows a sign of trouble — pick a longer period',
      );
    }
    const run = await this.chats.createChat({
      ...setup,
      approval: setup.approval ?? ANALYSIS_DEFAULT_APPROVAL,
      cwd: ensureSystemAnalysisFolder(this.folder),
      projectId: null,
      title: `System analysis · ${days === 1 ? 'last day' : `last ${days} days`}`,
      taskInstructions: systemAnalysisGuide(this.memory.enabled),
      analysisSystem: { runs, digest: JSON.stringify(digest) },
    });
    try {
      await this.chats.sendMessage(
        run.id,
        systemAnalysisBrief({ days, threads: runs.length }),
        [],
      );
    } catch (error) {
      await this.chats.delete(run.id).catch(() => undefined);
      throw error;
    }
    this.events.publishChanged(run.id);
    // As it reads after the brief: the copy taken above is `pending`, and a pending run shows no Stop.
    return (await this.chats.findSystemAnalysis(run.id)) ?? run;
  }

  private buildFresh(
    days: number,
    maxThreads: number,
    regathered: KeptBuild | null,
  ): KeptBuild {
    const gathered =
      regathered?.gathered ?? this.digests.gather(systemPeriodOf(days));
    const folded = gathered.then((gathering) =>
      this.digests.fold(gathering, maxThreads),
    );
    const scope = folded.then(({ digest }): SystemAnalysisScope => ({
      period: digest.period,
      totals: structuredClone(digest.totals),
      threads: structuredClone(digest.threads),
      maxThreads,
    }));
    const entry: KeptBuild = {
      readingId: regathered?.readingId ?? randomUUID(),
      maxThreads,
      at: regathered?.at ?? Date.now(),
      gathered,
      scope,
      answering: true,
      folded,
    };
    const answered = () => {
      entry.answering = false;
      if (regathered === null) {
        entry.at = Date.now();
      }
    };
    scope.then(answered, answered);
    this.dropStale();
    this.kept.set(days, entry);
    folded.catch(() => {
      if (this.kept.get(days) === entry) {
        this.kept.delete(days);
      }
    });
    return entry;
  }

  private dropStale(): void {
    for (const [days, build] of this.kept) {
      if (!build.answering && Date.now() - build.at >= SYSTEM_DIGEST_REUSE_MS) {
        this.kept.delete(days);
      }
    }
  }

  /** The scope read's build for the same `days` while it is fresh, taken so no second start reads it; a build that fails is made again. */
  private takeBuild(days: number, maxThreads: number): Promise<DigestBuild> {
    const kept = this.kept.get(days);
    this.kept.delete(days);
    const fresh = () => this.digests.build(systemPeriodOf(days), maxThreads);
    return kept !== undefined &&
      kept.maxThreads === maxThreads &&
      Date.now() - kept.at < SYSTEM_DIGEST_REUSE_MS
      ? kept.folded.then((folded) => this.digests.complete(folded)).catch(fresh)
      : fresh();
  }

  async list(page: {
    limit: number;
    before?: string;
  }): Promise<SystemAnalysisList> {
    const listed = await this.chats.listSystemAnalyses({
      limit: page.limit + 1,
      ...(page.before === undefined ? {} : { before: new Date(page.before) }),
    });
    const shown = listed.slice(0, page.limit);
    const analyses: SystemAnalysisRow[] = [];
    const costs = await this.costsOf(shown.map(({ run }) => run.id));
    for (const { run, wire } of shown) {
      analyses.push(
        rowOf(
          run,
          wire,
          await this.ledger.rowsOfChat(run.id, this.em.fork()),
          costs.get(run.id) ?? null,
        ),
      );
    }
    return {
      analyses,
      next:
        listed.length > page.limit
          ? (shown.at(-1)?.wire.createdAt ?? null)
          : null,
    };
  }

  private async costsOf(
    runIds: readonly string[],
  ): Promise<Map<string, number>> {
    const costs = new Map<string, number>();
    for (const { runId, costUsd } of await this.usage.rowsByRuns(
      runIds,
      this.em.fork(),
    )) {
      if (costUsd !== null) {
        costs.set(runId, (costs.get(runId) ?? 0) + costUsd);
      }
    }
    return costs;
  }
}

/** The digest frozen on a system analysis, or null when it does not read. */
export function systemDigestOf(
  run: Pick<Run, 'analysisDigest'>,
): SystemDigest | null {
  if (run.analysisDigest === null) {
    return null;
  }
  try {
    const parsed = SystemDigestSchema.safeParse(JSON.parse(run.analysisDigest));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function rowOf(
  run: Run,
  wire: RunWire,
  items: readonly TeamRecommendationRow[],
  costUsd: number | null,
): SystemAnalysisRow {
  const digest = systemDigestOf(run);
  const newestCard = items.reduce(
    (max, item) => Math.max(max, item.cardSeq),
    -1,
  );
  const card = items.filter((item) => item.cardSeq === newestCard);
  const filed = card.filter(
    (item) =>
      item.applyAction === 'filed' ||
      item.applyAction === 'start_requested' ||
      item.applyAction === 'started',
  ).length;
  const started = card.filter((item) => item.applyAction === 'started').length;
  const applied = card.filter(
    (item) => item.outcome === 'applied' && item.applyAction === null,
  ).length;
  const failed = card.filter((item) => item.outcome === 'failed').length;
  return {
    run: wire,
    period: digest?.period ?? null,
    threadsRead: digest?.threads.length ?? 0,
    proposals: card.length,
    status: statusOf(run, card, { filed, started, failed }),
    filed,
    started,
    applied,
    failed,
    costUsd,
  };
}

function statusOf(
  run: Pick<Run, 'status'>,
  card: readonly TeamRecommendationRow[],
  counts: { filed: number; started: number; failed: number },
): SystemAnalysisStatus {
  if (run.status === 'running' || run.status === 'pending') {
    return 'running';
  }
  if (card.some((item) => item.applyAction === 'kept')) {
    return 'kept';
  }
  if (counts.started > 0) {
    return 'started';
  }
  if (counts.filed > 0) {
    return 'filed';
  }
  if (counts.failed > 0 || (card.length === 0 && run.status === 'failed')) {
    return 'failed';
  }
  if (card.length === 0) {
    return run.status === 'cancelled' ? 'stopped' : 'empty';
  }
  return card.some((item) => item.selectedAt !== null) ? 'applied' : 'waiting';
}
