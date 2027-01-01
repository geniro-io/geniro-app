import type { EntityManager } from '@mikro-orm/sqlite';

import type {
  StartRunsAs,
  ThreadStartsCardInput,
} from '../../v1/agents/chat.types';
import type { StartGroupWork } from '../../v1/command-center/command-center.types';
import { CommandCenterStartGroup } from '../../v1/command-center/entity/command-center-start-group.entity';
import { CommandCenterThreadStart } from '../../v1/command-center/entity/command-center-thread-start.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import type { ManagerFeed, StartCall } from './stand-manager-starts-feed';
import type { GroupSpec, WorkSpec } from './stand-manager-starts-groups';
import {
  ago,
  doneRow,
  MANAGER_CHAT_ID,
  type Roster,
  type Thread,
} from './stand-manager-starts-roster';
import {
  questionRequestId,
  threadRunId,
  writeThread,
} from './stand-manager-starts-threads';
import { type ManagerProjects, runsAsOf } from './stand-manager-starts-world';
import { fixtureId } from './ui-fixtures.seeder';

/** The request a Start waits on names no project the drain can find, so it stays Starting. */
const UNDRAINED_PROJECT_ID = 'stand-board-project-manager-undrained';

export const relayIdOf = (key: string): string => `thread_question#${key}`;

const groupIdOf = (key: string): string =>
  fixtureId(`stand-mstarts-group-${key}`);

const startIdOf = (key: string): string =>
  fixtureId(`stand-mstarts-start-${key}`);

const cardIdOf = (key: string): string =>
  `command-center-starts:${groupIdOf(key)}`;

export interface Writing {
  em: EntityManager;
  projects: ManagerProjects;
  feed: ManagerFeed;
  roster: Roster;
}

/** A group as written, before the manager chat gives it its item ids. */
export interface WrittenGroup {
  spec: GroupSpec;
  askSeq: number;
  concludedSeq: number | null;
  works: StartGroupWork[];
  threads: Map<string, Thread>;
}

interface WrittenWork {
  work: WorkSpec;
  call: StartCall;
  groupWork: StartGroupWork;
  thread: Thread | null;
}

/** One request: its thread when it has one, its row, and the call that asked for it. */
function writeWork(
  { em, projects, roster }: Writing,
  group: GroupSpec,
  work: WorkSpec,
): WrittenWork {
  const project = projects[work.project];
  const runsAs = runsAsOf(work.worker);
  const startId = startIdOf(work.key);
  const requestedAt = ago(group.minutesAgo);
  const { end } = work;
  const threadMinutesAgo = group.minutesAgo - 4;
  const started = end.on === 'thread' || end.on === 'deleted';
  const runId = started ? threadRunId(work.key) : null;
  if (end.on === 'thread') {
    writeThread(em, {
      key: work.key,
      title: work.title,
      brief: work.brief,
      project,
      runsAs,
      minutesAgo: threadMinutesAgo,
      standing: end.standing,
      archived: end.archived,
    });
  }
  const gone = end.on === 'deleted' || (end.on === 'thread' && end.archived);
  const thread = started
    ? roster.join(
        work.key,
        work.title,
        'manager',
        requestedAt,
        gone ? ago(threadMinutesAgo) : null,
      )
    : null;
  writeStartRow(em, {
    startId,
    projectId: project.id,
    runsAs,
    work,
    runId,
    requestedAt,
  });
  return {
    work,
    thread,
    call: {
      groupId: groupIdOf(group.key),
      startId,
      runsAs,
      input: {
        project: project.name,
        title: work.title,
        brief: work.brief,
        ...('savedAgent' in work.worker
          ? { saved_agent: work.worker.argument }
          : {}),
      },
    },
    groupWork: {
      kind: 'thread',
      id: startId,
      title: work.title,
      projectId: project.id,
      runsAs,
      location: null,
      requestedAt: requestedAt.toISOString(),
      runId,
      ended:
        end.on === 'declined'
          ? 'declined'
          : end.on === 'unstartable'
            ? 'failed'
            : null,
      reason: end.on === 'unstartable' ? end.reason : null,
    },
  };
}

function writeStartRow(
  em: EntityManager,
  spec: {
    startId: string;
    projectId: string;
    runsAs: StartRunsAs;
    work: WorkSpec;
    runId: string | null;
    requestedAt: Date;
  },
): void {
  const { work, runsAs, requestedAt, runId } = spec;
  const { end } = work;
  const approved = end.on !== 'waiting' && end.on !== 'declined';
  em.create(
    CommandCenterThreadStart,
    {
      id: spec.startId,
      managerRunId: MANAGER_CHAT_ID,
      projectId:
        end.on === 'starting'
          ? fixtureId(UNDRAINED_PROJECT_ID)
          : spec.projectId,
      title: work.title,
      brief: work.brief,
      agentKind: runsAs.kind === 'cli' ? runsAs.id : null,
      teamSlug: runsAs.kind === 'team' ? runsAs.id : null,
      agentId: runsAs.kind === 'agent' ? runsAs.id : null,
      note: null,
      watch: false,
      requestedAt,
      approvedAt: approved ? requestedAt : null,
      declinedAt: end.on === 'declined' ? requestedAt : null,
      startingAt: runId === null ? null : requestedAt,
      runId,
      reportedAt: runId === null ? null : requestedAt,
      failedAt: end.on === 'unstartable' ? requestedAt : null,
      failure: end.on === 'unstartable' ? end.reason : null,
      createdAt: requestedAt,
      updatedAt: requestedAt,
    },
    { partial: true },
  );
}

