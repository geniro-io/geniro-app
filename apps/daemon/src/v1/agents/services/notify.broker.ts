import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';

import { MachineActs } from '../../machines/services/machine-acts.service';
import type { ItemKind } from '../../runs/runs.types';
import type {
  AskAction,
  HostNotifyOutcome,
  HostRowWire,
  ItemWire,
  RowOrigin,
  UserFlag,
  UserFlagPayload,
} from '../chat.types';
import { ItemDao } from '../dao/item.dao';
import { RunDao } from '../dao/run.dao';
import { ThreadMessageDao } from '../dao/thread-message.dao';
import { newestAnswerAfter } from '../utils/answered-question';
import { speaksForUser } from '../utils/host-command-center';
import { asRecord } from '../utils/json-util';
import { KeyedChain } from '../utils/keyed-chain';
import { persistItemAndEmit } from '../utils/persist-item';
import { originFields } from '../utils/row-origin';
import { readUserFlag, writeUserFlag } from '../utils/user-flag';
import { AgentEventBus } from './agent-events.bus';
import { HostSinkBroker } from './host-sink.broker';
import { ItemCallIndexService } from './item-call-index.service';
import { ItemSeqAllocator } from './item-seq.allocator';

/** The conversation behind a `notify_user` call. */
export interface NotifyRaiser {
  memberId: string;
  /** Null for the member's own conversation. */
  conversationId: string | null;
  /** The call that conversation is answering right now, if any. */
  callId: string | null;
}

/**
 * One agent's end of `notify_user`, installed by whatever runs it — a chat for
 * its agent, a team pass for its lead: the run's seq-allocating write, and
 * which conversation a caller key is. The same shape as `record_outcome`'s
 * and `milestone`'s sink, so one sink object serves all three.
 */
export interface NotifySink {
  persistItem(
    memberId: string | null,
    kind: ItemKind,
    role: string | null,
    payload: unknown,
  ): Promise<ItemWire>;
  recorder(caller: string): NotifyRaiser;
}

/** Why a flag came down: the user dismissed it, a message answered it, what it was about is over, or an agent raised another. */
export type FlagLoweredBy = 'dismiss' | 'message' | 'resolved' | 'replaced';

export interface LoweredFlag {
  runId: string;
  seq: number;
  by: FlagLoweredBy;
}

/** Whether a row is the user writing to the thread itself — the reading the board's reply-after-outcome takes. */
function isUserMessageToThread(item: ItemWire): boolean {
  if (item.kind !== 'message' || item.role !== 'user') {
    return false;
  }
  if ((item.inCall ?? '') !== '') {
    return false;
  }
  const payload = asRecord(item.payload);
  return (
    payload === null ||
    (payload.parentToolUseId === undefined && payload.callId === undefined)
  );
}

/** The messages from other threads a row says its agent now has; none for any other row. */
function receivedMessageIds(item: ItemWire): string[] {
  const { threadMessages } =
    item.kind === 'system'
      ? ((asRecord(item.payload) ?? {}) as Pick<HostRowWire, 'threadMessages'>)
      : {};
  return (threadMessages ?? [])
    .filter((message) => message.permission?.ended === undefined)
    .map((message) => message.id);
}

/**
 * `notify_user`: the agent with a request for the user raises a flag on
 * its thread — a `user_flag` row, drawn where it was raised, and the run's
 * standing flag (`Run.userFlag`), announced on `run_status` with the message
 * for the system notification. The flag stands, whatever monitors or commands
 * the thread left running, until the user writes to the thread or answers a
 * question of its agents, their answer reaches it through the command center's
 * manager, or they dismiss its card ({@link clear}). Writes of one run are serialized.
 */
