import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { overLimit } from '../../../utils/over-limit';
import { redactSecrets } from '../../diagnostics/utils/redact';
import { MachineAnswerLost } from '../../machines/services/machine-client.service';
import type { Run } from '../../runs/entity/run.entity';
import type { ThreadMessage } from '../../runs/entity/thread-message.entity';
import {
  type HostWakeOwner,
  type PermissionOver,
  SINGLE_AGENT_NODE,
  type ThreadContact,
  type ThreadMessageReason,
  type ThreadMessageReply,
  type ThreadMessageRowEntry,
  type ThreadPermission,
  type WaitingMessageWire,
} from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { ThreadMessageDao } from '../dao/thread-message.dao';
import { KeyedChain } from '../utils/keyed-chain';
import { isProjectChat } from '../utils/project-chat';
import {
  MANAGER_TITLE,
  PERMISSION_ENDED_TEXT,
  permissionPrompt,
  THREAD_INBOX_MAX_WAITING,
  THREAD_MESSAGE_MAX_CHARS,
  THREAD_MESSAGE_REPEAT_WINDOW_MS,
  THREAD_MESSAGES_PER_MINUTE,
  THREAD_MESSAGES_TURN_MAX_CHARS,
  threadMessageExcerpt,
  threadMessageNotDeliveredNote,
  threadMessageNotDeliveredSentence,
  UNTITLED_THREAD,
  withoutEndedReturns,
} from '../utils/thread-message-text';
import { isMessageableThread } from '../utils/thread-runs';
import { AgentEventBus } from './agent-events.bus';
import { AgentSessionRegistry } from './agent-session.registry';
import { hostWakeSessionKey } from './host-wake.bus';
import { RunNoticeWriter } from './run-notice.writer';

const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;
const TAKEN_HOLD_MS = 2 * MINUTE_MS;

export interface ThreadMessageDraft {
  from: HostWakeOwner;
  fromMember: string | null;
  /** Its title, for a sender another Geniro runs. */
  fromTitle?: string;
  /** It passes on the user's own words. */
  forUser?: boolean;
  toRunId: string;
  text: string;
  /** Until when the first reply from the receiver may wake the sender past its budgets. */
  replyCreditUntil?: Date | null;
  /** What the user allowed the receiver: then the message is theirs, and no limit on how often an agent writes holds it. */
  permission?: ThreadPermission;
}

/**
 * The mailbox between threads: what may be sent, what waits, and what a turn
 * takes. Every row is written before anything is told about it, so a message
 * survives a restart. Routing it — joined, woken or left waiting — is
 * `ThreadDeliveryService`'s; this service sits in `v1/agents` because the chat
 * service drains and cancels here.
 *
 * Accepting is serialized per thread, so the limits hold under racing senders.
 */
