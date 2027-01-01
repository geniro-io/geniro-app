import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BaseException } from '@packages/common';

import {
  type AddTodoAnswer,
  type AddTodoInput,
  type AnswerQuestionAnswer,
  type AnswerQuestionInput,
  type ArchiveThreadsAnswer,
  type ArchiveThreadsInput,
  type CloseTodoAnswer,
  type CloseTodoInput,
  type CommandCenterRequest,
  type NoteThreadAnswer,
  type NoteThreadInput,
  type ReadCommandCenterAnswer,
  type RestoreThreadsAnswer,
  type RestoreThreadsInput,
  type RosterThreadResolution,
  SINGLE_AGENT_NODE,
  type TellThreadsAnswer,
  type TellThreadsInput,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { CommandCenterOpsBroker } from '../../agents/services/command-center-ops.broker';
import { isCommandCenterChat } from '../../agents/utils/host-command-center';
import { isProjectChat } from '../../agents/utils/project-chat';
import { UNTITLED_THREAD } from '../../agents/utils/thread-message-text';
import { isMessageableThread } from '../../agents/utils/thread-runs';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineAnswerLost } from '../../machines/services/machine-client.service';
import { ThreadDeliveryService } from '../../teams/services/thread-delivery.service';
import {
  type CommandCenterCard,
  REPLY_CREDIT_MS,
} from '../command-center.types';
import { CommandCenterRosterDao } from '../dao/command-center-roster.dao';
import { type NameableThread, resolveTarget } from '../utils/resolve-target';
import { AnswerForUserService } from './answer-for-user.service';
import { CommandCenterService } from './command-center.service';
import {
  CommandCenterChatService,
  type RosterThread,
} from './command-center-chat.service';
import { CommandCenterEventBus } from './command-center-events.bus';
import { CommandCenterStartsService } from './command-center-starts.service';
import {
  type CheckedPermission,
  type RefusedPermission,
  StandingPermissionsService,
} from './standing-permissions.service';
import { UserItemsService } from './user-items.service';

type Unresolved = TellThreadsAnswer['unresolved'][number];

/** A thread on the manager's roster, which always has a handle. */
type RosterName = NameableThread & { handle: string };

function candidatesOf(threads: readonly RosterName[]) {
  return threads.map((thread) => ({
    handle: thread.handle,
    title: thread.title,
  }));
}

function graphThreadOf(
  card: CommandCenterCard,
  requests: CommandCenterRequest[],
  permittedUntil: string | null,
) {
  return {
    handle: card.handle,
    runId: card.run.id,
    title: card.run.title ?? UNTITLED_THREAD,
    project: card.run.project?.name ?? null,
    column: card.column,
    status: card.run.status,
    awaiting: card.run.awaiting ?? null,
    requests,
    awaitingReply: card.contact.awaitingReply,
    pullRequest: card.run.pullRequests.find((pr) => pr.opened)?.number ?? null,
    taskCard:
      card.task === null
        ? null
        : {
            identifier: card.task.identifier,
            title: card.task.title,
            status: card.task.status,
          },
    lastActivityAt: card.run.lastActivityAt,
    note: card.note,
    permittedUntil,
  };
}

function nameableOf(threads: readonly RosterThread[]): RosterName[] {
  return threads.map(({ entry, run, done }) => ({
    handle: entry.handle,
    runId: entry.threadRunId,
    title: run?.title ?? UNTITLED_THREAD,
    done,
  }));
}

/**
 * What the manager's tools do, installed on `CommandCenterOpsBroker` for the
 * MCP host to reach. Every target is resolved against the manager's roster
 * first, and `tell_threads` sends nothing at all while any target is
 * unresolved — a message half-delivered to the wrong set is worse than none.
 */
