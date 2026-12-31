import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';
import { BaseException } from '@packages/common';

import {
  type ChatApprovalMode,
  type DeferredCardResponder,
  HOST_LIST_SCHEDULES_TOOL,
  HOST_PROPOSE_SCHEDULE_TOOL,
  type HostToolFailure,
  type OwnedCardHost,
  type RowOrigin,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { HomeCards } from '../../machines/services/home-cards.service';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import type { AgentKind } from '../../runs/runs.types';
import { TeamCardsService } from '../../teams/services/team-cards.service';
import {
  type CreateScheduleInput,
  createScheduleSchema,
  type UpdateScheduleInput,
  updateScheduleSchema,
} from '../dto/schedules.dto';
import type {
  ApprovedRun,
  ScheduleBusy,
  ScheduleRepeat,
  ScheduleWire,
  ShownSchedule,
} from '../schedules.types';
import { ScheduleFiresService } from './schedule-fires.service';
import {
  ScheduleChangedException,
  type ScheduleDraft,
  SchedulesService,
} from './schedules.service';

type ScheduleSaveAction = 'create' | 'update' | 'pause' | 'resume';

export type ScheduleProposalAction = ScheduleSaveAction | 'delete' | 'run_now';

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
 * stand after Approve, beside the one standing now. A delete and a run now
 * carry the schedule as it is on both sides.
 *
 * TWIN PARSER: `readScheduleProposal` in
 * `apps/ui/src/renderer/chats/schedule-proposal-payload.ts`.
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

export type ScheduleReadOutcome =
  | ({ status: 'read' } & ListedSchedule)
  | { status: 'refused'; code: string; message: string };

const BUSY_REASON: Record<ScheduleBusy, string> = {
  starting: 'its run is already starting',
  working: 'its last run is still working',
  waiting: 'its last run is waiting for the user',
};

function folded(text: string): string {
  return text.trim().toLocaleLowerCase();
}

function refused(code: string, message: string): ScheduleProposalOutcome {
  return { status: 'refused', code, message };
}

const ARCHIVED_REFUSAL = refused(
  'CARD_NOT_SHOWN',
  'this chat is archived, so the card cannot be shown',
);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * What an agent's `list_schedules` reads and its `propose_schedule` raises.
 *
 * A proposal is checked by the checks the form's own save runs
 * (`SchedulesService.previewCreate` / `previewUpdate`) before any card is
 * shown; the schedule is written only behind the card's Approve, and the
 * agent hears the outcome as its next message — a team run's lead through
 * `TeamCardsService`, a chat through `ChatService`. The card is in memory:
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
    private readonly fires: ScheduleFiresService,
    private readonly teamCards: TeamCardsService,
    private readonly profiles: ProfileIdentityService,
    private readonly acts: MachineActs,
    private readonly home: HomeCards,
  ) {
    this.home.keeps<ScheduleProposalRequest, KeptSchedule, string>('schedule', {
      prepare: async (request, { runId }) => {
        const card = await this.checked(runId, request);
        return 'refused' in card
          ? { ok: false, ...card.refused }
          : {
              ok: true,
              toolName: HOST_PROPOSE_SCHEDULE_TOOL,
              input: card.card,
              card: { request, card: card.card },
            };
      },
      write: (kept, press) => this.writeKept(kept, press),
    });
    this.fires.onRunRefused(({ cards, name }, why) => {
      for (const card of cards) {
        void this.deliverRefusal(card, name, why).catch((error: unknown) =>
          this.logUndelivered(card.runId, card.requestId, error),
        );
      }
    });
  }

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

  /** One schedule with its whole prompt, whichever project it belongs to. */
  async readOne(scheduleId: string): Promise<ScheduleReadOutcome> {
    try {
      const schedule = await this.schedules.read(scheduleId);
      const project = await this.projectById(schedule.projectId);
      return {
        status: 'read',
        schedule,
        projectName: project?.name ?? schedule.projectId,
      };
    } catch (error) {
      if (error instanceof BaseException) {
        return {
          status: 'refused',
          code: error.errorCode,
          message: error.message,
        };
      }
      throw error;
    }
  }

  private async hostOf(runId: string): Promise<OwnedCardHost> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return run !== null && run.teamId !== null ? this.teamCards : this.chats;
  }

  /** Check a proposal and, if it holds, put its card on screen. */
  async propose(
    runId: string,
    request: ScheduleProposalRequest,
    origin?: RowOrigin,
    memberId = SINGLE_AGENT_NODE,
  ): Promise<ScheduleProposalOutcome> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return refused('RUN_NOT_FOUND', 'this chat no longer exists');
    }
    if (run.archivedAt !== null) {
      return ARCHIVED_REFUSAL;
    }
    const prepared = this.home.isAway(runId)
      ? await this.checkedThere({ runId, memberId }, request)
      : await this.checked(runId, request);
    if ('refused' in prepared) {
      return { status: 'refused', ...prepared.refused };
    }
    const { card, apply } = prepared;
    const requestId = randomUUID();
    try {
      const host = await this.hostOf(runId);
      await host.raiseOwnedCard(
        runId,
        requestId,
        { toolName: HOST_PROPOSE_SCHEDULE_TOOL, input: card },
        this.responderFor(runId, requestId, card, () =>
          apply({ runId, requestId }),
        ),
        origin,
      );
      if (await host.isArchived(runId)) {
        await host.retireOwnedCard(
          runId,
          requestId,
          HOST_PROPOSE_SCHEDULE_TOOL,
        );
        return ARCHIVED_REFUSAL;
      }
    } catch (error) {
      if (
        error instanceof BaseException &&
        error.errorCode === 'RUN_ARCHIVED'
      ) {
        return ARCHIVED_REFUSAL;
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

  /** Checked for the project the chat has here. */
  private async checked(
    runId: string,
    request: ScheduleProposalRequest,
  ): Promise<PreparedScheduleProposal | RefusedSchedule> {
    try {
      const run = await this.runDao.getById(runId, this.em.fork());
      return await this.prepare(request, run?.projectId ?? null);
    } catch (error) {
      if (error instanceof BaseException) {
        return { refused: { code: error.errorCode, message: error.message } };
      }
      this.logger.error(
        `run ${runId} schedule proposal check failed: ${messageOf(error)}`,
      );
      return {
        refused: {
          code: 'CHECK_FAILED',
          message: 'the proposal could not be checked',
          failure: 'internal',
        },
      };
    }
  }

  /** Checked and written by the Geniro that keeps the schedules of this chat. */
  private async checkedThere(
    asker: { runId: string; memberId: string },
    request: ScheduleProposalRequest,
  ): Promise<PreparedScheduleProposal | RefusedSchedule> {
    const there = await this.home.prepareThere<KeptSchedule>(
      'schedule',
      asker,
      request,
    );
    return there.ok
      ? {
          card: there.card.card,
          apply: (raised) => this.home.writeThere<string>('schedule', raised),
        }
      : { refused: { code: there.code, message: there.message } };
  }

  /** The press on a card shown on another machine: written only while the schedule still reads as it did. */
  private async writeKept(
    { request, card }: KeptSchedule,
    { runId, requestId }: RaisedCard,
  ): Promise<string> {
    const now = await this.checked(runId, request);
    if ('refused' in now) {
      throw new BaseException(now.refused.code, 409, {
        description: now.refused.message,
      });
    }
    if (JSON.stringify(now.card) !== JSON.stringify(card)) {
      throw new ScheduleChangedException();
    }
    return now.apply({ runId, requestId });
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
    if (request.action === 'delete' || request.action === 'run_now') {
      return this.prepareAsItStands(id, request.action);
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

  private async prepareAsItStands(
    id: string,
    action: 'delete' | 'run_now',
  ): Promise<PreparedScheduleProposal> {
    if (action === 'run_now') {
      const { busy } = await this.schedules.read(id);
      if (busy !== null) {
        throw new BaseException('SCHEDULE_RUN_ACTIVE', 409, {
          description: BUSY_REASON[busy],
        });
      }
    }
    const { projectId, before } = await this.schedules.previewUpdate(id, {});
    const { name, prompt, target } = before;
    const shown: ShownSchedule = { projectId, prompt, target };
    return {
      card: await this.cardOf(action, id, projectId, before, before),
      apply: (raised) =>
        action === 'delete'
          ? this.remove(id, shown)
          : this.runNow(id, { name, shown, cards: [raised] }),
    };
  }

  private async remove(id: string, shown: ShownSchedule): Promise<string> {
    await this.schedules.remove(id, shown);
    return 'it was deleted. Its past chats and branches stay.';
  }

  private async runNow(id: string, approved: ApprovedRun): Promise<string> {
    const { nextFireAt } = await this.schedules.read(id);
    await this.fires.runNow(id, approved);
    return `a run was requested and opens as a new chat within about 20 seconds; ${HOST_LIST_SCHEDULES_TOOL} says how it went. Next scheduled run: ${nextFireAt ?? 'none'}.`;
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
      apply: async () =>
        savedText(
          'create',
          await this.schedules.create({ ...input, target: proposed.target }),
        ),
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
    action: ScheduleSaveAction,
    id: string,
    projectId: string,
    before: ScheduleDraft,
    after: ScheduleDraft,
    patch: UpdateScheduleInput,
  ): Promise<PreparedScheduleProposal> {
    return {
      card: await this.cardOf(action, id, projectId, before, after),
      apply: async () =>
        savedText(action, await this.schedules.update(id, patch)),
    };
  }

  private async cardOf(
    action: ScheduleProposalAction,
    scheduleId: string,
    projectId: string,
    before: ScheduleDraft,
    proposed: ScheduleDraft,
  ): Promise<ScheduleProposalCard> {
    const project = await this.projectById(projectId);
    return {
      action,
      scheduleId,
      projectId,
      projectName: project?.name ?? projectId,
      proposed,
      before,
    };
  }

  private responderFor(
    runId: string,
    requestId: string,
    card: ScheduleProposalCard,
    apply: () => Promise<string>,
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
        this.logUndelivered(runId, requestId, error);
      });
    };
  }

  private logUndelivered(
    runId: string,
    requestId: string,
    error: unknown,
  ): void {
    this.logger.error(
      `run ${runId} schedule card ${requestId} verdict not carried out: ${messageOf(error)}`,
    );
  }

  private async carryOutVerdict(
    runId: string,
    requestId: string,
    card: ScheduleProposalCard,
    apply: () => Promise<string>,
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
        const done = await apply();
        applied = true;
        message = `The user approved your ${card.action} proposal for ${subject}: ${done}`;
      } catch (error) {
        const reason =
          error instanceof BaseException ? error.message : 'an internal error';
        if (!(error instanceof BaseException)) {
          this.logger.error(
            `run ${runId} schedule card ${requestId} could not be applied: ${messageOf(error)}`,
          );
        }
        failure = reason;
        message = notAppliedText(
          card.action,
          card.proposed.name,
          reason,
          error,
        );
      }
    }
    const note = answer?.trim() ?? '';
    const host = await this.hostOf(runId);
    await host.deliverOwnedCardVerdict(
      runId,
      requestId,
      allow,
      note === '' ? message : `${message}\nThe user's note: ${note}`,
      allow && !applied ? failure : answer,
      allow && !applied ? NOT_SAVED : undefined,
    );
  }

  private async deliverRefusal(
    { runId, requestId }: RaisedCard,
    scheduleName: string,
    why: Error,
  ): Promise<void> {
    if (this.acts.isElsewhere(runId)) {
      await this.acts.ask(runId, {
        kind: 'message',
        text: notAppliedText('run_now', scheduleName, why.message, why),
        messageId: randomUUID(),
        byPerson: false,
      });
      return;
    }
    if ((await this.profiles.ownedIdsOf([runId])).length === 0) {
      return;
    }
    const host = await this.hostOf(runId);
    await host.deliverOwnedCardVerdict(
      runId,
      requestId,
      true,
      notAppliedText('run_now', scheduleName, why.message, why),
      why.message,
      NOT_SAVED,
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
  /** Carries the approved change out and says, for the agent, what was done. */
  apply: (raised: RaisedCard) => Promise<string>;
}

interface RefusedSchedule {
  refused: { code: string; message: string; failure?: HostToolFailure };
}

/** A card for a chat on another machine: what was asked, and how the schedule stood. */
interface KeptSchedule {
  request: ScheduleProposalRequest;
  card: ScheduleProposalCard;
}

type RaisedCard = ApprovedRun['cards'][number];

const NOT_SAVED = { kind: 'not-saved', cause: 'write-failed' } as const;

function notAppliedText(
  action: ScheduleProposalAction,
  name: string,
  reason: string,
  error: unknown,
): string {
  const outcome =
    action === 'run_now'
      ? `it was not started: ${reason}.`
      : `it could not be applied: ${reason}. Nothing changed.`;
  const next =
    error instanceof ScheduleChangedException
      ? ` Read it again with ${HOST_LIST_SCHEDULES_TOOL} and raise a new card if this is still wanted.`
      : '';
  return `The user approved your ${action} proposal for the schedule "${name}", but ${outcome}${next}`;
}

function savedText(action: ScheduleSaveAction, saved: ScheduleWire): string {
  return `${doneOf(action)} (schedule id ${saved.id}). Next run: ${saved.nextFireAt ?? 'none'}.`;
}

function doneOf(action: ScheduleSaveAction): string {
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
