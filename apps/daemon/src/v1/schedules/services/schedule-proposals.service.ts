import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { BaseException } from '@packages/common';

import {
  type ChatApprovalMode,
  type DeferredCardResponder,
  HOST_PROPOSE_SCHEDULE_TOOL,
  type HostToolFailure,
  type RowOrigin,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import type { AgentKind } from '../../runs/runs.types';
import {
  type CreateScheduleInput,
  createScheduleSchema,
  type UpdateScheduleInput,
  updateScheduleSchema,
} from '../dto/schedules.dto';
import type { ScheduleRepeat, ScheduleWire } from '../schedules.types';
import { type ScheduleDraft, SchedulesService } from './schedules.service';

export type ScheduleProposalAction = 'create' | 'update' | 'pause' | 'resume';

/**
 * What a `propose_schedule` call asks for. `repeat` is held to the form's
 * presets by its schema; `agent` and `team` name who runs it, never both.
 */
export interface ScheduleProposalRequest {
  action: ScheduleProposalAction;
  scheduleId?: string;
  project?: string;
  name?: string;
  prompt?: string;
  repeat?: ScheduleRepeat;
  agent?: AgentKind;
  team?: string;
  /** A saved agent's handle, which brings its own model, account and approval. */
  saved_agent?: string;
  approval?: ChatApprovalMode;
}

/**
 * The input of the `propose_schedule` approval card: the schedule as it would
 * stand after Approve, beside the one standing now.
 */
export interface ScheduleProposalCard {
  action: ScheduleProposalAction;
  scheduleId: string | null;
  projectId: string;
  projectName: string;
  proposed: ScheduleDraft;
  before: ScheduleDraft | null;
}

export type ScheduleProposalOutcome =
  | { status: 'shown'; proposal: ScheduleProposalCard }
  | {
      status: 'refused';
      code: string;
      message: string;
      failure?: HostToolFailure;
    };

export interface ListedSchedule {
  schedule: ScheduleWire;
  projectName: string;
}

export type ScheduleListOutcome =
  | { status: 'listed'; schedules: ListedSchedule[]; scope: string }
  | { status: 'refused'; code: string; message: string };

function folded(text: string): string {
  return text.trim().toLocaleLowerCase();
}

function refused(code: string, message: string): ScheduleProposalOutcome {
  return { status: 'refused', code, message };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * What an agent's `list_schedules` reads and its `propose_schedule` raises.
 *
 * A proposal is checked by the checks the form's own save runs
 * (`SchedulesService.previewCreate` / `previewUpdate`) before any card is
 * shown; the schedule is written only behind the card's Approve, and the
 * agent hears the outcome as the chat's next message. The card is in memory:
 * one the daemon's restart orphans is written off as unanswerable.
 */
@Injectable()
export class ScheduleProposalsService {
  private readonly logger = new Logger(ScheduleProposalsService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly schedules: SchedulesService,
    private readonly chats: ChatService,
    private readonly runDao: RunDao,
    private readonly projectDao: ProjectDao,
  ) {}

  /** The chat's project's schedules, or those of `project` (id or name), or every project's. */
  async list(runId: string, project?: string): Promise<ScheduleListOutcome> {
    const em = this.em.fork();
    const projects = await this.projectDao.listAll(em);
    const own =
      project === undefined
        ? ((await this.runDao.getById(runId, em))?.projectId ?? null)
        : null;
    const scoped =
      project === undefined
        ? (projects.find((candidate) => candidate.id === own) ?? null)
        : this.projectNamed(projects, project);
    if (project !== undefined && scoped === null) {
      return {
        status: 'refused',
        code: 'PROJECT_NOT_FOUND',
        message: `no project has the id or name "${project}"`,
      };
    }
    const names = new Map(projects.map((row) => [row.id, row.name]));
    const rows = await this.schedules.list(scoped?.id);
    return {
      status: 'listed',
      scope: scoped === null ? 'every project' : `project ${scoped.name}`,
      schedules: rows.map((schedule) => ({
        schedule,
        projectName: names.get(schedule.projectId) ?? schedule.projectId,
      })),
    };
  }

  /** Check a proposal and, if it holds, put its card on screen. */
  async propose(
    runId: string,
    request: ScheduleProposalRequest,
    origin?: RowOrigin,
  ): Promise<ScheduleProposalOutcome> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return refused('RUN_NOT_FOUND', 'this chat no longer exists');
    }
    if (run.archivedAt !== null) {
      return refused(
        'CARD_NOT_SHOWN',
        'this chat is archived, so the card cannot be shown',
      );
    }
    if (run.teamId !== null) {
      return refused(
        'NOT_A_CHAT',
        'schedules are proposed from a chat, not from a team run',
      );
    }
    let prepared: PreparedScheduleProposal;
    try {
      prepared = await this.prepare(request, run.projectId);
    } catch (error) {
      if (error instanceof BaseException) {
        return refused(error.errorCode, error.message);
      }
      this.logger.error(
        `run ${runId} schedule proposal check failed: ${messageOf(error)}`,
      );
      return {
        status: 'refused',
        code: 'CHECK_FAILED',
        message: 'the proposal could not be checked',
        failure: 'internal',
      };
    }
    const { card, apply } = prepared;
    const requestId = randomUUID();
    try {
      await this.chats.raiseOwnedCard(
        runId,
        requestId,
        { toolName: HOST_PROPOSE_SCHEDULE_TOOL, input: card },
        this.responderFor(runId, requestId, card, apply),
        origin,
      );
    } catch (error) {
      if (
        error instanceof BaseException &&
        error.errorCode === 'RUN_ARCHIVED'
      ) {
        return refused(
          'CARD_NOT_SHOWN',
          'this chat is archived, so the card cannot be shown',
        );
      }
      this.logger.error(
        `run ${runId} could not put a schedule proposal on screen: ${messageOf(error)}`,
      );
      return {
        status: 'refused',
        code: 'CARD_NOT_SHOWN',
        message: 'the proposal card could not be written',
        failure: 'internal',
      };
    }
    return { status: 'shown', proposal: card };
  }

  private async prepare(
    request: ScheduleProposalRequest,
    chatProjectId: string | null,
  ): Promise<PreparedScheduleProposal> {
    if (
      [request.agent, request.team, request.saved_agent].filter(
        (named) => named !== undefined,
      ).length > 1
    ) {
      throw invalid('name one to run it: a CLI, a saved agent or a team');
    }
    if (request.action === 'create') {
      return this.prepareCreate(request, chatProjectId);
    }
    if (request.scheduleId === undefined) {
      throw invalid(`${request.action} needs the scheduleId`);
    }
    if (request.project !== undefined) {
      throw invalid('project names where a new schedule goes; leave it out');
    }
    const id = request.scheduleId;
    if (request.action === 'update') {
      return this.prepareUpdate(id, request);
    }
    if (hasSettings(request)) {
      throw invalid(`${request.action} takes no other settings`);
    }
    const enabled = request.action === 'resume';
    const patch = { enabled };
    const { projectId, before, after } = await this.schedules.previewUpdate(
      id,
      patch,
    );
    if (before.enabled === enabled) {
      throw invalid(
        enabled
          ? 'that schedule is already on'
          : 'that schedule is already paused',
      );
    }
    return this.preparedUpdate(
      request.action,
      id,
      projectId,
      before,
      after,
      patch,
    );
  }

  private async prepareCreate(
    request: ScheduleProposalRequest,
    chatProjectId: string | null,
  ): Promise<PreparedScheduleProposal> {
    if (request.scheduleId !== undefined) {
      throw invalid('a new schedule has no scheduleId');
    }
    const project =
      request.project === undefined
        ? await this.projectById(chatProjectId)
        : this.projectNamed(
            await this.projectDao.listAll(this.em.fork()),
            request.project,
          );
    if (project === null) {
      throw invalid(
        request.project === undefined
          ? 'this chat has no project; name one in project'
          : `no project has the id or name "${request.project}"`,
      );
    }
    const parsed = createScheduleSchema.safeParse({
      projectId: project.id,
      name: request.name,
      prompt: request.prompt,
      repeat: request.repeat,
      target: targetPatchOf(request),
    });
    if (!parsed.success) {
      throw invalid(firstIssue(parsed.error));
    }
    const input: CreateScheduleInput = parsed.data;
    const proposed = await this.schedules.previewCreate(input);
    const card: ScheduleProposalCard = {
      action: 'create',
      scheduleId: null,
      projectId: project.id,
      projectName: project.name,
      proposed,
      before: null,
    };
    return {
      card,
      apply: () => this.schedules.create({ ...input, target: proposed.target }),
    };
  }

  private async prepareUpdate(
    id: string,
    request: ScheduleProposalRequest,
  ): Promise<PreparedScheduleProposal> {
    const target = targetPatchOf(request);
    const parsed = updateScheduleSchema.safeParse({
      name: request.name,
      prompt: request.prompt,
      repeat: request.repeat,
      ...(target === undefined ? {} : { target }),
    });
    if (!parsed.success) {
      throw invalid(firstIssue(parsed.error));
    }
    const { projectId: _ignored, ...patch } = parsed.data;
    if (Object.values(patch).every((value) => value === undefined)) {
      throw invalid('update needs something to change');
    }
    const { projectId, before, after } = await this.schedules.previewUpdate(
      id,
      patch,
    );
    return this.preparedUpdate('update', id, projectId, before, after, patch);
  }

  private async preparedUpdate(
    action: ScheduleProposalAction,
    id: string,
    projectId: string,
    before: ScheduleDraft,
    after: ScheduleDraft,
    patch: UpdateScheduleInput,
  ): Promise<PreparedScheduleProposal> {
    const project = await this.projectById(projectId);
    return {
      card: {
        action,
        scheduleId: id,
        projectId,
        projectName: project?.name ?? projectId,
        proposed: after,
        before,
      },
      apply: () => this.schedules.update(id, patch),
    };
  }

  private responderFor(
    runId: string,
    requestId: string,
    card: ScheduleProposalCard,
    apply: () => Promise<ScheduleWire>,
  ): DeferredCardResponder {
    return (allow, answer) => {
      void this.carryOutVerdict(
        runId,
        requestId,
        card,
        apply,
        allow,
        answer,
      ).catch((error: unknown) => {
        this.logger.error(
          `run ${runId} schedule card ${requestId} verdict not carried out: ${messageOf(error)}`,
        );
      });
    };
  }

  private async carryOutVerdict(
    runId: string,
    requestId: string,
    card: ScheduleProposalCard,
    apply: () => Promise<ScheduleWire>,
    allow: boolean,
    answer: string | undefined,
  ): Promise<void> {
    const subject = `the schedule "${card.proposed.name}"`;
    let message: string;
    let applied = false;
    let failure = '';
    if (!allow) {
      message = `The user declined your ${card.action} proposal for ${subject}. Nothing changed.`;
    } else {
      try {
        const saved = await apply();
        applied = true;
        message = `The user approved your ${card.action} proposal for ${subject}: ${doneOf(card.action)} (schedule id ${saved.id}). Next run: ${saved.nextFireAt ?? 'none'}.`;
      } catch (error) {
        const reason =
          error instanceof BaseException ? error.message : 'an internal error';
        if (!(error instanceof BaseException)) {
          this.logger.error(
            `run ${runId} schedule card ${requestId} could not be applied: ${messageOf(error)}`,
          );
        }
        failure = reason;
        message = `The user approved your ${card.action} proposal for ${subject}, but it could not be applied: ${reason}. Nothing changed.`;
      }
    }
    const note = answer?.trim() ?? '';
    await this.chats.deliverOwnedCardVerdict(
      runId,
      requestId,
      allow,
      note === '' ? message : `${message}\nThe user's note: ${note}`,
      allow && !applied ? failure : answer,
      allow && !applied
        ? { kind: 'not-saved', cause: 'write-failed' }
        : undefined,
    );
  }

  private async projectById(id: string | null): Promise<Project | null> {
    return id === null ? null : this.projectDao.getById(id, this.em.fork());
  }

  private projectNamed(
    projects: readonly Project[],
    name: string,
  ): Project | null {
    const byId = projects.find((project) => project.id === name.trim());
    if (byId !== undefined) {
      return byId;
    }
    const byName = projects.filter(
      (project) => folded(project.name) === folded(name),
    );
    return byName.length === 1 ? (byName[0] ?? null) : null;
  }
}

