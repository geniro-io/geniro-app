import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import {
  type AskAction,
  HOST_QUESTION_TOOL,
  type HostQuestion,
  SINGLE_AGENT_NODE,
  type StoredThreadOutcome,
} from '../../v1/agents/chat.types';
import {
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../v1/agents/utils/host-question';
import { serializePendingQuestion } from '../../v1/agents/utils/pending-question';
import type { QuestionAttachment } from '../../v1/agents/utils/question-attachments';
import { writeThreadOutcome } from '../../v1/agents/utils/run-goals';
import { serializeMemberQuestions } from '../../v1/agents/utils/team-member-questions';
import { writeUserFlag } from '../../v1/agents/utils/user-flag';
import { Project } from '../../v1/projects/entity/project.entity';
import { PROJECT_DEFAULT_MAX_CONCURRENT } from '../../v1/projects/projects.types';
import { Run } from '../../v1/runs/entity/run.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { Task } from '../../v1/tasks/entity/task.entity';
import type {
  TaskHandoff,
  TaskPriority,
  TaskStatus,
  TaskType,
} from '../../v1/tasks/tasks.types';
import {
  fixtureId,
  type PullRequestRef,
  reply,
  type SeedItem,
  type TeamRunSpec,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

/** One card: its run is `stand-board-<key>` and the card itself `stand-board-card-<key>`. */
export interface BoardCard {
  key: string;
  /** The key of the epic it belongs to. */
  epic?: string;
  type?: TaskType;
  number: number;
  title: string;
  status: TaskStatus;
  report?: { markdown: string; reportedAt: Date };
  runStatus?: 'failed';
  /** A card nobody has run yet: no run row to point at. */
  unstarted?: true;
  /** The run it points at, when that run is not `stand-board-<key>`. */
  runId?: string;
  description?: string;
  priority?: TaskPriority;
  labels?: string[];
  /** `YYYY-MM-DD`, as the card stores it. */
  dueDate?: string;
  /** The keys of the cards it waits for. */
  blockedBy?: string[];
  handoff?: TaskHandoff;
  agentKind?: AgentKind;
  /** Who works on it; none = the project's. */
  agentId?: string;
  teamSlug?: string;
  /** The thread that plans this epic, which the card names and which names no card. */
  plannerRunId?: string;
}

/** The id of the card `key` of a seeded board. */
export function boardCardId(key: string): string {
  return fixtureId(`stand-board-card-${key}`);
}

export interface BoardProject {
  key: string;
  name: string;
  taskKey: string;
  folder: string;
  taskCounter: number;
  description?: string;
  teamSlug?: string;
  /** The saved agent that works it by default, in place of a CLI. */
  agentId?: string;
  autopilotEnabled: boolean;
  autopilotFailureStreak?: number;
  autopilotLimitUntil?: Date;
}

/**
 * The folder of a seeded board project, inside the stand's own profile: a
 * folder in the checkout the stand runs from would hand a card's or a
 * schedule's worktree to the checkout's own repository.
 */
export function standProjectFolder(userDataDir: string, key: string): string {
  return join(userDataDir, 'stand-folders', key);
}

/** A project row for a board, and its folder on disk: a project whose folder is missing refuses every run. */
export function writeBoardProject(
  em: EntityManager,
  spec: BoardProject,
  at: Date,
): Project {
  mkdirSync(spec.folder, { recursive: true });
  return em.create(Project, {
    id: fixtureId(`stand-board-project-${spec.key}`),
    name: spec.name,
    folder: spec.folder,
    taskKey: spec.taskKey,
    taskCounter: spec.taskCounter,
    groupId: null,
    description: spec.description ?? null,
    instructions: null,
    instructionBlocks: null,
    instructionsRevision: 0,
    agentKind:
      spec.teamSlug === undefined && spec.agentId === undefined
        ? AgentKind.Claude
        : null,
    agentId: spec.agentId ?? null,
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: null,
    approval: null,
    configDir: null,
    teamSlug: spec.teamSlug ?? null,
    autopilotEnabled: spec.autopilotEnabled,
    autopilotIntakeStatus: 'todo',
    autopilotMaxConcurrent: PROJECT_DEFAULT_MAX_CONCURRENT,
    autopilotFailureStreak: spec.autopilotFailureStreak ?? 0,
    autopilotLimitUntil: spec.autopilotLimitUntil ?? null,
    createWorktree: true,
    provider: 'geniro',
    lessons: null,
    createdAt: at,
    updatedAt: at,
  });
}

/** What a seeded run carries beyond what {@link writeChat} takes. */
export type RunPatch = Partial<
  Pick<
    Run,
    | 'status'
    | 'projectId'
    | 'projectSource'
    | 'taskId'
    | 'taskIdentifier'
    | 'runOutcomes'
    | 'archivedAt'
    | 'analysisPurpose'
    | 'attentionAt'
    | 'profileId'
    | 'agentId'
    | 'workerName'
    | 'agentCopy'
  >
>;

/** Sets what a seeded run carries beyond what {@link writeChat} takes, on the row it just wrote; `id` is its id before {@link fixtureId}. */
export function patchSeededRun(
  em: EntityManager,
  id: string,
  patch: RunPatch,
): void {
  patchRun(em, fixtureId(id), patch);
}

/** Sets what a seeded run carries beyond what {@link writeChat} takes, on the row of that run id it just wrote. */
export function patchRun(
  em: EntityManager,
  runId: string,
  patch: RunPatch,
): void {
  const run = em.getUnitOfWork().getById(Run, runId);
  if (run === undefined) {
    throw new Error(
      `the seeded run ${runId} was not written before it was patched`,
    );
  }
  Object.assign(run, patch);
}

/** Sets what a board card's run carries, on the row {@link writeBoardStates} wrote as `stand-board-<key>`. */
export function linkRun(em: EntityManager, key: string, patch: RunPatch): void {
  patchSeededRun(em, `stand-board-${key}`, patch);
}

/** Writes a card on its project and, once it has been run, points its run at it, both ways. */
export function writeBoardCard(
  em: EntityManager,
  project: Project,
  card: BoardCard,
  at: Date,
): void {
  const task = em.create(Task, {
    id: boardCardId(card.key),
    projectId: project.id,
    type: card.type ?? 'task',
    parentId: card.epic === undefined ? null : boardCardId(card.epic),
    handoff: card.handoff === undefined ? null : JSON.stringify(card.handoff),
    title: card.title,
    number: card.number,
    description: card.description ?? null,
    attachments: '[]',
    status: card.status,
    labels: JSON.stringify(card.labels ?? []),
    blockedBy: JSON.stringify((card.blockedBy ?? []).map(boardCardId)),
    source: 'geniro',
    sourceRef: null,
    folder: null,
    agentKind: card.agentKind ?? null,
    model: null,
    effort: null,
    modelParameters: null,
    approval: null,
    configDir: null,
    agentId: card.agentId ?? null,
    teamSlug: card.teamSlug ?? null,
    createWorktree: null,
    branch: null,
    worktreePath: null,
    runId: card.unstarted
      ? (card.plannerRunId ?? null)
      : (card.runId ?? fixtureId(`stand-board-${card.key}`)),
    report: card.report?.markdown ?? null,
    reportedAt: card.report?.reportedAt ?? null,
    stoppedAt: null,
    interruptedBy: null,
    prepareFailedAt: null,
    prepareFailedReason: null,
    prepareFailedCause: null,
    lastDoneAt: null,
    position: card.number,
    priority: card.priority ?? 'none',
    dueDate: card.dueDate ?? null,
    startRequestedAt: null,
    startRequestedByRunId: null,
    startRequestNote: null,
    startRequestWatch: false,
    startApprovedAt: null,
    startRequestKind: null,
    startRequestLocation: null,
    createdAt: at,
    updatedAt: at,
  });
  if (card.unstarted) {
    return;
  }
  patchRun(em, card.runId ?? fixtureId(`stand-board-${card.key}`), {
    taskId: task.id,
    taskIdentifier: `${project.taskKey}-${card.number}`,
    projectId: project.id,
    projectSource: 'card',
    ...(card.runStatus === undefined ? {} : { status: card.runStatus }),
  });
}

/**
 * Rewrites the profile's settings.json through `change`, keeping every key it
 * leaves alone. An unreadable file stops the seed rather than being written over.
 */
export function updateStandSettings(
  userDataDir: string,
  change: (settings: Record<string, unknown>) => Record<string, unknown>,
): void {
  const file = join(userDataDir, 'settings.json');
  let settings: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, 'utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      throw new Error(
        `${file} cannot be read; the stand's settings were not written (fix or remove the file and seed again)`,
      );
    }
  }
  writeFileSync(file, `${JSON.stringify(change(settings), null, 2)}\n`);
}

