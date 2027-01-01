import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import {
  McpTrackerReadsService,
  type TrackerConnection,
  type TrackerConnectionRef,
  type TrackerRead,
} from '../../mcp-registry/services/mcp-tracker-reads.service';
import {
  ISSUE_TRACKERS,
  type IssueTrackerKind,
} from '../../mcp-registry/utils/issue-trackers';
import { TrackerReadError } from '../../mcp-registry/utils/tracker-read-error';
import { ProjectDao } from '../../projects/dao/project.dao';
import { taskIdentifier } from '../../projects/utils/project-key';
import { TaskDao } from '../../tasks/dao/task.dao';
import type { Task } from '../../tasks/entity/task.entity';
import { TasksService } from '../../tasks/services/tasks.service';
import type { TaskWire } from '../../tasks/tasks.types';
import { quietColumn } from '../../tasks/utils/armed-intake';
import { standsForIssue, trackerOf } from '../../tasks/utils/task-tracker';
import { createTurnSemaphore } from '../../teams/utils/turn-semaphore';
import type {
  RefreshedCardsWire,
  TakeIssuesRequest,
  TakenIssuesWire,
  TrackerConnectionsWire,
  TrackerFailureCode,
  TrackerIssuesRequest,
  TrackerIssuesWire,
} from '../task-trackers.types';
import type {
  IssueTracker,
  TrackerIssue,
  TrackerIssueReading,
} from '../trackers/issue-tracker';
import { jiraTracker } from '../trackers/jira-tracker';
import { linearTracker } from '../trackers/linear-tracker';

/** How long one press may take, connecting included. The gateway and the renderer each wait a little longer (`LONG_POSTS`, `TRACKER_ROUTE_TIMEOUT_MS`). */
const PRESS_DEADLINE_MS = 60_000;
/** How long a list that is read waits for the texts of its issues. */
const TEXTS_DEADLINE_MS = 15_000;
const READS_AT_ONCE = 4;

const TRACKERS: Readonly<Record<IssueTrackerKind, IssueTracker>> = {
  linear: linearTracker,
  jira: jiraTracker,
};

/** One press of the user's: when it began and how its trackers are read. */
interface Press {
  at: string;
  read: (
    connection: TrackerConnection,
    projectIds: readonly string[],
    /** Gives up sooner than the press itself. */
    withinMs?: number,
  ) => TrackerRead;
}

interface LinkedCard {
  task: Task;
  kind: IssueTrackerKind;
  issueId: string;
  /** What is still to be asked, the connection it was last read through first. */
  left: TrackerConnection[];
  failure: TrackerFailureCode | null;
  /** The connection `failure` was answered by; null when none was asked. */
  failedBy: TrackerConnectionRef | null;
  found: {
    issue: TrackerIssue | null;
    ref: TrackerConnectionRef;
  } | null;
}

/**
 * Takes issues of Linear and Jira onto a board and refreshes the cards made of
 * them. Every read starts in a route a person's press reached: nothing here
 * runs at boot, on a timer or on an event, and nothing is written back.
 */
@Injectable()
export class TaskTrackersService {
  private readonly logger = new Logger(TaskTrackersService.name);
  pressDeadlineMs = PRESS_DEADLINE_MS;
  textsDeadlineMs = TEXTS_DEADLINE_MS;

  constructor(
    private readonly em: EntityManager,
    private readonly reads: McpTrackerReadsService,
    private readonly tasks: TasksService,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
  ) {}

  async connections(projectId: string): Promise<TrackerConnectionsWire> {
    await this.requireProject(projectId, this.em.fork());
    return {
      connections: (await this.reads.connectionsOf(projectId)).map(
        ({ ref, kind, status }) => ({
          ref,
          kind,
          status,
          title: ISSUE_TRACKERS[kind].title,
        }),
      ),
    };
  }

