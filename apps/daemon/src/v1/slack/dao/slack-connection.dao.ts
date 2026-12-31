import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { SlackConnection } from '../entity/slack-connection.entity';

@Injectable()
export class SlackConnectionDao extends BaseDao<SlackConnection> {
  constructor(em: EntityManager) {
    super(em, SlackConnection);
  }

  ofProfile(profileId: string): Promise<SlackConnection | null> {
    return this.getRepo(this.em.fork()).findOne(
      { profileId },
      { disableIdentityMap: true },
    );
  }

  async save(row: SlackConnection): Promise<void> {
    await this.em.fork().upsert(row);
  }

  async remove(id: string): Promise<void> {
    await this.em.fork().nativeDelete(SlackConnection, { id });
  }
}