/** A question card held open on its thread: the approval request a boot makes answerable. */
export function questionCardItem(
  requestId: string,
  questions: HostQuestion[],
  attachments?: QuestionAttachment[],
): SeedItem {
  return {
    kind: 'approval_request',
    payload: {
      id: requestId,
      toolName: HOST_QUESTION_TOOL,
      input: hostQuestionCardInput(null, questions),
      questions: hostCardQuestions(questions),
      ...(attachments === undefined ? {} : { attachments }),
    },
  };
}

/** The run's pointer to its open question card: a boot reads it back to make the card answerable. `memberId` is the team member that asked, null in a chat. */
export function waitingQuestionExtra(
  requestId: string,
  questions: HostQuestion[],
  memberId: string | null = null,
): Partial<Pick<Run, 'pendingQuestion' | 'pendingMemberQuestions'>> {
  const card = { kind: 'question' as const, requestId, title: null, questions };
  return memberId === null
    ? { pendingQuestion: serializePendingQuestion(card) }
    : {
        pendingMemberQuestions: serializeMemberQuestions([{ memberId, card }]),
      };
}

/**
 * A thread that ended on its recorded outcome: the outcome row the transcript
 * draws, the run's own column that the Done card and the Inbox read, and the
 * final reply the folded report shows. A `needsYou` left out is an outcome
 * stored before its agent said what it needed: the key is absent, not empty.
 */