  async issues({
    projectId,
    connection: ref,
    query,
  }: TrackerIssuesRequest): Promise<TrackerIssuesWire> {
    const connection = await this.readable(projectId, ref);
    const { kind } = connection;
    return this.pressed(kind, 'list', async (press) => {
      const { textFailures, ...list } = await this.asked(ref, () =>
        TRACKERS[kind].list(
          press.read(connection, [projectId]),
          query ?? null,
          () => press.read(connection, [projectId], this.textsDeadlineMs),
        ),
      );
      this.logFailures('list', kind, list.issues.length, textFailures);
      // Refused texts leave the list on show: they neither mark the sign-in nor clear it.
      if (!textFailures.some(({ code }) => isSignInRefusal(code))) {
        this.reads.noteSignInRefusal(ref, null);
      }
      const em = this.em.fork();
      const projects = new Map(
        (await this.projectDao.listAll(em)).map((project) => [
          project.id,
          project,
        ]),
      );
      const cards = (await this.taskDao.listIssueRefs(null, em)).filter(
        (card) => projects.has(card.projectId),
      );
      return {
        ...list,
        issues: list.issues.map(({ cut: _, ...issue }) => ({
          ...issue,
          cards: cards
            .filter((card) => standsForIssue(card, { ...issue, kind }))
            .map((card) => {
              const project = projects.get(card.projectId);
              return {
                taskId: card.id,
                identifier: taskIdentifier(
                  project?.taskKey ?? null,
                  card.number,
                ),
                projectId: card.projectId,
                projectName: project?.name ?? '',
                linked: card.trackerKind !== null,
              };
            }),
        })),
        readAt: press.at,
      };
    });
  }

  /**
   * A card for each named issue the board has none for, in the column nothing
   * starts by itself. What stands on the board already is left as it is.
   */
  async take({
    projectId,
    connection: ref,
    issueIds,
  }: TakeIssuesRequest): Promise<TakenIssuesWire> {
    const connection = await this.readable(projectId, ref);
    const { kind } = connection;
    const held = await this.taskDao.listIssueRefs(projectId, this.em.fork());
    const standing: TakenIssuesWire['already'] = [];
    const ids = [...new Set(issueIds)].filter((id) => {
      const card = held.find(
        (known) => known.trackerKind === kind && known.trackerIssueId === id,
      );
      if (card !== undefined) {
        standing.push({ id, taskId: card.id, issueKey: card.sourceRef ?? '' });
      }
      return card === undefined;
    });
    if (ids.length === 0) {
      return { added: [], already: standing, failed: [] };
    }
    return this.pressed(kind, 'take', async (press) => {
      const readings = await TRACKERS[kind].issues(
        press.read(connection, [projectId]),
        ids,
      );
      const failed: TakenIssuesWire['failed'] = [];
      const read: TrackerIssue[] = [];
      const codes: (TrackerFailureCode | null)[] = [];
      for (const id of ids) {
        const reading = readings.get(id) ?? 'missing';
        const code = failureOf(reading);
        codes.push(code);
        if (code !== null) {
          failed.push({ id, code });
        } else {
          read.push(reading as TrackerIssue);
        }
      }
      this.noteAnswers(ref, codes);
      const { added, already } = await this.file(projectId, read, {
        kind,
        readAt: press.at,
        ref,
      });
      this.logFailures('take', kind, ids.length, failed);
      return { added, already: [...standing, ...already], failed };
    });
  }

  /** Reads the originals of these cards again; whatever was read is kept when the rest fails. */
  async refresh(taskIds: readonly string[]): Promise<RefreshedCardsWire> {
    const cards = await this.linkedCards(taskIds);
    const kinds = [...new Set(cards.map((card) => card.kind))].join(', ');
    return this.pressed(kinds, 'refresh', async (press) => {
      await this.readCards(cards, press);
      const linked = new Set(cards.map(({ task }) => task.id));
      const result: RefreshedCardsWire = {
        updated: [],
        unchanged: [...new Set(taskIds)].filter((id) => !linked.has(id)),
        missing: [],
        failed: [],
      };
      for (const { task, kind, issueId, failure, found } of cards) {
        if (found === null) {
          result.failed.push({
            taskId: task.id,
            code: failure ?? 'TRACKER_NOT_READY',
          });
          continue;
        }
        const outcome = await this.tasks.applyTracker(task.id, {
          kind,
          issueId,
          readAt: press.at,
          connection: found.ref,
          issue: found.issue,
        });
        result[outcome].push(task.id);
      }
      this.logFailures('refresh', kinds, cards.length, result.failed);
      return result;
    });
  }

