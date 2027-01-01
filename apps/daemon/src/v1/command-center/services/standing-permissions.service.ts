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
  type CommandCenterThreadPermission,
  type PermissionAnswer,
  type PermissionRefusal,
  type Permit,
  SINGLE_AGENT_NODE,
  type TellPermission,
  type ThreadPermission,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  asksForSecret,
  storedCardQuestions,
} from '../../agents/utils/card-questions';
import { asRecord, parseJsonColumn } from '../../agents/utils/json-util';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import {
  allowsMerge,
  allowsRecommended,
  namesATime,
} from '../../agents/utils/permission-words';
import { recommendedAnswer } from '../../agents/utils/recommended-answer';
import { UNTITLED_THREAD } from '../../agents/utils/thread-message-text';
import { AnswerImagesService } from '../../teams/services/answer-images.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import {
  PERMISSION_DEFAULT_MS,
  PERMISSION_MAX_MS,
  PERMISSION_REPORTED_MS,
  type PermissionEnd,
  type StandingPermissionWire,
} from '../command-center.types';
import { StandingPermissionDao } from '../dao/standing-permission.dao';
import type { StandingPermission } from '../entity/standing-permission.entity';
import { CommandCenterEventBus } from './command-center-events.bus';

/** A permission checked against what the user typed, not given to any thread yet. */
export interface CheckedPermission {
  groupId: string;
  words: string;
  wordsRowId: string;
  allows: Permit[];
  until: Date;
}

const SAID: Record<Permit, (passage: string) => boolean> = {
  merge: allowsMerge,
  recommended: allowsRecommended,
};

const NOT_SAID_WORDS: Record<Permit, string> = {
  merge: 'merge by themselves',
  recommended: 'take the recommended answers',
};

function refusedWith(
  code: PermissionRefusal,
  reason: string,
): { code: PermissionRefusal; reason: string } {
  return { code, reason };
}

function permitsOf({ allows }: StandingPermission): Permit[] {
  return JSON.parse(allows) as Permit[];
}

function answersIn(answers: string): PermissionAnswer[] {
  return JSON.parse(answers) as PermissionAnswer[];
}

/**
 * What the user allowed threads ahead of time in words they typed to the
 * manager. An agent only points at the words: whether a person said them, what
 * they allow and until when is decided here, and so is every question answered
 * under them. Only the user's own threads that the call named are reached, and
 * nothing that cannot be undone goes out but a merge they named.
 */
