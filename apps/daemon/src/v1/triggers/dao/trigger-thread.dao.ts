import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { TriggerCard } from '../entity/trigger-card.entity';
import {
  TriggerMessage,
  type TriggerMessageState,
} from '../entity/trigger-message.entity';
import type { TriggerOwner } from '../entity/trigger-owner.entity';
import { TriggerThread } from '../entity/trigger-thread.entity';
import type {
  TriggerSource,
  TriggerThreadRef,
  WrittenMessage,
} from '../triggers.types';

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

  linked(source?: TriggerSource): Promise<TriggerThread[]> {
    return this.getRepo(this.em.fork()).find(
      { runId: { $ne: null }, ...(source === undefined ? {} : { source }) },
      { disableIdentityMap: true },
    );
  }

  /** False when the conversation is gone. */
  async change(
    id: string,
    fields: Partial<
      Pick<
        TriggerThread,
        | 'runId'
        | 'cwd'
        | 'askedHere'
        | 'repliedSeq'
        | 'privateSeq'
        | 'state'
        | 'progressMessageId'
        | 'progressFrom'
        | 'stoppedBy'
        | 'readTo'
      >
    >,
  ): Promise<boolean> {
    return (
      (await this.getRepo(this.em.fork()).nativeUpdate({ id }, fields)) === 1
    );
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
    fields: Partial<
      Pick<TriggerMessage, 'reason' | 'approvedAt' | 'runId' | 'asked'>
    > = {},
  ): Promise<boolean> {
    return (
      (await this.em
        .fork()
        .nativeUpdate(
          TriggerMessage,
          { id, state: from },
          { ...fields, state, updatedAt: new Date() },
        )) === 1
    );
  }

  /** The messages whose mark can still change. */
  markable(threadId: string): Promise<TriggerMessage[]> {
    return this.em.fork().find(
      TriggerMessage,
      {
        threadId,
        state: { $ne: 'stale' },
        $or: [{ mark: null }, { mark: 'seen' }],
      },
      { orderBy: { sentAt: 'asc', id: 'asc' }, disableIdentityMap: true },
    );
  }

  async setMark(id: string, mark: TriggerMessage['mark']): Promise<void> {
    await this.em.fork().nativeUpdate(TriggerMessage, { id }, { mark });
  }

  /** Drop what waits in a conversation, for its chat or for its sender's word: its owner stopped it. */
  dropWaiting(threadId: string): Promise<TriggerMessage[]> {
    return this.em.fork().transactional(async (em) => {
      const waiting = await em.find(
        TriggerMessage,
        { threadId, state: { $in: ['queued', 'stale'] } },
        { disableIdentityMap: true },
      );
      await em.nativeUpdate(
        TriggerMessage,
        { id: { $in: waiting.map(({ id }) => id) } },
        { state: 'skipped', updatedAt: new Date() },
      );
      return waiting;
    });
  }

  /** What its start is handed out with, once. */
  async handOut(
    id: string,
    place: Pick<TriggerMessage, 'projectId' | 'folder'>,
  ): Promise<void> {
    await this.em.fork().nativeUpdate(TriggerMessage, { id }, place);
  }

  /** False when it no longer waits for its sender's word. */
  async markAsked(id: string, askedIn: string): Promise<boolean> {
    return (
      (await this.em
        .fork()
        .nativeUpdate(
          TriggerMessage,
          { id, state: 'stale' },
          { asked: true, askedIn },
        )) === 1
    );
  }

  /** What of a conversation was said at the source: its messages, and by request each card shown there, true when answered there. */
  async saidHere(
    threadId: string,
  ): Promise<{ messages: TriggerMessage[]; cards: Map<string, boolean> }> {
    const em = this.em.fork();
    const [messages, cards] = await Promise.all([
      em.find(TriggerMessage, { threadId }),
      em.find(TriggerCard, { threadId }),
    ]);
    return {
      messages,
      cards: new Map(
        cards.map(({ requestId, answeredHere }) => [requestId, answeredHere]),
      ),
    };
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

  cardOf(runId: string, requestId: string): Promise<TriggerCard | null> {
    return this.em
      .fork()
      .findOne(TriggerCard, { runId, requestId }, { disableIdentityMap: true });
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

  async cardWritten(
    id: string,
    { messageId, at }: WrittenMessage,
  ): Promise<void> {
    await this.em
      .fork()
      .nativeUpdate(TriggerCard, { id }, { messageId, writtenAt: at });
  }

  /** A request that waits after all: its card is written again, under the same id. */
  async reopenCard(id: string): Promise<void> {
    await this.em.fork().nativeUpdate(
      TriggerCard,
      { id },
      {
        open: true,
        answeredHere: false,
        messageId: null,
        writtenAt: null,
      },
    );
  }

  async closeCard(id: string, answeredHere: boolean): Promise<void> {
    await this.em
      .fork()
      .nativeUpdate(TriggerCard, { id }, { open: false, answeredHere });
  }

  /** A reply was given to its question: the two are noted together, so it is never sent as a message as well. */
  settleAnswer(cardId: string, messageId: string): Promise<void> {
    return this.em.fork().transactional(async (em) => {
      await em.nativeUpdate(
        TriggerCard,
        { id: cardId },
        { open: false, answeredHere: true },
      );
      await em.nativeUpdate(
        TriggerMessage,
        { id: messageId },
        { state: 'delivered' },
      );
    });
  }

  async forgetRun(runId: string): Promise<void> {
    await this.forget({ runId });
  }

  /** `heir` becomes the owner in the same step: neither is ever saved without the other. */
  async forgetSource(
    source: TriggerSource,
    heir: TriggerOwner | null = null,
  ): Promise<void> {
    await this.forget({ source }, heir);
  }

  private forget(
    where: { runId: string } | { source: TriggerSource },
    heir: TriggerOwner | null = null,
  ): Promise<void> {
    return this.em.fork().transactional(async (em) => {
      const threads = await em.find(TriggerThread, where, { fields: ['id'] });
      const threadId = { $in: threads.map(({ id }) => id) };
      await em.nativeDelete(TriggerMessage, { threadId });
      await em.nativeDelete(TriggerCard, { threadId });
      await em.nativeDelete(TriggerThread, { id: threadId });
      if (heir !== null) {
        await em.upsert(heir);
      }
    });
  }
}
