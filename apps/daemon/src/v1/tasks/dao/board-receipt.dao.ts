import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { BoardReceipt } from '../entity/board-receipt.entity';

@Injectable()
export class BoardReceiptDao extends BaseDao<BoardReceipt> {
  constructor(em: EntityManager) {
    super(em, BoardReceipt);
  }

  read(id: string): Promise<BoardReceipt | null> {
    return this.getById(id, this.em.fork());
  }

  /** A chat asks its next change only once the one before was answered, so its earlier receipts go. */
  async begin(
    receipt: Pick<BoardReceipt, 'id' | 'runId' | 'taskId' | 'before'>,
  ): Promise<BoardReceipt> {
    await this.forget(receipt.runId);
    return this.create(receipt, this.em.fork());
  }

  async finish(id: string, answer: string): Promise<void> {
    await this.updateById(id, { answer }, this.em.fork());
  }

  async forget(runId: string): Promise<void> {
    await this.hardDelete({ runId }, this.em.fork());
  }
}
