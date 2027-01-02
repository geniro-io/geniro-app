import { dirname, extname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BaseException } from '@packages/common';
import type { z } from 'zod';

import {
  applyArgSynonyms,
  leadWithCall,
} from '../../../utils/tool-arg-synonyms';
import {
  type ChatApprovalMode,
  HOST_PLAN_EPIC_TOOL,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import { AttachmentStoreService } from '../../agents/services/attachment-store.service';
import { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import {
  isOutsideFoldersCode,
  isWithinFolders,
} from '../../agents/utils/artifact-image-policy';
import { isHostBoardTool } from '../../agents/utils/host-board';
import { writeModelParameters } from '../../agents/utils/model-parameters';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { PROJECT_INSTRUCTIONS_MAX } from '../../projects/projects.types';
import { isBreakerOpen, limitHoldUntil } from '../../projects/utils/breaker';
import {
  instructionsLength,
  projectBlocksOf,
} from '../../projects/utils/project-instruction-blocks';
import { taskIdentifier } from '../../projects/utils/project-key';
import { type AgentKind, AgentKindSchema } from '../../runs/runs.types';
import { TaskBoardBroker } from '../../teams/services/task-board.broker';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { BoardCaller, TaskBoardToolAnswer } from '../../teams/teams.types';
import { configDirToken } from '../../teams/utils/config-dir-redaction';
import {
  isUnattendedApproval,
  runsUnattended,
} from '../../teams/utils/unattended';
import { LabelInstructionDao } from '../dao/label-instruction.dao';
import { TaskDao } from '../dao/task.dao';
import { createTaskSchema, updateTaskSchema } from '../dto/task.dto';
import type { Task } from '../entity/task.entity';
import { EPIC_OPEN_TASKS_MAX, type EpicWire } from '../epics.types';
import {
  AUTOPILOT_PICKUP_SECONDS,
  BOARD_LIST_TASKS_DEFAULT_LIMIT,
  BOARD_LIST_TASKS_MAX_LIMIT,
  type CardCopyOutcome,
  type CardCopyRefusal,
  isClosedStatus,
  TASK_DESCRIPTION_MAX,
  TASK_FILES_MAX,
  TASK_REPORT_MAX,
  TASK_RUN_CONFIG_FIELDS,
  TASK_STATUSES,
  TASK_TYPES,
  type TaskHandoff,
  type TaskStatus,
  TaskStatusSchema,
  type TaskType,
  TaskTypeSchema,
  type TaskWire,
} from '../tasks.types';
import {
  landsInArmedIntake,
  quietColumn,
  restartsFinishedCard,
  takesCardsFrom,
} from '../utils/armed-intake';
import {
  BOARD_TOOL_CALLS,
  BOARD_TOOL_SYNONYMS,
  BOARD_TOOLS,
  boardToolArgs,
  HandoffArgsSchema,
} from '../utils/board-tools';
import { cardFileRoots } from '../utils/card-file-roots';
import { labelKey, toExistingLabels } from '../utils/label-match';
import {
  MAX_REPORT_IMAGES,
  reportImagePaths,
  rewriteReportImages,
} from '../utils/report-images';
import { resolveRunTarget } from '../utils/run-target';
import {
  type CardFields,
  changedSince,
  without,
} from '../utils/standing-fields';
import { taskAttachmentsRoot } from '../utils/task-attachments';
import { parseBlockedBy, unfinishedBlockers } from '../utils/task-blockers';
import { EPIC_TASK_FINISH_EXAMPLE } from '../utils/task-handoff';
import { parseLabels } from '../utils/task-labels';
import { findTaskByRef, heldCardOf } from '../utils/task-refs';
import { instructedLabelsOf, typeNamedBy } from '../utils/task-types';
import { epicLevel, projectLevel } from '../utils/worker';
import { BoardReceiptsService } from './board-receipts.service';
import type { EpicWireFacts } from './epic-reader.service';
import { EpicsService } from './epics.service';
import { TaskBoardVocabularyService } from './task-board-vocabulary.service';
import { TaskFilesService } from './task-files.service';
import { TaskRunsService } from './task-runs.service';
import { TasksService, type TaskUpdatePatch } from './tasks.service';

/**
 * The card fields `update_task` writes through `updateTaskSchema` — every
 * argument its schema lists except the ones that name, move or report.
 */
const UPDATE_FIELDS = boardToolArgs('update_task').filter(
  (arg) =>
    !['task', 'status', 'fromStatus', 'report', 'handoff', 'files'].includes(
      arg,
    ),
);

/**
 * Fields of a card the board tools can READ and never write: the two ends of
 * the run<->task edge and the run's own record (`updateTaskSchema` explains
 * why), plus what identifies the card.
 */
const READ_ONLY_FIELDS = [
  'runId',
  'branch',
  'worktreePath',
  'workplace',
  'reportedAt',
  'number',
  'key',
  'id',
  'projectId',
  'position',
  'source',
  'attachments',
  'pullRequests',
];

/**
 * A call that ends early with an answer — thrown inside a tool so each one
 * reads as a straight line, and caught once in {@link TaskBoardToolService.call}.
 */
class BoardAnswer extends Error {
  constructor(
    readonly text: string,
    readonly isError: boolean,
    readonly leadsWithCall = false,
  ) {
    super(text);
  }
}

/** A change made once: `standing` is how its card was when it was first asked. */
interface Asking extends BoardCaller {
  standing?: CardFields;
}

/** What an agent says of its work, which no other field of the same call may take down with it. */
const SAID_OF_WORK: ReadonlySet<string> = new Set([
  'report',
  'handoff',
  'files',
]);

const INVALID_PREFIX = 'INVALID_ARGS: ';

/** A `files` entry naming a picture a person sent into the conversation. */
const PASTED_REF = /^pasted:([1-9]\d?)$/;

const invalid = (reason: string): BoardAnswer =>
  new BoardAnswer(`${INVALID_PREFIX}${reason}`, true);

const invalidCall = (reason: string): BoardAnswer =>
  new BoardAnswer(`${INVALID_PREFIX}${reason}`, true, true);

/**
 * The board's half of the board tools (`HOST_BOARD_TOOLS`) — how ANY agent
 * holding geniro's MCP endpoint reads the board and files or changes cards,
 * without learning the daemon's REST API.
 *
 * Every write goes through {@link TasksService}, so a card an agent changes is
 * validated, compare-and-set and announced on `task_changed` exactly like one
 * the user drags. A run that WORKS a card (`Run.taskId`) keeps the defaults it
 * always had: `get_task` / `update_task` target that card when no `task` is
 * named, it may not move it where an armed autopilot would start it again
 * ({@link restartsFinishedCard}), and its report's screenshots are copied onto
 * the card.
 *
 * Installed into {@link TaskBoardBroker} at boot, since the MCP host that
 * serves the tools lives in `TeamsModule`, which this module imports and which
 * may not import it back.
 */
@Injectable()
export class TaskBoardToolService implements OnModuleInit, OnModuleDestroy {
  private uninstall: (() => void) | null = null;

  constructor(
    private readonly em: EntityManager,
    private readonly broker: TaskBoardBroker,
    private readonly runDao: RunDao,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly tasks: TasksService,
    private readonly taskRuns: TaskRunsService,
    private readonly files: TaskFilesService,
    private readonly teams: TeamStoreService,
    private readonly vocabulary: TaskBoardVocabularyService,
    private readonly resources: ResourceCardBroker,
    private readonly groupDao: RunGroupDao,
    private readonly labelInstructions: LabelInstructionDao,
    private readonly itemDao?: ItemDao,
    private readonly attachments?: AttachmentStoreService,
    private readonly epics?: EpicsService,
    private readonly acts?: MachineActs,
    private readonly receipts?: BoardReceiptsService,
  ) {}

  onModuleInit(): void {
    this.uninstall = this.broker.install({
      tools: () => BOARD_TOOLS,
      call: (runId, name, args) => this.call(runId, name, args),
    });
  }

  onModuleDestroy(): void {
    this.uninstall?.();
    this.uninstall = null;
  }

  async call(
    caller: BoardCaller,
    name: string,
    args: Record<string, unknown>,
  ): Promise<TaskBoardToolAnswer> {
    if (name !== 'update_task') {
      return this.answered(caller, name, args);
    }
    const write = (asking: Asking, given: Record<string, unknown>) =>
      asking.late !== undefined
        ? this.lateReport(asking, given)
        : this.answered(asking, name, given);
    if (caller.once === undefined || this.receipts === undefined) {
      return write(caller, args);
    }
    const renamed = applyArgSynonyms(args, BOARD_TOOL_SYNONYMS[name] ?? {});
    const named = renamed.ok ? renamed.args : args;
    return this.receipts.once(
      { id: caller.once, runId: caller.runId, said: caller.late },
      () => this.cardOf(caller.runId, named.task),
      (card) =>
        card === null || !renamed.ok
          ? write(caller, args)
          : write(
              { ...caller, standing: card.before },
              { ...named, task: card.taskId },
            ),
    );
  }

  private async cardOf(runId: string, named: unknown): Promise<Task | null> {
    const em = this.em.fork();
    if (named === undefined) {
      return this.heldCard(runId, em);
    }
    if (typeof named !== 'string') {
      return null;
    }
    try {
      return await this.findTask(named.trim(), em);
    } catch (error) {
      if (error instanceof BoardAnswer) {
        return null;
      }
      throw error;
    }
  }

  /**
   * What was done with the card since stands: a move counts only from the
   * column its work left it in. What is refused with the rest is written
   * without it, down to what the agent says of its work alone.
   */
  private async lateReport(
    caller: Asking,
    args: Record<string, unknown>,
  ): Promise<TaskBoardToolAnswer> {
    const held = await this.heldCard(caller.runId, this.em.fork());
    const { status: _status, fromStatus: _from, ...rest } = args;
    const words = Object.fromEntries(
      Object.entries(rest).filter(([field]) => SAID_OF_WORK.has(field)),
    );
    const tell = (given: Record<string, unknown>) =>
      this.answered(caller, 'update_task', given);
    let answer = await tell(held?.status === 'in_progress' ? args : rest);
    if (answer.isError && held?.status === 'in_progress') {
      answer = await tell(rest);
    }
    if (answer.isError && Object.keys(words).length > 0) {
      const { task } = rest;
      const told = await tell(task === undefined ? words : { ...words, task });
      return told.isError ? answer : told;
    }
    return answer;
  }

  private async answered(
    caller: Asking,
    name: string,
    args: Record<string, unknown>,
  ): Promise<TaskBoardToolAnswer> {
    try {
      return {
        text: await this.answer(caller.runId, name, args, caller),
        isError: false,
      };
    } catch (err) {
      if (err instanceof BoardAnswer) {
        return { text: withRightCall(name, err), isError: err.isError };
      }
      if (err instanceof BaseException) {
        return { text: `${err.errorCode}: ${err.message}`, isError: true };
      }
      throw err;
    }
  }

  private async answer(
    runId: string,
    name: string,
    given: Record<string, unknown>,
    caller: Asking,
  ): Promise<string> {
    if (!isHostBoardTool(name)) {
      throw invalid(`'${name}' is not a board tool`);
    }
    const synonyms = BOARD_TOOL_SYNONYMS[name];
    const renamed =
      synonyms === undefined
        ? { ok: true as const, args: given }
        : applyArgSynonyms(given, synonyms);
    if (!renamed.ok) {
      throw invalidCall(renamed.error);
    }
    const args = renamed.args;
    rejectUnknownArgs(args, boardToolArgs(name));
    switch (name) {
      case 'list_projects':
        return args.project === undefined
          ? this.listProjects(caller, listProjectsExtrasOf(args.include))
          : this.readProject(args.project, listProjectsExtrasOf(args.include));
      case 'board_vocabulary':
        return this.boardVocabulary(args);
      case 'list_tasks':
        return this.listTasks(runId, args);
      case 'get_task':
        return this.getTask(runId, args);
      case 'create_task':
        return this.createTask(runId, args);
      case 'update_task':
        return this.updateTask(caller, args);
      case 'delete_task':
        return this.deleteTask(runId, args);
    }
  }

  private async listProjects(
    caller: BoardCaller,
    include: readonly ListProjectsExtra[],
  ): Promise<string> {
    const em = this.em.fork();
    const projects = await this.projectDao.listAll(em);
    if (projects.length === 0) {
      return this.resources.canPropose(
        caller.runId,
        caller.memberId,
        caller.conversationId,
      )
        ? 'There are no projects on the board yet — a person creates one in the app (Tasks → New project), or save_project creates one through a card.'
        : 'There are no projects on the board yet — a person creates one in the app (Tasks → New project); ask the user to create one.';
    }
    const counts = new Map<string, Record<TaskStatus, number>>();
    for (const task of await this.taskDao.listBoardFacts(em)) {
      const byStatus = counts.get(task.projectId) ?? emptyCounts();
      byStatus[task.status] += 1;
      counts.set(task.projectId, byStatus);
    }
    const armed = projects.filter((project) => project.autopilotEnabled);
    const lead =
      `${projects.length} project${projects.length === 1 ? '' : 's'}. ` +
      (armed.length === 0
        ? 'No project has its autopilot armed.'
        : `Autopilot ARMED on: ${armed
            .map(
              (project) =>
                `${projectLabel(project)} (${takesCardsFrom(project.autopilotIntakeStatus) ? 'starts an agent on cards in' : 'starts nothing until a person picks an intake column other than'} \`${project.autopilotIntakeStatus}\`${
                  isBreakerOpen(project)
                    ? ' — currently paused by its failure breaker'
                    : limitHoldUntil(project) !== null
                      ? ' — waiting for its usage limit to reset'
                      : ''
                })`,
            )
            .join(', ')}.`);
    const text = withJson(
      lead,
      projects.map((project) => ({
        id: project.id,
        key: project.taskKey,
        name: project.name,
        folder: project.folder,
        runConfiguration: projectRunConfig(project),
        autopilot: {
          armed: project.autopilotEnabled,
          intakeColumn: project.autopilotIntakeStatus,
          maxConcurrentRuns: project.autopilotMaxConcurrent,
          pausedByFailureBreaker: isBreakerOpen(project),
          waitingForUsageLimitUntil:
            limitHoldUntil(project)?.toISOString() ?? null,
        },
        cards: counts.get(project.id) ?? emptyCounts(),
      })),
    );
    return [text, ...(await this.sidebarAndLabels(include, null, em))].join(
      '\n\n',
    );
  }

  private async readProject(
    ref: unknown,
    include: readonly ListProjectsExtra[],
  ): Promise<string> {
    const em = this.em.fork();
    const project = resolveProject(ref, await this.projectDao.listAll(em));
    const blocks = projectBlocksOf(project);
    const text = withJson(
      `Project ${projectLabel(project)}, at instructions revision ${project.instructionsRevision}.`,
      {
        id: project.id,
        key: project.taskKey,
        name: project.name,
        folder: project.folder,
        description: project.description,
        instructionBlocks: blocks,
        instructionsRevision: project.instructionsRevision,
        instructionsChars: instructionsLength(blocks),
        instructionsMaxChars: PROJECT_INSTRUCTIONS_MAX,
        runConfiguration: projectRunConfig(project),
      },
    );
    return [
      text,
      ...(await this.sidebarAndLabels(include, project.id, em)),
    ].join('\n\n');
  }

  /** The sidebar groups (a plain listing only) and the label instructions an `include` adds. */
  private async sidebarAndLabels(
    include: readonly ListProjectsExtra[],
    projectId: string | null,
    em: EntityManager,
  ): Promise<string[]> {
    const blocks: string[] = [];
    if (include.includes('groups') && projectId === null) {
      const groups = await this.groupDao.listOrdered(em);
      blocks.push(
        withJson(
          'The sidebar groups. A project’s groupId names one.',
          groups.map((group) => ({
            id: group.id,
            name: group.name,
            color: group.color,
            autoCwd: group.autoCwd,
            autoTeamId: group.autoTeamId,
          })),
        ),
      );
    }
    if (include.includes('label_instructions')) {
      const scoped = await this.labelInstructions.listForScope(projectId, em);
      const shown =
        projectId === null
          ? scoped.filter((instruction) => instruction.projectId === null)
          : scoped;
      blocks.push(
        withJson(
          projectId === null
            ? 'The global label instructions.'
            : 'The label instructions of this project and the global ones.',
          shown.map((instruction) => ({
            id: instruction.id,
            label: instruction.label,
            projectId: instruction.projectId,
            instructions: instruction.instructions,
          })),
        ),
      );
    }
    return blocks;
  }

  private async boardVocabulary(
    args: Record<string, unknown>,
  ): Promise<string> {
    let agentKind: AgentKind | null = null;
    if (args.agentKind !== undefined) {
      const parsed = AgentKindSchema.safeParse(args.agentKind);
      if (!parsed.success) {
        throw invalid(`'agentKind': ${zodReason(parsed.error)}`);
      }
      agentKind = parsed.data;
    }
    if (
      args.model !== undefined &&
      (typeof args.model !== 'string' || args.model.trim() === '')
    ) {
      throw invalid("'model' must be a non-empty string");
    }
    if (args.model !== undefined && agentKind === null) {
      throw invalid(
        "'model' needs 'agentKind' — a model id belongs to one CLI",
      );
    }
    const model = typeof args.model === 'string' ? args.model.trim() : null;
    const vocabulary = await this.vocabulary.read(agentKind, model);
    return withJson(
      'Labels already on the board (a label with `instructionsFor` hands those instructions to every agent run on a card ' +
        'carrying it), saved teams, the CLI agents (a null `version` means that CLI did not answer — it is probably ' +
        'not installed), config directories already in use, and the CLI profiles `run_team` and `propose_team` take as `configDir`.' +
        (args.project === undefined || args.project === null
          ? ''
          : ' `project` does not narrow this answer: these values belong to this machine, and each label names the projects whose cards carry it.') +
        (agentKind === null
          ? ' Pass `agentKind` to list that CLI’s model ids and effort levels, per profile.'
          : ''),
      vocabulary,
    );
  }

  private async listTasks(
    runId: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const em = this.em.fork();
    const projects = await this.projectDao.listAll(em);
    const project =
      args.project === undefined
        ? await this.ownProject(runId, projects, em)
        : resolveProject(args.project, projects);
    const type = args.type === undefined ? null : readType(args.type);
    const epic =
      args.epic === undefined
        ? null
        : await this.resolveTask(args.epic, em, project?.id);
    const statuses = readStatusFilter(args.status);
    const label = optionalText(args.label, 'label')?.toLowerCase() ?? null;
    const query = optionalText(args.query, 'query')?.toLowerCase() ?? null;
    const limit = readLimit(args.limit);
    const byId = new Map(projects.map((row) => [row.id, row]));

    const listed =
      project === null
        ? await this.taskDao.listAll(em)
        : await this.taskDao.listBoard(project.id, em);
    const listedById = new Map(listed.map((task) => [task.id, task]));
    const rows = listed
      .filter((task) => statuses === null || statuses.includes(task.status))
      .filter((task) => type === null || task.type === type)
      .filter((task) => epic === null || task.parentId === epic.id)
      .filter(
        (task) =>
          label === null ||
          parseLabels(task.labels).some((own) => own.toLowerCase() === label),
      )
      .map((task) => ({ task, key: keyOf(task, byId.get(task.projectId)) }))
      .filter(
        ({ task, key }) =>
          query === null ||
          [
            key ?? '',
            task.title,
            task.description ?? '',
            task.sourceRef ?? '',
          ].some((text) => text.toLowerCase().includes(query)),
      )
      .sort(
        (a, b) =>
          TASK_STATUSES.indexOf(a.task.status) -
            TASK_STATUSES.indexOf(b.task.status) ||
          a.task.position - b.task.position,
      );
    const shown = rows.slice(0, limit);
    const facts = await this.epics?.factsFor(shown.map(({ task }) => task));
    const lead =
      rows.length === 0
        ? 'No card matches.'
        : `${rows.length} card${rows.length === 1 ? '' : 's'} match${rows.length === 1 ? 'es' : ''}` +
          (rows.length > shown.length
            ? `; showing the first ${shown.length} — narrow the filters or raise \`limit\`.`
            : '.');
    const scope =
      args.project === undefined && project !== null
        ? ` Only project ${projectLabel(project)}, which this conversation belongs to; pass \`project\` for another.`
        : '';
    return withJson(
      `${lead}${scope}`,
      shown.map(({ task, key }) => ({
        key,
        id: task.id,
        project: projectLabel(byId.get(task.projectId)),
        type: task.type,
        ...epicFieldsOf(task, facts, byId.get(task.projectId)),
        title: task.title,
        status: task.status,
        priority: task.priority,
        labels: parseLabels(task.labels),
        dueDate: task.dueDate,
        sourceRef: task.sourceRef,
        hasRun: task.runId !== null,
        waitingOn: unfinishedBlockers(
          parseBlockedBy(task.blockedBy),
          listedById,
        ).map(
          (blocker) =>
            keyOf(blocker, byId.get(blocker.projectId)) ?? blocker.id,
        ),
        updatedAt: task.updatedAt.toISOString(),
      })),
    );
  }

  private async getTask(
    runId: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const em = this.em.fork();
    const { task, own } = await this.target(runId, args.task, em);
    const view = {
      ...(await this.cardView(task.id, em, own)),
      ...(await this.epicView(task, em)),
    };
    return withJson(
      `${view.key ?? 'The card'} is in \`${view.status}\`${own ? ' — it is the card this conversation is working' : ''}.`,
      view,
    );
  }

  private async createTask(
    runId: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const em = this.em.fork();
    const project = resolveProject(
      args.project,
      await this.projectDao.listAll(em),
    );
    const files = readFiles(args.files);
    const fields = Object.fromEntries(
      Object.entries(args).filter(
        ([key]) => key !== 'project' && key !== 'files' && key !== 'epic',
      ),
    );
    const epic =
      args.epic === undefined
        ? null
        : await this.epicNamed(args.epic, project.id, em);
    if (epic !== null) {
      fields.parentId = epic.id;
    }
    if (fields.blockedBy !== undefined) {
      fields.blockedBy = await this.blockerIds(
        fields.blockedBy,
        project.id,
        em,
      );
    }
    fields.type = readType(args.type);
    const labelNotes = await this.settleLabels(fields, project.id, em);
    refuseLongBrief(fields.description);
    const parsed = createTaskSchema.safeParse({
      status: quietColumn(project),
      ...fields,
      projectId: project.id,
    });
    if (!parsed.success) {
      throw invalid(zodReason(parsed.error));
    }
    await this.requireTeam(parsed.data.teamSlug);
    await this.requireAgent(parsed.data.agentId);
    await this.refuseUnattended(runId, em, {
      project,
      landing: parsed.data.status ?? null,
      changesCard: false,
      approval: parsed.data.approval ?? null,
      changesRunConfig: false,
      changesWorker: false,
    });
    const { sourceRef } = parsed.data;
    const created =
      sourceRef === undefined
        ? await this.tasks.create(parsed.data)
        : await this.tasks.createForRef({ ...parsed.data, sourceRef });
    // The folder this very call names widens nothing: only the run's own
    // folders and the project's.
    const copies =
      files === null
        ? null
        : await this.copyFiles(
            runId,
            em,
            project,
            { id: created.id, folder: null, worktreePath: null },
            files,
            parsed.data.folder ?? null,
          );
    const view = await this.cardView(created.id, em, false);

    const notes = [
      `Created ${view.key ?? `card ${view.id}`} "${view.title}" in \`${view.status}\` on project ${projectLabel(project)}.`,
    ];
    if (copies !== null) {
      notes.push(...copyNotes(copies, 'file'));
    }
    notes.push(...labelNotes);
    if (created.type === 'epic') {
      notes.push(
        `It is an initiative: a goal with no tasks yet. Propose them with \`${HOST_PLAN_EPIC_TOOL}\`; the user approves the plan.`,
      );
    } else {
      if (epic !== null) {
        notes.push(
          `It is a task of the initiative ${nameOf(epic, project)}.`,
          ...(await this.epicSizeNotes(epic, project, em)),
        );
      }
      notes.push(runTargetNote(created, epic, project));
      notes.push(...startNotes(project, created.status));
    }
    return withJson(notes.join(' '), view);
  }

  private async updateTask(
    { runId, late, standing }: Asking,
    asked: Record<string, unknown>,
  ): Promise<string> {
    const em = this.em.fork();
    const { task, own } = await this.target(runId, asked.task, em);
    const args =
      standing === undefined ? asked : stillToChange(asked, standing, task);
    const project = await this.requireProjectOf(task, em);
    const label = keyOf(task, project) ?? `card ${task.id}`;
    if (late !== undefined && !own) {
      throw new BoardAnswer(
        `Refused: ${label} is not the card this conversation works. Nothing was changed.`,
        true,
      );
    }

    const fields = Object.fromEntries(
      UPDATE_FIELDS.filter((field) => args[field] !== undefined).map(
        (field) => [field, args[field]],
      ),
    );
    const left =
      task.parentId === null
        ? null
        : await this.taskDao.getById(task.parentId, em);
    const epic =
      args.epic === undefined
        ? left
        : args.epic === null
          ? null
          : await this.epicNamed(args.epic, task.projectId, em);
    const regroups = (epic?.id ?? null) !== task.parentId;
    if (fields.blockedBy !== undefined) {
      fields.blockedBy = await this.blockerIds(
        fields.blockedBy,
        task.projectId,
        em,
      );
    }
    if (fields.type !== undefined) {
      fields.type = readType(fields.type);
    }
    const labelNotes = await this.settleLabels(fields, task.projectId, em);
    let patch: z.infer<typeof updateTaskSchema> | null = null;
    if (Object.keys(fields).length > 0) {
      refuseLongBrief(fields.description);
      const { epic: named, ...rest } = fields;
      const parsed = updateTaskSchema.safeParse(
        named === undefined ? rest : { ...rest, parentId: epic?.id ?? null },
      );
      if (!parsed.success) {
        throw invalid(zodReason(parsed.error));
      }
      patch = parsed.data;
      await this.requireTeam(patch.teamSlug ?? undefined);
      await this.requireAgent(patch.agentId ?? undefined);
    }

    const status = readStatus(args.status, 'status');
    const fromStatus = readStatus(args.fromStatus, 'fromStatus');
    if (fromStatus !== null && status === null) {
      throw invalid("'fromStatus' only means something together with 'status'");
    }
    if (own && status !== null && restartsFinishedCard(project, status)) {
      throw new BoardAnswer(
        `Refused: ${label} is the card this conversation is working, and project ${projectLabel(project)}'s ` +
          `autopilot is ARMED on \`${status}\` — it would start this card again by itself. Nothing was changed. ` +
          `Move it to \`${quietColumn(project)}\` instead: nothing starts a card there.`,
        true,
      );
    }
    const report = readReport(args.report);
    const files = readFiles(args.files);
    const handoff = readHandoffArg(args.handoff);
    if (
      patch === null &&
      status === null &&
      report === null &&
      handoff === null &&
      files === null
    ) {
      throw invalid(
        `nothing to change — pass at least one of ${[...UPDATE_FIELDS, 'status', 'report', 'handoff', 'files'].join(', ')}`,
      );
    }
    if (fromStatus !== null && task.status !== fromStatus) {
      throw new BoardAnswer(
        `Nothing changed: ${label} is in \`${task.status}\`, not \`${fromStatus}\` — it moved since you read it. ` +
          'Read it again with get_task and decide whether the change still applies.',
        false,
      );
    }

    const moves = status !== null && status !== task.status;
    if (moves) {
      refuseEpicMove(task, label);
      refuseWithoutNote(task, epic, label, status, handoff);
    }
    // Keyed on where the card ENDS UP, not on whether it moves: a card already
    // waiting in an armed intake is handed to the autopilot as it stands, so
    // rewriting it there is the same start as moving it in.
    if (
      patch !== null ||
      report !== null ||
      handoff !== null ||
      files !== null ||
      moves
    ) {
      await this.refuseUnattended(runId, em, {
        project,
        landing: moves ? status : null,
        // Any change to an existing card counts, except a run finishing the
        // card IT works — its report and files, and a move the landing check
        // judges.
        changesCard: patch !== null || !own,
        approval: patch?.approval ?? null,
        changesRunConfig: TASK_RUN_CONFIG_FIELDS.some(
          (field) => patch?.[field] !== undefined,
        ),
        changesWorker:
          regroups &&
          !isDeepStrictEqual(
            workerOf(task, left, project),
            workerOf(task, epic, project),
          ),
      });
    }

    // The folders a copy may come from are the card's BEFORE this call: a
    // `folder` sent beside `files` must not widen the guard it is judged by.
    const trusted = {
      id: task.id,
      folder: task.folder,
      worktreePath: task.worktreePath,
    };
    // The card's own fields first: their checks (a folder or config directory
    // that must exist) are the ones that can still refuse, and nothing has
    // been copied onto the card yet if they do.
    const leftAlone: string[] = [];
    const save = async (
      change: Omit<TaskUpdatePatch, 'expectedDescription'>,
    ): Promise<void> => {
      if (standing === undefined) {
        await this.tasks.update(task.id, change);
      } else {
        const kept = await this.tasks.updateStanding(
          task.id,
          change,
          standing,
          late,
        );
        leftAlone.push(
          ...kept.map((field) => (field === 'parentId' ? 'epic' : field)),
        );
      }
    };
    if (patch !== null) {
      await save(patch);
    }
    if (handoff !== null && !moves) {
      await save({ handoff });
    }
    const notes: string[] = [];
    if (files !== null) {
      notes.push(
        ...copyNotes(
          await this.copyFiles(
            runId,
            em,
            project,
            trusted,
            files,
            patch?.folder ?? null,
          ),
          'file',
        ),
      );
    }
    if (report !== null) {
      const shown = reportImagePaths(report);
      const copies = await this.copyFiles(
        runId,
        em,
        project,
        trusted,
        shown.slice(0, MAX_REPORT_IMAGES),
        patch?.folder ?? null,
      );
      await save({ report: rewriteReportImages(report, copies.copied) });
      notes.push(
        ...copyNotes(
          {
            ...copies,
            refused: [
              ...copies.refused,
              ...shown.slice(MAX_REPORT_IMAGES).map((path) => ({
                path,
                reason: `past the ${MAX_REPORT_IMAGES} images one report may copy onto the card`,
                code: null,
              })),
            ],
          },
          'image',
        ),
      );
    }
    const changed = [
      ...Object.keys(fields),
      ...(files === null ? [] : ['files']),
      ...(report === null ? [] : ['report']),
    ].filter((field) => !leftAlone.includes(field));

    let moved: TaskWire | null = null;
    if (moves) {
      try {
        moved = await this.tasks.moveStatus(
          task.id,
          { from: fromStatus ?? task.status, to: status },
          undefined,
          handoff ?? undefined,
        );
      } catch (err) {
        if (
          err instanceof BaseException &&
          err.errorCode === 'TASK_STATUS_CONFLICT'
        ) {
          throw new BoardAnswer(
            `${changed.length > 0 ? `Saved ${changed.join(', ')}, but did` : 'Did'} not move ${label}: ${err.message}.`,
            false,
          );
        }
        throw err;
      }
    }

    if (handoff !== null && !leftAlone.includes('handoff')) {
      changed.push('handoff');
    }
    const done: string[] = [];
    if (changed.length > 0) {
      done.push(`changed ${changed.join(', ')}`);
    }
    if (moved !== null) {
      done.push(`moved \`${task.status}\` → \`${moved.status}\``);
    } else if (status !== null) {
      done.push(`it was already in \`${status}\``);
    }
    if (leftAlone.length > 0) {
      notes.push(
        `Left as somebody changed it on the board meanwhile: ${leftAlone.join(', ')}.`,
      );
    }
    const lead =
      done.length === 0
        ? `Nothing was changed on ${label}`
        : `Updated ${label}: ${done.join('; ')}`;
    notes.push(...labelNotes);
    if (regroups && !leftAlone.includes('epic')) {
      notes.push(...(await this.epicNotes(task, left, epic, project)));
    }
    notes.push(...startNotes(project, moved?.status ?? task.status));
    const view = await this.cardView(task.id, em, own);
    return withJson([`${lead}.`, ...notes].join(' '), view);
  }

  private async deleteTask(
    runId: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    if (args.task === undefined) {
      throw invalid(
        "pass 'task' (a key like GEN-53, or an id) — delete_task deletes only a card it is named",
      );
    }
    const em = this.em.fork();
    const { task, own } = await this.target(runId, args.task, em);
    const project = await this.projectDao.getById(task.projectId, em);
    const key = keyOf(task, project);
    if (own) {
      throw new BoardAnswer(
        `Refused: ${key ?? `card ${task.id}`} is the card this conversation is working — deleting it would remove ` +
          'the card, and its worktree when it has one, from under this run. Nothing was deleted. Finish it with update_task, and tell the user to ' +
          'delete it in the app if it should go.',
        true,
      );
    }
    await this.taskRuns.removeCard(task.id);
    return withJson(
      `Deleted ${key ?? `card ${task.id}`} "${task.title}" from \`${task.status}\` on project ${projectLabel(project)}. ` +
        'The chats that worked it and its branch are kept.',
      {
        key,
        id: task.id,
        project:
          project === null
            ? null
            : { id: project.id, key: project.taskKey, name: project.name },
        title: task.title,
        status: task.status,
        runId: task.runId,
        branch: task.branch,
      },
    );
  }

  /**
   * Refuse what would hand an agent's own text to UNATTENDED work, when the
   * conversation asking is a chat in any approval mode but `auto`:
   *
   * - on a board whose autopilot is ARMED, putting a card in its intake column
   *   or changing an existing card at all. Column checks alone are not enough:
   *   a working card returns to the intake by itself when its run is
   *   interrupted or deleted, and is then started as it stands, with `auto`
   *   approval. The run working a card may still write its report and move it
   *   to a column that is not the intake;
   * - setting a card's approval to `auto`;
   * - changing an EXISTING card's run configuration at all — which agent,
   *   team, approval and profile a person's next Run press uses is decided
   *   as much by inheritance as by the value sent, so moving a card into or
   *   out of an epic counts when it changes who works the card.
   *
   * The board tools are auto-approved in chats, so nothing else stands between
   * an agent in an `ask` or `plan` chat and that start. A chat already in
   * `auto` gains nothing it did not have, and a team member's board calls
   * are gated by that member's own approval mode. An open failure breaker does
   * not exempt an armed board — it only delays the start — while arming a
   * board is itself a person's act.
   */
  private async refuseUnattended(
    runId: string,
    em: EntityManager,
    write: {
      project: Project;
      /** The column the card is put in, or null when it is not moved. */
      landing: TaskStatus | null;
      /** Whether an existing card's own content changes. */
      changesCard: boolean;
      approval: ChatApprovalMode | null;
      changesRunConfig: boolean;
      changesWorker: boolean;
    },
  ): Promise<void> {
    const armed =
      write.project.autopilotEnabled &&
      takesCardsFrom(write.project.autopilotIntakeStatus) &&
      (write.changesCard ||
        (write.landing !== null &&
          landsInArmedIntake(write.project, write.landing)));
    if (
      !armed &&
      !isUnattendedApproval(write.approval) &&
      !write.changesRunConfig &&
      !write.changesWorker
    ) {
      return;
    }
    const run = await this.runDao.getById(runId, em);
    if (run !== null && runsUnattended(run)) {
      return;
    }
    const mode =
      run?.approval === null || run?.approval === undefined
        ? 'is not running in `auto` approval'
        : `runs in \`${run.approval}\` approval`;
    if (armed) {
      throw new BoardAnswer(
        `Refused: project ${projectLabel(write.project)} has its autopilot ARMED — it starts cards in ` +
          `\`${write.project.autopilotIntakeStatus}\` as unattended work within about ${AUTOPILOT_PICKUP_SECONDS} ` +
          'seconds, and a working card returns there by itself if its run is interrupted — and this conversation ' +
          `${mode}, so it may not put a card in that intake or change existing cards on this board. Nothing was ` +
          `changed. File new cards in \`${quietColumn(write.project)}\` and tell the user what to change themselves.`,
        true,
      );
    }
    throw new BoardAnswer(
      isUnattendedApproval(write.approval)
        ? `Refused: this conversation ${mode}, so it may not set a card's approval to \`auto\` — a person's next Run ` +
            'press would then start it unattended. Nothing was changed. Leave approval out (it inherits the ' +
            "project's) and tell the user if it should be `auto`."
        : !write.changesRunConfig
          ? `Refused: this conversation ${mode}, and this change of the initiative would change who works the card, ` +
            'since a card that names nobody takes its initiative’s agent, model, approval and account. Nothing was ' +
            'changed. Tell the user to change the initiative on the card’s page themselves.'
          : `Refused: this conversation ${mode}, so it may not change an existing card's run configuration ` +
            `(${TASK_RUN_CONFIG_FIELDS.join(', ')}) — those decide whether a person's next Run press starts it ` +
            'unattended. Nothing was changed. Tell the user what to set, or change the other fields on their own.',
      true,
    );
  }

  private async cardView(taskId: string, em: EntityManager, own: boolean) {
    const wire = await this.tasks.get(taskId);
    const project = await this.projectDao.getById(wire.projectId, em);
    const [ofEpic] = epicLevel(
      wire.parent === null
        ? null
        : await this.taskDao.getById(wire.parent.id, em),
    );
    return {
      key: taskIdentifier(project?.taskKey ?? null, wire.number),
      id: wire.id,
      project:
        project === null
          ? null
          : { id: project.id, key: project.taskKey, name: project.name },
      type: wire.type,
      epic:
        wire.parent === null
          ? null
          : {
              key: taskIdentifier(project?.taskKey ?? null, wire.parent.number),
              id: wire.parent.id,
              title: wire.parent.title,
            },
      title: wire.title,
      description: wire.description,
      status: wire.status,
      priority: wire.priority,
      labels: wire.labels,
      blockedBy: wire.blockedBy.map((blocker) => ({
        key: taskIdentifier(project?.taskKey ?? null, blocker.number),
        id: blocker.id,
        title: blocker.title,
        status: blocker.status,
      })),
      waitingOnBlockers: wire.blockedBy.some(
        (blocker) => !isClosedStatus(blocker.status),
      ),
      dueDate: wire.dueDate,
      sourceRef: wire.sourceRef,
      tracker: wire.tracker,
      runConfiguration: Object.fromEntries(
        TASK_RUN_CONFIG_FIELDS.map((field) => [
          field,
          {
            card: wire[field],
            ...(ofEpic !== undefined && field in ofEpic
              ? { epic: ofEpic[field as keyof typeof ofEpic] }
              : {}),
            project: project?.[field] ?? null,
          },
        ]),
      ),
      report: wire.report,
      handoff: wire.handoff === null ? null : handoffArg(wire.handoff),
      reportedAt: wire.reportedAt,
      runId: wire.runId,
      branch: wire.branch,
      worktreePath: wire.worktreePath,
      workplace: wire.workplace,
      attachments: wire.attachments.map(({ name, path, bytes }) => ({
        name,
        path,
        bytes,
      })),
      pullRequests: wire.pullRequests.map((pr) => pr.url),
      workedByThisConversation: own,
      createdAt: wire.createdAt,
      updatedAt: wire.updatedAt,
    };
  }

  /** What only an epic has, and what a task of one sees of its neighbours. */
  private async epicView(
    task: Task,
    em: EntityManager,
  ): Promise<Record<string, unknown>> {
    const epicId = task.type === 'epic' ? task.id : task.parentId;
    if (epicId === null) {
      return {};
    }
    const project = await this.projectDao.getById(task.projectId, em);
    const tasks = (await this.taskDao.listOfEpics([epicId], em)).map(
      (held) => ({
        key: keyOf(held, project),
        id: held.id,
        type: held.type,
        title: held.title,
        status: held.status,
        waitsFor: parseBlockedBy(held.blockedBy),
        hasNote: held.handoff !== null,
      }),
    );
    if (task.type !== 'epic') {
      return { epicTasks: tasks };
    }
    const epic = await this.epics?.read(task.id);
    const summary = (await this.tasks.get(task.id)).epic;
    return {
      ...(epic === undefined ? {} : planOf(epic)),
      phase: summary?.phase ?? null,
      done: summary?.done ?? 0,
      of: summary?.total ?? 0,
      tasks,
    };
  }

  /** The project a conversation belongs to; null for the manager and a chat of none, which see every board. */
  private async ownProject(
    runId: string,
    projects: readonly Project[],
    em: EntityManager,
  ): Promise<Project | null> {
    const run = await this.runDao.getById(runId, em);
    return run === null || run.commandCenter === true
      ? null
      : (projects.find((project) => project.id === run.projectId) ?? null);
  }

  /**
   * The card a call is about: the one named, or — when none is — the card this
   * run works. `own` says whether the target IS that card, which is what
   * narrows the columns it may be moved to.
   */
  private async target(
    runId: string,
    ref: unknown,
    em: EntityManager,
  ): Promise<{ task: Task; own: boolean }> {
    const held = await this.heldCard(runId, em);
    if (ref === undefined) {
      if (held === null) {
        throw invalidCall(
          "pass 'task' (a key like GEN-53, or an id) — this conversation is not working a card, so there is no default one",
        );
      }
      return { task: held, own: true };
    }
    const task = await this.resolveTask(ref, em);
    return { task, own: held?.id === task.id };
  }

  /**
   * The card a key or id names. A key several projects share means the card
   * of `preferProjectId` when that project holds one.
   */
  private async resolveTask(
    ref: unknown,
    em: EntityManager,
    preferProjectId?: string,
  ): Promise<Task> {
    if (typeof ref !== 'string' || ref.trim() === '') {
      throw invalidCall("'task' must be a card key like GEN-53, or a card id");
    }
    const value = ref.trim();
    const task = await this.findTask(value, em, preferProjectId);
    if (task === null) {
      throw new BoardAnswer(
        `UNKNOWN_TASK: there is no card "${value}" — list_tasks finds cards by words, label or column.`,
        true,
      );
    }
    return task;
  }

  /** The card a key or id names, or null when none does. */
  private async findTask(
    value: string,
    em: EntityManager,
    preferProjectId?: string,
  ): Promise<Task | null> {
    const found = await findTaskByRef(
      value,
      { projectDao: this.projectDao, taskDao: this.taskDao },
      em,
      preferProjectId,
    );
    if (Array.isArray(found)) {
      throw invalid(
        `${value} names a card in ${found.length} projects that share the key ${value.split('-')[0]!.toUpperCase()} — pass the card id instead (ids: ${found.map((task) => task.id).join(', ')})`,
      );
    }
    return found;
  }

  /**
   * The ids of the cards a `blockedBy` argument names, a shared key meaning
   * the card's own project; a reference that names no card is passed on as
   * written. Whether each may block it is `TasksService`'s to judge.
   */
  private async blockerIds(
    value: unknown,
    projectId: string,
    em: EntityManager,
  ): Promise<string[]> {
    if (
      !Array.isArray(value) ||
      value.some((entry) => typeof entry !== 'string' || entry.trim() === '')
    ) {
      throw invalid(
        "'blockedBy' must be a list of card keys like GEN-12 or card ids — [] clears it",
      );
    }
    const ids: string[] = [];
    for (const ref of value as string[]) {
      try {
        const reference = ref.trim();
        const task = await this.findTask(reference, em, projectId);
        ids.push(task?.id ?? reference);
      } catch (err) {
        if (err instanceof BoardAnswer) {
          throw new BoardAnswer(`'blockedBy': ${err.text}`, true);
        }
        throw err;
      }
    }
    return ids;
  }

  /** The card an `epic` argument names; whether it may hold the card is `TasksService`'s to judge. */
  private async epicNamed(
    ref: unknown,
    projectId: string,
    em: EntityManager,
  ): Promise<Task> {
    if (typeof ref !== 'string' || ref.trim() === '') {
      throw invalid(
        "'epic' must be an initiative's key like GEN-40, or its id",
      );
    }
    return this.resolveTask(ref, em, projectId);
  }

  /** What a card's move between epics did, and what follows from it by itself. */
  private async epicNotes(
    task: Task,
    left: Task | null,
    epic: Task | null,
    project: Project,
  ): Promise<string[]> {
    const em = this.em.fork();
    return [
      epic === null
        ? `It is no longer a task of the initiative ${nameOf(left!, project)}.`
        : `It is a task of the initiative ${nameOf(epic, project)} now.`,
      ...(epic === null ? [] : await this.epicSizeNotes(epic, project, em)),
      ...(left === null || isClosedStatus(task.status)
        ? []
        : await this.dueCheckNotes(left, project, em)),
    ];
  }

  private async epicSizeNotes(
    epic: Task,
    project: Project,
    em: EntityManager,
  ): Promise<string[]> {
    const open = (await this.taskDao.listOfEpics([epic.id], em)).filter(
      (held) => !isClosedStatus(held.status),
    ).length;
    return open <= EPIC_OPEN_TASKS_MAX
      ? []
      : [
          `${nameOf(epic, project)} holds ${open} open tasks now, and a plan may hold ${EPIC_OPEN_TASKS_MAX}: a change of its plan is refused until fewer are open.`,
        ];
  }

  /** Taking out an epic's last open task leaves only closed ones, and the whole is then checked. */
  private async dueCheckNotes(
    left: Task,
    project: Project,
    em: EntityManager,
  ): Promise<string[]> {
    const held = await this.taskDao.listOfEpics([left.id], em);
    if (
      isClosedStatus(left.status) ||
      held.length === 0 ||
      held.some((other) => !isClosedStatus(other.status))
    ) {
      return [];
    }
    const plan = await this.epics?.read(left.id);
    if (
      plan === undefined ||
      plan.revision === 0 ||
      plan.doneWhen.length === 0
    ) {
      return [];
    }
    return [
      `Every task left in ${nameOf(left, project)} is closed, so its check as a whole is due: ${
        project.autopilotEnabled
          ? 'AUTOPILOT starts an agent on that check by itself'
          : 'the user starts it on the initiative’s page'
      }.`,
    ];
  }

  private async requireProjectOf(
    task: Task,
    em: EntityManager,
  ): Promise<Project> {
    const project = await this.projectDao.getById(task.projectId, em);
    if (project === null) {
      throw new BoardAnswer(
        `UNKNOWN_PROJECT: the card's project no longer exists.`,
        true,
      );
    }
    return project;
  }

  /** A team slug must name a team the library holds. */
  private async requireAgent(id: string | undefined): Promise<void> {
    if (id === undefined) {
      return;
    }
    const known = this.teams.agents
      .entriesOf(await this.teams.agents.files())
      .map((entry) => entry.id);
    if (!known.includes(id)) {
      throw invalid(
        `'agentId': no saved agent "${id}" — ${known.length === 0 ? 'there are none' : `they are ${known.join(', ')}`}`,
      );
    }
  }

  private async requireTeam(slug: string | undefined): Promise<void> {
    if (slug === undefined) {
      return;
    }
    const known = (await this.teams.list()).map((team) => team.slug);
    if (!known.includes(slug)) {
      throw invalid(
        `'teamSlug': no saved team "${slug}" — ${
          known.length === 0
            ? 'the library holds none'
            : `the teams are ${known.join(', ')}`
        }`,
      );
    }
  }

  /**
   * Copy local files onto a card — a call's `files` or the screenshots its
   * report shows — from the folders a card's files may come from: those the
   * calling conversation works in and writes scratch files to, the card's
   * project folder (`.geniro/` included) and the card's own folders as they
   * were before the call. A refusal for a path under `folderSetNow`, the folder
   * this same call gives the card, says that folder counts from the next call.
   */
  /**
   * Settle the labels an agent asked for, in place in `fields`, and say what
   * changed: one that matches a label on the board is written as that label, and
   * one that only names a type is left out, unless it carries instructions here.
   */
  private async settleLabels(
    fields: Record<string, unknown>,
    projectId: string,
    em: EntityManager,
  ): Promise<string[]> {
    const asked: unknown = fields.labels;
    if (
      !Array.isArray(asked) ||
      !asked.every((label): label is string => typeof label === 'string')
    ) {
      return [];
    }
    const inUse = new Map<string, number>();
    for (const task of await this.taskDao.listBoardFacts(em)) {
      for (const label of parseLabels(task.labels)) {
        inUse.set(label, (inUse.get(label) ?? 0) + 1);
      }
    }
    const instructed = instructedLabelsOf(
      await this.labelInstructions.listForScope(projectId, em),
    );
    const { labels, taken } = toExistingLabels(asked, inUse, instructed);
    const instructedKeys = new Set(instructed.map(labelKey));
    const onlyNamesType = (label: string): boolean =>
      typeNamedBy(label) !== null && !instructedKeys.has(labelKey(label));
    fields.labels = labels.filter((label) => !onlyNamesType(label));
    return [
      ...takenLabelNotes(taken),
      ...typeLabelNotes(labels.filter(onlyNamesType)),
    ];
  }

  /**
   * `pasted:N` read as the Nth newest picture a person sent into this
   * conversation (`pasted:1` the newest), as its stored path: an agent is
   * handed the picture, never where it lies. Each is shown on the card as
   * `pasted-image`, numbered when the call names several.
   */
  private async withPastedPaths(
    runId: string,
    sources: readonly string[],
    em: EntityManager,
  ): Promise<{ paths: string[]; names: Map<string, string> }> {
    const wanted = sources.map((source) => PASTED_REF.exec(source));
    const names = new Map<string, string>();
    if (
      wanted.every((match) => match === null) ||
      this.itemDao === undefined ||
      this.attachments === undefined
    ) {
      return { paths: [...sources], names };
    }
    const most = Math.max(...wanted.map((match) => Number(match?.[1] ?? 0)));
    const ids = await this.itemDao.pastedImageIds(runId, most, em);
    const paths = sources.map((source, at) => {
      const id = ids[Number(wanted[at]?.[1] ?? 0) - 1];
      return wanted[at] === null || id === undefined
        ? source
        : this.attachments!.pathOf(runId, id);
    });
    const pasted = [
      ...new Set(paths.filter((path, at) => path !== sources[at])),
    ];
    pasted.forEach((path, at) => {
      const number = pasted.length === 1 ? '' : `-${at + 1}`;
      names.set(path, `pasted-image${number}${extname(path)}`);
    });
    return { paths, names };
  }

  private async copyFiles(
    runId: string,
    em: EntityManager,
    project: Project,
    card: Pick<Task, 'id' | 'folder' | 'worktreePath'>,
    sources: readonly string[],
    folderSetNow: string | null,
  ): Promise<CardCopyOutcome & { roots: readonly string[] }> {
    const run = await this.runDao.getById(runId, em);
    const pasted = this.attachments?.folderOf(runId) ?? null;
    const named = await this.withPastedPaths(runId, sources, em);
    if (this.acts?.isElsewhere(runId) === true) {
      return {
        ...(await this.copyFromMachine(this.acts, runId, card.id, named, [
          taskAttachmentsRoot(),
          ...(pasted === null ? [] : [pasted]),
        ])),
        roots: ['/tmp', 'the folder the chat works in'],
      };
    }
    const roots = [
      ...cardFileRoots(run?.cwd ?? null, project.folder, card),
      ...(pasted === null ? [] : [pasted]),
    ];
    const outcome = await this.files.copyOnto(
      card.id,
      named.paths,
      roots,
      named.names,
    );
    return {
      copied: outcome.copied,
      refused: outcome.refused.map((refusal) =>
        folderSetNow !== null &&
        isOutsideFoldersCode(refusal.code) &&
        isWithinFolders(refusal.path, [folderSetNow])
          ? {
              ...refusal,
              reason:
                `${refusal.reason} — the card's own folder counts as it was before this call, so ${folderSetNow}, ` +
                'set in this same call, applies from the next one: attach the file again with update_task',
            }
          : refusal,
      ),
      roots,
    };
  }

  /** `copyFiles` for a chat of another machine: what it names lies there, but for the files `kept` here. */
  private async copyFromMachine(
    acts: MachineActs,
    runId: string,
    taskId: string,
    { paths, names }: { paths: string[]; names: Map<string, string> },
    kept: readonly string[],
  ): Promise<CardCopyOutcome> {
    const copied = new Map<string, string>();
    const refused: CardCopyRefusal[] = [];
    for (const path of new Set(paths)) {
      if (isWithinFolders(path, kept)) {
        const outcome = await this.files.copyOnto(taskId, [path], kept, names);
        outcome.copied.forEach((copy, source) => copied.set(source, copy));
        refused.push(...outcome.refused);
        continue;
      }
      try {
        const file = await acts.file(runId, path);
        try {
          const outcome = await this.files.copyOnto(
            taskId,
            [file.path],
            [dirname(file.path)],
          );
          outcome.copied.forEach((copy) => copied.set(path, copy));
          refused.push(...outcome.refused.map((said) => ({ ...said, path })));
        } finally {
          await file.release();
        }
      } catch (error) {
        refused.push({
          path,
          reason: error instanceof Error ? error.message : String(error),
          code: error instanceof BaseException ? error.errorCode : null,
        });
      }
    }
    return { copied, refused };
  }

  /**
   * The card a run works — only while that card still names this run, so an
   * older conversation cannot treat a card that has been started again as its
   * own.
   */
  private async heldCard(
    runId: string,
    em: EntityManager,
  ): Promise<Task | null> {
    return heldCardOf(
      runId,
      { runDao: this.runDao, taskDao: this.taskDao },
      em,
    );
  }
}

function withRightCall(name: string, answer: BoardAnswer): string {
  const rightCall =
    answer.leadsWithCall && isHostBoardTool(name)
      ? BOARD_TOOL_CALLS[name]
      : undefined;
  return rightCall !== undefined
    ? `${INVALID_PREFIX}${leadWithCall(rightCall, answer.text.slice(INVALID_PREFIX.length))}`
    : answer.text;
}

/** Who would work the card as a task of `epic`. */
function workerOf(task: Task, epic: Task | null, project: Project) {
  return resolveRunTarget([task, ...epicLevel(epic), projectLevel(project)]);
}

/** What of a change asked again is still to be made, on the card as it is now. */
function stillToChange(
  args: Record<string, unknown>,
  standing: CardFields,
  task: Task,
): Record<string, unknown> {
  const changed = changedSince(Object.keys(args), standing, task);
  if (changed.length === 0) {
    return args;
  }
  const { task: ref, fromStatus, ...left } = without(args, changed);
  if (Object.keys(left).length === 0) {
    throw new BoardAnswer(
      'This was written already, or changed on the board since. Nothing was changed.',
      false,
    );
  }
  return {
    ...left,
    task: ref,
    ...(left.status !== undefined && fromStatus !== undefined
      ? { fromStatus }
      : {}),
  };
}

function nameOf(epic: Task, project: Project): string {
  return `${keyOf(epic, project) ?? epic.id} "${epic.title}"`;
}

function refuseEpicMove(task: Task, label: string): void {
  if (task.type !== 'epic') {
    return;
  }
  throw new BoardAnswer(
    `EPIC_USER_CLOSES: ${label} is an initiative. Its column follows its tasks and only the user closes it. Nothing was changed.`,
    true,
  );
}

function refuseWithoutNote(
  task: Task,
  /** The initiative the card is in once the call is done. */
  epic: Task | null,
  label: string,
  to: TaskStatus,
  handoff: TaskHandoff | null,
): void {
  if (
    epic === null ||
    (to !== 'in_review' && to !== 'done') ||
    handoff !== null ||
    task.handoff !== null
  ) {
    return;
  }
  throw new BoardAnswer(
    `HANDOFF_REQUIRED: ${label} is a task of an initiative, and the tasks after it start from its note. Nothing was saved. Send it whole: \`${EPIC_TASK_FINISH_EXAMPLE}\`.`,
    true,
  );
}

function readType(value: unknown): TaskType {
  const parsed = TaskTypeSchema.safeParse(value);
  if (!parsed.success) {
    throw invalid(
      `'type' must be one of ${TASK_TYPES.join(', ')} — board_vocabulary says what each is for`,
    );
  }
  return parsed.data;
}

function readHandoffArg(value: unknown): TaskHandoff | null {
  if (value === undefined) {
    return null;
  }
  const parsed = HandoffArgsSchema.safeParse(value);
  if (!parsed.success) {
    throw invalid(`'handoff': ${zodReason(parsed.error)}`);
  }
  const { changed, follow, left_plan: leftPlan } = parsed.data;
  return { changed, follow, leftPlan };
}

function handoffArg({ changed, follow, leftPlan }: TaskHandoff) {
  return { changed, follow, left_plan: leftPlan };
}

function planOf(epic: EpicWire): Record<string, unknown> {
  return {
    base_revision: epic.revision,
    done_when: epic.doneWhen,
    proposal:
      epic.proposal === null
        ? null
        : {
            revision: epic.proposal.revision,
            note: epic.proposal.note,
            tasks: epic.proposal.items.map(
              ({ key, type, title, waitsFor, taskId }) => ({
                key,
                type,
                title,
                waitsFor,
                isNew: taskId === null,
              }),
            ),
            cancels: epic.proposal.cancels.map(({ id, title }) => ({
              id,
              title,
            })),
          },
    check: epic.check,
  };
}

function epicFieldsOf(
  task: Task,
  facts: EpicWireFacts | undefined,
  project: Project | undefined,
): Record<string, unknown> {
  const summary = facts?.summaries.get(task.id);
  if (summary !== undefined) {
    return {
      phase: summary.phase,
      progress: `${summary.done} of ${summary.total} done`,
      needsUser: summary.needs,
    };
  }
  const parent =
    task.parentId === null ? undefined : facts?.parents.get(task.parentId);
  return parent === undefined
    ? {}
    : {
        epic:
          taskIdentifier(project?.taskKey ?? null, parent.number) ?? parent.id,
        step: facts?.steps.get(task.id) ?? null,
      };
}

function typeLabelNotes(dropped: readonly string[]): string[] {
  return dropped.map(
    (label) =>
      `Left out the label "${label}": it names a type and carries no instructions; pass \`type: "${typeNamedBy(label)}"\` instead.`,
  );
}

function rejectUnknownArgs(
  args: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const unknown = Object.keys(args).filter((key) => !allowed.includes(key));
  if (unknown.length === 0) {
    return;
  }
  const readOnly = unknown.filter((key) => READ_ONLY_FIELDS.includes(key));
  if (readOnly.length > 0) {
    throw invalidCall(
      `${readOnly.map((key) => `'${key}'`).join(', ')} cannot be set by a tool — the run, branch, worktree, number and project of a card belong to the board`,
    );
  }
  throw invalidCall(
    `unknown argument${unknown.length === 1 ? '' : 's'} ${unknown.map((key) => `'${key}'`).join(', ')} — this tool takes ${
      allowed.length === 0 ? 'no arguments' : allowed.join(', ')
    }`,
  );
}

function resolveProject(ref: unknown, projects: readonly Project[]): Project {
  if (typeof ref !== 'string' || ref.trim() === '') {
    throw invalid(
      "'project' must be a project id, card key (e.g. GEN) or name — list_projects lists them",
    );
  }
  const value = ref.trim();
  const lower = value.toLowerCase();
  const byId = projects.find((project) => project.id === value);
  if (byId !== undefined) {
    return byId;
  }
  const matches = projects.filter(
    (project) => project.taskKey?.toLowerCase() === lower,
  );
  const named =
    matches.length > 0
      ? matches
      : projects.filter((project) => project.name.toLowerCase() === lower);
  if (named.length === 1) {
    return named[0]!;
  }
  if (named.length > 1) {
    throw invalid(
      `"${value}" names ${named.length} projects — pass the id of one: ${named.map((project) => `${project.name} (${project.id})`).join(', ')}`,
    );
  }
  throw new BoardAnswer(
    `UNKNOWN_PROJECT: there is no project "${value}". ${
      projects.length === 0
        ? 'The board has no projects yet — a person creates one in the app.'
        : `The projects are: ${projects.map((project) => `${projectLabel(project)} (id ${project.id})`).join(', ')}.`
    }`,
    true,
  );
}

function readStatus(value: unknown, name: string): TaskStatus | null {
  if (value === undefined) {
    return null;
  }
  const parsed = TaskStatusSchema.safeParse(value);
  if (!parsed.success) {
    throw invalid(`'${name}' must be one of ${TASK_STATUSES.join(', ')}`);
  }
  return parsed.data;
}

function readStatusFilter(value: unknown): TaskStatus[] | null {
  if (value === undefined) {
    return null;
  }
  const list = Array.isArray(value) ? value : [value];
  return list.map((entry) => {
    const status = readStatus(entry, 'status');
    if (status === null) {
      throw invalid("'status' must list columns");
    }
    return status;
  });
}

function readReport(value: unknown): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid("'report' must be a non-empty markdown string");
  }
  if (value.length > TASK_REPORT_MAX) {
    throw invalid(
      `'report' exceeds ${TASK_REPORT_MAX} characters — shorten it`,
    );
  }
  return value;
}

