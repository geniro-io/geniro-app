import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { TriggerOwner } from '../entity/trigger-owner.entity';
import type { TriggerSource } from '../triggers.types';

@Injectable()
export class TriggerOwnerDao extends BaseDao<TriggerOwner> {
  constructor(em: EntityManager) {
    super(em, TriggerOwner);
  }

  of(source: TriggerSource): Promise<TriggerOwner | null> {
    return this.getRepo(this.em.fork()).findOne(
      { source },
      { disableIdentityMap: true },
    );
  }

  async bind(owner: TriggerOwner): Promise<void> {
    const em = this.em.fork();
    em.persist(owner);
    await em.flush();
  }

  async remove(source: TriggerSource): Promise<void> {
    await this.getRepo(this.em.fork()).nativeDelete({ source });
  }
}
