import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { MachineStartRecord } from '../entity/machine-start.entity';

@Injectable()
export class MachineStartDao extends BaseDao<MachineStartRecord> {
  constructor(em: EntityManager) {
    super(em, MachineStartRecord);
  }

  unfound(): Promise<MachineStartRecord[]> {
    return this.getAll(
      { found: false },
      { orderBy: { createdAt: 'asc' } },
      this.em.fork(),
    );
  }

  read(runId: string): Promise<MachineStartRecord | null> {
    return this.getById(runId, this.em.fork());
  }

  /** The start this card never heard of. */
  ofCard(taskId: string): Promise<MachineStartRecord | null> {
    return this.getOne(
      { taskId },
      { orderBy: { createdAt: 'desc' } },
      this.em.fork(),
    );
  }

  async markFound(runId: string): Promise<void> {
    await this.updateById(runId, { found: true }, this.em.fork());
  }

  /** Counts from this ask when the chat was asked for before. */
  async save(
    start: Pick<
      MachineStartRecord,
      'id' | 'machineId' | 'taskId' | 'worker' | 'mac' | 'source' | 'unattended'
    >,
  ): Promise<void> {
    const now = new Date();
    await this.em.fork().upsert(MachineStartRecord, {
      ...start,
      found: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  async forget(runId: string): Promise<void> {
    await this.hardDelete({ id: runId }, this.em.fork());
  }
}
