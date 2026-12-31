import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { filter, merge, mergeMap, type Observable } from 'rxjs';

import { RunDao } from '../../agents/dao/run.dao';
import type {
  BackgroundAccount,
  BackgroundJob,
  BackgroundJobLessons,
  BackgroundJobSource,
  BackgroundJobStatus,
  BackgroundModelChoice,
} from '../../background-jobs/background-jobs.types';
import { BackgroundJobsRegistry } from '../../background-jobs/services/background-jobs.registry';
import { MemoryService } from '../../memory/services/memory.service';
import { UsageEventBus } from '../../stats/services/usage-events.bus';
import { LessonProposalDao } from '../dao/lesson-proposal.dao';
import {
  LessonSegmentDao,
  RUNNING_SEGMENT_STATUSES,
} from '../dao/lesson-segment.dao';
import type { LessonProposal } from '../entity/lesson-proposal.entity';
import type { LessonSegment } from '../entity/lesson-segment.entity';
import type { LessonSegmentStatus } from '../lessons.types';
import {
  isCheckPending,
  pickedFor,
  type SegmentRunsOn,
  waitOf,
} from '../utils/segment-wait';
import { LessonSpendService } from './lesson-spend.service';
import { LessonsEventBus } from './lessons-events.bus';

const ACTIVE_STATUSES: readonly LessonSegmentStatus[] = [
  'queued',
  ...RUNNING_SEGMENT_STATUSES,
];
const FINISHED_STATUSES: readonly LessonSegmentStatus[] = [
  'reflected',
  'empty',
  'failed',
];

/**
 * Lessons runs as background jobs: every closed stretch but a skipped one,
 * which never ran. A job is the stretch — its reflection and check together —
 * read in one batch per page: titles, ledger rows and the proposals filed.
 */
