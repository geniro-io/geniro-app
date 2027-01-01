import { EntityManager, type FilterQuery } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { BaseDao } from '@packages/mikroorm';

import { ThreadMessage } from '../../runs/entity/thread-message.entity';
import type {
  ThreadContact,
  ThreadMessageReason,
  ThreadPermission,
} from '../chat.types';

/** What a turn still owes and a wake may open one for. */
const OWED = {
  status: 'waiting',
  permissionEnded: null,
  $or: [
    { reason: null },
    { reason: 'running_turn' },
    { reason: 'question' },
    { reason: 'sender_opted_out' },
  ],
} satisfies FilterQuery<ThreadMessage>;

/** Carries what the user allowed the thread, not the word that it is over. */
const ALLOWS = {
  permission: { $ne: null },
  permissionEnded: null,
} satisfies FilterQuery<ThreadMessage>;

/** {@link ALLOWS}, and the thread knows it. */
const KNOWN = {
  ...ALLOWS,
  $or: [{ status: 'delivered' }, { permissionRead: true }],
} satisfies FilterQuery<ThreadMessage>;

/** `thread_messages` — the mailbox between threads. */
@Injectable()
export class ThreadMessageDao extends BaseDao<ThreadMessage> {
  constructor(em: EntityManager) {
    super(em, ThreadMessage);
  }

