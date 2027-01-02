import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import type { Subscription } from 'rxjs';

import {
  type PermissionRefusal,
  type ThreadPermission,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { UserQuestionBroker } from '../../agents/services/user-question.broker';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  asksForSecret,
  combinedAnswer,
  storedCardQuestions,
} from '../../agents/utils/card-questions';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import {
  returnedQuestion,
  THREAD_MESSAGE_MAX_CHARS,
  UNTITLED_THREAD,
} from '../../agents/utils/thread-message-text';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { ChatAskOf } from '../../machines/machines.types';
import {
  type ChatAnswers,
  MachineActs,
} from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { MachineRuns } from '../../machines/services/machine-runs.registry';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import {
  PERMISSION_DEFAULT_MS,
  PERMISSION_MAX_MS,
  type PermissionEnd,
  type StandingPermissionWire,
} from '../command-center.types';
import { StandingPermissionDao } from '../dao/standing-permission.dao';
import type { StandingPermission } from '../entity/standing-permission.entity';
import { CommandCenterEventBus } from './command-center-events.bus';

/** The user's message a permission rests on, not given to any thread yet. */
export interface CheckedPermission {
  groupId: string;
  words: string;
  wordsRowId: string;
  until: Date;
  /** How many earlier messages of the turn were too long to go with these words. */
  leftOut: number;
}

export interface RefusedPermission {
  code: PermissionRefusal;
  reason: string;
}

/** One thread's permission, while the message that carries it is sent. */
export interface GivenPermission {
  row: StandingPermission;
  permission: ThreadPermission;
}

/** One that is not in the list here any more, and goes on where it runs. */
const REMOVED_CHAT = 'A chat removed here';
const TIMER_MAX_MS = 2 ** 31 - 1;
/** How long a press waits to hear that its threads were told; the telling goes on. */
const ANSWER_WAIT_MS = 5_000;
const ASK_AGAIN_MS = 30_000;

/**
 * The threads the user let go on without them, in a message they typed to the
 * manager. Geniro vouches for where the words came from, hands each thread the
 * whole message, and keeps the end: what the words allow is the agents' to
 * read, and no question is ever answered here.
 */
