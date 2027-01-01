import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import type { PermissionEnd } from '../command-center.types';
import { StandingPermission } from '../entity/standing-permission.entity';

const STANDS = { endedAt: null } as const;

/** `standing_permissions` — what the user allowed each thread ahead of time. */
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
      | 'words'
      | 'wordsRowId'
      | 'allows'
      | 'expiresAt'
    >,
  ): Promise<StandingPermission> {
    const em = this.em.fork();
    const row = this.getRepo(em).create(
      { ...fields, answers: '[]' },
      { partial: true },
    );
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
      {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        disableIdentityMap: true,
      },
    );
  }

  /** What these threads were allowed until `since` or later, ended ones included. */
  listAllowedSince(
    threadRunIds: readonly string[],
    since: Date,
  ): Promise<StandingPermission[]> {
    return this.getRepo(this.em.fork()).find(
      { threadRunId: { $in: [...threadRunIds] }, expiresAt: { $gte: since } },
      {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        disableIdentityMap: true,
      },
    );
  }

  /** Whether the user took back a permission these words had given. */
  async takenBack(wordsRowId: string): Promise<boolean> {
    return (
      (await this.count({ wordsRowId, endedBy: 'user' }, this.em.fork())) > 0
    );
  }

  async end(
    ids: readonly string[],
    endedBy: PermissionEnd,
    endedAt: Date,
  ): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate(
      { id: { $in: [...ids] }, ...STANDS },
      { endedBy, endedAt },
    );
  }

  async writeAnswers(id: string, answers: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate({ id }, { answers });
  }

  async answersOf(id: string): Promise<string | null> {
    return (
      (
        await this.getRepo(this.em.fork()).findOne(
          { id },
          { disableIdentityMap: true },
        )
      )?.answers ?? null
    );
  }

  async deleteOf(runId: string): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({
      $or: [{ managerRunId: runId }, { threadRunId: runId }],
    });
  }
}
