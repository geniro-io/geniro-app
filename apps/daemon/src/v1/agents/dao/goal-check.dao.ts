import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { GoalCheck } from '../../runs/entity/goal-check.entity';

/** `goal_checks` — one row per goal with a check, gone with its run. */
@Injectable()
export class GoalCheckDao extends BaseDao<GoalCheck> {
  constructor(em: EntityManager) {
    super(em, GoalCheck);
  }

  async listByRun(runId: string, txEm?: EntityManager): Promise<GoalCheck[]> {
    return this.getRepo(txEm ?? this.em.fork()).find({ runId });
  }

  /** The runs with a check a stopped daemon left unfinished, undelivered or on a card. */
  async unsettledRunIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      {
        $or: [
          { activity: { $ne: 'none' } },
          { pendingEvidence: { $ne: null } },
        ],
      },
      { fields: ['runId'], disableIdentityMap: true },
    );
    return [...new Set(rows.map((row) => row.runId))];
  }

  /** The runs with a command standing on the user's permission card. */
  async runIdsOnCards(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      { cardRequestId: { $ne: null } },
      { fields: ['runId'], disableIdentityMap: true },
    );
    return [...new Set(rows.map((row) => row.runId))];
  }

  /** Every run a check row names. */
  async runIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      {},
      { fields: ['runId'], disableIdentityMap: true },
    );
    return [...new Set(rows.map((row) => row.runId))];
  }
}