/** A brief over the limit is refused with the way to send it instead: as a Markdown file in `files`. */
function refuseLongBrief(value: unknown): void {
  if (typeof value === 'string' && value.length > TASK_DESCRIPTION_MAX) {
    throw invalid(
      `'description' is ${value.length} characters, over the ${TASK_DESCRIPTION_MAX} a brief may hold — ` +
        'write the long text to a Markdown file, attach it through `files` and keep `description` to a ' +
        'summary that points at it',
    );
  }
}

function readFiles(value: unknown): string[] | null {
  if (value === undefined) {
    return null;
  }
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((path) => typeof path === 'string' && path.trim() !== '')
  ) {
    throw invalid("'files' must be a non-empty list of absolute file paths");
  }
  if (value.length > TASK_FILES_MAX) {
    throw invalid(
      `'files' names ${value.length} paths — a card carries at most ${TASK_FILES_MAX} files`,
    );
  }
  return value.map((path: string) => path.trim());
}

/** What a copy did, for the answer: how many landed, and each refusal with the folders a copy may come from. */
function copyNotes(
  outcome: CardCopyOutcome & { roots: readonly string[] },
  noun: 'file' | 'image',
): string[] {
  const notes: string[] = [];
  const copied = outcome.copied.size;
  if (copied > 0) {
    notes.push(
      `${copied} ${noun}${copied === 1 ? '' : 's'} copied onto the card.`,
    );
  }
  if (outcome.refused.length > 0) {
    notes.push(
      `Not copied: ${outcome.refused
        .map(({ path, reason }) =>
          reason.startsWith(path) ? reason : `${path} — ${reason}`,
        )
        .join('; ')}.` +
        (noun === 'image'
          ? ' The report still points at those paths, which can disappear.'
          : '') +
        ` A card's files are copied only from: ${outcome.roots.join(', ')}.`,
    );
  }
  return notes;
}

