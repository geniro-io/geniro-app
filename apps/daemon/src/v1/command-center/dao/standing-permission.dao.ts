import type { FindOptions } from '@mikro-orm/core';
import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import type { PermissionEnd } from '../command-center.types';
import { StandingPermission } from '../entity/standing-permission.entity';

const STANDS = { endedAt: null } as const;
/** Stands, and nobody asked for its end. */
const ALLOWS = { ...STANDS, endAskedAt: null } as const;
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

  async create(
    fields: Pick<
      StandingPermission,
      | 'groupId'
      | 'managerRunId'
      | 'threadRunId'
      | 'handle'
      | 'words'
      | 'wordsRowId'
      | 'expiresAt'
    >,
  ): Promise<StandingPermission> {
    const em = this.em.fork();
    const row = this.getRepo(em).create(fields, { partial: true });
    await em.flush();
    return row;
  }

  /** What stands at `now`, oldest first: of these threads, or of every one. */
  listStanding(
    now: Date,
    of: { threadRunIds?: readonly string[]; managerRunId?: string } = {},
  ): Promise<StandingPermission[]> {
    return this.getRepo(this.em.fork()).find(
      {
        ...STANDS,
        expiresAt: { $gt: now },
        ...(of.threadRunIds === undefined
          ? {}
          : { threadRunId: { $in: [...of.threadRunIds] } }),
        ...(of.managerRunId === undefined
          ? {}
          : { managerRunId: of.managerRunId }),
      },
      OLDEST_FIRST,
    );
  }

  async allows(id: string): Promise<boolean> {
    return (await this.count({ id, ...ALLOWS }, this.em.fork())) > 0;
  }

  /** The newest permission of each of these threads: the one that stands, or the last one the user lost to an end at `endedSince` or later. */
  async newestOf(
    threadRunIds: readonly string[],
    endedSince: Date,
  ): Promise<Map<string, StandingPermission>> {
    const rows = await this.getRepo(this.em.fork()).find(
      {
        threadRunId: { $in: [...threadRunIds] },
        $or: [
          STANDS,
          { endedBy: { $in: ['user', 'time'] }, endedAt: { $gte: endedSince } },
        ],
      },
      OLDEST_FIRST,
    );
    return new Map(rows.map((row) => [row.threadRunId, row]));
  }

  listUnended(): Promise<StandingPermission[]> {
    return this.getRepo(this.em.fork()).find(STANDS, OLDEST_FIRST);
  }

  /** The ends their threads were not told of yet, oldest first: of these threads, or of every one. */
  listOwedEnds(
    threadRunIds?: readonly string[],
  ): Promise<StandingPermission[]> {
    return this.getRepo(this.em.fork()).find(
      {
        ...STANDS,
        endAskedAt: { $ne: null },
        ...(threadRunIds === undefined
          ? {}
          : { threadRunId: { $in: [...threadRunIds] } }),
      },
      OLDEST_FIRST,
    );
  }

  /** What ran out by `now` and was told to nobody yet. */
  listRunOut(now: Date): Promise<StandingPermission[]> {
    return this.getRepo(this.em.fork()).find(
      { ...ALLOWS, expiresAt: { $lte: now } },
      OLDEST_FIRST,
    );
  }

  async nextExpiry(): Promise<Date | null> {
    return (
      (
        await this.getRepo(this.em.fork()).findOne(
          { ...ALLOWS },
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

  /** The first to ask says since when and why. */
  async askEnd(id: string, by: PermissionEnd, at: Date): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { id, ...ALLOWS },
      { endAskedBy: by, endAskedAt: at },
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
        { id, ...STANDS },
        { endedBy, endedAt },
      )) > 0
    );
  }

  /** All but an end its thread is still to be told of. */
  async deleteOf(runId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({
      $or: [
        { managerRunId: runId, endedAt: { $ne: null } },
        { threadRunId: runId },
      ],
    });
  }
}
