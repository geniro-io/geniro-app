import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { SlackCompany } from '../entity/slack-company.entity';
import { SlackCompanyBot } from '../entity/slack-company-bot.entity';

/** The company app of this profile and the bots company apps made for it. */
@Injectable()
export class SlackCompanyDao extends BaseDao<SlackCompanyBot> {
  constructor(em: EntityManager) {
    super(em, SlackCompanyBot);
  }

  botsOf(profileId: string): Promise<SlackCompanyBot[]> {
    return this.getRepo(this.em.fork()).find(
      { profileId },
      { disableIdentityMap: true, orderBy: { createdAt: 'asc' } },
    );
  }

  async saveBot(bot: SlackCompanyBot): Promise<void> {
    await this.em.fork().upsert(bot);
  }

  async removeBot(id: string): Promise<void> {
    await this.em.fork().nativeDelete(SlackCompanyBot, { id });
  }

  async clientIdOf(profileId: string): Promise<string | null> {
    const row = await this.em
      .fork()
      .findOne(SlackCompany, { profileId }, { disableIdentityMap: true });
    return row?.clientId ?? null;
  }

  async saveClientId(profileId: string, clientId: string): Promise<void> {
    await this.em
      .fork()
      .upsert(Object.assign(new SlackCompany(), { profileId, clientId }));
  }
}
