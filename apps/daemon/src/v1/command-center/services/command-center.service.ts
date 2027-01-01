import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import {
  HOST_THREAD_QUESTION_CARD,
  type RunWire,
  type ThreadContact,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { ThreadInboxService } from '../../agents/services/thread-inbox.service';
import { failedTurn } from '../../agents/utils/failed-turn';
import { messageText, previewCut } from '../../agents/utils/message-preview';
import { TaskDao } from '../../tasks/dao/task.dao';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import {
  type CommandCenterBoard,
  type CommandCenterCard,
  type CommandCenterColumn,
  CONTACT_LOOKBACK_MS,
} from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { CommandCenterThreadStartDao } from '../dao/command-center-thread-start.dao';
import type { CommandCenterRosterEntry } from '../entity/command-center-roster.entity';
import { outcomeOutdatedBy, readAfterOutcome } from '../utils/after-outcome';
import { boardColumnOf, finishStands } from '../utils/board-column';
import { boardFinishKey } from '../utils/finish-key';
import { cardsByRun, taskRefOf } from '../utils/task-ref';
import {
  cardText,
  markedLineOf,
  NO_THREAD_REPORT,
  THREAD_LINE_MAX_CHARS,
  threadReportOf,
} from '../utils/thread-report';

/** The threads a board shows, read once, before anything is folded. */
export interface ActiveThreads {
  managerRunId: string | null;
  runs: RunWire[];
}

/** A thread's finish as its card carries it. */
export type ThreadFinish = Pick<
  CommandCenterCard,
  'run' | 'column' | 'reply' | 'outcomeOutdated' | 'finishKey'
>;

/** Whether a thread finished its last turn and nothing of it works or waits on the user. */
function isAtRest(
  run: Pick<RunWire, 'status'>,
  column: CommandCenterColumn,
): boolean {
  return (
    run.status === 'completed' && column !== 'working' && column !== 'waiting'
  );
}

/**
 * The card's line of a thread's newest words, markdown and line breaks as
 * written: the renderer strips the markdown line by line.
 */
function activityOf(text: string | null): string | null {
  const words = text?.trim() ?? '';
  if (words === '') {
    return null;
  }
  const cut = previewCut(words);
  return cut.length < words.length ? `${cut}…` : cut;
}

/**
 * The command center's board: every active thread — every chat and team run
 * not archived, finished or not, however long ago it last moved — as a card
 * with its column and its contact with the manager. Everything is folded
 * here, over every row, never in the renderer.
 */
@Injectable()
export class CommandCenterService {
  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly answers: ThreadAnswerService,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly inbox: ThreadInboxService,
    private readonly taskDao: TaskDao,
    private readonly roster: CommandCenterRosterDao,
    private readonly threadStarts: CommandCenterThreadStartDao,
    /** Absent (the positional specs): every run is this profile's. */
    @Optional() private readonly profiles?: ProfileIdentityService,
    @Optional() private readonly approvals?: ApprovalRegistry,
  ) {}

  /** The failed chats an agent leads whose failed turn holds nothing of the user's to send again. */
  private async unsendableOf(
    runs: readonly RunWire[],
    em: EntityManager,
  ): Promise<Set<string>> {
    const unsendable = new Set<string>();
    for (const run of runs) {
      if (
        run.status !== 'failed' ||
        (run.teamOrigin !== 'agent' && run.teamOrigin !== 'chat')
      ) {
        continue;
      }
      const stored = await this.runDao.getById(run.id, em);
      const team = readTeamSnapshot(stored?.teamSnapshot ?? null);
      const lead = team === null ? null : triggerMemberId(team);
      if (lead === null) {
        continue;
      }
      const failed = await failedTurn(
        this.itemDao,
        run.id,
        null,
        em,
        lead,
      ).catch((error: unknown) => {
        if (error instanceof ConflictException) {
          return null;
        }
        throw error;
      });
      if (failed === null || failed.hostSeq !== null) {
        unsendable.add(run.id);
      }
    }
    return unsendable;
  }

  /** The manager chat's run id, or null while there is none. */
  async managerRunId(): Promise<string | null> {
    const [run] = await this.runDao.listCommandCenterChats(this.em.fork());
    return run?.id ?? null;
  }

  /**
   * The manager chat the command center may write into: null while there is
   * none, or while the one there was copied from another profile — that chat
   * is left exactly as it was copied.
   */
  async ownedManagerRunId(): Promise<string | null> {
    const managerRunId = await this.managerRunId();
    return managerRunId !== null && (await this.ownsManager(managerRunId))
      ? managerRunId
      : null;
  }

  async ownsManager(managerRunId: string): Promise<boolean> {
    return (
      !this.profiles ||
      (await this.profiles.ownedIdsOf([managerRunId])).length > 0
    );
  }

  /**
   * Every active thread, or exactly `runIds` when given — still held to what
   * the board shows: never an app-own chat, never the manager, never an
   * archived thread. A finished thread stays until it is archived.
   */
  async activeThreads(runIds?: readonly string[]): Promise<ActiveThreads> {
    const managerRunId = await this.managerRunId();
    const page =
      runIds === undefined
        ? {}
        : { runIds: runIds.filter((id) => id !== managerRunId) };
    const [chats, teams] = await Promise.all([
      this.chats.listChats('active', page),
      this.executor.listRuns('active', page),
    ]);
    return {
      managerRunId,
      runs: [...chats, ...teams].filter((run) => run.id !== managerRunId),
    };
  }

  /** A thread of the board by its id, or the manager's own chat, which no board lists. */
  async threadOrManager(runId: string): Promise<RunWire | null> {
    const manager = await this.chats.findCommandCenterChat();
    if (manager?.id === runId) {
      return manager;
    }
    return (await this.activeThreads([runId])).runs[0] ?? null;
  }

  /** Each run's board column, by run id. */
  async columnsOf(
    runs: readonly RunWire[],
  ): Promise<Map<string, CommandCenterColumn>> {
    const taskOf = cardsByRun(
      await this.taskDao.listByRunIds(
        runs.map((run) => run.id),
        this.em.fork(),
      ),
    );
    return new Map(
      runs.map((run) => [
        run.id,
        boardColumnOf(run, taskOf.get(run.id)?.status ?? null),
      ]),
    );
  }

  /**
   * What says whether these threads' finishes stand, as their cards say it,
   * without the words a card shows: reading a thread's answer opens hundreds of
   * its rows.
   */
  async finishesOf(runs: readonly RunWire[]): Promise<ThreadFinish[]> {
    const em = this.em.fork();
    const [columns, afterOutcome] = await Promise.all([
      this.columnsOf(runs),
      readAfterOutcome(this.itemDao, this.answers, runs, em),
    ]);
    return runs.map((run) => {
      const column = columns.get(run.id)!;
      const after = afterOutcome.get(run.id) ?? null;
      return {
        run,
        column,
        reply: after?.reply ?? null,
        outcomeOutdated: outcomeOutdatedBy(run, after),
        finishKey: boardFinishKey(run, column, after),
      };
    });
  }

  async board(runIds?: readonly string[]): Promise<CommandCenterBoard> {
    const now = Date.now();
    const [{ managerRunId, runs }, manager] = await Promise.all([
      this.activeThreads(runIds),
      this.chats.findCommandCenterChat(),
    ]);
    return {
      generatedAt: new Date(now).toISOString(),
      manager,
      managerAwaiting:
        managerRunId === null
          ? null
          : (this.approvals?.awaitingFor(
              managerRunId,
              (entry) => entry.toolName === HOST_THREAD_QUESTION_CARD,
            ) ?? null),
      managerFailed:
        manager?.status === 'failed'
          ? ((await this.cardsOf(managerRunId, [manager], now))[0] ?? null)
          : null,
      managerAddressed:
        managerRunId !== null &&
        (await this.itemDao.newestUserMessages(managerRunId, 1, this.em.fork()))
          .length > 0,
      pendingStarts:
        managerRunId === null ? 0 : await this.pendingStartsOf(managerRunId),
      cards: await this.cardsOf(managerRunId, runs, now),
    };
  }

  /** How many starts a chat asked for still wait on the user. */
  async pendingStartsOf(chatRunId: string): Promise<number> {
    const [cards, threads] = await Promise.all([
      this.taskDao.listPendingStartRequests(this.em.fork()),
      this.threadStarts.listWaiting(),
    ]);
    return (
      cards.filter((task) => task.startRequestedByRunId === chatRunId).length +
      threads.filter((row) => row.managerRunId === chatRunId).length
    );
  }

  /** Each thread's newest words of its own agent. */
  private async saidBy(
    runIds: readonly string[],
    em: EntityManager,
  ): Promise<Map<string, string>> {
    const rows = await this.itemDao.ownFlowRows(
      runIds.map((runId) => ({
        runId,
        kind: 'message',
        role: 'assistant',
        newest: 1,
      })),
      em,
    );
    return new Map(
      rows.flatMap(({ runId, payload }) => {
        const text = cardText(messageText(payload), THREAD_LINE_MAX_CHARS);
        return text === null ? [] : [[runId, text] as const];
      }),
    );
  }

  /** Cards for `runs`, newest activity first. */
  async cardsOf(
    managerRunId: string | null,
    runs: readonly RunWire[],
    now: number,
  ): Promise<CommandCenterCard[]> {
    const em = this.em.fork();
    const runIds = runs.map((run) => run.id);
    const [tasks, rosterRows, contacts, awaiting] = await Promise.all([
      this.taskDao.listByRunIds(runIds, em),
      managerRunId === null
        ? Promise.resolve([] as CommandCenterRosterEntry[])
        : this.roster.listOf(managerRunId, em),
      managerRunId === null
        ? Promise.resolve([] as ThreadContact[])
        : this.inbox.contactsOf(
            managerRunId,
            new Date(now - CONTACT_LOOKBACK_MS),
          ),
      managerRunId === null
        ? Promise.resolve(new Set<string>())
        : this.inbox.awaitingRepliesFrom(managerRunId),
    ]);
    const taskOf = cardsByRun(tasks);
    const columnOf = (run: RunWire): CommandCenterColumn =>
      boardColumnOf(run, taskOf.get(run.id)?.status ?? null);
    const unsendable = await this.unsendableOf(runs, em);
    const startedByManager = new Set(
      rosterRows
        .filter((row) => row.reason === 'manager')
        .map((row) => row.threadRunId),
    );
    const [answers, failures, afterOutcome, said] = await Promise.all([
      this.answers.answersOf(
        runs
          .filter((run) => {
            const column = columnOf(run);
            return finishStands(run, column) || isAtRest(run, column);
          })
          .map((run) => run.id),
        em,
      ),
      this.itemDao.newestErrorMessagePerRun(
        runs.filter((run) => run.status === 'failed').map((run) => run.id),
        em,
      ),
      readAfterOutcome(this.itemDao, this.answers, runs, em),
      this.saidBy(
        runIds.filter((runId) => startedByManager.has(runId)),
        em,
      ),
    ]);
    const onRoster = new Map(
      rosterRows
        .filter((row) => row.leftAt === null)
        .map((row) => [row.threadRunId, row]),
    );
    const lastContact = new Map<string, number>();
    for (const contact of contacts) {
      const threadId =
        contact.toRunId === managerRunId ? contact.fromRunId : contact.toRunId;
      const at = contact.createdAt.getTime();
      lastContact.set(threadId, Math.max(lastContact.get(threadId) ?? 0, at));
    }
    const cards = runs.map((run): CommandCenterCard => {
      const entry = onRoster.get(run.id);
      const lastMail = lastContact.get(run.id) ?? null;
      const task = taskOf.get(run.id) ?? null;
      const column = columnOf(run);
      const after = afterOutcome.get(run.id) ?? null;
      const reply = after?.reply ?? null;
      const finished = finishStands(run, column);
      const answer = answers.get(run.id) ?? null;
      const reported = finished
        ? threadReportOf(after === null ? run.outcome?.summary : null, answer)
        : NO_THREAD_REPORT;
      return {
        run,
        task: taskRefOf(run, task),
        handle: entry?.handle ?? null,
        note: entry?.note ?? null,
        column,
        activity: activityOf(
          (isAtRest(run, column) ? markedLineOf(answer) : null) ??
            (column === 'done' ? reported.report : run.lastMessage),
        ),
        ...reported,
        said: said.get(run.id) ?? null,
        failure:
          run.status === 'failed' ? (failures.get(run.id) ?? null) : null,
        ...(unsendable.has(run.id) ? { retryRefused: true } : {}),
        contact: {
          lastAt: lastMail === null ? null : new Date(lastMail).toISOString(),
          awaitingReply: awaiting.has(run.id),
        },
        reply:
          reply === null
            ? null
            : {
                at: reply.at,
                text: cardText(reply.text, THREAD_LINE_MAX_CHARS) ?? '',
              },
        outcomeOutdated: outcomeOutdatedBy(run, after),
        finishKey: boardFinishKey(run, column, after),
      };
    });
    return cards.sort((a, b) =>
      (b.run.lastActivityAt ?? b.run.createdAt).localeCompare(
        a.run.lastActivityAt ?? a.run.createdAt,
      ),
    );
  }
}