  /** A thread's waiting messages, oldest first. */
  async listWaiting(
    toRunId: string,
    txEm?: EntityManager,
  ): Promise<ThreadMessage[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { toRunId, status: 'waiting' },
      {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        disableIdentityMap: true,
      },
    );
  }

  /** Messages a turn is owed to carry and a wake may still open it for. */
  async listOwed(
    toRunId: string,
    txEm?: EntityManager,
  ): Promise<ThreadMessage[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { toRunId, ...OWED },
      {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        disableIdentityMap: true,
      },
    );
  }

  /** The word that a permission is over, while the thread has not read it. */
  async listWaitingEnds(toRunId: string): Promise<ThreadMessage[]> {
    return this.getRepo(this.em.fork()).find(
      { toRunId, status: 'waiting', permissionEnded: { $ne: null } },
      { orderBy: { createdAt: 'asc' }, disableIdentityMap: true },
    );
  }

  /** The threads holding a message {@link listOwed} would answer. */
  async owedRunIds(txEm?: EntityManager): Promise<string[]> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(OWED, {
      fields: ['toRunId'],
      disableIdentityMap: true,
    });
    return [...new Set(rows.map((row) => row.toRunId))];
  }

  async listByIds(
    ids: readonly string[],
    txEm?: EntityManager,
  ): Promise<ThreadMessage[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { id: { $in: [...ids] } },
      { disableIdentityMap: true },
    );
  }

  async countWaiting(toRunId: string, txEm?: EntityManager): Promise<number> {
    return this.count({ toRunId, status: 'waiting' }, txEm ?? this.em.fork());
  }

  /** What one sender sent one thread since `since`. */
  async sentSince(
    fromRunId: string,
    toRunId: string,
    since: Date,
    txEm?: EntityManager,
  ): Promise<ThreadMessage[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { fromRunId, toRunId, createdAt: { $gte: since } },
      { disableIdentityMap: true },
    );
  }

  async lastSentBefore(
    fromRunId: string,
    toRunId: string,
    before: Date,
    txEm?: EntityManager,
  ): Promise<ThreadMessage | null> {
    return (txEm ?? this.em.fork())
      .createQueryBuilder(ThreadMessage)
      .where({ fromRunId, toRunId, createdAt: { $lt: before } })
      .orderBy({ createdAt: 'desc', id: 'desc' })
      .limit(1)
      .getSingleResult();
  }

  /** Wakes spent on a thread's messages last woken since `since`. */
  async sumWakesSince(
    toRunId: string,
    since: Date,
    txEm?: EntityManager,
  ): Promise<number> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      { toRunId, wokeAt: { $gte: since } },
      { fields: ['wakes'], disableIdentityMap: true },
    );
    return rows.reduce((sum, row) => sum + row.wakes, 0);
  }

  /**
   * Messages joined into a thread's running turns since `since`. Only a join
   * stamps a delivery id, and a dropped join loses it again.
   */
  async countJoinedSince(
    toRunId: string,
    since: Date,
    txEm?: EntityManager,
  ): Promise<number> {
    return this.count(
      {
        toRunId,
        status: 'delivered',
        deliveryId: { $ne: null },
        deliveredAt: { $gte: since },
      },
      txEm ?? this.em.fork(),
    );
  }

  async setReason(
    ids: readonly string[],
    reason: ThreadMessageReason | null,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { id: { $in: [...ids] }, status: 'waiting' },
      { reason },
    );
  }

  async markWoken(
    id: string,
    wakes: number,
    at: Date,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { id },
      { wokeAt: at, wakes, reason: null },
    );
  }

  async markDelivered(
    ids: readonly string[],
    deliveryId: string | null,
    at: Date,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { id: { $in: [...ids] }, status: 'waiting' },
      { status: 'delivered', deliveredAt: at, deliveryId, reason: null },
    );
  }

  /** The delivered rows a dropped delivery named. */
  async listByDeliveryIds(
    deliveryIds: readonly string[],
    txEm?: EntityManager,
  ): Promise<ThreadMessage[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      { deliveryId: { $in: [...deliveryIds] }, status: 'delivered' },
      { disableIdentityMap: true },
    );
  }

  async returnToWaiting(
    ids: readonly string[],
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { id: { $in: [...ids] } },
      {
        status: 'waiting',
        reason: 'running_turn',
        deliveredAt: null,
        deliveryId: null,
      },
    );
  }

  /** No message the thread has not read yet still says what was allowed. */
  async dropUnreadPermissions(
    toRunId: string,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { toRunId, status: 'waiting', permissionRead: false, ...ALLOWS },
      { permission: null },
    );
  }

  /** The thread got what its waiting message allows by another way. */
  async markPermissionRead(toRunId: string): Promise<void> {
    await this.em
      .fork()
      .nativeUpdate(
        ThreadMessage,
        { toRunId, status: 'waiting', ...ALLOWS },
        { permissionRead: true },
      );
  }

  /**
   * No message of the thread says any more what was allowed at `givenAt` or
   * before it. True when the thread knew of it and nothing later stands.
   */
  async dropPermissions(toRunId: string, givenAt: string): Promise<boolean> {
    const em = this.em.fork();
    const allowing = await this.getRepo(em).find(
      { toRunId, ...ALLOWS },
      { disableIdentityMap: true },
    );
    const over = allowing.filter(
      ({ permission }) =>
        Date.parse((JSON.parse(permission!) as ThreadPermission).givenAt) <=
        Date.parse(givenAt),
    );
    await em.nativeUpdate(
      ThreadMessage,
      { id: { $in: over.map(({ id }) => id) } },
      { permission: null },
    );
    return (
      over.length === allowing.length &&
      over.some(
        ({ status, permissionRead }) =>
          status === 'delivered' || permissionRead,
      )
    );
  }

  /** The newest message of each thread that still says what the user allowed it. */
  async listAllowing(): Promise<ThreadMessage[]> {
    const rows = await this.getRepo(this.em.fork()).find(ALLOWS, {
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      disableIdentityMap: true,
    });
    return [...new Map(rows.map((row) => [row.toRunId, row])).values()];
  }

  /** The newest permission the thread knows of, null once it was ended. */
  async readPermission(
    toRunId: string,
    txEm?: EntityManager,
  ): Promise<string | null> {
    const row = await this.getRepo(txEm ?? this.em.fork()).findOne(
      { toRunId, ...KNOWN },
      {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        disableIdentityMap: true,
      },
    );
    return row?.permission ?? null;
  }

  async cancel(ids: readonly string[], txEm?: EntityManager): Promise<void> {
    await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      { id: { $in: [...ids] } },
      { status: 'cancelled', reason: null },
    );
  }

  /**
   * Spend every live reply credit `fromRunId` holds on `toRunId` — rows it
   * sent with a credit that has neither expired nor been spent. Answers
   * whether one was spent; a second reply finds none.
   */
  async spendReplyCredit(
    fromRunId: string,
    toRunId: string,
    at: Date,
    txEm?: EntityManager,
  ): Promise<boolean> {
    const spent = await (txEm ?? this.em.fork()).nativeUpdate(
      ThreadMessage,
      {
        fromRunId,
        toRunId,
        replyCreditUntil: { $gt: at },
        replyCreditSpentAt: null,
      },
      { replyCreditSpentAt: at },
    );
    return spent > 0;
  }

  /** Every message to or from `runId` since `since`, oldest first. */
  async contactsOf(
    runId: string,
    since: Date,
    txEm?: EntityManager,
  ): Promise<ThreadContact[]> {
    return this.getRepo(txEm ?? this.em.fork()).find(
      {
        $or: [{ fromRunId: runId }, { toRunId: runId }],
        createdAt: { $gte: since },
      },
      {
        fields: [
          'id',
          'fromRunId',
          'toRunId',
          'createdAt',
          'replyCreditUntil',
          'replyCreditSpentAt',
        ],
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        disableIdentityMap: true,
      },
    );
  }

  /** The receivers `fromRunId` holds a live reply credit on at `at`. */
  async awaitingRepliesFrom(
    fromRunId: string,
    at: Date,
    txEm?: EntityManager,
  ): Promise<Set<string>> {
    const rows = await this.getRepo(txEm ?? this.em.fork()).find(
      { fromRunId, replyCreditUntil: { $gt: at }, replyCreditSpentAt: null },
      { fields: ['toRunId'], disableIdentityMap: true },
    );
    return new Set(rows.map((row) => row.toRunId));
  }

  /** Every row addressed to a thread being deleted. */
  async hardDeleteAddressedTo(
    toRunId: string,
    txEm?: EntityManager,
  ): Promise<void> {
    await (txEm ?? this.em.fork()).nativeDelete(ThreadMessage, { toRunId });
  }
}
