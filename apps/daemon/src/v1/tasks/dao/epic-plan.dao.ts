import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { EpicPlan } from '../entity/epic-plan.entity';
import type { EpicPlanState } from '../epics.types';

@Injectable()
export class EpicPlanDao extends BaseDao<EpicPlan> {
  constructor(em: EntityManager) {
    super(em, EpicPlan);
  }

  /** Every revision of these epics, oldest first. */
  async listOf(
    epicIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<EpicPlan[]> {
    if (epicIds.length === 0) {
      return [];
    }
    return this.getAll(
      { epicId: { $in: [...epicIds] } },
      { orderBy: { revision: 'asc' } },
      txEm,
    );
  }

  /** Settle a proposal once: false when it was answered or replaced already. */
  async decide(
    id: string,
    state: Exclude<EpicPlanState, 'proposed'>,
    answer: string | null,
    at: Date,
    txEm: EntityManager,
  ): Promise<boolean> {
    const changed = await this.getRepo(txEm).nativeUpdate(
      { id, state: 'proposed', deletedAt: null },
      { state, answer, decidedAt: at, updatedAt: at },
    );
    return changed === 1;
  }
}
