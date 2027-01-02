import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { HomeCard } from '../entity/home-card.entity';

/** Cards nobody pressed are kept no longer than the chat raises this many more. */
const KEPT_PER_CHAT = 50;

@Injectable()
export class HomeCardDao extends BaseDao<HomeCard> {
  constructor(em: EntityManager) {
    super(em, HomeCard);
  }

  async keep(
    card: Pick<HomeCard, 'id' | 'runId' | 'channel' | 'shown' | 'card'>,
  ): Promise<void> {
    const em = this.em.fork();
    await this.create(card, em);
    const old = await this.getAll(
      { runId: card.runId },
      { orderBy: { createdAt: 'desc' }, offset: KEPT_PER_CHAT, limit: 1_000 },
      em,
    );
    if (old.length > 0) {
      await this.hardDelete({ id: { $in: old.map(({ id }) => id) } }, em);
    }
  }

  /** The newest card that shows this, taken: whoever asks next finds none. */
  async take(
    runId: string,
    channel: string,
    shown: string,
  ): Promise<HomeCard | null> {
    return this.em.fork().transactional(async (em) => {
      const [card] = await this.getAll(
        { runId, channel, shown },
        { orderBy: { createdAt: 'desc' }, limit: 1 },
        em,
      );
      if (card === undefined) {
        return null;
      }
      await this.hardDelete({ runId, channel, shown }, em);
      return card;
    });
  }

  async cardsOf(channel: string): Promise<unknown[]> {
    const rows = await this.getAll({ channel }, {}, this.em.fork());
    return rows.map(({ card }) => JSON.parse(card) as unknown);
  }

  async forget(runId: string): Promise<void> {
    await this.hardDelete({ runId }, this.em.fork());
  }
}