@Injectable()
export class CommandCenterOpsService implements OnModuleInit, OnModuleDestroy {
  private uninstall: (() => void) | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly broker: CommandCenterOpsBroker,
    private readonly delivery: ThreadDeliveryService,
    private readonly roster: CommandCenterRosterDao,
    private readonly managers: CommandCenterChatService,
    private readonly starts: CommandCenterStartsService,
    private readonly events: CommandCenterEventBus,
    private readonly chats: ChatService,
    private readonly board: CommandCenterService,
    private readonly userItems: UserItemsService,
    private readonly answers: AnswerForUserService,
    private readonly machineActs: MachineActs,
    private readonly permissions: StandingPermissionsService,
  ) {}

  onModuleInit(): void {
    this.uninstall = this.broker.install({
      tell: (managerRunId, input) => this.tell(managerRunId, input),
      note: (managerRunId, input) => this.note(managerRunId, input),
      start: (managerRunId, input) => this.starts.start(managerRunId, input),
      archive: (managerRunId, input) => this.archive(managerRunId, input),
      restore: (managerRunId, input) => this.restore(managerRunId, input),
      read: (managerRunId) => this.read(managerRunId),
      addTodo: (managerRunId, input) => this.addTodo(managerRunId, input),
      closeTodo: (managerRunId, input) => this.closeTodo(managerRunId, input),
      answerQuestion: (managerRunId, input) =>
        this.answerQuestion(managerRunId, input),
      resolveThread: (managerRunId, name) =>
        this.resolveThread(managerRunId, name),
    });
  }

  onModuleDestroy(): void {
    this.uninstall?.();
  }

  async tell(
    managerRunId: string,
    input: TellThreadsInput,
  ): Promise<TellThreadsAnswer> {
    const projectId = await this.projectReached(managerRunId);
    const watch = projectId === null ? input.watch : undefined;
    const roster = await this.nameable(managerRunId, projectId);
    const resolved: { to: string; thread: RosterName }[] = [];
    const unresolved: Unresolved[] = [];
    for (const to of input.to) {
      const found = await this.resolve(to, roster);
      if ('thread' in found) {
        resolved.push({ to, thread: found.thread });
      } else {
        unresolved.push({ to, ...found });
      }
    }
    if (unresolved.length > 0) {
      return { sent: [], unresolved };
    }
    const permission = await this.permissionFor(managerRunId, projectId, input);
    if (permission !== null && 'code' in permission) {
      return {
        sent: [],
        unresolved: [],
        permission: { status: 'refused', ...permission },
      };
    }
    const untold =
      permission !== null && 'end' in permission
        ? await this.permissions.endForThreads(
            resolved.map(({ thread }) => thread.runId),
          )
        : null;
    const given =
      permission !== null && 'words' in permission ? permission : null;
    const replyCreditUntil = input.expect_reply
      ? new Date(Date.now() + REPLY_CREDIT_MS)
      : null;
    const marksBefore = new Map(
      (await this.roster.listOf(managerRunId)).map((row) => [
        row.threadRunId,
        {
          announcedFinish: row.announcedFinish,
          watch: row.watch,
          finishNewsSince: row.finishNewsSince,
        },
      ]),
    );
    const sent: TellThreadsAnswer['sent'] = [];
    const seen = new Set<string>();
    for (const { to, thread } of resolved) {
      if (seen.has(thread.runId)) {
        continue;
      }
      seen.add(thread.runId);
      const newsSince = new Date();
      await this.roster.clearAnnounced(managerRunId, [thread.runId], newsSince);
      // A thread on another machine may answer while this Mac is away, so what it
      // says is heard at its next finish too.
      const watched =
        watch ??
        (input.expect_reply && this.machineActs.isElsewhere(thread.runId)
          ? true
          : undefined);
      if (watched !== undefined) {
        await this.roster.setWatch(managerRunId, [thread.runId], watched);
      }
      const row = await this.sendOne(
        managerRunId,
        to,
        thread,
        input.message,
        replyCreditUntil,
        given,
      );
      sent.push(row);
      const before = marksBefore.get(thread.runId);
      if (row.outcome === 'refused' && before !== undefined) {
        await this.roster.replaceMarks(
          managerRunId,
          thread.runId,
          {
            announcedFinish: null,
            watch: watched ?? before.watch,
            finishNewsSince: newsSince,
          },
          before,
        );
      }
    }
    const reachedAny = sent.some((row) => row.outcome !== 'refused');
    const confirmed = sent.filter(
      (row) => row.outcome !== 'refused' && row.outcome !== 'unknown',
    ).length;
    if (given !== null && confirmed > 0) {
      await this.permissions.announce(managerRunId, given, confirmed);
    }
    return {
      sent,
      unresolved: [],
      ...(watch === undefined || !reachedAny ? {} : { watch }),
      ...(permission === null
        ? {}
        : given === null
          ? {
              permission: {
                status: 'ended',
                waiting: resolved.flatMap(({ to, thread }) =>
                  untold?.has(thread.runId) === true ? [to] : [],
                ),
              },
            }
          : reachedAny
            ? {
                permission: {
                  status: 'given',
                  until: given.until.toISOString(),
                  leftOut: given.leftOut,
                },
              }
            : {}),
    };
  }

  private async permissionFor(
    managerRunId: string,
    projectId: string | null,
    { permission }: TellThreadsInput,
  ): Promise<CheckedPermission | { end: true } | RefusedPermission | null> {
    if (permission === undefined) {
      return null;
    }
    if (projectId !== null) {
      return {
        code: 'ONLY_MANAGER',
        reason:
          'Only the manager passes on a permission of the user. Tell them to give it in the thread itself, or to the manager.',
      };
    }
    return 'end' in permission
      ? permission
      : this.permissions.check(managerRunId, permission);
  }

  private async sendOne(
    managerRunId: string,
    to: string,
    thread: RosterName,
    text: string,
    replyCreditUntil: Date | null,
    permission: CheckedPermission | null,
  ): Promise<TellThreadsAnswer['sent'][number]> {
    const given =
      permission === null
        ? null
        : await this.permissions.give(managerRunId, thread, permission);
    try {
      const answer = await this.delivery.send({
        from: {
          target: 'chat',
          runId: managerRunId,
          memberId: SINGLE_AGENT_NODE,
          conversationId: null,
          caller: SINGLE_AGENT_NODE,
        },
        toRunId: thread.runId,
        text,
        replyCreditUntil,
        ...(given === null ? {} : { permission: given.permission }),
      });
      if (given !== null) {
        await this.permissions.settle(given);
      }
      return {
        to,
        runId: thread.runId,
        title: answer.title,
        outcome: answer.outcome,
        code: answer.reason ?? null,
      };
    } catch (error) {
      const mayHaveIt = error instanceof MachineAnswerLost;
      if (given !== null) {
        await (mayHaveIt
          ? this.permissions.leaveUnconfirmed(given)
          : this.permissions.withdraw(given));
      }
      return {
        to,
        runId: thread.runId,
        title: thread.title,
        outcome: mayHaveIt ? 'unknown' : 'refused',
        code:
          error instanceof BaseException ? error.errorCode : 'DELIVERY_FAILED',
      };
    }
  }

  /** The roster thread `name` names, for a manager's tool that acts on one thread. */
  async resolveThread(
    managerRunId: string,
    name: string,
  ): Promise<RosterThreadResolution> {
    await this.assertManager(managerRunId);
    const found = await this.resolve(name, await this.nameable(managerRunId));
    return 'thread' in found
      ? {
          status: 'resolved',
          runId: found.thread.runId,
          handle: found.thread.handle,
          title: found.thread.title,
        }
      : { status: 'unresolved', ...found };
  }

  async note(
    managerRunId: string,
    input: NoteThreadInput,
  ): Promise<NoteThreadAnswer> {
    await this.assertManager(managerRunId);
    const found = await this.resolve(
      input.thread,
      await this.nameable(managerRunId),
    );
    if (!('thread' in found)) {
      return { status: 'unresolved', ...found };
    }
    const note = input.note?.trim() ? input.note.trim() : null;
    await this.roster.setNote(managerRunId, found.thread.runId, note);
    this.events.publishChanged([found.thread.runId], 'roster');
    return {
      status: 'noted',
      handle: found.thread.handle,
      title: found.thread.title,
    };
  }

  async addTodo(
    managerRunId: string,
    input: AddTodoInput,
  ): Promise<AddTodoAnswer> {
    await this.assertManager(managerRunId);
    let runId: string | null = null;
    if (input.thread) {
      const found = await this.resolve(
        input.thread,
        await this.nameable(managerRunId),
      );
      if (!('thread' in found)) {
        return { status: 'unresolved', ...found };
      }
      runId = found.thread.runId;
    }
    const added = await this.userItems.addForManager({
      text: input.text,
      action: input.action ?? null,
      runId,
      prUrl: input.pr_url ?? null,
    });
    const { id, text } = added.item;
    return added.status === 'closed_by_user'
      ? { status: added.status, id, text, doneAt: added.doneAt }
      : { status: added.status, id, text };
  }

  async closeTodo(
    managerRunId: string,
    input: CloseTodoInput,
  ): Promise<CloseTodoAnswer> {
    await this.assertManager(managerRunId);
    return this.userItems.closeForManager(input.id);
  }

  async answerQuestion(
    managerRunId: string,
    input: AnswerQuestionInput,
  ): Promise<AnswerQuestionAnswer> {
    const roster = await this.nameable(
      managerRunId,
      await this.projectReached(managerRunId),
    );
    const found = await this.resolve(input.thread, roster);
    return 'thread' in found
      ? this.answers.answer(managerRunId, found.thread, input)
      : { status: 'unresolved', ...found };
  }

  /**
   * Archive each named thread the way the sidebar does, after every name has
   * resolved; an archived thread leaves the roster at once.
   */
  async archive(
    managerRunId: string,
    input: ArchiveThreadsInput,
  ): Promise<ArchiveThreadsAnswer> {
    await this.assertManager(managerRunId);
    const rosterThreads = await this.managers.rosterThreads(managerRunId);
    const roster = nameableOf(rosterThreads);
    const shelved = new Set(
      rosterThreads
        .filter(({ run }) => Boolean(run?.archivedAt))
        .map(({ entry }) => entry.threadRunId),
    );
    let shelvedRoster: RosterName[] | null = null;
    const resolved: { to: string; thread: RosterName }[] = [];
    const unresolved: Unresolved[] = [];
    for (const to of input.threads) {
      const found = await this.resolve(to, roster, false);
      if ('thread' in found) {
        resolved.push({ to, thread: found.thread });
        continue;
      }
      shelvedRoster ??= await this.archivedFormerThreads(
        managerRunId,
        new Set(roster.map((thread) => thread.runId)),
      );
      const former = resolveTarget(to, shelvedRoster);
      if (former.kind === 'resolved') {
        shelved.add(former.thread.runId);
        resolved.push({ to, thread: former.thread });
      } else {
        unresolved.push({ to, ...found });
      }
    }
    if (unresolved.length > 0) {
      return { archived: [], unresolved };
    }
    const archived: ArchiveThreadsAnswer['archived'] = [];
    const left: string[] = [];
    const seen = new Set<string>();
    for (const { to, thread } of resolved) {
      if (seen.has(thread.runId)) {
        continue;
      }
      seen.add(thread.runId);
      const row = {
        to,
        handle: thread.handle,
        runId: thread.runId,
        title: thread.title,
      };
      if (thread.runId === managerRunId) {
        archived.push({ ...row, outcome: 'refused', code: 'OWN_RUN' });
        continue;
      }
      if (shelved.has(thread.runId)) {
        left.push(thread.runId);
        archived.push({ ...row, outcome: 'already_archived', code: null });
        continue;
      }
      try {
        await this.machineActs.done(thread.runId, { kind: 'archive' });
        await this.chats.archive(thread.runId);
        left.push(thread.runId);
        archived.push({ ...row, outcome: 'archived', code: null });
      } catch (error) {
        archived.push({
          ...row,
          outcome: 'refused',
          code:
            error instanceof BaseException ? error.errorCode : 'ARCHIVE_FAILED',
        });
      }
    }
    if (left.length > 0) {
      await this.roster.leave(managerRunId, left, new Date());
      this.events.publishChanged(left, 'roster');
    }
    return { archived, unresolved: [] };
  }

  /**
   * Bring each named archived thread back the way the sidebar does, after
   * every name has resolved, and put it back on the roster at once — under its
   * old handle when it had one. Nothing is started in it and nothing is sent.
   */
  async restore(
    managerRunId: string,
    input: RestoreThreadsInput,
  ): Promise<RestoreThreadsAnswer> {
    await this.assertManager(managerRunId);
    const roster = await this.nameable(managerRunId);
    const shelved = await this.everyArchivedThread(managerRunId);
    const resolved: {
      to: string;
      thread: NameableThread;
      archived: boolean;
    }[] = [];
    const unresolved: RestoreThreadsAnswer['unresolved'] = [];
    for (const to of input.threads) {
      const found = resolveTarget(to, shelved, false);
      if (found.kind === 'resolved') {
        resolved.push({ to, thread: found.thread, archived: true });
        continue;
      }
      const active =
        found.kind === 'unknown' ? resolveTarget(to, roster, false) : found;
      if (active.kind === 'resolved') {
        resolved.push({ to, thread: active.thread, archived: false });
        continue;
      }
      const candidates =
        active.kind === 'ambiguous' ? active.candidates : found.candidates;
      unresolved.push({
        to,
        code:
          active.kind === 'ambiguous' ? 'AMBIGUOUS_TARGET' : 'THREAD_NOT_FOUND',
        candidates: candidates.map((thread) => ({
          handle: thread.handle,
          runId: thread.runId,
          title: thread.title,
        })),
      });
    }
    if (unresolved.length > 0) {
      return { restored: [], unresolved };
    }
    const restored: RestoreThreadsAnswer['restored'] = [];
    const back: string[] = [];
    const seen = new Set<string>();
    for (const { to, thread, archived } of resolved) {
      if (seen.has(thread.runId)) {
        continue;
      }
      seen.add(thread.runId);
      const row = {
        to,
        handle: thread.handle,
        runId: thread.runId,
        title: thread.title,
      };
      if (thread.runId === managerRunId) {
        restored.push({ ...row, outcome: 'refused', code: 'OWN_RUN' });
        continue;
      }
      if (!archived) {
        restored.push({ ...row, outcome: 'not_archived', code: null });
        continue;
      }
      try {
        await this.machineActs.done(thread.runId, { kind: 'unarchive' });
        await this.chats.unarchive(thread.runId);
        back.push(thread.runId);
        restored.push({ ...row, outcome: 'restored', code: null });
      } catch (error) {
        restored.push({
          ...row,
          outcome: 'refused',
          code:
            error instanceof BaseException ? error.errorCode : 'RESTORE_FAILED',
        });
      }
    }
    if (back.length === 0) {
      return { restored, unresolved: [] };
    }
    if (await this.roster.join(managerRunId, back, 'manager', new Date())) {
      this.events.publishChanged(back, 'roster');
    }
    const handles = new Map(
      (await this.roster.listOf(managerRunId)).map((entry) => [
        entry.threadRunId,
        entry.handle,
      ]),
    );
    return {
      restored: restored.map((row) =>
        row.outcome === 'restored'
          ? { ...row, handle: handles.get(row.runId) ?? row.handle }
          : row,
      ),
      unresolved: [],
    };
  }

  /**
   * The threads on the asker's roster as the board shows them, finished ones
   * last — each under the handle that asker's other calls know it by.
   */
  async read(managerRunId: string): Promise<ReadCommandCenterAnswer> {
    const projectId = await this.projectReached(managerRunId);
    const roster = await this.managers.rosterThreads(managerRunId, projectId);
    const now = Date.now();
    const [cards, pendingStarts, items] = await Promise.all([
      this.board.cardsOf(
        managerRunId,
        roster.flatMap(({ run }) => (run === null ? [] : [run])),
        now,
      ),
      this.board.pendingStartsOf(managerRunId),
      projectId === null ? this.userItems.listOfManager() : [],
    ]);
    const handles = new Map(
      roster.map(({ entry }) => [entry.threadRunId, entry.handle]),
    );
    const runIds = cards.map(({ run }) => run.id);
    const [requests, permitted] = await Promise.all([
      this.answers.openRequestsOf(runIds),
      this.permissions.untilOf(runIds),
    ]);
    const threads = cards.map((card) =>
      graphThreadOf(
        card,
        requests.get(card.run.id) ?? [],
        permitted.get(card.run.id) ?? null,
      ),
    );
    return {
      generatedAt: new Date(now).toISOString(),
      threads: [
        ...threads.filter((thread) => thread.column !== 'done'),
        ...threads.filter((thread) => thread.column === 'done'),
      ],
      pendingStarts,
      todos: items.map((item) => ({
        id: item.id,
        text: item.text,
        action: item.action,
        thread:
          item.runId === null ? null : (handles.get(item.runId) ?? item.runId),
        prUrl: item.prUrl,
      })),
    };
  }

  /**
   * The threads that left this manager's roster because they were archived —
   * by an earlier call, or by the user from the sidebar — still nameable by
   * their old handles. `except` names roster threads to leave out.
   */
  private async archivedFormerThreads(
    managerRunId: string,
    except: ReadonlySet<string>,
  ): Promise<RosterName[]> {
    const former = (await this.roster.listOf(managerRunId)).filter(
      (row) => !except.has(row.threadRunId),
    );
    if (former.length === 0) {
      return [];
    }
    const archived = await this.runDao.getAll(
      {
        id: { $in: former.map((row) => row.threadRunId) },
        archivedAt: { $ne: null },
      },
      { fields: ['id', 'title'], disableIdentityMap: true },
      this.em.fork(),
    );
    const titles = new Map(archived.map((run) => [run.id, run.title]));
    return former.flatMap((row) =>
      titles.has(row.threadRunId)
        ? [
            {
              handle: row.handle,
              runId: row.threadRunId,
              title: titles.get(row.threadRunId) ?? UNTITLED_THREAD,
              done: false,
            },
          ]
        : [],
    );
  }

  /**
   * Every archived thread a manager may restore: its former roster threads
   * under their old handles, then every other archived chat or team run,
   * newest archive first, with no handle. Titles are matched in memory, where
   * case folds for every script, so only the columns that matching reads are
   * loaded.
   */
  private async everyArchivedThread(
    managerRunId: string,
  ): Promise<NameableThread[]> {
    const former = await this.archivedFormerThreads(managerRunId, new Set());
    const others = await this.runDao.getAll(
      {
        archivedAt: { $ne: null },
        id: { $nin: former.map((thread) => thread.runId) },
        commandCenter: null,
      },
      {
        fields: [
          'id',
          'title',
          'editsTeamSlug',
          'editsProjectId',
          'analysisSourceRunId',
          'analysisTeamSlug',
          'analysisPurpose',
        ],
        orderBy: { archivedAt: 'desc' },
      },
      this.em.fork(),
    );
    return [
      ...former,
      ...others.filter(isMessageableThread).map((run) => ({
        handle: null,
        runId: run.id,
        title: run.title ?? UNTITLED_THREAD,
        done: false,
      })),
    ];
  }

  private async assertManager(managerRunId: string): Promise<void> {
    const run = await this.runDao.getById(managerRunId, this.em.fork());
    if (run === null || run.commandCenter !== true) {
      throw new Error('only the command center manager may call this tool');
    }
  }

  /**
   * The one project whose threads this chat reaches, or null for the manager,
   * which reaches them all. Any other chat is refused.
   */
  private async projectReached(chatRunId: string): Promise<string | null> {
    const run = await this.runDao.getById(chatRunId, this.em.fork());
    if (run !== null && isCommandCenterChat(run)) {
      return null;
    }
    if (run === null || !isProjectChat(run)) {
      throw new Error(
        "only the command center manager or a project's own chat may call this tool",
      );
    }
    return run.editsProjectId;
  }

  private async nameable(
    managerRunId: string,
    projectId: string | null = null,
  ): Promise<RosterName[]> {
    return nameableOf(
      await this.managers.rosterThreads(managerRunId, projectId),
    );
  }

  /** A name on the roster, or why not — `NOT_MANAGED` for a thread that exists off it. */
  private async resolve(
    name: string,
    roster: readonly RosterName[],
    preferUnfinished = true,
  ): Promise<{ thread: RosterName } | Omit<Unresolved, 'to'>> {
    const resolution = resolveTarget(name, roster, preferUnfinished);
    if (resolution.kind === 'resolved') {
      return { thread: resolution.thread };
    }
    if (resolution.kind === 'ambiguous') {
      return {
        code: 'AMBIGUOUS_TARGET',
        candidates: candidatesOf(resolution.candidates),
      };
    }
    const existing = await this.runDao.getById(name.trim(), this.em.fork());
    return {
      code:
        existing !== null && isMessageableThread(existing)
          ? 'NOT_MANAGED'
          : 'THREAD_NOT_FOUND',
      candidates: candidatesOf(resolution.candidates),
    };
  }
}
