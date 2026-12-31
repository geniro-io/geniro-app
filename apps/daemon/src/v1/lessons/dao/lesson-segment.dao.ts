import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { LessonSegment } from '../entity/lesson-segment.entity';
import type { LessonSegmentStatus } from '../lessons.types';

/** A stretch a reflection or its check is working on now. */
export const RUNNING_SEGMENT_STATUSES: readonly LessonSegmentStatus[] = [
  'reflecting',
  'checking',
];

@Injectable()
export class LessonSegmentDao extends BaseDao<LessonSegment> {
  constructor(em: EntityManager) {
    super(em, LessonSegment);
  }

  /** The segment a reflection was started on. */
  ofReflection(
    reflectionRunId: string,
    txEm?: EntityManager,
  ): Promise<LessonSegment | null> {
    return this.getRepo(txEm).findOne(
      { reflectionRunId },
      { disableIdentityMap: true },
    );
  }

  /** The segment a second-model check was started on. */
  ofCheck(
    checkRunId: string,
    txEm?: EntityManager,
  ): Promise<LessonSegment | null> {
    return this.getRepo(txEm).findOne(
      { checkRunId },
      { disableIdentityMap: true },
    );
  }

  /** A thread's stretch waiting in the queue; a thread has at most one, and a later close extends it. */
  queuedOf(runId: string, txEm?: EntityManager): Promise<LessonSegment | null> {
    return this.getRepo(txEm).findOne(
      { runId, status: 'queued' },
      { orderBy: { closedAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** Every queued stretch, oldest closed first — the order the runner takes them in. */
  listQueued(txEm?: EntityManager): Promise<LessonSegment[]> {
    return this.getRepo(txEm).find(
      { status: 'queued' },
      { orderBy: { closedAt: 'asc' }, disableIdentityMap: true },
    );
  }

  /** Segments by status, newest closed first; every run's, or one run's. */
  listByStatus(
    statuses: readonly LessonSegmentStatus[],
    runId: string | null,
    txEm?: EntityManager,
  ): Promise<LessonSegment[]> {
    return this.getRepo(txEm).find(
      {
        status: { $in: [...statuses] },
        ...(runId === null ? {} : { runId }),
      },
      { orderBy: { closedAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** Up to `limit` segments in these statuses closed no later than `notAfter`, newest first. */
  page(
    statuses: readonly LessonSegmentStatus[],
    notAfter: Date | null,
    limit: number,
    txEm?: EntityManager,
  ): Promise<LessonSegment[]> {
    return this.getRepo(txEm).find(
      {
        status: { $in: [...statuses] },
        ...(notAfter === null ? {} : { closedAt: { $lte: notAfter } }),
      },
      {
        orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
        limit,
        disableIdentityMap: true,
      },
    );
  }

  /** The newest segments a reflection finished on, filing lessons or none. */
  listFinished(limit: number, txEm?: EntityManager): Promise<LessonSegment[]> {
    return this.getRepo(txEm).find(
      {
        status: { $in: ['reflected', 'empty'] },
        reflectionRunId: { $ne: null },
      },
      {
        orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
        limit,
        disableIdentityMap: true,
      },
    );
  }

  /** Stretches in one of these statuses last changed since a moment, newest first. */
  listChangedSince(
    statuses: readonly LessonSegmentStatus[],
    since: Date,
    txEm?: EntityManager,
  ): Promise<LessonSegment[]> {
    return this.getRepo(txEm).find(
      { status: { $in: [...statuses] }, updatedAt: { $gte: since } },
      { orderBy: { updatedAt: 'desc' }, disableIdentityMap: true },
    );
  }

  /** Write these fields only while the stretch still stands as it was read; false once it moved on. */
  async updateWhile(
    id: string,
    stands: Pick<LessonSegment, 'status' | 'checkRunId'>,
    fields: Partial<LessonSegment>,
    txEm?: EntityManager,
  ): Promise<boolean> {
    return (
      (await this.getRepo(txEm).nativeUpdate(
        { id, status: stands.status, checkRunId: stands.checkRunId },
        { ...fields, updatedAt: new Date() },
      )) > 0
    );
  }

  /** Free every stretch in this status that waits for an account, and forget what was picked for it; how many. */
  release(
    status: Extract<LessonSegmentStatus, 'queued' | 'checking'>,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.getRepo(txEm).nativeUpdate(
      { status, waitsFor: { $ne: null }, leaseUntil: { $ne: null } },
      {
        leaseUntil: null,
        runsOn: null,
        failReason: null,
        updatedAt: new Date(),
      },
    );
  }

  /** Drop every segment of the runs a teardown deletes. */
  async deleteOfRuns(
    runIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<void> {
    if (runIds.length === 0) {
      return;
    }
    await this.getRepo(txEm).nativeDelete({ runId: { $in: [...runIds] } });
  }
}