  unlink(taskId: string): Promise<TaskWire> {
    return this.tasks.unlinkTracker(taskId);
  }

  /** Asks each card's connections in turn: an issue is gone only when every one of them says so, since another account may simply not see it. */
  private async readCards(cards: LinkedCard[], press: Press): Promise<void> {
    const readers = new Map<string, TrackerRead>();
    const missedBy = new Map<LinkedCard, TrackerConnectionRef>();
    const answered = new Map<
      string,
      { ref: TrackerConnectionRef; codes: (TrackerFailureCode | null)[] }
    >();
    for (;;) {
      const rounds = Map.groupBy(
        cards.filter((card) => card.found === null && card.left.length > 0),
        (card) => keyOf(card.left[0]!.ref),
      );
      if (rounds.size === 0) {
        break;
      }
      await Promise.all(
        [...rounds].map(async ([key, asked]) => {
          const connection = asked[0]!.left[0]!;
          const { ref, kind } = connection;
          const read =
            readers.get(key) ?? press.read(connection, projectsOf(cards, key));
          readers.set(key, read);
          const readings = await TRACKERS[kind].issues(read, [
            ...new Set(asked.map((card) => card.issueId)),
          ]);
          const codes = answered.get(key)?.codes ?? [];
          answered.set(key, { ref, codes });
          for (const card of asked) {
            card.left.shift();
            const reading = readings.get(card.issueId) ?? 'missing';
            codes.push(failureOf(reading));
            if (reading === 'missing') {
              missedBy.set(card, missedBy.get(card) ?? ref);
            } else if (reading instanceof TrackerReadError) {
              if (card.failure === null) {
                card.failure = reading.code;
                card.failedBy = ref;
              }
            } else {
              card.found = { issue: reading, ref };
            }
          }
        }),
      );
    }
    for (const [card, ref] of missedBy) {
      if (card.found === null && card.failure === null) {
        card.found = { issue: null, ref };
      }
    }
    for (const [key, { ref, codes }] of answered) {
      // A refusal marks the connection only when the press will show its words.
      const shown = cards.flatMap(({ found, failedBy, failure }) =>
        found === null && failedBy !== null && keyOf(failedBy) === key
          ? [failure]
          : [],
      );
      if (shown.some(isSignInRefusal)) {
        this.noteAnswers(ref, shown);
      } else if (!codes.some(isSignInRefusal)) {
        this.noteAnswers(ref, codes);
      }
    }
  }

