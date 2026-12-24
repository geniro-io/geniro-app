import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';

import type { AgentFlagWire, AnalysedRun } from '../../agents/chat.types';
import { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { type DigestRunFacts, RunDao } from '../../agents/dao/run.dao';
import {
  agentFlagRunKindOf,
  agentFlagWire,
} from '../../agents/utils/agent-flags';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { failedCallReadings } from '../../agents/utils/failed-call-errors';
import { HOST_MCP_SERVER_NAME } from '../../agents/utils/host-question';
import { idBatches } from '../../agents/utils/id-batches';
import { librarySlugOf } from '../../agents/utils/run-kind';
import { runSnapshotOf } from '../../agents/utils/run-snapshots';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { LessonProposalDao } from '../../lessons/dao/lesson-proposal.dao';
import { foldLessonSignals } from '../../lessons/utils/lesson-signals.fold';
import { MetricLedgerDao } from '../../stats/dao/metric-ledger.dao';
import { ScriptTurnsService } from '../../stats/services/script-turns.service';
import { ToolUsageService } from '../../stats/services/tool-usage.service';
import {
  SYSTEM_DIGEST_PAYLOAD_CANDIDATES,
  type SystemDigest,
} from '../system-analysis.types';
import {
  InstructionSample,
  LESSON_SAMPLE_LIMIT,
  lessonHealth,
} from '../utils/instruction-health';
import {
  type DigestCandidate,
  type DigestFailedCall,
  digestScore,
  digestToolUsage,
  failedToolCallsByKind,
  foldSystemDigest,
  withSystemSlots,
} from '../utils/system-digest.fold';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Failed calls whose result rows one read off the event loop takes in; a result can be large. */
const FAILED_ROWS_PER_READ = 200;

/** Threads whose user messages, approvals and turn ends one read off the event loop takes in. */
const PUSH_BACK_RUNS_PER_READ = 25;

/** Those reads run side by side: each waits for the disk, which answers several at once. */
const PUSH_BACK_READS_ABREAST = 4;

export interface SystemDigestPeriod {
  from: Date;
  to: Date;
  days: number;
}

/** What {@link SystemDigestService.gather} read of a period, ready to be ranked. */
export interface DigestGathering {
  period: SystemDigestPeriod;
  candidates: readonly DigestCandidate[];
  flags: readonly AgentFlagWire[];
  goneRunIds: ReadonlySet<string>;
}

/** A ranked digest whose threads are not pinned at their snapshots yet. */
export interface FoldedDigest {
  period: SystemDigestPeriod;
  digest: SystemDigest;
}

/** A finished digest and the threads it ranks pinned at their snapshots. */
export interface DigestBuild {
  digest: SystemDigest;
  runs: AnalysedRun[];
}

/** The period of the last `days` days, ending now. */
export function systemPeriodOf(
  days: number,
  now = new Date(),
): SystemDigestPeriod {
  return { from: new Date(now.getTime() - days * DAY_MS), to: now, days };
}

/**
 * Builds what a system analysis reads: the period's troubled threads, ranked.
 *
 * better-sqlite3 holds the event loop for every statement, so the ledgers —
 * flags, failed tool calls, outcomes, goals, dropped lessons — are read first
 * in a few indexed statements, and only the best candidates' transcripts are
 * read for corrections and refused approvals. Whatever reads transcript rows
 * runs off the event loop: they lie scattered over the whole file, and on a
 * large profile one thread's can take the disk seconds.
 */
@Injectable()
export class SystemDigestService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly goalDao: GoalDao,
    private readonly flagDao: AgentFlagDao,
    private readonly ledger: MetricLedgerDao,
    private readonly lessonProposals: LessonProposalDao,
    private readonly toolUsage: ToolUsageService,
    private readonly scriptTurns: ScriptTurnsService,
    @Optional() private readonly knowledge?: KnowledgeService,
  ) {}

  /** The digest, and the threads it ranks pinned at their snapshots: what a system analysis reads. */
  async build(
    period: SystemDigestPeriod,
    maxThreads: number,
  ): Promise<DigestBuild> {
    return this.complete(
      await this.fold(await this.gather(period), maxThreads),
    );
  }

  /**
   * What the period's ledgers and transcripts say of each thread active in
   * it, before any is ranked: the part of a build that reads the store, which
   * {@link fold} ranks again under another thread limit without reading it.
   */
  async gather(period: SystemDigestPeriod): Promise<DigestGathering> {
    const em = this.em.fork();
    const window = { since: period.from, until: period.to };
    const [active, flags, failedCalls] = await Promise.all([
      this.runDao.runIdsActiveIn(window, em),
      this.flagDao.inPeriod(period.from, period.to, em),
      this.ledger.failedToolCalls(period.from, period.to, em),
    ]);
    const ids = [
      ...new Set([
        ...active,
        ...flags.map((flag) => flag.runId),
        ...failedCalls.map((call) => call.runId),
      ]),
    ];
    const facts = await this.runDao.digestFactsOf(ids, em);
    const existing = await this.runDao.existingIds(ids, em);
    const goneRunIds = new Set(ids.filter((id) => !existing.has(id)));
    const runIds = facts.map((run) => run.id);
    const [outcomes, goals, dropped] = await Promise.all([
      this.ledger.threadOutcomes({ runIds }, em),
      this.goalDao.statusesOf({ runIds }, em),
      this.lessonProposals.droppedByCheckOf(runIds, em),
    ]);
    const newestOutcome = new Map<string, { seq: number; kind: string }>();
    for (const outcome of outcomes) {
      const held = newestOutcome.get(outcome.runId);
      if (held === undefined || outcome.seq > held.seq) {
        newestOutcome.set(outcome.runId, {
          seq: outcome.seq,
          kind: outcome.kind,
        });
      }
    }
    const unmet = new Map<string, number>();
    for (const goal of goals) {
      if (goal.status === 'not_achieved') {
        unmet.set(goal.runId, (unmet.get(goal.runId) ?? 0) + 1);
      }
    }
    const failedByRun = new Map<string, DigestFailedCall[]>();
    for (const call of failedCalls) {
      const list = failedByRun.get(call.runId) ?? [];
      list.push({
        seq: call.seq,
        tool: call.tool,
        mcpServer: call.mcpServer,
        error: null,
      });
      failedByRun.set(call.runId, list);
    }
    await this.readGeniroErrors(runIds, failedByRun);
    const counted = new Set([...runIds, ...goneRunIds]);
    const wires = flags
      .filter((flag) => counted.has(flag.runId))
      .map(agentFlagWire);
    const candidates = facts.map((run) =>
      this.candidateOf(run, {
        failedTools: failedByRun.get(run.id) ?? [],
        outcome: newestOutcome.get(run.id)?.kind ?? null,
        unmetGoals: unmet.get(run.id) ?? 0,
        analysisRefusals: dropped.get(run.id) ?? 0,
      }),
    );
    await this.readTranscripts(candidates, wires);
    return { period, candidates, flags: wires, goneRunIds };
  }

  /** The gathering ranked under `maxThreads`, with the usage counters: everything a digest says but the threads' snapshots. */
  async fold(
    gathering: DigestGathering,
    maxThreads: number,
  ): Promise<FoldedDigest> {
    const { period } = gathering;
    const digest = await foldSystemDigest({
      period: {
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        days: period.days,
      },
      candidates: gathering.candidates,
      flags: gathering.flags,
      goneRunIds: gathering.goneRunIds,
      maxThreads,
    });
    const usage = digestToolUsage(
      await this.toolUsage.list(),
      period.to.toISOString(),
    );
    digest.toolUsage = usage;
    digest.totals.toolUsage = {
      subjects: usage.subjects,
      calls: usage.calls,
      neverCalled: usage.neverCalled.length,
    };
    return { period, digest };
  }

  /** The folded digest with its threads pinned at their snapshots, the script turns and the instruction health: what a start freezes. */
  async complete({ period, digest }: FoldedDigest): Promise<DigestBuild> {
    const em = this.em.fork();
    digest.scriptTurns = await this.scriptTurns.read(
      period.days,
      period.to.getTime(),
    );
    const runs: AnalysedRun[] = [];
    const health = new InstructionSample(period.from, period.to);
    const yieldIfDue = eventLoopSlicer();
    for (const thread of digest.threads) {
      const snapshot = await runSnapshotOf(
        {
          em: this.em,
          runDao: this.runDao,
          itemDao: this.itemDao,
          captured: (run) => health.add(run),
        },
        thread.runId,
      );
      thread.snapshotSeq = snapshot.snapshotSeq;
      runs.push({ runId: thread.runId, ...snapshot });
      await yieldIfDue();
    }
    digest.instructionHealth = {
      ...health.summary(),
      lessons: lessonHealth(
        await this.lessonProposals.instructionSample(
          period.from,
          period.to,
          LESSON_SAMPLE_LIMIT + 1,
          em,
        ),
      ),
      knowledge: (await this.knowledge?.activitySince(period.from)) ?? null,
    };
    return { digest, runs };
  }

  private candidateOf(
    run: DigestRunFacts,
    ledger: Pick<
      DigestCandidate,
      'failedTools' | 'unmetGoals' | 'analysisRefusals'
    > & { outcome: string | null },
  ): DigestCandidate {
    return {
      runId: run.id,
      title: run.title,
      kind: agentFlagRunKindOf(run),
      teamSlug: librarySlugOf(run.teamId),
      projectId: run.projectId,
      archived: run.archivedAt !== null,
      lastActivityAt: run.updatedAt,
      snapshotSeq: -1,
      failedTools: ledger.failedTools,
      outcome:
        ledger.outcome === 'failed' || ledger.outcome === 'partial'
          ? ledger.outcome
          : null,
      unmetGoals: ledger.unmetGoals,
      refusedApprovals: 0,
      corrections: 0,
      analysisRefusals: ledger.analysisRefusals,
    };
  }

  /**
   * The error text of every failed call of geniro's own tools among `runIds`,
   * read off its result row with the ids that link a script's call to the
   * `execute` that carried its error; the other failures are only counted.
   */
  private async readGeniroErrors(
    runIds: readonly string[],
    failedByRun: ReadonlyMap<string, DigestFailedCall[]>,
  ): Promise<void> {
    const yieldTurn = eventLoopSlicer();
    const chunks = runIds.flatMap((runId) =>
      idBatches(
        (failedByRun.get(runId) ?? []).filter(
          (call) => call.mcpServer === HOST_MCP_SERVER_NAME,
        ),
        FAILED_ROWS_PER_READ,
      ).map((calls) => ({ runId, calls })),
    );
    for (const batch of failedRowReads(chunks)) {
      const rows = await this.itemDao.rowsAtSeqsOfRuns(
        batch.map(({ runId, calls }) => ({
          runId,
          seqs: calls.map((call) => call.seq),
        })),
        this.em.fork(),
      );
      for (const { runId, calls } of batch) {
        const readings = await failedCallReadings(
          { rowsAtSeqs: () => Promise.resolve(rows.get(runId) ?? []) },
          runId,
          calls.map((call) => call.seq),
          Number.MAX_SAFE_INTEGER,
          this.em,
          yieldTurn,
        );
        for (const call of calls) {
          const reading = readings.get(call.seq);
          call.error = reading?.error ?? null;
          call.callId = reading?.callId ?? null;
          call.parentCallId = reading?.parentCallId ?? null;
          call.scriptFailure = reading?.scriptFailure ?? null;
        }
      }
    }
  }

  /**
   * Corrections and refused approvals, read off the transcripts of the
   * candidates the ledgers rank highest — at most
   * {@link SYSTEM_DIGEST_PAYLOAD_CANDIDATES} of geniro's own threads and as many
   * of the user's. The command center dispatches, so its user messages are new
   * requests and count as no correction.
   */
  private async readTranscripts(
    candidates: DigestCandidate[],
    flags: Parameters<typeof foldSystemDigest>[0]['flags'],
  ): Promise<void> {
    const flagCounts = new Map<
      string,
      { work: number; disagreement: number }
    >();
    for (const flag of flags) {
      const counts = flagCounts.get(flag.runId) ?? { work: 0, disagreement: 0 };
      counts[flag.cost] += 1;
      flagCounts.set(flag.runId, counts);
    }
    const ledgerScore = (candidate: DigestCandidate): number =>
      digestScore({
        workFlags: flagCounts.get(candidate.runId)?.work ?? 0,
        disagreementFlags: flagCounts.get(candidate.runId)?.disagreement ?? 0,
        outcome: candidate.outcome,
        unmetGoals: candidate.unmetGoals,
        refusedApprovals: 0,
        corrections: 0,
        analysisRefusals: candidate.analysisRefusals,
        failedToolCalls: candidate.failedTools.length,
        failedToolCallsByKind: failedToolCallsByKind(candidate.failedTools),
      });
    const ranked = candidates
      .map((candidate) => ({ candidate, score: ledgerScore(candidate) }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.candidate.lastActivityAt.getTime() -
            a.candidate.lastActivityAt.getTime() ||
          a.candidate.runId.localeCompare(b.candidate.runId),
      );
    const read = withSystemSlots(ranked, (item) => item.candidate.kind, {
      user: SYSTEM_DIGEST_PAYLOAD_CANDIDATES,
      system: SYSTEM_DIGEST_PAYLOAD_CANDIDATES,
    });
    const yieldTurn = eventLoopSlicer();
    const reads = idBatches(read, PUSH_BACK_RUNS_PER_READ);
    for (const abreast of idBatches(reads, PUSH_BACK_READS_ABREAST)) {
      const answers = await Promise.all(
        abreast.map((batch) =>
          this.itemDao.pushBackRowsOf(
            batch.map(({ candidate }) => candidate.runId),
            this.em.fork(),
          ),
        ),
      );
      const rows = new Map(answers.flatMap((answer) => [...answer]));
      for (const { candidate } of abreast.flat()) {
        const signals = foldLessonSignals(rows.get(candidate.runId) ?? []);
        candidate.corrections =
          candidate.kind === 'command_center'
            ? 0
            : signals.filter((signal) => signal.kind === 'user_correction')
                .length;
        candidate.refusedApprovals = signals.filter(
          (signal) => signal.kind === 'approval_refused',
        ).length;
        await yieldTurn();
      }
    }
  }
}

/** One run's failed calls whose result rows are read together, at most {@link FAILED_ROWS_PER_READ}. */
interface FailedCallChunk {
  runId: string;
  calls: DigestFailedCall[];
}

/** The chunks put together, in order, up to {@link FAILED_ROWS_PER_READ} rows a read. */
function failedRowReads(
  chunks: readonly FailedCallChunk[],
): FailedCallChunk[][] {
  const reads: FailedCallChunk[][] = [];
  let rows = 0;
  for (const chunk of chunks) {
    const open = reads.at(-1);
    if (
      open !== undefined &&
      rows + chunk.calls.length <= FAILED_ROWS_PER_READ
    ) {
      open.push(chunk);
      rows += chunk.calls.length;
    } else {
      reads.push([chunk]);
      rows = chunk.calls.length;
    }
  }
  return reads;
}
