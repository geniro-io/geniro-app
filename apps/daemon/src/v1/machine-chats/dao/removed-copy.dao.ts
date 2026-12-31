import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';

import { RemovedCopy } from '../entity/removed-copy.entity';

@Injectable()
export class RemovedCopyDao {
  constructor(private readonly em: EntityManager) {}

  async add(id: string, machineId: string): Promise<void> {
    await this.em.fork().upsert(RemovedCopy, { id, machineId });
  }

  async remove(id: string): Promise<void> {
    await this.em.fork().nativeDelete(RemovedCopy, { id });
  }

  async of(machineId: string): Promise<ReadonlySet<string>> {
    const rows = await this.em.fork().find(RemovedCopy, { machineId });
    return new Set(rows.map(({ id }) => id));
  }
}
