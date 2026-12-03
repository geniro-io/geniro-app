import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';

import { Project } from '../../v1/projects/entity/project.entity';
import { PROJECT_DEFAULT_MAX_CONCURRENT } from '../../v1/projects/projects.types';
import { Run } from '../../v1/runs/entity/run.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import { Task } from '../../v1/tasks/entity/task.entity';
import type { TaskPriority, TaskStatus } from '../../v1/tasks/tasks.types';
import { fixtureId } from './ui-fixtures.seeder';

/** One card: its run is `stand-board-<key>` and the card itself `stand-board-card-<key>`. */
export interface BoardCard {
  key: string;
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
}

export interface BoardProject {
  key: string;
  name: string;
  taskKey: string;
  folder: string;
  taskCounter: number;
  description?: string;
  teamSlug?: string;
  autopilotEnabled: boolean;
  autopilotFailureStreak?: number;
  autopilotLimitUntil?: Date;
}

export function writeBoardProject(
  em: EntityManager,
  spec: BoardProject,
  at: Date,
): Project {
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
    agentKind: AgentKind.Claude,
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
    id: fixtureId(`stand-board-card-${card.key}`),
    projectId: project.id,
    title: card.title,
    number: card.number,
    description: card.description ?? null,
    attachments: '[]',
    status: card.status,
    labels: JSON.stringify(card.labels ?? []),
    blockedBy: '[]',
    source: 'geniro',
    sourceRef: null,
    folder: null,
    agentKind: null,
    model: null,
    effort: null,
    modelParameters: null,
    approval: null,
    configDir: null,
    teamSlug: null,
    branch: null,
    worktreePath: null,
    runId: card.unstarted
      ? null
      : (card.runId ?? fixtureId(`stand-board-${card.key}`)),
    report: card.report?.markdown ?? null,
    reportedAt: card.report?.reportedAt ?? null,
    stoppedAt: null,
    interruptedBy: null,
    prepareFailedAt: null,
    prepareFailedReason: null,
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