function readLimit(value: unknown): number {
  if (value === undefined) {
    return BOARD_LIST_TASKS_DEFAULT_LIMIT;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > BOARD_LIST_TASKS_MAX_LIMIT
  ) {
    throw invalid(
      `'limit' must be a whole number from 1 to ${BOARD_LIST_TASKS_MAX_LIMIT}`,
    );
  }
  return value;
}

function optionalText(value: unknown, name: string): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(`'${name}' must be a non-empty string`);
  }
  return value.trim();
}

/** Every zod issue as `'field': what is wrong`, enum issues naming the allowed values. */
function zodReason(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join('.');
      return path === '' ? issue.message : `'${path}': ${issue.message}`;
    })
    .join('; ');
}

function keyOf(task: Task, project: Project | undefined | null): string | null {
  return taskIdentifier(project?.taskKey ?? null, task.number);
}

function projectLabel(project: Project | undefined | null): string {
  if (project === undefined || project === null) {
    return '(unknown project)';
  }
  return project.taskKey === null
    ? project.name
    : `${project.taskKey} (${project.name})`;
}

function projectRunConfig(project: Project) {
  return Object.fromEntries(
    TASK_RUN_CONFIG_FIELDS.map((field) => [
      field,
      field === 'configDir' && project.configDir !== null
        ? configDirToken(project.configDir)
        : project[field],
    ]),
  );
}

