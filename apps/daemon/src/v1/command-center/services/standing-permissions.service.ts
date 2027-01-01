import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';
import type { Subscription } from 'rxjs';

import {
  type PermissionOver,
  type PermissionRefusal,
  SINGLE_AGENT_NODE,
  type ThreadPermission,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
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
import { MachineActs } from '../../machines/services/machine-acts.service';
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
  id: string;
  threadRunId: string;
  permission: ThreadPermission;
}

const TIMER_MAX_MS = 2 ** 31 - 1;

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
  ) {
    this.acts.answers('questionReturns', async (runId) => {
      this.questions.forgetRunAnswers(runId);
      await this.inbox.permissionRead(runId);
      return { read: true };
    });
  }

  onModuleInit(): void {
    this.subscriptions.push(
      this.agents.allChanged().subscribe((runs) => {
        for (const run of runs) {
          if (run.archivedAt !== null) {
            void this.quietly(run.id, async () => {
              await this.close(
                await this.dao.listStanding(new Date(), {
                  threadRunIds: [run.id],
                }),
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
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
  }

  /** What ran out while nothing was running is told now, and the next end is waited for. */
  async endRunOut(): Promise<void> {
    await this.quietly('permissions', async () => {
      await this.close(await this.dao.listRunOut(new Date()), 'time');
      await this.waitForNext();
    });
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
    const same = (
      await this.dao.listStanding(new Date(), { managerRunId })
    ).find(
      (row) =>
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
    const row = await this.dao.create({
      groupId,
      words,
      wordsRowId,
      managerRunId,
      threadRunId: thread.runId,
      handle: thread.handle,
      expiresAt: until,
    });
    return {
      id: row.id,
      threadRunId: thread.runId,
      permission: threadPermissionOf(row),
    };
  }

  /**
   * The thread took the message: what it was allowed before is replaced, and a
   * question it stands on goes back to it, since it may no longer need the user.
   */
  async settle({
    id,
    threadRunId,
    permission,
  }: GivenPermission): Promise<void> {
    await this.quietly(threadRunId, async () => {
      const standing = await this.dao.listStanding(new Date(), {
        threadRunIds: [threadRunId],
      });
      await this.close(
        standing.filter((row) => row.id !== id),
        'replaced',
      );
      this.events.publishChanged([threadRunId], 'permission');
      await this.waitForNext();
      if (await this.returnOpen(id, threadRunId, permission)) {
        await this.delivery.deliverBehindAnswer(threadRunId);
      }
    });
  }

  /**
   * Nobody knows whether the thread took the message. It may work by what it was
   * allowed before as well, so both stand until either is ended.
   */
  async leaveUnconfirmed({ threadRunId }: GivenPermission): Promise<void> {
    await this.quietly(threadRunId, async () => {
      this.events.publishChanged([threadRunId], 'permission');
      await this.waitForNext();
    });
  }

  /** The thread did not take the message, so it was given nothing. */
  async withdraw({ id }: GivenPermission): Promise<void> {
    await this.dao.end(id, 'withdrawn', new Date());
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
    const rows = await this.dao.listStanding(new Date());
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
          title: titles.get(row.threadRunId) ?? UNTITLED_THREAD,
        });
      }
      groups.set(row.groupId, group);
    }
    return [...groups.values()];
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
      (await this.dao.listStanding(new Date())).filter(
        (row) =>
          row.groupId === groupId &&
          (threadRunId === undefined || row.threadRunId === threadRunId),
      ),
      'user',
    );
  }

  /** The user took it back in words: whatever stands for these threads ends. */
  async endForThreads(threadRunIds: readonly string[]): Promise<void> {
    await this.close(
      await this.dao.listStanding(new Date(), { threadRunIds }),
      'user',
    );
  }

  /** Until when each of these threads may go on without the user. */
  async untilOf(threadRunIds: readonly string[]): Promise<Map<string, string>> {
    return new Map(
      (await this.dao.listStanding(new Date(), { threadRunIds })).map((row) => [
        row.threadRunId,
        row.expiresAt.toISOString(),
      ]),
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

  private async close(
    rows: readonly StandingPermission[],
    by: PermissionEnd,
  ): Promise<void> {
    const ended: StandingPermission[] = [];
    for (const row of by === 'replaced' ? rows : await this.withOlder(rows)) {
      if (await this.dao.end(row.id, by, new Date())) {
        ended.push(row);
      }
    }
    if (ended.length === 0) {
      return;
    }
    this.events.publishChanged(
      ended.map(({ threadRunId }) => threadRunId),
      'permission',
    );
    if (by === 'replaced') {
      return;
    }
    const newest = [
      ...new Map(ended.map((row) => [row.threadRunId, row])).values(),
    ];
    await this.tellThreads(newest, by === 'time' ? 'time' : 'user');
    if (by === 'user' || by === 'time') {
      await this.tellManagers(newest, by);
    }
  }

  /** With what stands from before them for the same threads, oldest first: a thread told of an end drops that too. */
  private async withOlder(
    rows: readonly StandingPermission[],
  ): Promise<StandingPermission[]> {
    const standing = await this.dao.listStanding(new Date(), {
      threadRunIds: rows.map(({ threadRunId }) => threadRunId),
    });
    return [
      ...standing.filter((older) =>
        rows.some(
          (row) =>
            row.id !== older.id &&
            row.threadRunId === older.threadRunId &&
            row.createdAt >= older.createdAt,
        ),
      ),
      ...rows,
    ];
  }

  private async tellThreads(
    rows: readonly StandingPermission[],
    by: PermissionOver,
  ): Promise<void> {
    for (const row of rows) {
      await this.quietly(row.threadRunId, () =>
        this.delivery.tellPermissionEnded(
          {
            target: 'chat',
            runId: row.managerRunId,
            memberId: SINGLE_AGENT_NODE,
            conversationId: null,
            caller: SINGLE_AGENT_NODE,
          },
          row.threadRunId,
          threadPermissionOf(row),
          by,
        ),
      );
    }
  }

  private async tellManagers(
    rows: readonly StandingPermission[],
    by: PermissionOver,
  ): Promise<void> {
    const titles = await this.titlesOf(rows);
    for (const managerRunId of new Set(rows.map((row) => row.managerRunId))) {
      const ended = rows.filter((row) => row.managerRunId === managerRunId);
      const title =
        ended.length === 1
          ? (titles.get(ended[0]!.threadRunId) ?? UNTITLED_THREAD)
          : null;
      const whose =
        title === null ? chatsWord(ended.length) : `the chat "${title}"`;
      await this.quietly(managerRunId, async () => {
        await this.notices.info(
          managerRunId,
          by === 'user'
            ? `You ended your permission for ${whose}.`
            : `Your permission for ${whose} ran out.`,
          { permissionEnded: { threads: ended.length, title, by } },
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
    const next = await this.dao.nextExpiry();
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

  /** A deleted manager's chat takes its permissions with it, a deleted thread its own. */
  private async forget(runId: string): Promise<void> {
    await this.close(
      await this.dao.listStanding(new Date(), { managerRunId: runId }),
      'deleted',
    );
    await this.dao.deleteOf(runId);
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

function chatsWord(count: number): string {
  return count === 1 ? '1 chat' : `${count} chats`;
}

function threadPermissionOf(row: StandingPermission): ThreadPermission {
  return {
    words: row.words,
    handle: row.handle,
    givenAt: row.createdAt.toISOString(),
    until: row.expiresAt.toISOString(),
  };
}