interface PreparedScheduleProposal {
  card: ScheduleProposalCard;
  apply: () => Promise<ScheduleWire>;
}

function doneOf(action: ScheduleProposalAction): string {
  switch (action) {
    case 'create':
      return 'it was created';
    case 'update':
      return 'it was changed';
    case 'pause':
      return 'it is paused';
    case 'resume':
      return 'it is on again';
  }
}

function invalid(message: string): BaseException {
  return new BaseException('SCHEDULE_INVALID', 400, { description: message });
}

function hasSettings(request: ScheduleProposalRequest): boolean {
  return (
    request.name !== undefined ||
    request.prompt !== undefined ||
    request.repeat !== undefined ||
    request.agent !== undefined ||
    request.team !== undefined ||
    request.saved_agent !== undefined ||
    request.approval !== undefined
  );
}

/**
 * Who runs it, as the target fields a proposal names. Naming an agent clears a
 * team and the other way round, so an update switches between them.
 */
function targetPatchOf(
  request: ScheduleProposalRequest,
): Record<string, unknown> | undefined {
  const target: Record<string, unknown> = {};
  if (request.agent !== undefined) {
    target.agentKind = request.agent;
    target.teamSlug = null;
    target.agentId = null;
  }
  if (request.saved_agent !== undefined) {
    target.agentId = request.saved_agent;
    target.teamSlug = null;
    target.agentKind = null;
  }
  if (request.team !== undefined) {
    target.teamSlug = request.team;
    target.agentId = null;
    target.agentKind = null;
  }
  if (request.approval !== undefined) {
    target.approval = request.approval;
  }
  return Object.keys(target).length === 0 ? undefined : target;
}

function firstIssue(error: {
  issues: readonly { path: PropertyKey[]; message: string }[];
}): string {
  const issue = error.issues[0];
  if (issue === undefined) {
    return 'the proposal is not valid';
  }
  const path = issue.path.map(String).join('.');
  return path === '' ? issue.message : `${path}: ${issue.message}`;
}