  /** Marks the connection a whole press was refused by. */
  private async asked<T>(
    ref: TrackerConnectionRef,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof TrackerReadError) {
        this.noteAnswers(ref, [error.code]);
      }
      throw error;
    }
  }

  /** What a connection's answers say of its sign-in: a refusal marks it, a read clears it, anything else says nothing. */
  private noteAnswers(
    ref: TrackerConnectionRef,
    codes: readonly (TrackerFailureCode | null)[],
  ): void {
    if (codes.includes('TRACKER_NO_SITE')) {
      this.reads.noteSignInRefusal(ref, 'no_site');
    } else if (codes.includes('TRACKER_REFUSED')) {
      this.reads.noteSignInRefusal(ref, 'refused');
    } else if (
      codes.some((code) => code === null || code === 'TRACKER_ISSUE_MISSING')
    ) {
      this.reads.noteSignInRefusal(ref, null);
    }
  }

  private async linkedCards(taskIds: readonly string[]): Promise<LinkedCard[]> {
    const tasks = await this.taskDao.listByIds(
      [...new Set(taskIds)],
      this.em.fork(),
    );
    const connections = new Map<string, Promise<TrackerConnection[]>>();
    const cards = await Promise.all(
      tasks.map(async (task): Promise<LinkedCard | null> => {
        const tracker = trackerOf(task);
        if (tracker === null) {
          return null;
        }
        const ofProject =
          connections.get(task.projectId) ??
          this.reads.connectionsOf(task.projectId);
        connections.set(task.projectId, ofProject);
        const same = (await ofProject).filter(
          (connection) => connection.kind === tracker.kind,
        );
        const last = keyOf(tracker.state.connection);
        return {
          task,
          kind: tracker.kind,
          issueId: tracker.issueId,
          left: same
            .filter(isReadable)
            .sort(
              (a, b) =>
                Number(keyOf(b.ref) === last) - Number(keyOf(a.ref) === last),
            ),
          failure: unreadOf(same, last),
          failedBy: null,
          found: null,
        };
      }),
    );
    return cards.filter((card) => card !== null);
  }

  /** The board is checked and the cards are filed in the project's own line, so two devices adding one issue at once make one card. */
  private async file(
    projectId: string,
    issues: readonly TrackerIssue[],
    from: { kind: IssueTrackerKind; readAt: string; ref: TrackerConnectionRef },
  ): Promise<Pick<TakenIssuesWire, 'added' | 'already'>> {
    const { kind, readAt, ref } = from;
    const added: Task[] = [];
    const already: TakenIssuesWire['already'] = [];
    await this.tasks.serialized(projectId, () =>
      this.em.fork().transactional(async (tx) => {
        const project = await this.requireProject(projectId, tx);
        const held = await this.taskDao.listIssueRefs(projectId, tx);
        for (const issue of issues) {
          const card = held.find((known) =>
            standsForIssue(known, { ...issue, kind }),
          );
          if (card !== undefined) {
            already.push({
              id: issue.id,
              taskId: card.id,
              issueKey: issue.key,
            });
            continue;
          }
          added.push(
            await this.tasks.insertCard(
              {
                projectId,
                title: issue.title,
                description: issue.description ?? undefined,
                status: quietColumn(project),
                type: issue.type,
                priority: issue.priority,
                dueDate: issue.dueDate ?? undefined,
                tracker: {
                  kind,
                  issueId: issue.id,
                  key: issue.key,
                  url: issue.url,
                  state: {
                    status: issue.status,
                    readAt,
                    missing: false,
                    cut: issue.cut,
                    connection: ref,
                  },
                },
              },
              tx,
            ),
          );
        }
      }),
    );
    for (const card of added) {
      this.tasks.announceInPlace(card);
    }
    return {
      added: added.map((card) => ({
        id: card.trackerIssueId ?? '',
        taskId: card.id,
        issueKey: card.sourceRef ?? '',
      })),
      already,
    };
  }

  private async readable(
    projectId: string,
    ref: TrackerConnectionRef,
  ): Promise<TrackerConnection> {
    await this.requireProject(projectId, this.em.fork());
    const connection = (await this.reads.connectionsOf(projectId)).find(
      (held) => keyOf(held.ref) === keyOf(ref),
    );
    if (connection === undefined) {
      throw new NotFoundException(
        'TRACKER_CONNECTION_UNKNOWN',
        'this project has no such MCP server for an issue tracker',
      );
    }
    if (!isReadable(connection)) {
      throw refusal(
        connection.status === 'off' ? 'TRACKER_OFF' : 'TRACKER_NOT_READY',
      );
    }
    return connection;
  }

  private async requireProject(projectId: string, em: EntityManager) {
    const project = await this.projectDao.getById(projectId, em);
    if (project === null) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${projectId}`,
      );
    }
    return project;
  }

  private logFailures(
    action: 'list' | 'take' | 'refresh',
    what: string,
    asked: number,
    failed: readonly { code: TrackerFailureCode }[],
  ): void {
    if (failed.length > 0) {
      const codes = [...new Set(failed.map(({ code }) => code))].join(', ');
      this.logger.warn(
        `tracker ${action} ${what}: ${failed.length} of ${asked} not read (${codes})`,
      );
    }
  }

  /** Runs one press under its deadline, at most {@link READS_AT_ONCE} calls at a time. What it logs names no issue and no word of a tracker. */
  private async pressed<T>(
    what: string,
    action: 'list' | 'take' | 'refresh',
    work: (press: Press) => Promise<T>,
  ): Promise<T> {
    const started = Date.now();
    const deadline = AbortSignal.timeout(this.pressDeadlineMs);
    const slots = createTurnSemaphore(READS_AT_ONCE);
    const read: Press['read'] = (connection, projectIds, withinMs) => {
      const signal =
        withinMs === undefined
          ? deadline
          : AbortSignal.any([deadline, AbortSignal.timeout(withinMs)]);
      const one = this.reads.reader(connection, projectIds, signal);
      return async (call) => {
        const slot = await slots.acquire(signal);
        if (slot === null) {
          throw new TrackerReadError('TRACKER_NO_ANSWER');
        }
        try {
          return await one(call);
        } finally {
          slot.release();
        }
      };
    };
    let outcome = 'ok';
    try {
      return await work({ at: new Date(started).toISOString(), read });
    } catch (error) {
      if (!(error instanceof TrackerReadError)) {
        outcome = 'failed';
        throw error;
      }
      outcome = error.code;
      throw refusal(error.code);
    } finally {
      this.logger.log(
        `tracker ${action} ${what}: ${outcome} in ${Date.now() - started} ms`,
      );
    }
  }
}

/** The projects whose cards are still to be asked of this connection. */
function projectsOf(cards: readonly LinkedCard[], key: string): string[] {
  return [
    ...new Set(
      cards
        .filter(({ left }) => left.some(({ ref }) => keyOf(ref) === key))
        .map(({ task }) => task.projectId),
    ),
  ];
}

const isReadable = ({ status }: TrackerConnection): boolean =>
  status === 'ready' || status === 'failed';

/** Why a card may not be called gone whatever its other connections answer: the one it was last read through, or every one, cannot be asked. */
function unreadOf(
  connections: readonly TrackerConnection[],
  last: string,
): TrackerFailureCode | null {
  const held = connections.find(({ ref }) => keyOf(ref) === last);
  if (held !== undefined && !isReadable(held)) {
    return held.status === 'off' ? 'TRACKER_OFF' : 'TRACKER_NOT_READY';
  }
  return connections.length > 0 &&
    connections.every(({ status }) => status === 'off')
    ? 'TRACKER_OFF'
    : null;
}

const isSignInRefusal = (code: TrackerFailureCode | null): boolean =>
  code === 'TRACKER_REFUSED' || code === 'TRACKER_NO_SITE';

function keyOf({ projectId, name }: TrackerConnectionRef): string {
  return JSON.stringify([projectId, name]);
}

function failureOf(reading: TrackerIssueReading): TrackerFailureCode | null {
  if (reading === 'missing') {
    return 'TRACKER_ISSUE_MISSING';
  }
  return reading instanceof TrackerReadError ? reading.code : null;
}

const REFUSALS: Readonly<Record<TrackerFailureCode, string>> = {
  TRACKER_OFF: 'this MCP server is switched off for the project',
  TRACKER_NOT_READY: 'this MCP server is not signed in or not ready',
  TRACKER_TOOLS_CHANGED: 'the tracker answered in a way Geniro cannot read',
  TRACKER_REFUSED: 'the tracker refused this sign-in',
  TRACKER_BUSY: 'the tracker is limiting requests',
  TRACKER_NO_ANSWER: 'the tracker gave no answer',
  TRACKER_NO_SITE: 'this sign-in sees no Jira site',
  TRACKER_ISSUE_MISSING: 'the tracker has no such issue',
};

function refusal(code: TrackerFailureCode): ConflictException {
  return new ConflictException(code, REFUSALS[code]);
}