@Injectable()
export class LessonBackgroundJobSource
  implements BackgroundJobSource, OnModuleInit
{
  readonly kind = 'lessons' as const;

  constructor(
    private readonly em: EntityManager,
    private readonly registry: BackgroundJobsRegistry,
    private readonly segments: LessonSegmentDao,
    private readonly proposals: LessonProposalDao,
    private readonly runDao: RunDao,
    private readonly spending: LessonSpendService,
    private readonly memory: MemoryService,
    private readonly events: LessonsEventBus,
    private readonly usage: UsageEventBus,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  changes(): Observable<unknown> {
    return merge(
      this.events.allChanges(),
      this.usage.all().pipe(
        mergeMap((event) => this.isLessonsRun(event.runId)),
        filter(Boolean),
      ),
    );
  }

  async active(): Promise<BackgroundJob[]> {
    const em = this.em.fork();
    return this.jobsOf(
      await this.segments.listByStatus(ACTIVE_STATUSES, null, em),
      em,
    );
  }

  async finished(page: {
    notAfter: Date | null;
    limit: number;
  }): Promise<BackgroundJob[]> {
    const em = this.em.fork();
    return this.jobsOf(
      await this.segments.page(
        FINISHED_STATUSES,
        page.notAfter,
        page.limit,
        em,
      ),
      em,
    );
  }

  async failedSince(since: Date): Promise<BackgroundJob[]> {
    const em = this.em.fork();
    return this.jobsOf(
      await this.segments.listChangedSince(['failed'], since, em),
      em,
    );
  }

  /**
   * A failed or waiting stretch goes back to the queue with its attempts whole.
   * A thread keeps one queued stretch: when a later archive already queued one,
   * that one, which reads as much and more, takes the pick instead.
   */
  async run(jobId: string, choice: BackgroundModelChoice): Promise<boolean> {
    const em = this.em.fork();
    const segment = await this.segments.getById(
      jobId.slice(`${this.kind}:`.length),
      em,
    );
    if (segment === null) {
      return false;
    }
    const pick = (step: SegmentRunsOn['step']) => ({
      runsOn: JSON.stringify({ step, choice } satisfies SegmentRunsOn),
      leaseUntil: null,
      failReason: null,
    });
    const { status, checkRunId } = segment;
    let done = false;
    if (isCheckPending(segment)) {
      done = await this.segments.updateWhile(
        segment.id,
        segment,
        pick('check'),
        em,
      );
    } else if (status === 'queued' || status === 'failed') {
      const queued =
        status === 'failed'
          ? await this.segments.queuedOf(segment.runId, em)
          : null;
      done = await this.segments.updateWhile(
        (queued ?? segment).id,
        queued ?? { status, checkRunId },
        { ...pick('read'), status: 'queued', attempts: 0 },
        em,
      );
      if (done && queued !== null) {
        await this.segments.updateById(segment.id, { status: 'skipped' }, em);
      }
    }
    if (done) {
      this.events.publishChanged(segment.runId);
    }
    return done;
  }

  private async isLessonsRun(runId: string): Promise<boolean> {
    const run = await this.runDao
      .getById(runId, this.em.fork())
      .catch(() => null);
    return (
      run?.analysisPurpose === 'lessons' ||
      run?.analysisPurpose === 'lessons_check'
    );
  }

  private async jobsOf(
    segments: readonly LessonSegment[],
    em: EntityManager,
  ): Promise<BackgroundJob[]> {
    if (segments.length === 0) {
      return [];
    }
    const titles = await this.runDao.titlesOf(
      segments.map((segment) => segment.runId),
      em,
    );
    const accounts = await this.runDao.accountsOf(
      segments.flatMap(({ reflectionRunId, checkRunId }) =>
        [reflectionRunId, checkRunId].filter((id) => id !== null),
      ),
      em,
    );
    const samples = await this.spending.samplesOf(segments, em);
    const filed = await this.proposals.ofSegments(
      segments.map((segment) => segment.id),
      em,
    );
    const pending = await this.memory.pendingLessonProposals(
      filed.filter((row) => row.status === 'saved').map((row) => row.id),
    );
    const bySegment = new Map<string, LessonProposal[]>();
    for (const row of filed) {
      bySegment.set(row.segmentId, [
        ...(bySegment.get(row.segmentId) ?? []),
        row,
      ]);
    }
    return segments.map((segment) => {
      const sample = samples.get(segment.id);
      const status = jobStatusOf(segment);
      const step = segment.status === 'checking' ? 'check' : 'read';
      const wait = status === 'queued' ? waitOf(segment) : null;
      return {
        id: `lessons:${segment.id}`,
        kind: 'lessons',
        status,
        phase: status === 'running' ? segment.status : null,
        step,
        account:
          status === 'done'
            ? null
            : (wait?.hold.account ??
              (status === 'queued'
                ? accountOf(pickedFor(segment, step))
                : accounts.get(
                    (step === 'check'
                      ? segment.checkRunId
                      : segment.reflectionRunId) ?? '',
                  )) ??
              null),
        wait: wait?.hold ?? null,
        runId: segment.runId,
        title: titles.get(segment.runId) ?? null,
        startedAt: segment.closedAt.toISOString(),
        endedAt:
          status === 'done' || status === 'failed'
            ? segment.updatedAt.toISOString()
            : null,
        model: wait === null ? (sample?.model ?? null) : wait.model,
        costUsd: sample?.usd ?? null,
        durationMs: sample?.durationMs ?? null,
        error: status === 'failed' ? segment.failReason : null,
        lessons:
          status === 'done'
            ? lessonsOf(bySegment.get(segment.id) ?? [], pending)
            : null,
      };
    });
  }
}

function accountOf(
  choice: BackgroundModelChoice | null,
): BackgroundAccount | null {
  return choice === null
    ? null
    : { agentKind: choice.agentKind, configDir: choice.configDir };
}

function jobStatusOf(segment: LessonSegment): BackgroundJobStatus {
  if (isCheckPending(segment)) {
    return 'queued';
  }
  switch (segment.status) {
    case 'queued':
      return 'queued';
    case 'reflecting':
    case 'checking':
      return 'running';
    case 'failed':
      return 'failed';
    default:
      return 'done';
  }
}

function lessonsOf(
  rows: readonly LessonProposal[],
  pending: ReadonlySet<string>,
): BackgroundJobLessons {
  const counts = { saved: 0, waiting: 0, dropped: 0, notSaved: 0 };
  for (const row of rows) {
    if (row.status === 'saved') {
      counts[pending.has(row.id) ? 'waiting' : 'saved'] += 1;
    } else if (
      row.status === 'proposed' ||
      row.status === 'checking' ||
      row.status === 'check_failed'
    ) {
      counts.waiting += 1;
    } else if (
      row.status === 'dropped_by_check' ||
      row.status === 'skipped_duplicate'
    ) {
      counts.dropped += 1;
    } else {
      counts.notSaved += 1;
    }
  }
  return counts;
}