@Injectable()
export class StandingPermissionsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(StandingPermissionsService.name);
  private readonly subscriptions: Subscription[] = [];
  private expiry: NodeJS.Timeout | null = null;
  private again: NodeJS.Timeout | null = null;
  /** Given, and the send has not ended: only it knows yet whether they arrive. */
  private readonly onItsWay = new Set<string>();
  private stopListening: (() => void) | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly dao: StandingPermissionDao,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly words: UsersWordsService,
    private readonly approvals: ApprovalRegistry,
    private readonly answers: AnswerImagesService,
    private readonly questions: UserQuestionBroker,
    private readonly delivery: ThreadDeliveryService,
    private readonly agents: AgentEventBus,
    private readonly events: CommandCenterEventBus,
    private readonly notices: RunNoticeWriter,
    private readonly inbox: ThreadInboxService,
    private readonly acts: MachineActs,
    private readonly machines: MachineRuns,
    private readonly links: MachineLinks,
    private readonly profile: ProfileIdentityService,
  ) {
    this.acts.answers('questionReturns', async (runId) => {
      this.questions.forgetRunAnswers(runId);
      await this.inbox.permissionRead(runId);
      return { read: true };
    });
  }

  onModuleInit(): void {
    this.stopListening = this.links.onChanged(() => {
      // What of a machine cannot be told any more reads so at once.
      this.events.publishChanged([], 'permission');
      void this.endRunOut();
    });
    this.links.beforeLeaving((machineId) => this.endOn(machineId));
    this.subscriptions.push(
      this.agents.allChanged().subscribe((runs) => {
        for (const run of runs) {
          if (run.archivedAt !== null) {
            void this.quietly(run.id, async () => {
              await this.close(
                await this.dao.listOpen({ threadRunIds: [run.id] }),
                'archived',
              );
            });
          }
        }
      }),
      this.agents.allDeleted().subscribe((runId) => {
        void this.quietly(runId, () => this.forget(runId));
      }),
    );
  }

  onModuleDestroy(): void {
    this.stopClock();
    clearTimeout(this.again ?? undefined);
    this.stopListening?.();
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
  }

  /**
   * What ran out is over at its time: the Geniro its thread runs on ends it by
   * its own clock. One the user ended waits for that Geniro to say so, unless it
   * can be asked no more. What nobody confirmed may have replaced an earlier one
   * before that, so the earlier is asked about.
   */
  async endRunOut(): Promise<void> {
    await this.quietly('permissions', async () => {
      const over = await this.ended(
        (await this.dao.listRunOut(new Date())).filter(
          (row) => row.endAskedAt === null || this.isOutOfReach(row),
        ),
        ({ expiresAt }) => ({ by: 'time', at: expiresAt }),
      );
      for (const row of over.filter(({ unconfirmed }) => unconfirmed)) {
        await this.dao.doubtBefore(row);
      }
      this.publish(over);
      await this.tellManagers(
        over.filter(({ endAskedBy }) => endAskedBy === null),
        'time',
      );
      await this.tellManagers(
        over.filter(
          ({ endAskedBy }) => endAskedBy === 'user' || endAskedBy === 'removed',
        ),
        'time-unheard',
      );
      await this.waitForNext();
    });
    await this.reconcile();
  }

  /** The user's own message of this turn, and until when what it allows holds. */
  async check(
    managerRunId: string,
    { until }: { until?: string },
  ): Promise<CheckedPermission | RefusedPermission> {
    const said = await this.words.saidWhole(
      managerRunId,
      THREAD_MESSAGE_MAX_CHARS,
    );
    if (said === null) {
      return {
        code: 'NO_USER_MESSAGE',
        reason:
          'The user typed nothing to you in this turn, so there is no message of theirs to give the threads. Ask the user.',
      };
    }
    if (await this.dao.takenBack(said.rowId)) {
      return {
        code: 'TAKEN_BACK',
        reason:
          'The user took back the permission this message gave. Only a new message of theirs gives another.',
      };
    }
    const words = redactSecrets(said.text);
    if (words.length > THREAD_MESSAGE_MAX_CHARS) {
      return {
        code: 'MESSAGE_TOO_LONG',
        reason: `The user's message is longer than the ${THREAD_MESSAGE_MAX_CHARS} characters a thread takes, and Geniro never shortens it. Ask the user to say in a short message what the threads may do.`,
      };
    }
    const now = Date.now();
    const ends = until === undefined ? null : Date.parse(until);
    if (ends !== null && (ends <= now || ends > now + PERMISSION_MAX_MS)) {
      return {
        code: 'BAD_UNTIL',
        reason:
          '`until` must be ahead and at most 7 days away. Leave it out for 12 hours.',
      };
    }
    const same = (await this.dao.listOpen({ managerRunId })).find(
      (row) =>
        row.endAskedAt === null &&
        row.expiresAt.getTime() > now &&
        row.wordsRowId === said.rowId &&
        (ends === null || row.expiresAt.getTime() === ends),
    );
    return {
      groupId: same?.groupId ?? randomUUID(),
      words,
      wordsRowId: said.rowId,
      until: same?.expiresAt ?? new Date(ends ?? now + PERMISSION_DEFAULT_MS),
      leftOut: said.leftOut,
    };
  }

  async give(
    managerRunId: string,
    thread: { runId: string; handle: string },
    { groupId, words, wordsRowId, until }: CheckedPermission,
  ): Promise<GivenPermission> {
    const machineId = this.machines.machineOf(thread.runId);
    const row = await this.dao.give({
      groupId,
      words,
      wordsRowId,
      managerRunId,
      threadRunId: thread.runId,
      handle: thread.handle,
      expiresAt: until,
      machineId,
      machineName: machineId === null ? null : this.links.nameOf(machineId),
    });
    this.onItsWay.add(row.id);
    return { row, permission: await this.permissionOf(row) };
  }

  /**
   * The thread took the message: what it was allowed before is replaced, and a
   * question it stands on goes back to it, since it may no longer need the user.
   * False when the user ended it meanwhile.
   */
  async settle({ row, permission }: GivenPermission): Promise<boolean> {
    this.onItsWay.delete(row.id);
    let stands = false;
    await this.quietly(row.threadRunId, async () => {
      await this.dao.confirm(row);
      stands = await this.dao.stands(row.id);
      this.publish([row]);
      await this.waitForNext();
      if (
        stands &&
        (await this.returnOpen(row.id, row.threadRunId, permission))
      ) {
        await this.delivery.deliverBehindAnswer(row.threadRunId);
      }
    });
    return stands;
  }

  /**
   * Nobody knows whether the thread took the message. It may work by what it was
   * allowed before as well, so both stand until its Geniro says which.
   */
  async leaveUnconfirmed({ row }: GivenPermission): Promise<void> {
    this.onItsWay.delete(row.id);
    this.publish([row]);
    await this.quietly(row.threadRunId, () => this.waitForNext());
    void this.reconcile([row.threadRunId]);
  }

  /** The thread did not take the message, so it was given nothing. */
  async withdraw({ row }: GivenPermission): Promise<void> {
    this.onItsWay.delete(row.id);
    await this.dao.end(row.id, 'withdrawn', new Date());
  }

  /** One line in the manager's chat: how many threads go on without the user, and until when. */
  async announce(
    managerRunId: string,
    { until }: CheckedPermission,
    threads: number,
  ): Promise<void> {
    await this.notices.info(
      managerRunId,
      `You let ${chatsWord(threads)} go on without you.`,
      { permissionGiven: { threads, until: until.toISOString() } },
    );
  }

  async list(): Promise<StandingPermissionWire[]> {
    const rows = await this.dao.listOpen();
    const titles = await this.titlesOf(rows);
    const groups = new Map<string, StandingPermissionWire>();
    for (const row of rows) {
      const group = groups.get(row.groupId) ?? {
        id: row.groupId,
        words: row.words,
        givenAt: row.createdAt.toISOString(),
        until: row.expiresAt.toISOString(),
        threads: [],
      };
      // The same words again, after nobody knew whether they had arrived.
      if (!group.threads.some(({ runId }) => runId === row.threadRunId)) {
        group.threads.push({
          runId: row.threadRunId,
          title: titleIn(titles, row.threadRunId),
          state: this.stateOf(row),
          machine:
            (row.machineId === null
              ? null
              : this.links.nameOf(row.machineId)) ?? row.machineName,
        });
      }
      groups.set(row.groupId, group);
    }
    return [...groups.values()];
  }

  private stateOf(
    row: StandingPermission,
  ): StandingPermissionWire['threads'][number]['state'] {
    if (this.isOutOfReach(row)) {
      return 'out-of-reach';
    }
    if (row.endAskedAt !== null) {
      return 'ending';
    }
    return row.unconfirmed ? 'unconfirmed' : 'stands';
  }

  /** Its thread is on a machine the user took out of Geniro: nothing here is heard there. */
  private isOutOfReach({ machineId }: StandingPermission): boolean {
    return machineId !== null && this.links.isRemoved(machineId);
  }

  /** The user's End permission, whole or for one thread; one that stands no more is no error. */
  async endGroup(groupId: string, threadRunId?: string): Promise<void> {
    if ((await this.dao.count({ groupId }, this.em.fork())) === 0) {
      throw new NotFoundException(
        'PERMISSION_NOT_FOUND',
        `no permission ${groupId}`,
      );
    }
    await this.close(
      (await this.dao.listOpen()).filter(
        (row) =>
          row.groupId === groupId &&
          (threadRunId === undefined || row.threadRunId === threadRunId),
      ),
      'user',
    );
  }

  /** The user took it back in words: whatever stands for these threads ends. Answers those not told of it yet. */
  async endForThreads(
    threadRunIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    await this.close(await this.dao.listOpen({ threadRunIds }), 'user');
    return new Set(
      (await this.dao.listOpen({ threadRunIds }))
        .filter(({ endAskedAt }) => endAskedAt !== null)
        .map((row) => row.threadRunId),
    );
  }

  /** Until when each of these threads may go on without the user. */
  async untilOf(threadRunIds: readonly string[]): Promise<Map<string, string>> {
    return new Map(
      (await this.dao.listOpen({ threadRunIds }))
        .filter(
          ({ endAskedAt, unconfirmed }) => endAskedAt === null && !unconfirmed,
        )
        .map((row) => [row.threadRunId, row.expiresAt.toISOString()]),
    );
  }

  /** True when a question the thread stood on was given back to it. */
  private async returnOpen(
    id: string,
    runId: string,
    permission: ThreadPermission,
  ): Promise<boolean> {
    let returned = false;
    for (const entry of this.approvals.listByRun(runId)) {
      returned = (await this.returnQuestion(id, entry, permission)) || returned;
    }
    return returned;
  }

  private async returnQuestion(
    id: string,
    { runId, requestId, question }: PendingApproval,
    permission: ThreadPermission,
  ): Promise<boolean> {
    if (!question) {
      return false;
    }
    const [row] = await this.itemDao.rowsByPayloadId(
      runId,
      ['approval_request'],
      [requestId],
      undefined,
      this.em.fork(),
    );
    const questions = storedCardQuestions(
      asRecord(parseJsonColumn(row?.payload ?? ''))?.questions,
    );
    if (
      asksForSecret(questions) ||
      this.approvals.waitsForMac(runId, requestId, true, 'manager')
    ) {
      return false;
    }
    await this.acts.ask(runId, { kind: 'questionReturns' });
    // The user may have ended it while a machine was asked.
    if (!(await this.dao.stands(id))) {
      return false;
    }
    try {
      this.answers.answer(
        runId,
        requestId,
        {
          text: combinedAnswer(
            questions.map((_, index) =>
              index === 0 ? returnedQuestion(permission) : 'The same as above.',
            ),
            questions,
          ),
          images: [],
          spoken: { userWords: permission.words, returned: true },
        },
        'manager',
      );
      return true;
    } catch (error) {
      if (error instanceof ConflictException) {
        return false;
      }
      throw error;
    }
  }

  /**
   * The user wants these over, with what was given to their threads before them.
   * They are once the Geniro each thread runs on took the word; until then they
   * are in the list as ending, and nobody is told that they ended.
   */
  private async close(
    rows: readonly StandingPermission[],
    by: 'user' | 'archived' | 'deleted' | 'removed',
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    for (const row of rows) {
      await this.dao.askEnd(row, by);
    }
    this.publish(rows);
    await atMost(
      ANSWER_WAIT_MS,
      this.reconcile(rows.map(({ threadRunId }) => threadRunId)),
    );
  }

  /** Before the machine leaves the list, while it can still be told. */
  private async endOn(machineId: string): Promise<void> {
    await this.quietly(machineId, async () => {
      await this.close(
        (await this.dao.listOpen()).filter(
          (row) => row.machineId === machineId,
        ),
        'removed',
      );
    });
  }

  /**
   * What is not settled is asked of the Geniro its thread runs on, which alone
   * knows: of every thread, or of these. Each ask may be repeated at any time. A
   * machine that does not answer holds up no other.
   */
  private async reconcile(threadRunIds?: readonly string[]): Promise<void> {
    await this.quietly('permissions', async () => {
      const places = new Map<string | null, Map<string, StandingPermission>>();
      for (const row of await this.dao.listOpen({ threadRunIds })) {
        const isOwed =
          row.endAskedAt !== null ||
          (row.unconfirmed && !this.onItsWay.has(row.id));
        if (isOwed && !this.isOutOfReach(row)) {
          const threads =
            places.get(row.machineId) ?? new Map<string, StandingPermission>();
          // The end of the newest takes the earlier along.
          threads.set(row.endAskedAt === null ? row.id : row.threadRunId, row);
          places.set(row.machineId, threads);
        }
      }
      await Promise.all(
        [...places].map(([machineId, rows]) =>
          this.reconcileAt(machineId, [...rows.values()]),
        ),
      );
    });
  }

  private async reconcileAt(
    machineId: string | null,
    rows: readonly StandingPermission[],
  ): Promise<void> {
    const over: StandingPermission[] = [];
    let isHeard = true;
    await Promise.all(
      rows.map(async (row) => {
        try {
          over.push(
            ...(await (row.endAskedAt === null
              ? this.askWhetherHeld(row)
              : this.askToEnd(row))),
          );
        } catch (error) {
          isHeard = false;
          this.logger.warn(
            `the permission of ${row.threadRunId} is not settled yet: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
    this.publish(rows);
    const byUser = over.filter(({ endAskedBy }) => endAskedBy === 'user');
    await this.tellManagers(
      byUser.filter(({ endedBy }) => endedBy === 'user'),
      'user',
    );
    await this.tellManagers(
      byUser.filter(({ endedBy }) => endedBy === 'time'),
      'time-unheard',
    );
    await this.tellManagers(
      over.filter(({ endAskedBy }) => endAskedBy === null),
      'withdrawn',
    );
    if (
      !isHeard &&
      (machineId === null || this.links.open(machineId) !== null)
    ) {
      this.askAgainSoon();
    }
  }

  /** Answers the newest it ended, once. */
  private async askToEnd(
    row: StandingPermission,
  ): Promise<StandingPermission[]> {
    const endedAt = await this.askOwner(row, 'permissionEnded').then(
      (answer) => new Date(answer.endedAt),
      (error: unknown) => {
        if (isChatGone(error)) {
          return new Date();
        }
        throw error;
      },
    );
    const owed = (
      await this.dao.listOpen({ threadRunIds: [row.threadRunId] })
    ).filter(
      (one) => one.endAskedAt !== null && one.createdAt <= row.createdAt,
    );
    const ended = await this.ended(owed, ({ endAskedBy, expiresAt }) =>
      endedAt < expiresAt
        ? { by: endAskedBy!, at: endedAt }
        : { by: 'time', at: expiresAt },
    );
    return ended.slice(-1);
  }

  /** Answers it when the thread turned out not to have it. */
  private async askWhetherHeld(
    row: StandingPermission,
  ): Promise<StandingPermission[]> {
    const isHeld = await this.askOwner(row, 'permissionHeld').then(
      ({ held }) => held,
      (error: unknown) => {
        if (isChatGone(error)) {
          return false;
        }
        throw error;
      },
    );
    if (isHeld) {
      await this.dao.confirm(row);
      return [];
    }
    return this.ended([row], () => ({ by: 'withdrawn', at: new Date() }));
  }

  private async askOwner<Kind extends 'permissionEnded' | 'permissionHeld'>(
    row: StandingPermission,
    kind: Kind,
  ): Promise<ChatAnswers[Kind]> {
    return this.acts.askAt<Kind>(row.machineId, row.threadRunId, {
      kind,
      managerRunId: row.managerRunId,
      permission: await this.permissionOf(row),
    } as ChatAskOf<Kind>);
  }

  private async ended(
    rows: readonly StandingPermission[],
    how: (row: StandingPermission) => { by: PermissionEnd; at: Date },
  ): Promise<StandingPermission[]> {
    const ended: StandingPermission[] = [];
    for (const row of rows) {
      const { by, at } = how(row);
      if (await this.dao.end(row.id, by, at)) {
        ended.push(Object.assign(row, { endedBy: by, endedAt: at }));
      }
      if (row.endAskedBy === 'deleted') {
        await this.dao.hardDeleteById(row.id);
      }
    }
    return ended;
  }

  private publish(rows: readonly StandingPermission[]): void {
    if (rows.length > 0) {
      this.events.publishChanged(
        [...new Set(rows.map(({ threadRunId }) => threadRunId))],
        'permission',
      );
    }
  }

  private async permissionOf(
    row: StandingPermission,
  ): Promise<ThreadPermission> {
    return {
      from: await this.profile.ownId(),
      words: row.words,
      handle: row.handle,
      givenAt: row.createdAt.toISOString(),
      until: row.expiresAt.toISOString(),
    };
  }

  private askAgainSoon(): void {
    this.again ??= setTimeout(() => {
      this.again = null;
      void this.reconcile();
    }, ASK_AGAIN_MS).unref();
  }

  private async tellManagers(
    rows: readonly StandingPermission[],
    what: 'user' | 'time' | 'time-unheard' | 'withdrawn',
  ): Promise<void> {
    const titles = await this.titlesOf(rows);
    for (const managerRunId of new Set(rows.map((row) => row.managerRunId))) {
      const ended = rows.filter((row) => row.managerRunId === managerRunId);
      const title =
        ended.length === 1 ? titleIn(titles, ended[0]!.threadRunId) : null;
      const whose =
        title === null ? chatsWord(ended.length) : `the chat "${title}"`;
      const fields = { threads: ended.length, title };
      const [words, permissionEnded] = {
        user: [
          `You ended your permission for ${whose}.`,
          { ...fields, by: 'user' as const },
        ] as const,
        time: [
          `Your permission for ${whose} ran out.`,
          { ...fields, by: 'time' as const },
        ] as const,
        'time-unheard': [
          `Your permission for ${whose} ran out. The server did not hear before that you had ended it.`,
          { ...fields, by: 'time' as const, unheard: true as const },
        ] as const,
        withdrawn: [
          `Your permission does not stand for ${whose}: the server does not have it. Say it again if it still should.`,
          undefined,
        ] as const,
      }[what];
      await this.quietly(managerRunId, async () => {
        await this.notices.info(
          managerRunId,
          words,
          permissionEnded === undefined ? undefined : { permissionEnded },
        );
      });
    }
  }

  private async titlesOf(
    rows: readonly StandingPermission[],
  ): Promise<Map<string, string | null>> {
    return new Map(
      (
        await this.runDao.getAll(
          { id: { $in: rows.map(({ threadRunId }) => threadRunId) } },
          { fields: ['id', 'title'], disableIdentityMap: true },
          this.em.fork(),
        )
      ).map((run) => [run.id, run.title]),
    );
  }

  private async waitForNext(): Promise<void> {
    const next = await this.dao.nextExpiry(new Date());
    this.stopClock();
    if (next === null) {
      return;
    }
    this.expiry = setTimeout(
      () => void this.endRunOut(),
      Math.min(Math.max(next.getTime() - Date.now(), 0), TIMER_MAX_MS),
    );
    this.expiry.unref();
  }

  private stopClock(): void {
    if (this.expiry !== null) {
      clearTimeout(this.expiry);
      this.expiry = null;
    }
  }

  /**
   * A deleted manager's chat takes its permissions with it. A thread deleted
   * here alone, with its copy, goes on where it runs, so it is told; one of this
   * Geniro is gone with all it was allowed.
   */
  private async forget(runId: string): Promise<void> {
    const rows = await this.dao.listOpen();
    await this.close(
      rows.filter(
        (row) =>
          row.managerRunId === runId ||
          (row.threadRunId === runId && row.machineId !== null),
      ),
      'deleted',
    );
    await this.dao.deleteGone(runId);
  }

  private async quietly(
    subject: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        `${subject}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function atMost(ms: number, work: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    work,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function chatsWord(count: number): string {
  return count === 1 ? '1 chat' : `${count} chats`;
}

function titleIn(
  titles: ReadonlyMap<string, string | null>,
  runId: string,
): string {
  return titles.has(runId)
    ? (titles.get(runId) ?? UNTITLED_THREAD)
    : REMOVED_CHAT;
}

function isChatGone(error: unknown): boolean {
  return (
    error instanceof BaseException && error.errorCode === 'MACHINE_CHAT_GONE'
  );
}