@Injectable()
export class ThreadInboxService {
  private readonly logger = new Logger(ThreadInboxService.name);
  private readonly accepting = new KeyedChain();
  /**
   * When a turn's prompt took a message that is still waiting: it flips only
   * once the turn is known to have started, and until then Remove could no
   * longer keep it from the agent. Timed, so a turn that never started frees it.
   */
  private readonly takenAt = new Map<string, number>();
  private tellStarted: (runId: string) => void = () => undefined;
  /** Messages read with what they allow, which the agent has not been given yet. */
  private readonly underWay = new Set<string>();
  /** Messages whose permission ended: none gives it any more, however long ago it was read. */
  private readonly over = new Set<string>();
  /** The permission a question of the thread is about to be given back with. */
  private readonly returning = new Map<string, string>();
  /** What a question may still be given back with, by {@link returnKey}; one of an earlier launch is put here at boot. */
  private readonly returnable = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly messages: ThreadMessageDao,
    private readonly runDao: RunDao,
    private readonly bus: AgentEventBus,
    private readonly sessions: AgentSessionRegistry,
    private readonly notices: RunNoticeWriter,
  ) {
    this.sessions.readTextThrough((runId, text) => this.textGiven(runId, text));
  }

  /** Boot, before any turn: what the threads here may still do. */
  async restoreReturnable(): Promise<void> {
    for (const { row, permission, isEnd } of await this.permissionsOf(null)) {
      if (!isEnd) {
        this.returnable.add(returnKey(row.toRunId, permission));
      }
    }
  }

  /**
   * `text` as the thread's agent is given it in this tick, however long ago it
   * was written: a question is given back in it only while the permission
   * stands.
   */
  textGiven(runId: string, text: string): string {
    return withoutEndedReturns(
      text,
      (permission) =>
        this.returnable.has(returnKey(runId, permission)) &&
        Date.parse(permission.until) > Date.now(),
    );
  }

  /** Whether `answer` gives a question back with a permission that is over: the question is the user's again. */
  returnEnded(runId: string, answer: string): boolean {
    return this.textGiven(runId, answer) !== answer;
  }

  /**
   * The mailbox of a thread on another machine is there; what was sent to it is
   * kept here too, so its reply is awaited, quoted and let into a project's
   * chat as for a thread of this Geniro. It never waits here, so no turn takes it.
   */
  async sendElsewhere<Answer>(
    draft: ThreadMessageDraft,
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    const em = this.em.fork();
    // Written first: the reply may come before the send is answered.
    const row = await this.messages.create(
      {
        // What the thread may do is kept where it runs, and nowhere else.
        ...(await this.rowOf({ ...draft, permission: undefined }, em, false)),
        status: 'delivered',
        deliveredAt: new Date(),
      },
      em,
    );
    try {
      const answer = await send();
      this.announceSent(row);
      return answer;
    } catch (error) {
      // The thread may have it all the same.
      if (error instanceof MachineAnswerLost) {
        this.announceSent(row);
      } else {
        await this.messages.hardDeleteById(row.id, em);
      }
      throw error;
    }
  }

  /** Refuses with a code the sender reads, or writes the row. */
  accept(draft: ThreadMessageDraft): Promise<ThreadMessage> {
    return this.accepting.run(draft.toRunId, () => this.acceptNow(draft));
  }

  private async acceptNow(draft: ThreadMessageDraft): Promise<ThreadMessage> {
    const em = this.em.fork();
    const taken =
      draft.permission === undefined
        ? null
        : await this.takenAlready(draft.toRunId, draft.permission, em);
    if (taken !== null) {
      return taken;
    }
    const fromRunId = draft.from.runId;
    if (draft.toRunId === fromRunId) {
      throw new BadRequestException(
        'SAME_THREAD',
        'this is your own thread — a message goes to another one',
      );
    }
    const target = await this.runDao.getById(draft.toRunId, em);
    if (
      target === null ||
      !(
        isMessageableThread(target) || (await this.repliesTo(target, draft, em))
      )
    ) {
      throw new NotFoundException(
        'THREAD_NOT_FOUND',
        `no thread ${draft.toRunId} — list_threads names the ones you can reach`,
      );
    }
    if (target.archivedAt !== null) {
      throw new BadRequestException(
        'THREAD_ARCHIVED',
        'that thread is archived',
      );
    }
    if (draft.text.trim().length === 0) {
      throw new BadRequestException('MESSAGE_EMPTY', 'the message is empty');
    }
    if (draft.text.length > THREAD_MESSAGE_MAX_CHARS) {
      throw new BadRequestException(
        'MESSAGE_TOO_LONG',
        `${overLimit('the message', draft.text.length, THREAD_MESSAGE_MAX_CHARS)}. Say it shorter.`,
      );
    }
    const text = redactSecrets(draft.text);
    const now = Date.now();
    const recent =
      draft.permission === undefined
        ? await this.messages.sentSince(
            fromRunId,
            draft.toRunId,
            new Date(now - THREAD_MESSAGE_REPEAT_WINDOW_MS),
            em,
          )
        : [];
    if (recent.some((message) => message.text === text)) {
      throw new BadRequestException(
        'REPEATED_MESSAGE',
        'you sent that thread the same text a few minutes ago',
      );
    }
    const lastMinute = recent.filter(
      (message) => message.createdAt.getTime() >= now - MINUTE_MS,
    );
    if (lastMinute.length >= THREAD_MESSAGES_PER_MINUTE) {
      throw new BadRequestException(
        'TOO_MANY_MESSAGES',
        `at most ${THREAD_MESSAGES_PER_MINUTE} messages a minute to one thread — put the rest into one message`,
      );
    }
    if (
      (await this.messages.countWaiting(draft.toRunId, em)) >=
      THREAD_INBOX_MAX_WAITING
    ) {
      throw new BadRequestException(
        'INBOX_FULL',
        `that thread already has ${THREAD_INBOX_MAX_WAITING} messages waiting`,
      );
    }
    const fields = await this.rowOf(draft, em, target.home === null);
    const row = await em.transactional(async (tx) => {
      if (draft.permission !== undefined) {
        await this.messages.dropUnreadPermissions(draft.toRunId, tx);
      }
      return this.messages.create(fields, tx);
    });
    this.bus.publishThreadMessagesChanged(draft.toRunId);
    this.announceSent(row);
    return row;
  }

  private async rowOf(
    draft: ThreadMessageDraft,
    em: EntityManager,
    isTargetHere: boolean,
  ): Promise<Partial<ThreadMessage>> {
    const sender = await this.runDao.getById(draft.from.runId, em);
    return {
      // A chat of another Geniro's asks that one for its threads, this sender among them.
      fromElsewhere: isTargetHere && sender === null,
      fromRunId: draft.from.runId,
      fromTitle: sender?.commandCenter
        ? MANAGER_TITLE
        : redactSecrets(sender?.title ?? draft.fromTitle ?? UNTITLED_THREAD),
      forUser: draft.forUser === true,
      fromMember: draft.fromMember,
      fromSessionKey: hostWakeSessionKey(draft.from),
      toRunId: draft.toRunId,
      text: redactSecrets(draft.text),
      wake: true,
      replyCreditUntil: draft.replyCreditUntil ?? null,
      permission:
        draft.permission === undefined
          ? null
          : JSON.stringify(draft.permission),
    };
  }

  private announceSent(row: ThreadMessage): void {
    this.bus.publishThreadMessageSent({
      messageId: row.id,
      fromRunId: row.fromRunId,
      toRunId: row.toRunId,
      at: row.createdAt,
      expectsReply: row.replyCreditUntil !== null,
    });
  }

  /**
   * The message that gave this permission, when the thread has it: asked again
   * after the answer was lost. A Geniro's permissions are taken in the order it
   * gave them, so one that comes late is refused: it was ended, or a later one
   * stands or stood in its place.
   */
  private async takenAlready(
    toRunId: string,
    permission: ThreadPermission,
    em: EntityManager,
  ): Promise<ThreadMessage | null> {
    const heard = (await this.permissionsOf(toRunId, em)).filter((one) =>
      isSameGiver(one.permission, permission),
    );
    const held = heard.find(
      (one) => !one.isEnd && givenAt(one.permission) === givenAt(permission),
    );
    if (held !== undefined) {
      return held.row;
    }
    if (heard.some((one) => givenAt(one.permission) >= givenAt(permission))) {
      throw new ConflictException(
        'PERMISSION_OVER',
        'what the user allowed here was ended or replaced before this came',
      );
    }
    return null;
  }

  private async permissionsOf(
    toRunId: string | null,
    em?: EntityManager,
  ): Promise<KeptPermission[]> {
    return (await this.messages.listPermissions(toRunId, em)).map((row) => ({
      row,
      permission: JSON.parse(row.permission!) as ThreadPermission,
      isEnd: row.permissionEnded !== null,
    }));
  }

  /**
   * What its giver allowed this thread is over, up to this permission, with
   * whatever it had replaced. The word of it is kept whether or not the
   * permission had come, so that one still on its way is refused. `word` is what
   * the thread is owed, null when it never knew.
   */
  endPermission(
    toRunId: string,
    {
      managerRunId,
      permission,
      ended,
    }: {
      managerRunId: string;
      permission: ThreadPermission;
      ended: PermissionOver;
    },
  ): Promise<{ endedAt: string; word: ThreadMessage | null }> {
    let ending: string[] = [];
    let unreturned: string[] = [];
    const end = () =>
      this.em.fork().transactional(async (em) => {
        const kept = await this.permissionsOf(toRunId, em);
        const held = kept.filter(({ isEnd }) => !isEnd);
        const isMeant = (one: KeptPermission): boolean =>
          isSameGiver(one.permission, permission) &&
          givenAt(one.permission) <= givenAt(permission);
        const last = held.findLast(isMeant);
        const over = held.filter(
          (one) =>
            isMeant(one) ||
            (last !== undefined &&
              !isSameGiver(one.permission, permission) &&
              one.row.createdAt <= last.row.createdAt),
        );
        const before = kept.find(
          (one) =>
            one.isEnd &&
            isSameGiver(one.permission, permission) &&
            givenAt(one.permission) >= givenAt(permission),
        );
        if (over.length === 0 && before?.permission.endedAt !== undefined) {
          return { endedAt: before.permission.endedAt, word: null };
        }
        const endedAt =
          ended === 'time' ? permission.until : new Date().toISOString();
        // In one tick with what follows it here and in {@link handOver}: what
        // was given by now is owed the word, and nothing is given after.
        const isKnown =
          over.length === held.length &&
          over.some(
            ({ row }) =>
              (row.status === 'delivered' || row.permissionRead) &&
              !this.underWay.has(row.id),
          );
        ending = over.map(({ row }) => row.id);
        for (const id of ending) {
          this.over.add(id);
        }
        unreturned = over
          .map(({ permission: one }) => returnKey(toRunId, one))
          .filter((key) => this.returnable.delete(key));
        await this.messages.dropPermissions(ending, em);
        const word = await this.messages.create(
          {
            ...(await this.endOf(toRunId, managerRunId, em)),
            text: PERMISSION_ENDED_TEXT[ended],
            status: isKnown ? 'waiting' : 'cancelled',
            permission: JSON.stringify({
              ...permission,
              words: last?.permission.words ?? permission.words,
              endedAt,
            }),
            permissionEnded: ended,
          },
          em,
        );
        return { endedAt, word: isKnown ? word : null };
      });
    return this.accepting.run(toRunId, () =>
      end().catch((error: unknown) => {
        for (const id of ending) {
          this.over.delete(id);
        }
        for (const key of unreturned) {
          this.returnable.add(key);
        }
        throw error;
      }),
    );
  }

  /**
   * What the agent is given of these messages. Call it in the tick that gives
   * it, with nothing awaited between: an end falls before it, and the
   * permission is not in what this answers, or after it, and the thread is owed
   * the word.
   */
  handOver(
    messages: readonly ThreadMessageRowEntry[],
  ): ThreadMessageRowEntry[] {
    return messages.map((message) => {
      this.underWay.delete(message.id);
      if (!this.over.has(message.id)) {
        return message;
      }
      const { permission: _ended, ...rest } = message;
      return rest;
    });
  }

  /** {@link handOver} of what {@link permissionReminder} answered, as the agent reads it. */
  handOverReminder(reminder: ThreadMessageRowEntry | null): string | null {
    const [given] = reminder === null ? [] : this.handOver([reminder]);
    return given?.permission === undefined
      ? null
      : permissionPrompt(given.permission);
  }

  /** {@link handOver} for the question {@link permissionRead} announced: false when what it was to be given back with is over. */
  returnsQuestion(toRunId: string): boolean {
    const id = this.returning.get(toRunId);
    if (id === undefined || this.over.has(id)) {
      return false;
    }
    this.underWay.delete(id);
    return true;
  }

  /** Read and not given yet, unless the thread knew of it before. */
  private noteUnderWay(rows: readonly ThreadMessage[]): void {
    for (const row of rows) {
      if (row.permission && !row.permissionEnded && !row.permissionRead) {
        this.underWay.add(row.id);
      }
    }
  }

  /** Whether the thread has this permission. One it does not have is not taken later either. */
  permissionHeld(
    toRunId: string,
    managerRunId: string,
    permission: ThreadPermission,
  ): Promise<boolean> {
    return this.accepting.run(toRunId, async () => {
      const em = this.em.fork();
      try {
        if ((await this.takenAlready(toRunId, permission, em)) !== null) {
          return true;
        }
      } catch (error) {
        if (error instanceof ConflictException) {
          return false;
        }
        throw error;
      }
      await this.messages.create(
        {
          ...(await this.endOf(toRunId, managerRunId, em)),
          text: PERMISSION_ENDED_TEXT.user,
          status: 'cancelled',
          permission: JSON.stringify({
            ...permission,
            endedAt: new Date().toISOString(),
          }),
          permissionEnded: 'user',
        },
        em,
      );
      return false;
    });
  }

  private async endOf(
    toRunId: string,
    managerRunId: string,
    em: EntityManager,
  ): Promise<Partial<ThreadMessage>> {
    return {
      toRunId,
      fromRunId: managerRunId,
      // The manager that gave it may run in another Geniro.
      fromElsewhere: (await this.runDao.getById(managerRunId, em)) === null,
      fromTitle: MANAGER_TITLE,
      fromMember: null,
      fromSessionKey: hostWakeSessionKey({
        target: 'chat',
        runId: managerRunId,
        memberId: SINGLE_AGENT_NODE,
        conversationId: null,
        caller: SINGLE_AGENT_NODE,
      }),
      wake: true,
    };
  }

  /** The thread is about to read what it may do in a question given back to it, ahead of the message. */
  permissionRead(toRunId: string): Promise<void> {
    return this.accepting.run(toRunId, async () => {
      const held = (await this.permissionsOf(toRunId)).filter(
        ({ isEnd }) => !isEnd,
      );
      const waiting = held
        .map(({ row }) => row)
        .filter(({ status }) => status === 'waiting');
      await this.messages.markPermissionRead(
        toRunId,
        waiting.map(({ id }) => id),
      );
      this.noteUnderWay(waiting);
      const last = held.at(-1);
      if (last === undefined) {
        this.returning.delete(toRunId);
      } else {
        this.returning.set(toRunId, last.row.id);
      }
      for (const { permission } of held) {
        this.returnable.add(returnKey(toRunId, permission));
      }
    });
  }

  /** What threads here may do, the newest of each of them that `which` takes. */
  async heldPermissions(
    which: (permission: ThreadPermission) => boolean,
  ): Promise<
    { runId: string; managerRunId: string; permission: ThreadPermission }[]
  > {
    const held = (await this.permissionsOf(null)).filter(
      ({ isEnd, permission }) => !isEnd && which(permission),
    );
    return [
      ...new Map(
        held.map(({ row, permission }) => [
          `${row.toRunId} ${permission.from ?? ''}`,
          { runId: row.toRunId, managerRunId: row.fromRunId, permission },
        ]),
      ).values(),
    ];
  }

  listWaitingEnds(runId: string): Promise<ThreadMessage[]> {
    return this.messages.listWaitingEnds(runId);
  }

  /**
   * What the user allowed the thread, for a turn that `taken` does not tell it
   * to: a compaction may have dropped the message that did.
   */
  async permissionReminder(
    runId: string,
    taken: readonly ThreadMessageRowEntry[],
  ): Promise<ThreadMessageRowEntry | null> {
    if (taken.some(({ permission }) => permission !== undefined)) {
      return null;
    }
    const row = await this.messages.readPermission(runId);
    const entry = row === null ? null : rowEntryOf(row);
    return entry?.permission === undefined ? null : entry;
  }

  /** Whether a message answers a project's own chat, which takes nothing but replies to what it sent. */
  private async repliesTo(
    target: Run,
    { from }: ThreadMessageDraft,
    em: EntityManager,
  ): Promise<boolean> {
    return (
      isProjectChat(target) &&
      (await this.messages.lastSentBefore(
        target.id,
        from.runId,
        new Date(),
        em,
      )) !== null
    );
  }

  onTurnStarted(listener: (runId: string) => void): void {
    this.tellStarted = listener;
  }

  /** A turn of the thread can be told things now: what ended while it was starting is not in its prompt. */
  turnStarted(runId: string): void {
    this.tellStarted(runId);
  }

  /**
   * What one turn takes, oldest first; past the budget stays waiting. Read in
   * one step with the mark that the thread may know what it allows, so that an
   * end comes before both, or owes the thread the word.
   */
  takeForTurn(
    runId: string,
    txEm?: EntityManager,
  ): Promise<ThreadMessageRowEntry[]> {
    return this.accepting.run(runId, () => this.takeNow(runId, txEm));
  }

  private async takeNow(
    runId: string,
    txEm?: EntityManager,
  ): Promise<ThreadMessageRowEntry[]> {
    const waiting = await this.messages.listWaiting(runId, txEm);
    const now = Date.now();
    const taken: ThreadMessageRowEntry[] = [];
    let chars = 0;
    for (const message of waiting) {
      chars += message.text.length;
      if (chars > THREAD_MESSAGES_TURN_MAX_CHARS) {
        break;
      }
      this.takenAt.set(message.id, now);
      taken.push({
        ...rowEntryOf(message),
        inReplyTo: await this.replyBefore(message, txEm),
      });
    }
    const allowing = taken.filter(({ permission }) => permission !== undefined);
    if (allowing.length > 0) {
      const ids = new Set(allowing.map(({ id }) => id));
      await this.messages.markPermissionRead(runId, [...ids], txEm);
      this.noteUnderWay(waiting.filter(({ id }) => ids.has(id)));
    }
    return taken;
  }

  private async replyBefore(
    message: ThreadMessage,
    txEm?: EntityManager,
  ): Promise<ThreadMessageReply | null> {
    const reply = await this.messages.lastSentBefore(
      message.toRunId,
      message.fromRunId,
      message.createdAt,
      txEm,
    );
    return reply === null
      ? null
      : {
          text: threadMessageExcerpt(reply.text),
          at: reply.createdAt.toISOString(),
        };
  }

  /**
   * Answers the messages as they stand once delivered: a permission may have
   * ended since the caller read them. Under a `deliveryId` they are marked
   * before the turn is given them ({@link handOver}), otherwise after.
   */
  async markDelivered(
    runId: string,
    ids: readonly string[],
    deliveryId: string | null = null,
  ): Promise<ThreadMessage[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.accepting.run(runId, async () => {
      await this.messages.markDelivered(ids, deliveryId, new Date());
      const delivered = await this.messages.listByIds(ids);
      if (deliveryId !== null) {
        this.noteUnderWay(delivered);
      }
      return delivered;
    });
    for (const id of ids) {
      this.takenAt.delete(id);
    }
    this.bus.publishThreadMessagesChanged(runId);
    return rows;
  }

  /**
   * Back to waiting, what a turn was handed and dropped. Answers the delivery
   * ids it took back and their senders; an id it does not know is someone
   * else's delivery.
   */
  async returnDropped(
    deliveryIds: readonly string[],
  ): Promise<{ deliveryIds: string[]; titles: string[] }> {
    const rows =
      deliveryIds.length === 0
        ? []
        : await this.messages.listByDeliveryIds(deliveryIds);
    if (rows.length === 0) {
      return { deliveryIds: [], titles: [] };
    }
    await this.messages.returnToWaiting(rows.map((row) => row.id));
    for (const runId of new Set(rows.map((row) => row.toRunId))) {
      this.bus.publishThreadMessagesChanged(runId);
    }
    return {
      deliveryIds: rows.flatMap((row) =>
        row.deliveryId === null ? [] : [row.deliveryId],
      ),
      titles: [
        ...new Set(
          rows
            .filter((row) => row.permissionEnded === null)
            .map((row) => row.fromTitle),
        ),
      ],
    };
  }

  listOwed(runId: string): Promise<ThreadMessage[]> {
    return this.messages.listOwed(runId);
  }

  owedRunIds(): Promise<string[]> {
    return this.messages.owedRunIds();
  }

  wakesInLastHour(runId: string): Promise<number> {
    return this.messages.sumWakesSince(runId, new Date(Date.now() - HOUR_MS));
  }

  /** Spend the reply credit `managerRunId` holds on `threadRunId`; true when one was live. */
  async spendReplyCredit(
    managerRunId: string,
    threadRunId: string,
  ): Promise<boolean> {
    const spent = await this.messages.spendReplyCredit(
      managerRunId,
      threadRunId,
      new Date(),
    );
    if (spent) {
      this.bus.publishReplyCreditSpent({
        fromRunId: managerRunId,
        toRunId: threadRunId,
      });
    }
    return spent;
  }

  /** Every message to or from `runId` since `since`, oldest first — ends and credit only. */
  contactsOf(runId: string, since: Date): Promise<ThreadContact[]> {
    return this.messages.contactsOf(runId, since);
  }

  /** The threads `fromRunId` still waits on a reply from, by live reply credit. */
  awaitingRepliesFrom(fromRunId: string): Promise<Set<string>> {
    return this.messages.awaitingRepliesFrom(fromRunId, new Date());
  }

  joinsInLastHour(runId: string): Promise<number> {
    return this.messages.countJoinedSince(
      runId,
      new Date(Date.now() - HOUR_MS),
    );
  }

  async markWoken(
    runId: string,
    message: Pick<ThreadMessage, 'id' | 'wakes'>,
  ): Promise<void> {
    await this.messages.markWoken(message.id, message.wakes + 1, new Date());
    this.bus.publishThreadMessagesChanged(runId);
  }

  async setReason(
    runId: string,
    ids: readonly string[],
    reason: ThreadMessageReason | null,
  ): Promise<void> {
    await this.messages.setReason(ids, reason);
    this.bus.publishThreadMessagesChanged(runId);
  }

  async listWaiting(runId: string): Promise<WaitingMessageWire[]> {
    const rows = await this.messages.listWaiting(runId);
    return rows
      .filter((row) => row.permissionEnded === null)
      .map((row) => ({
        id: row.id,
        fromRunId: row.fromRunId,
        fromTitle: row.fromTitle,
        fromMember: row.fromMember,
        text: row.text,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      }));
  }

  /** The waiting message the user asked for now, as it stands. */
  async waitingMessage(
    runId: string,
    messageId: string,
  ): Promise<ThreadMessage> {
    const em = this.em.fork();
    const row = await this.messages.getById(messageId, em);
    if (row === null || row.toRunId !== runId || row.status !== 'waiting') {
      throw new NotFoundException(
        'THREAD_MESSAGE_NOT_FOUND',
        `no message ${messageId} waits in ${runId}`,
      );
    }
    return row;
  }

  /** The user took a waiting message out: its agent never reads it. */
  async remove(runId: string, messageId: string): Promise<void> {
    const em = this.em.fork();
    const row = await this.messages.getById(messageId, em);
    if (row === null || row.toRunId !== runId || row.status !== 'waiting') {
      throw new NotFoundException(
        'THREAD_MESSAGE_NOT_FOUND',
        `no message ${messageId} waits in ${runId}`,
      );
    }
    const takenAt = this.takenAt.get(row.id);
    if (takenAt !== undefined && Date.now() - takenAt < TAKEN_HOLD_MS) {
      throw new ConflictException(
        'THREAD_MESSAGE_TAKEN',
        'a turn starting now has already read this message',
      );
    }
    this.takenAt.delete(row.id);
    await this.messages.cancel([row.id], em);
    this.bus.publishThreadMessagesChanged(runId);
    const target = await this.runDao.getById(runId, em);
    await this.tellSenders(
      runId,
      [row],
      redactSecrets(target?.title ?? UNTITLED_THREAD),
      'removed',
    );
  }

  /** The thread is shelved or going: nothing it holds will be read. */
  async cancelFor(runId: string, why: 'archived' | 'deleted'): Promise<void> {
    const em = this.em.fork();
    // The word that a permission is over outlives an archive: the thread still holds the permission when it is restored.
    const waiting = (await this.messages.listWaiting(runId, em)).filter(
      (row) => row.permissionEnded === null,
    );
    if (waiting.length > 0) {
      await this.messages.cancel(
        waiting.map((row) => row.id),
        em,
      );
      const target = await this.runDao.getById(runId, em);
      await this.tellSenders(
        runId,
        waiting,
        redactSecrets(target?.title ?? UNTITLED_THREAD),
        why,
      );
    }
    if (why === 'deleted') {
      await this.messages.hardDeleteAddressedTo(runId, em);
    }
    if (waiting.length > 0) {
      this.bus.publishThreadMessagesChanged(runId);
    }
  }

  private async tellSenders(
    toRunId: string,
    rows: readonly ThreadMessage[],
    toTitle: string,
    why: 'archived' | 'deleted' | 'removed',
  ): Promise<void> {
    const sentence = threadMessageNotDeliveredSentence(toTitle, why);
    const note = threadMessageNotDeliveredNote(toRunId, why);
    for (const runId of new Set(rows.map((row) => row.fromRunId))) {
      await this.notices.warn(runId, sentence, 'Not delivered');
    }
    for (const key of new Set(rows.map((row) => row.fromSessionKey))) {
      if (!this.sessions.oweKeyNote(key, note)) {
        this.logger.warn(
          `conversation ${key} not told of an undelivered message: the daemon is shutting down`,
        );
      }
    }
  }
}

