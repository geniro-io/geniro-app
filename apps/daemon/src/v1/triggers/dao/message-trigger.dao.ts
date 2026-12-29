import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { MessageTrigger } from '../entity/message-trigger.entity';
import type { TriggerSource } from '../triggers.types';

@Injectable()
export class MessageTriggerDao extends BaseDao<MessageTrigger> {
  constructor(em: EntityManager) {
    super(em, MessageTrigger);
  }

  load(id: string, em: EntityManager): Promise<MessageTrigger | null> {
    return this.getRepo(em).findOne({ id });
  }

  list(): Promise<MessageTrigger[]> {
    return this.getRepo(this.em.fork()).find(
      {},
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  forPlace(
    source: TriggerSource,
    place: string,
  ): Promise<MessageTrigger | null> {
    return this.getRepo(this.em.fork()).findOne(
      { source, place },
      { disableIdentityMap: true },
    );
  }

  removeOfProject(projectId: string): Promise<number> {
    return this.getRepo(this.em.fork()).nativeDelete({ projectId });
  }

  removeOfSource(source: TriggerSource): Promise<number> {
    return this.getRepo(this.em.fork()).nativeDelete({ source });
  }

  async remove(id: string): Promise<boolean> {
    return (await this.getRepo(this.em.fork()).nativeDelete({ id })) === 1;
  }
}