/** A request of the user's, the card that answered it and what its threads did next. */
export function writeGroup(writing: Writing, spec: GroupSpec): WrittenGroup {
  const { feed, projects } = writing;
  const written = spec.works.map((work) => writeWork(writing, spec, work));
  feed.at(spec.minutesAgo);
  const askSeq = feed.asks(spec.ask);
  const calls = written.map(({ call }) => call);
  if (spec.script) {
    feed.startThreadsFromScript(calls);
  } else {
    calls.forEach((call) => feed.startThread(call));
  }
  feed.answers(spec.words);
  const card: ThreadStartsCardInput = {
    groupId: groupIdOf(spec.key),
    works: written.map(({ work, call }) => ({
      workId: call.startId,
      title: work.title,
      project: projects[work.project].name,
      brief: work.brief,
      runsAs: call.runsAs,
    })),
  };
  feed.startCard(
    cardIdOf(spec.key),
    card,
    !spec.works.some((work) => work.end.on === 'waiting'),
  );
  feed.at(spec.minutesAgo - 5);
  for (const { work, thread } of written) {
    if (thread !== null) {
      tellThread(writing, spec, work, thread);
    }
  }
  const concludedSeq =
    spec.conclusion === undefined
      ? null
      : feed.reports(
          groupIdOf(spec.key),
          spec.works.filter((work) => work.end.on !== 'declined').length,
          spec.conclusion,
        );
  return {
    spec,
    askSeq,
    concludedSeq,
    works: written.map(({ groupWork }) => groupWork),
    threads: new Map(
      written.flatMap(({ work, thread }) =>
        thread === null ? [] : [[work.key, thread] as const],
      ),
    ),
  };
}

/** The row the command center writes when a thread ends or asks; `ownRows` ones tell it themselves. */
function tellThread(
  { feed }: Writing,
  group: GroupSpec,
  work: WorkSpec,
  thread: Thread,
): void {
  const { end } = work;
  if (end.on !== 'thread' || end.archived || group.ownRows) {
    return;
  }
  const { standing } = end;
  if (standing.kind === 'finished') {
    feed.threadDone(`${thread.handle} is done`, [
      doneRow(thread, standing.report),
    ]);
  } else if (standing.kind === 'failed') {
    feed.threadDone(`${thread.handle} failed`, [
      doneRow(thread, null, { failed: true }),
    ]);
  } else if (standing.kind === 'asking') {
    feed.at(group.minutesAgo - 6);
    feed.relayedQuestion(relayIdOf(thread.key), {
      threadRunId: thread.runId,
      threadRequestId: questionRequestId(thread.key),
      handle: thread.handle,
      threadTitle: thread.title,
      questions: standing.questions,
    });
  }
}

/** The group rows, once the manager chat's own rows have their ids. */
export function writeGroupRows(
  em: EntityManager,
  groups: readonly WrittenGroup[],
): void {
  const managerRunId = MANAGER_CHAT_ID;
  const openers = new Map(
    [...em.getUnitOfWork().getPersistStack()].flatMap((entity) =>
      entity instanceof Item && entity.runId === managerRunId
        ? [[entity.seq, entity.id] as const]
        : [],
    ),
  );
  groups.forEach(({ spec, askSeq, concludedSeq, works }, index) => {
    const nextAskSeq = groups[index + 1]?.askSeq ?? null;
    const requestedAt = ago(spec.minutesAgo);
    const standing = spec.works.some((work) => work.end.on === 'waiting');
    const toldSeq = concludedSeq ?? (spec.untold ? null : nextAskSeq);
    em.create(
      CommandCenterStartGroup,
      {
        id: groupIdOf(spec.key),
        managerRunId,
        turnKey: openers.get(askSeq) ?? null,
        works: JSON.stringify(works),
        askedByUser: true,
        cardId: cardIdOf(spec.key),
        answeredAt: standing ? null : requestedAt,
        answerToldSeq: standing ? null : (concludedSeq ?? nextAskSeq),
        toldSeq,
        wakeDropped: false,
        createdAt: requestedAt,
        updatedAt: requestedAt,
      },
      { partial: true },
    );
  });
}