interface KeptPermission {
  row: ThreadMessage;
  permission: ThreadPermission;
  /** The word that it is over, not what gave it. */
  isEnd: boolean;
}

const returnKey = (
  runId: string,
  permission: Pick<ThreadPermission, 'givenAt'>,
): string => `${runId} ${permission.givenAt}`;

const givenAt = (permission: ThreadPermission): number =>
  Date.parse(permission.givenAt);

/** One kept before its giver was is this Geniro's own, which asks by its id now. */
const isSameGiver = (
  kept: ThreadPermission,
  asked: ThreadPermission,
): boolean => kept.from === undefined || kept.from === asked.from;

function permissionIn(row: ThreadMessage): ThreadPermission | null {
  if (!row.permission) {
    return null;
  }
  const permission = JSON.parse(row.permission) as ThreadPermission;
  if (row.permissionEnded) {
    return {
      ...permission,
      ended: row.permissionEnded,
      endedAt:
        permission.endedAt ??
        (row.permissionEnded === 'time'
          ? permission.until
          : row.createdAt.toISOString()),
    };
  }
  return Date.parse(permission.until) > Date.now() ? permission : null;
}

/** A message as the turn that takes it reads it: a permission that ran out while it waited is not in it. */
export function rowEntryOf(row: ThreadMessage): ThreadMessageRowEntry {
  const permission = permissionIn(row);
  return {
    id: row.id,
    fromRunId: row.fromRunId,
    fromTitle: row.fromTitle,
    fromMember: row.fromMember,
    text: row.text,
    ...(row.fromElsewhere ? { fromElsewhere: true } : {}),
    ...(permission === null ? {} : { permission }),
  };
}
