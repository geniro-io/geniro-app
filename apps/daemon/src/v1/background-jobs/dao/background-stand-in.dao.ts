import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { BackgroundStandInRow } from '../entity/background-stand-in.entity';

@Injectable()
export class BackgroundStandInDao extends BaseDao<BackgroundStandInRow> {
  constructor(em: EntityManager) {
    super(em, BackgroundStandInRow);
  }

  listAll(txEm: EntityManager): Promise<BackgroundStandInRow[]> {
    return this.getRepo(txEm).find(
      {},
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  async put(
    row: Pick<
      BackgroundStandInRow,
      'id' | 'agentKind' | 'configDir' | 'choice' | 'until'
    >,
    txEm: EntityManager,
  ): Promise<void> {
    await this.getRepo(txEm).upsert(
      Object.assign(new BackgroundStandInRow(), row),
    );
  }

  async drop(ids: readonly string[], txEm: EntityManager): Promise<void> {
    await this.getRepo(txEm).nativeDelete({ id: { $in: [...ids] } });
  }
}