const LIST_PROJECTS_EXTRAS = ['groups', 'label_instructions'] as const;

type ListProjectsExtra = (typeof LIST_PROJECTS_EXTRAS)[number];

/** `list_projects`' `include`: the extras a plain listing leaves out; none when omitted. */
function listProjectsExtrasOf(value: unknown): ListProjectsExtra[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (
    !Array.isArray(value) ||
    value.some(
      (item) => !(LIST_PROJECTS_EXTRAS as readonly unknown[]).includes(item),
    )
  ) {
    throw invalid("'include' takes " + LIST_PROJECTS_EXTRAS.join(' and/or '));
  }
  return value as ListProjectsExtra[];
}

/**
 * What a new card will run as, and which of it comes from the project — read
 * through `resolveRunTarget`, the same resolution a start uses, so the answer
 * cannot name a model or team the card will never run with.
 */
function runTargetNote(
  card: TaskWire,
  epic: Task | null,
  project: Project,
): string {
  const folder =
    card.folder === null ? `${project.folder} (from the project)` : card.folder;
  const target = resolveRunTarget([
    { ...card, modelParameters: writeModelParameters(card.modelParameters) },
    ...epicLevel(epic),
    projectLevel(project),
  ]);
  if (target.kind === 'problem') {
    return (
      `Folder: ${folder}. Neither this card${epic === null ? '' : ', its initiative'} nor its project names an agent or a team, so it cannot be ` +
      'started until one is set (agentId, teamSlug or agentKind).'
    );
  }
  const from = (
    field: Exclude<(typeof TASK_RUN_CONFIG_FIELDS)[number], 'folder'>,
  ) =>
    card[field] !== null
      ? ''
      : epic !== null && field in epic && epic[field] !== null
        ? ' (from the initiative)'
        : ' (from the project)';
  if (target.kind === 'team') {
    return `It runs through team \`${target.teamSlug}\`${from('teamSlug')}, every member in \`auto\` approval, in folder ${folder}.`;
  }
  if (target.kind === 'saved-agent') {
    return `It runs as the saved agent \`${target.agentId}\`${from('agentId')} in \`auto\` approval, in folder ${folder}.`;
  }
  const trims = (['model', 'effort', 'approval', 'configDir'] as const).map(
    (field) =>
      target[field] === null
        ? `${field}=(not set)`
        : `${field}=${field === 'configDir' ? configDirToken(target[field]) : target[field]}${from(field)}`,
  );
  return `It runs on ${target.agentKind}${from('agentKind')}, in folder ${folder}, with ${trims.join(', ')}.`;
}

