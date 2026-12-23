import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';

import type { ItemKind } from '../../runs/runs.types';
import type {
  HostNotifyOutcome,
  ItemWire,
  RowOrigin,
  UserFlag,
  UserFlagPayload,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { asRecord } from '../utils/json-util';
import { KeyedChain } from '../utils/keyed-chain';
import { originFields } from '../utils/row-origin';
import { readUserFlag, writeUserFlag } from '../utils/user-flag';
import { AgentEventBus } from './agent-events.bus';
import { HostSinkBroker } from './host-sink.broker';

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

/**
 * `notify_user`: the agent with a request for the user raises a flag on
 * its thread — a `user_flag` row, drawn where it was raised, and the run's
 * standing flag (`Run.userFlag`), announced on `run_status` with the message
 * for the system notification. The flag stands, whatever monitors or commands
 * the thread left running, until the user writes to the thread or dismisses
 * its card ({@link clear}). Writes of one run are serialized.
 */
@Injectable()
export class NotifyBroker
  extends HostSinkBroker<NotifySink>
  implements OnModuleInit, OnModuleDestroy
{
  private readonly writes = new KeyedChain();
  private subscription: Subscription | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly bus: AgentEventBus,
  ) {
    super();
  }

  onModuleInit(): void {
    this.subscription = this.bus.all().subscribe(({ runId, item }) => {
      if (isUserMessageToThread(item)) {
        void this.clear(runId);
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
  ): Promise<HostNotifyOutcome> {
    return this.deliver(
      runId,
      memberId,
      'no turn is running that could raise it',
      'raise a flag for the user',
      (sink) =>
        this.writes.run(runId, () =>
          this.raiseNow(runId, memberId, caller, message, sink, origin),
        ),
    );
  }

  /** Lower the run's flag, if one stands (only the one raised at `seq`, when given), and announce it. Never throws. */
  async clear(runId: string, seq?: number): Promise<void> {
    try {
      const cleared = await this.writes.run(runId, async () => {
        const em = this.em.fork();
        if (
          seq !== undefined &&
          readUserFlag(await this.runDao.userFlagOf(runId, em))?.seq !== seq
        ) {
          return false;
        }
        return this.runDao.clearUserFlag(runId, em);
      });
      if (cleared) {
        this.bus.publishRunStatus({ runId, status: null, flag: null });
      }
    } catch (err) {
      this.logger.warn(
        `run ${runId} could not lower its flag: ${err instanceof Error ? err.message : String(err)}`,
      );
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
    const item = await sink.persistItem(memberId, 'user_flag', null, payload);
    const flag: UserFlag = {
      message,
      seq: item.seq,
      at: item.createdAt,
      memberId: item.memberId,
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
    return { status: 'sent', seq: item.seq };
  }
}
