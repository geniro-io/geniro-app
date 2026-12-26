import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { PullRequestFollow } from '../../runs/entity/pull-request-follow.entity';

/** `pull_request_follows` — what geniro does about each pull request its threads opened. */
@Injectable()
export class PullRequestFollowDao extends BaseDao<PullRequestFollow> {
  constructor(em: EntityManager) {
    super(em, PullRequestFollow);
  }

  async byKeys(
    prKeys: readonly string[],
    txEm?: EntityManager,
  ): Promise<PullRequestFollow[]> {
    return prKeys.length === 0
      ? []
      : this.getRepo(txEm ?? this.em.fork()).find(
          { prKey: { $in: [...prKeys] } },
          { disableIdentityMap: true },
        );
  }

  async byIds(
    ids: readonly string[],
    txEm?: EntityManager,
  ): Promise<PullRequestFollow[]> {
    return ids.length === 0
      ? []
      : this.getRepo(txEm ?? this.em.fork()).find(
          { id: { $in: [...ids] } },
          { disableIdentityMap: true },
        );
  }

  /** The followed pull requests whose news this thread receives. */
  async receivedBy(
    runId: string,
    txEm?: EntityManager,
  ): Promise<PullRequestFollow[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { runId, phase: { $ne: 'ended' } },
      { orderBy: { openedAt: 'asc' }, disableIdentityMap: true },
    );
  }

  /** Every pull request not known to be over, longest unread first. */
  async listOpen(txEm?: EntityManager): Promise<PullRequestFollow[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { phase: { $ne: 'ended' } },
      { orderBy: { nextReadAt: 'asc' }, disableIdentityMap: true },
    );
  }

  async patch(
    id: string,
    data: Partial<PullRequestFollow>,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      PullRequestFollow,
      { id },
      { ...data, updatedAt: new Date() },
    );
  }
}