/**
 * What the autopilot will do with a card now in `status` — the hazard, said
 * where it happened rather than left to the description alone.
 */
function startNotes(project: Project, status: TaskStatus): string[] {
  if (!landsInArmedIntake(project, status)) {
    return [];
  }
  const resumesAt = limitHoldUntil(project);
  return [
    isBreakerOpen(project)
      ? `Project ${projectLabel(project)} has its autopilot armed on \`${status}\`, but it is paused by its failure breaker, so this card starts as soon as a person re-arms it.`
      : resumesAt !== null
        ? `AUTOPILOT: project ${projectLabel(project)} is ARMED on \`${status}\` and waits for its usage limit to reset at ${resumesAt.toISOString()}. It will start an agent on this card by itself after that. Move the card to \`${quietColumn(project)}\` now if that is not what the user wants.`
        : `AUTOPILOT: project ${projectLabel(project)} is ARMED and takes work from \`${status}\` — it will start an agent on this card by itself within about ${AUTOPILOT_PICKUP_SECONDS} seconds (when one of its ${project.autopilotMaxConcurrent} run slots is free). Move the card to \`${quietColumn(project)}\` now if that is not what the user wants.`,
  ];
}

function emptyCounts(): Record<TaskStatus, number> {
  return Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;
}

function withJson(lead: string, value: unknown): string {
  return `${lead}\n\n${JSON.stringify(value, null, 2)}`;
}

function takenLabelNotes(
  taken: readonly { asked: string; existing: string }[],
): string[] {
  return taken.map(
    ({ asked, existing }) =>
      `Used the board's existing label "${existing}" for "${asked}".`,
  );
}
