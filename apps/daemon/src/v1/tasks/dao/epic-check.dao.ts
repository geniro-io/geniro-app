import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { EpicCheck } from '../entity/epic-check.entity';

@Injectable()
export class EpicCheckDao extends BaseDao<EpicCheck> {
  constructor(em: EntityManager) {
    super(em, EpicCheck);
  }

  /** The newest check of each of these epics. */
  async latestOf(
    epicIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<ReadonlyMap<string, EpicCheck>> {
    if (epicIds.length === 0) {
      return new Map();
    }
    const rows = await this.getAll(
      { epicId: { $in: [...epicIds] } },
      { orderBy: { createdAt: 'asc' } },
      txEm,
    );
    return new Map(rows.map((row) => [row.epicId, row]));
  }

  async runningOn(
    runId: string,
    txEm?: EntityManager,
  ): Promise<EpicCheck | null> {
    return this.getOne({ runId, state: 'running' }, {}, txEm);
  }

  async listQueued(txEm?: EntityManager): Promise<EpicCheck[]> {
    return this.getAll(
      { state: 'queued' },
      { orderBy: { createdAt: 'asc' } },
      txEm,
    );
  }

  async listRunning(txEm?: EntityManager): Promise<EpicCheck[]> {
    return this.getAll({ state: 'running' }, {}, txEm);
  }
}
