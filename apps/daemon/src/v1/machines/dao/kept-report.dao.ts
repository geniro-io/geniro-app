import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { KeptReport } from '../entity/kept-report.entity';

@Injectable()
export class KeptReportDao extends BaseDao<KeptReport> {
  constructor(em: EntityManager) {
    super(em, KeptReport);
  }

  /** `createdAt` is when it was said. */
  async keep(
    row: Pick<KeptReport, 'id' | 'runId' | 'ask' | 'createdAt'>,
  ): Promise<void> {
    await this.create(row, this.em.fork());
  }

  /** Oldest first. */
  of(runId: string): Promise<KeptReport[]> {
    return this.getAll(
      { runId },
      { orderBy: { createdAt: 'asc' } },
      this.em.fork(),
    );
  }

  async runIds(): Promise<string[]> {
    const rows = await this.getAll({}, {}, this.em.fork());
    return [...new Set(rows.map(({ runId }) => runId))];
  }

  async drop(id: string): Promise<void> {
    await this.hardDelete({ id }, this.em.fork());
  }
}