@Injectable()
export class StandingPermissionsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(StandingPermissionsService.name);
  private readonly subscriptions: Subscription[] = [];
  private readonly recording = new KeyedChain();
  /** Ended in this process: an answer being worked out reads it in the tick it would go out. */
  private readonly ended = new Set<string>();
  /** The threads something may stand for, read by every card as it comes up. */
  private readonly holders = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly dao: StandingPermissionDao,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly words: UsersWordsService,
    private readonly approvals: ApprovalRegistry,
    private readonly answers: AnswerImagesService,
    private readonly delivery: ThreadDeliveryService,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly agents: AgentEventBus,
    private readonly events: CommandCenterEventBus,
    private readonly notices: RunNoticeWriter,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const { threadRunId } of await this.dao.listStanding(new Date())) {
      this.holders.add(threadRunId);
    }
    this.approvals.answerBy({
      mayAnswer: (entry) => entry.question && this.holders.has(entry.runId),
      answer: (entry) => this.answerFor(entry),
      left: (entry) => void this.leaveToUser(entry),
    });
    this.subscriptions.push(
      this.agents.allChanged().subscribe((runs) => {
        for (const run of runs) {
          if (run.archivedAt !== null && this.holders.has(run.id)) {
            void this.quietly(run.id, () =>
              this.endFor({ threadRunIds: [run.id] }, 'archived'),
            );
          }
        }
      }),
      this.agents.allDeleted().subscribe((runId) => {
        void this.quietly(runId, () => this.forget(runId));
      }),
    );
  }

  onModuleDestroy(): void {
    this.approvals.answerBy(null);
    for (const subscription of this.subscriptions) {
      subscription.unsubscribe();
    }
  }

  /** Cards a restart put back before anything here was listening are offered now. */
  async reviewStanding(): Promise<void> {
    for (const runId of this.holders) {
      await this.reviewOpen(runId);
    }
  }

  /** Whether the user said what the manager says they did, and until when it holds. */
  async check(
    managerRunId: string,
    {
      user_words: quote,
      allows,
      until,
    }: Extract<TellPermission, { user_words: string }>,
  ): Promise<CheckedPermission | { code: PermissionRefusal; reason: string }> {
    const said = await this.words.saidWhole(managerRunId, quote);
    if (said === null) {
      return refusedWith(
        'NOT_USERS_WORDS',
        'Those words are not in what the user typed to you this turn. Quote their own sentences exactly, or ask the user.',
      );
    }
    if (await this.dao.takenBack(said.rowId)) {
      return refusedWith(
        'NOT_USERS_WORDS',
        'The user took back the permission these words gave. Only new words of theirs give another.',
      );
    }
    const unsaid = allows.filter((permit) => !SAID[permit](said.passage));
    if (unsaid.length > 0) {
      return refusedWith(
        'NOT_SAID',
        `The words "${said.passage}" do not say that the threads may ${unsaid.map((permit) => NOT_SAID_WORDS[permit]).join(' or ')}. Quote the sentence that does, allow only what is said, or ask the user.`,
      );
    }
    const now = Date.now();
    const ends = until === undefined ? null : Date.parse(until);
    if (
      ends !== null &&
      (ends <= now ||
        ends > now + PERMISSION_MAX_MS ||
        (ends > now + PERMISSION_DEFAULT_MS && !namesATime(said.passage)))
    ) {
      return refusedWith(
        'BAD_UNTIL',
        '`until` must be ahead, at most 7 days, and past 12 hours only when the quoted words name the time. Leave it out for 12 hours.',
      );
    }
    const permits = [...new Set(allows)].sort();
    const same = (
      await this.dao.listStanding(new Date(), { managerRunId })
    ).find(
      (row) =>
        row.wordsRowId === said.rowId &&
        row.words === said.passage &&
        row.allows === JSON.stringify(permits) &&
        (ends === null || row.expiresAt.getTime() === ends),
    );
    return {
      groupId: same?.groupId ?? randomUUID(),
      words: said.passage,
      wordsRowId: said.rowId,
      allows: permits,
      until: same?.expiresAt ?? new Date(ends ?? now + PERMISSION_DEFAULT_MS),
    };
  }

  /** Let one thread act on a checked permission; what the same words gave it before is replaced. */
  async give(
    managerRunId: string,
    threadRunId: string,
    { until, allows, ...permission }: CheckedPermission,
  ): Promise<{ id: string; permission: ThreadPermission }> {
    const before = (
      await this.dao.listStanding(new Date(), { threadRunIds: [threadRunId] })
    ).filter((row) => row.wordsRowId === permission.wordsRowId);
    const row = await this.dao.create({
      ...permission,
      managerRunId,
      threadRunId,
      allows: JSON.stringify(allows),
      expiresAt: until,
    });
    await this.close(before, 'replaced');
    this.holders.add(threadRunId);
    this.events.publishChanged([threadRunId], 'permission');
    return { id: row.id, permission: threadPermissionOf(row) };
  }

  /** One line in the manager's chat: how many threads were allowed what, and until when. */
  async announce(
    managerRunId: string,
    { until, allows }: CheckedPermission,
    threads: number,
  ): Promise<void> {
    await this.notices.info(
      managerRunId,
      `${threads === 1 ? '1 chat has' : `${threads} chats have`} your permission.`,
      { permissionGiven: { threads, until: until.toISOString(), allows } },
    );
  }

  /** The thread did not take the message, so it was given nothing. */
  async withdraw(id: string, threadRunId: string): Promise<void> {
    this.ended.add(id);
    await this.dao.end([id], 'replaced', new Date());
    this.events.publishChanged([threadRunId], 'permission');
  }

  /** Offer the thread's open questions to what now stands; true when one was answered. */
  async reviewOpen(threadRunId: string): Promise<boolean> {
    let answered = false;
    for (const entry of this.approvals.listByRun(threadRunId)) {
      answered = (await this.approvals.decide(entry)) || answered;
    }
    return answered;
  }

  async list(): Promise<StandingPermissionWire[]> {
    const rows = await this.dao.listStanding(new Date());
    const titles = new Map(
      (
        await this.runDao.getAll(
          { id: { $in: rows.map(({ threadRunId }) => threadRunId) } },
          { fields: ['id', 'title'], disableIdentityMap: true },
          this.em.fork(),
        )
      ).map((run) => [run.id, run.title]),
    );
    const groups = new Map<string, StandingPermissionWire>();
    for (const row of rows) {
      const group = groups.get(row.groupId) ?? {
        id: row.groupId,
        words: row.words,
        allows: permitsOf(row),
        givenAt: row.createdAt.toISOString(),
        until: row.expiresAt.toISOString(),
        threads: [],
      };
      group.threads.push({
        runId: row.threadRunId,
        title: titles.get(row.threadRunId) ?? UNTITLED_THREAD,
        answered: answersIn(row.answers).length,
      });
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
    const rows = (await this.dao.listStanding(new Date())).filter(
      (row) =>
        row.groupId === groupId &&
        (threadRunId === undefined || row.threadRunId === threadRunId),
    );
    await this.close(rows, 'user');
  }

  /** The user took it back in words: whatever stands for these threads ends. */
  async endForThreads(threadRunIds: readonly string[]): Promise<void> {
    await this.endFor({ threadRunIds }, 'user');
  }

  /** What each thread was allowed in the last days and every question answered under it, for a report. */
  async reportOf(
    threadRunIds: readonly string[],
  ): Promise<Map<string, CommandCenterThreadPermission[]>> {
    const now = Date.now();
    const report = new Map<string, CommandCenterThreadPermission[]>();
    for (const row of await this.dao.listAllowedSince(
      threadRunIds,
      new Date(now - PERMISSION_REPORTED_MS),
    )) {
      const answered = answersIn(row.answers);
      if (row.endedBy === 'replaced' && answered.length === 0) {
        continue;
      }
      report.set(row.threadRunId, [
        ...(report.get(row.threadRunId) ?? []),
        {
          words: row.words,
          allows: permitsOf(row),
          until: row.expiresAt.toISOString(),
          stands: row.endedAt === null && row.expiresAt.getTime() > now,
          answered: answered.map(({ at, question, answer }) => ({
            at,
            question,
            answer,
          })),
        },
      ]);
    }
    return report;
  }

  private async answerFor(entry: PendingApproval): Promise<boolean> {
    const { runId, requestId } = entry;
    const standing = await this.dao.listStanding(new Date(), {
      threadRunIds: [runId],
    });
    if (standing.length === 0) {
      this.holders.delete(runId);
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
    const recommended = recommendedAnswer(questions);
    const under =
      recommended === null
        ? undefined
        : standing.find((permission) => {
            const allowed = permitsOf(permission);
            return (
              !this.ended.has(permission.id) &&
              permission.expiresAt.getTime() > Date.now() &&
              recommended.needs.every((need) => allowed.includes(need))
            );
          });
    if (recommended === null || under === undefined) {
      return false;
    }
    try {
      this.answers.answer(
        runId,
        requestId,
        {
          text: recommended.answer,
          images: [],
          spoken: { userWords: under.words, ahead: true },
        },
        'manager',
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        return false;
      }
      throw error;
    }
    await this.record(under, {
      at: new Date().toISOString(),
      request: requestId,
      question: questions.map(({ question }) => question).join('\n'),
      answer: recommended.answer,
    });
    return true;
  }

  private async record(
    { id, threadRunId }: StandingPermission,
    answer: PermissionAnswer,
  ): Promise<void> {
    await this.recording.run(id, async () => {
      const before = await this.dao.answersOf(id);
      if (before !== null) {
        await this.dao.writeAnswers(
          id,
          JSON.stringify([...answersIn(before), answer]),
        );
      }
    });
    this.events.publishChanged([threadRunId], 'permission');
  }

  private async leaveToUser({ runId }: PendingApproval): Promise<void> {
    await this.quietly(runId, async () => {
      const run = await this.runDao.getById(runId, this.em.fork());
      if (run?.teamId === null) {
        this.chats.announceAwaiting(runId);
      } else {
        this.executor.announceAwaiting(runId);
      }
    });
  }

  private async endFor(
    of: { threadRunIds?: readonly string[]; managerRunId?: string },
    by: PermissionEnd,
  ): Promise<void> {
    await this.close(await this.dao.listStanding(new Date(), of), by);
  }

  /** End these at once: what is being worked out under them no longer goes out. */
  private async close(
    rows: readonly StandingPermission[],
    by: PermissionEnd,
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    const ids = rows.map(({ id }) => id);
    for (const id of ids) {
      this.ended.add(id);
    }
    try {
      await this.dao.end(ids, by, new Date());
    } catch (error) {
      for (const id of ids) {
        this.ended.delete(id);
      }
      throw error;
    }
    this.events.publishChanged(
      rows.map(({ threadRunId }) => threadRunId),
      'permission',
    );
    if (by === 'replaced' || by === 'archived') {
      return;
    }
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
        ),
      );
    }
  }

  /** A deleted manager's chat takes its permissions with it, a deleted thread its own. */
  private async forget(runId: string): Promise<void> {
    await this.endFor({ managerRunId: runId }, 'deleted');
    this.holders.delete(runId);
    await this.dao.deleteOf(runId);
  }

  private async quietly(
    runId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        `run ${runId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function threadPermissionOf(row: StandingPermission): ThreadPermission {
  return {
    words: row.words,
    givenAt: row.createdAt.toISOString(),
    until: row.expiresAt.toISOString(),
    allows: permitsOf(row),
  };
}