@Injectable()
export class NotifyBroker
  extends HostSinkBroker<NotifySink>
  implements OnModuleInit, OnModuleDestroy
{
  private readonly writes = new KeyedChain();
  private subscription: Subscription | null = null;
  private readonly loweredListeners = new Set<(lowered: LoweredFlag) => void>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly bus: AgentEventBus,
    private readonly messages: ThreadMessageDao,
    /** Writes the row of a flag geniro raises itself, and reads the answers. Optional for the positional specs. */
    @Optional() private readonly itemDao?: ItemDao,
    @Optional() private readonly calls?: ItemCallIndexService,
    @Optional() private readonly seqs?: ItemSeqAllocator,
    @Optional() private readonly acts?: MachineActs,
  ) {
    super();
  }

  onModuleInit(): void {
    this.acts?.answers('lowerFlag', async (runId, { seq }) => {
      await this.clear(runId, seq);
      return { lowered: true };
    });
    this.acts?.answers('raiseFlag', async (runId, { message, action }) => ({
      seq: await this.raiseByGeniro(runId, message, {
        action,
        replaces: true,
      }),
    }));
    this.subscription = this.bus.all().subscribe(({ runId, item }) => {
      if (isUserMessageToThread(item)) {
        void this.lower(runId, null, 'message');
        return;
      }
      if (item.kind === 'approval_verdict') {
        void this.clearByAnswer(runId);
        return;
      }
      const messageIds = receivedMessageIds(item);
      if (messageIds.length > 0) {
        void this.clearAnswered(runId, messageIds);
      }
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
  }

  /** Whether this member, speaking in this conversation (null for its own), can raise a flag now — gates the tool listing and every call. */
  canNotify(
    runId: string,
    memberId: string,
    conversationId: string | null,
  ): boolean {
    return this.offers(runId, memberId, conversationId);
  }

  /** Whether this member holds the tool in some conversation or turn, so a refusal can say when it may raise one. */
  holdsSink(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }

  /** Raise the flag and resolve with what happened. Never throws. */
  async notify(
    runId: string,
    memberId: string,
    caller: string,
    message: string,
    origin?: RowOrigin,
    action: AskAction | null = null,
  ): Promise<HostNotifyOutcome> {
    return this.deliver(
      runId,
      memberId,
      'no turn is running that could raise it',
      'raise a flag for the user',
      (sink) =>
        this.writes.run(runId, () =>
          this.raiseNow(runId, memberId, caller, message, action, sink, origin),
        ),
    );
  }

  /** Lower the run's flag, if one stands (only the one raised at `seq`, when given), and announce it. Never throws. */
  async clear(
    runId: string,
    seq?: number,
    by: FlagLoweredBy = 'dismiss',
  ): Promise<void> {
    await this.lower(
      runId,
      seq === undefined ? null : async (flag) => flag?.seq === seq,
      by,
    );
  }

  /** Hear every flag that came down, with why. */
  onLowered(listener: (lowered: LoweredFlag) => void): () => void {
    this.loweredListeners.add(listener);
    return () => {
      this.loweredListeners.delete(listener);
    };
  }

  /**
   * Raise a flag of geniro's own, with no agent behind it. Answers its row's
   * seq, or null when another flag stands (unless `replaces`), or when it could
   * not be written.
   */
  async raiseByGeniro(
    runId: string,
    message: string,
    {
      action = null,
      replaces = false,
    }: { action?: AskAction | null; replaces?: boolean } = {},
  ): Promise<number | null> {
    const { itemDao, calls, seqs } = this;
    if (!itemDao || !calls || !seqs) {
      return null;
    }
    try {
      return await this.writes.run(runId, async () => {
        const em = this.em.fork();
        const standing = readUserFlag(await this.runDao.userFlagOf(runId, em));
        if (standing !== null && !replaces) {
          return null;
        }
        const payload: UserFlagPayload = { message, conversationId: null };
        const item = await persistItemAndEmit(
          { itemDao, bus: this.bus, calls, seqs },
          em,
          {
            runId,
            memberId: null,
            seq: await seqs.reserve(runId),
            kind: 'user_flag',
            role: null,
            payload,
          },
        );
        await this.stand(runId, message, action, item);
        if (standing !== null) {
          this.tellLowered({ runId, seq: standing.seq, by: 'replaced' });
        }
        return item.seq;
      });
    } catch (err) {
      this.logger.warn(
        `run ${runId} could not be flagged for the user: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * The agent received messages from other threads. The command center's
   * manager passes on the user's own words, so they answer the flag that stood
   * when they were sent; one raised since stays.
   */
  private async clearAnswered(
    runId: string,
    messageIds: readonly string[],
  ): Promise<void> {
    await this.lower(
      runId,
      async (flag) => {
        if (flag === null) {
          return false;
        }
        const em = this.em.fork();
        const raisedAt = Date.parse(flag.at);
        for (const message of await this.messages.listByIds(messageIds, em)) {
          const sender = await this.runDao.getById(message.fromRunId, em);
          if (
            (sender === null ? message.forUser : speaksForUser(sender)) &&
            message.createdAt.getTime() >= raisedAt
          ) {
            return true;
          }
        }
        return false;
      },
      'message',
    );
  }

  /** Read off the thread's rows, so an answer given before the flag was raised never lowers it. */
  private async clearByAnswer(runId: string): Promise<void> {
    const { itemDao } = this;
    if (!itemDao) {
      return;
    }
    await this.lower(
      runId,
      async (flag) =>
        flag !== null &&
        (await newestAnswerAfter(itemDao, runId, flag.seq, this.em.fork())) !==
          null,
      'message',
    );
  }

  private async lower(
    runId: string,
    only: ((flag: UserFlag | null) => Promise<boolean>) | null,
    by: FlagLoweredBy,
  ): Promise<void> {
    try {
      const lowered = await this.writes.run(runId, async () => {
        const em = this.em.fork();
        const flag = readUserFlag(await this.runDao.userFlagOf(runId, em));
        if (only !== null && !(await only(flag))) {
          return null;
        }
        return (await this.runDao.clearUserFlag(runId, em))
          ? { seq: flag?.seq ?? null }
          : null;
      });
      if (lowered !== null) {
        this.bus.publishRunStatus({ runId, status: null, flag: null });
        if (lowered.seq !== null) {
          this.tellLowered({ runId, seq: lowered.seq, by });
        }
      }
    } catch (err) {
      this.logger.warn(
        `run ${runId} could not lower its flag: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private tellLowered(lowered: LoweredFlag): void {
    for (const listener of this.loweredListeners) {
      listener(lowered);
    }
  }

  forgetRun(runId: string): void {
    this.writes.forget(runId);
  }

  private async raiseNow(
    runId: string,
    memberId: string,
    caller: string,
    message: string,
    action: AskAction | null,
    sink: NotifySink,
    origin: RowOrigin | undefined,
  ): Promise<HostNotifyOutcome> {
    const raiser = sink.recorder(caller);
    const payload: UserFlagPayload = {
      message,
      nodeId: raiser.memberId,
      conversationId: raiser.conversationId,
      ...(raiser.callId === null ? {} : { callId: raiser.callId }),
      ...originFields(origin),
    };
    const replaced = readUserFlag(
      await this.runDao.userFlagOf(runId, this.em.fork()).catch(() => null),
    );
    const item = await sink.persistItem(memberId, 'user_flag', null, payload);
    await this.stand(runId, message, action, item);
    if (replaced !== null) {
      this.tellLowered({ runId, seq: replaced.seq, by: 'replaced' });
    }
    return { status: 'sent', seq: item.seq };
  }

  private async stand(
    runId: string,
    message: string,
    action: AskAction | null,
    item: ItemWire,
  ): Promise<void> {
    const flag: UserFlag = {
      message,
      seq: item.seq,
      at: item.createdAt,
      memberId: item.memberId,
      action,
    };
    try {
      await this.runDao.updateWithoutActivity(
        runId,
        { userFlag: writeUserFlag(flag) },
        this.em.fork(),
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId} wrote flag ${item.seq} but could not raise it on the run: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.bus.publishRunStatus({ runId, status: null, notify: message, flag });
  }
}
