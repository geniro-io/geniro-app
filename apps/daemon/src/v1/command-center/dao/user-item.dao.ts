import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import type { UserItemAuthor } from '../command-center.types';
import { UserItem } from '../entity/user-item.entity';

/** `user_items` — the user's own list, the open items and the ones ticked off. */
@Injectable()
export class UserItemDao extends BaseDao<UserItem> {
  constructor(em: EntityManager) {
    super(em, UserItem);
  }

  /** The open items, oldest first, of one author only when given. */
  async open(createdBy?: UserItemAuthor): Promise<UserItem[]> {
    return this.getRepo(this.em.fork()).find(
      { doneAt: null, ...(createdBy === undefined ? {} : { createdBy }) },
      { orderBy: { createdAt: 'asc', id: 'asc' }, disableIdentityMap: true },
    );
  }

  /** The items of one thread, or of none, a new item may repeat: every open one, and those the user ticked off since `since`. */
  async repeatable(
    runId: string | null,
    since: Date,
    txEm: EntityManager,
  ): Promise<UserItem[]> {
    return this.getRepo(txEm).find(
      {
        runId,
        $or: [{ doneAt: null }, { doneBy: 'user', doneAt: { $gte: since } }],
      },
      { orderBy: { createdAt: 'asc', id: 'asc' } },
    );
  }
}
