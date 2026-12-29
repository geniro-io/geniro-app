import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { TriggerCard } from '../entity/trigger-card.entity';
import {
  TriggerMessage,
  type TriggerMessageState,
} from '../entity/trigger-message.entity';
import { TriggerThread } from '../entity/trigger-thread.entity';
import type { TriggerSource, TriggerThreadRef } from '../triggers.types';

/** A conversation with its messages and cards: the three are read, moved and removed together. */
@Injectable()
export class TriggerThreadDao extends BaseDao<TriggerThread> {
  constructor(em: EntityManager) {
    super(em, TriggerThread);
  }

  read(id: string): Promise<TriggerThread | null> {
    return this.getRepo(this.em.fork()).findOne(
      { id },
      { disableIdentityMap: true },
    );
  }

  at(
    source: TriggerSource,
    { placeId, rootId }: TriggerThreadRef,
  ): Promise<TriggerThread | null> {
    return this.getRepo(this.em.fork()).findOne(
      { source, placeId, rootId },
      { disableIdentityMap: true },
    );
  }

  linked(): Promise<TriggerThread[]> {
    return this.getRepo(this.em.fork()).find(
      { runId: { $ne: null } },
      { disableIdentityMap: true },
    );
  }

  async change(
    id: string,
    fields: Partial<
      Pick<
        TriggerThread,
        'runId' | 'statusMessageId' | 'following' | 'repliedSeq'
      >
    >,
  ): Promise<void> {
    await this.getRepo(this.em.fork()).nativeUpdate({ id }, fields);
  }

  /** False when this event was kept before. */
  async keep(
    message: TriggerMessage,
    opened: TriggerThread | null,
  ): Promise<boolean> {
    const em = this.em.fork();
    const { externalId } = message;
    if ((await em.count(TriggerMessage, { externalId })) > 0) {
      return false;
    }
    em.persist(opened === null ? [message] : [opened, message]);
    await em.flush();
    return true;
  }

  message(id: string): Promise<TriggerMessage | null> {
    return this.em
      .fork()
      .findOne(TriggerMessage, { id }, { disableIdentityMap: true });
  }

  messagesIn(
    state: TriggerMessageState,
    threadId?: string,
  ): Promise<TriggerMessage[]> {
    return this.em
      .fork()
      .find(
        TriggerMessage,
        { state, ...(threadId === undefined ? {} : { threadId }) },
        { orderBy: { sentAt: 'asc', id: 'asc' }, disableIdentityMap: true },
      );
  }

  /** Move a message on only from the state its caller saw. */
  async move(
    id: string,
    from: TriggerMessageState,
    state: TriggerMessageState,
    reason: string | null = null,
  ): Promise<boolean> {
    return (
      (await this.em
        .fork()
        .nativeUpdate(
          TriggerMessage,
          { id, state: from },
          { state, reason, updatedAt: new Date() },
        )) === 1
    );
  }

  async markAsked(id: string): Promise<void> {
    await this.em.fork().nativeUpdate(TriggerMessage, { id }, { asked: true });
  }

  async addCard(card: TriggerCard): Promise<void> {
    const em = this.em.fork();
    em.persist(card);
    await em.flush();
  }

  card(id: string): Promise<TriggerCard | null> {
    return this.em
      .fork()
      .findOne(TriggerCard, { id }, { disableIdentityMap: true });
  }

  openCards(threadId: string): Promise<TriggerCard[]> {
    return this.em
      .fork()
      .find(
        TriggerCard,
        { threadId, open: true },
        { disableIdentityMap: true },
      );
  }

  async closeCard(id: string): Promise<void> {
    await this.em.fork().nativeUpdate(TriggerCard, { id }, { open: false });
  }

  async forgetRun(runId: string): Promise<void> {
    await this.forget({ runId });
  }

  async forgetSource(source: TriggerSource): Promise<void> {
    await this.forget({ source });
  }

  private forget(
    where: { runId: string } | { source: TriggerSource },
  ): Promise<void> {
    return this.em.fork().transactional(async (em) => {
      const threads = await em.find(TriggerThread, where, { fields: ['id'] });
      const threadId = { $in: threads.map(({ id }) => id) };
      await em.nativeDelete(TriggerMessage, { threadId });
      await em.nativeDelete(TriggerCard, { threadId });
      await em.nativeDelete(TriggerThread, { id: threadId });
    });
  }
}
