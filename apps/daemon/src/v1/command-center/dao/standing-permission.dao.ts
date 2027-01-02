import type { FilterQuery, FindOptions } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import type { PermissionEnd } from '../command-center.types';
import { StandingPermission } from '../entity/standing-permission.entity';

const OPEN = { endedAt: null } as const;
/** Arrived, and nobody asked for its end. */
const STANDS = { ...OPEN, endAskedAt: null, unconfirmed: false } as const;
const OLDEST_FIRST: FindOptions<StandingPermission> = {
  orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  disableIdentityMap: true,
};

/** `standing_permissions` — the threads the user let go on without them. */
@Injectable()
export class StandingPermissionDao extends BaseDao<StandingPermission> {
  constructor(em: EntityManager) {
    super(em, StandingPermission);
  }

  /** Given later than any other of its thread, whatever the clock did: the thread takes them in that order. */
  async give(
    fields: Pick<
      StandingPermission,
      | 'groupId'
      | 'managerRunId'
      | 'threadRunId'
      | 'handle'
      | 'words'
      | 'wordsRowId'
      | 'expiresAt'
      | 'machineId'
      | 'machineName'
    >,
  ): Promise<StandingPermission> {
    return this.em.fork().transactional(async (em) => {
      const last = (
        await this.find({ threadRunId: fields.threadRunId }, em)
      ).at(-1);
      return this.create(
        {
          ...fields,
          unconfirmed: true,
          createdAt: new Date(
            Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1),
          ),
        },
        em,
      );
    });
  }

  /** What is not over, oldest first, with what is not confirmed and what is asked to end. */
  listOpen(
    of: { threadRunIds?: readonly string[]; managerRunId?: string } = {},
  ): Promise<StandingPermission[]> {
    return this.find({
      ...OPEN,
      ...(of.threadRunIds === undefined
        ? {}
        : { threadRunId: { $in: [...of.threadRunIds] } }),
      ...(of.managerRunId === undefined
        ? {}
        : { managerRunId: of.managerRunId }),
    });
  }

  async stands(id: string): Promise<boolean> {
    return (await this.count({ id, ...STANDS }, this.em.fork())) > 0;
  }

  /** What is not over of these threads, and what the user lost there to an end at `endedSince` or later. */
  listOf(
    threadRunIds: readonly string[],
    endedSince: Date,
  ): Promise<StandingPermission[]> {
    return this.find({
      threadRunId: { $in: [...threadRunIds] },
      $or: [
        OPEN,
        { endedBy: { $in: ['user', 'time'] }, endedAt: { $gte: endedSince } },
      ],
    });
  }

  /** What ran out by `now`. */
  listRunOut(now: Date): Promise<StandingPermission[]> {
    return this.find({ ...OPEN, expiresAt: { $lte: now } });
  }

  /** When the next runs out; one that did and waits for its end to be heard is passed over. */
  async nextExpiry(now: Date): Promise<Date | null> {
    return (
      (
        await this.getRepo(this.em.fork()).findOne(
          { ...OPEN, $or: [{ endAskedAt: null }, { expiresAt: { $gt: now } }] },
          { orderBy: { expiresAt: 'asc' }, disableIdentityMap: true },
        )
      )?.expiresAt ?? null
    );
  }

  /** Whether the user took back a permission these words had given. */
  async takenBack(wordsRowId: string): Promise<boolean> {
    return (
      (await this.count(
        { wordsRowId, $or: [{ endedBy: 'user' }, { endAskedBy: 'user' }] },
        this.em.fork(),
      )) > 0
    );
  }

  /** Its thread has it: false when it is over already. What was given there before is replaced. */
  async confirm({
    id,
    threadRunId,
    createdAt,
  }: Pick<
    StandingPermission,
    'id' | 'threadRunId' | 'createdAt'
  >): Promise<boolean> {
    return this.em.fork().transactional(async (em) => {
      const repo = this.getRepo(em);
      await repo.nativeUpdate(
        { threadRunId, createdAt: { $lt: createdAt }, ...OPEN },
        { endedBy: 'replaced', endedAt: new Date() },
      );
      return (
        (await repo.nativeUpdate({ id, ...OPEN }, { unconfirmed: false })) > 0
      );
    });
  }

  /** It and what was given to its thread before it are to end. The first to ask says since when and why. */
  async askEnd(
    {
      threadRunId,
      createdAt,
    }: Pick<StandingPermission, 'threadRunId' | 'createdAt'>,
    by: PermissionEnd,
  ): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      {
        threadRunId,
        createdAt: { $lte: createdAt },
        ...OPEN,
        endAskedAt: null,
      },
      { endAskedBy: by, endAskedAt: new Date() },
    );
  }

  /** False when it was over already. */
  async end(
    id: string,
    endedBy: PermissionEnd,
    endedAt: Date,
  ): Promise<boolean> {
    return (
      (await this.getRepo(this.em.fork()).nativeUpdate(
        { id, ...OPEN },
        { endedBy, endedAt },
      )) > 0
    );
  }

  /** One after it, which nobody confirmed, ran out: it may have replaced these. */
  async doubtBefore({
    threadRunId,
    createdAt,
  }: Pick<StandingPermission, 'threadRunId' | 'createdAt'>): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { threadRunId, createdAt: { $lt: createdAt }, ...OPEN },
      { unconfirmed: true },
    );
  }

  /** All of a deleted manager or thread but what its thread, on another machine, is still to be told. */
  async deleteGone(runId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({
      $or: [
        { managerRunId: runId, endedAt: { $ne: null } },
        { threadRunId: runId, endedAt: { $ne: null } },
        { threadRunId: runId, machineId: null },
      ],
    });
  }

  private find(
    where: FilterQuery<StandingPermission>,
    em = this.em.fork(),
  ): Promise<StandingPermission[]> {
    return this.getRepo(em).find(where, OLDEST_FIRST);
  }
}