export function writeFinishedThread(
  em: EntityManager,
  cwd: string,
  spec: {
    id: string;
    runId?: string;
    title: string;
    minutesAgo: number;
    before: SeedItem[];
    summary: string;
    needsYou?: string;
    /** What `needsYou` asks for; left out for a plain decision. */
    action?: AskAction;
    mainPage?: string;
    report: string;
    pullRequests?: PullRequestRef[];
    agentKind?: AgentKind;
    extra?: Parameters<typeof writeChat>[1]['extra'];
    closingTurn?: SeedItem;
    /** A team run, and the member that answers it. */
    team?: TeamRunSpec;
    memberId?: string;
    /** Rows of the turns that followed the answer. */
    after?: SeedItem[];
    /** The outcome was recorded after the report rather than before it. */
    recordedAfter?: true;
  },
): SeedItem[] {
  const own = (item: SeedItem): SeedItem =>
    spec.memberId === undefined ? item : { ...item, memberId: spec.memberId };
  const outcomeItem = own({
    kind: 'thread_outcome',
    payload: {
      kind: 'success',
      summary: spec.summary,
      teamSlug: spec.team?.teamId ?? null,
      nodeId: spec.memberId ?? SINGLE_AGENT_NODE,
      conversationId: null,
      ...(spec.needsYou === undefined ? {} : { needsYou: spec.needsYou }),
      ...(spec.mainPage === undefined ? {} : { mainPage: spec.mainPage }),
    },
  });
  const report = own(reply(spec.report));
  const items = [
    ...spec.before,
    ...(spec.recordedAfter ? [report, outcomeItem] : [outcomeItem, report]),
    own(spec.closingTurn ?? turnComplete()),
    ...(spec.after ?? []),
  ];
  writeChat(em, {
    id: spec.id,
    runId: spec.runId,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd,
    items,
    pullRequests: spec.pullRequests,
    agentKind: spec.agentKind,
    team: spec.team,
    extra: spec.extra,
  });
  const runId = spec.runId ?? fixtureId(spec.id);
  const run = em.getUnitOfWork().getById(Run, runId);
  if (run === undefined) {
    throw new Error(
      `the seeded run ${runId} was not written before its outcome`,
    );
  }
  const outcome: StoredThreadOutcome = {
    kind: 'success',
    summary: spec.summary,
    source: 'recorded',
    seq: items.indexOf(outcomeItem) + 1,
    at: new Date(Date.now() - spec.minutesAgo * 60_000).toISOString(),
    ...(spec.needsYou === undefined ? {} : { needsYou: spec.needsYou }),
    ...(spec.action === undefined ? {} : { action: spec.action }),
    ...(spec.mainPage === undefined ? {} : { mainPage: spec.mainPage }),
  };
  run.threadOutcome = writeThreadOutcome(outcome);
  return items;
}

/**
 * A chat whose agent finished and raised a flag for the user (`notify_user`):
 * its `user_flag` row and the run's standing flag, with no outcome recorded.
 * Naming the `action` it asks for makes it a flag Geniro raised itself.
 * Answers the row's seq.
 */
export function writeFlaggedThread(
  em: EntityManager,
  cwd: string,
  spec: {
    id: string;
    title: string;
    minutesAgo: number;
    before: SeedItem[];
    message: string;
    action?: AskAction;
  },
): number {
  const flagItem: SeedItem = {
    kind: 'user_flag',
    payload: {
      message: spec.message,
      ...(spec.action === undefined ? { nodeId: SINGLE_AGENT_NODE } : {}),
      conversationId: null,
    },
  };
  const items = [...spec.before, flagItem, turnComplete()];
  writeChat(em, {
    id: spec.id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd,
    items,
  });
  const runId = fixtureId(spec.id);
  const run = em.getUnitOfWork().getById(Run, runId);
  if (run === undefined) {
    throw new Error(`the seeded run ${runId} was not written before its flag`);
  }
  const seq = items.indexOf(flagItem) + 1;
  run.userFlag = writeUserFlag({
    message: spec.message,
    seq,
    at: new Date(Date.now() - spec.minutesAgo * 60_000).toISOString(),
    memberId: null,
    action: spec.action ?? null,
  });
  return seq;
}
