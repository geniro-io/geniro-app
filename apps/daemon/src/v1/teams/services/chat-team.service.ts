import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { HOST_NOUN } from '../../../utils/host-noun';
import {
  MAX_ANSWER_LENGTH,
  type OwnedCardHost,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { isAnalysisRun } from '../../agents/utils/analysed-runs';
import { readTeamDepartures } from '../../agents/utils/chat-team';
import { isCommandCenterChat } from '../../agents/utils/host-command-center';
import { readModelParameters } from '../../agents/utils/model-parameters';
import { isProjectChat } from '../../agents/utils/project-chat';
import { isChatRun, isChatTeamRun } from '../../agents/utils/run-kind';
import type { Run } from '../../runs/entity/run.entity';
import {
  CALLS_PER_MESSAGE,
  MAX_CHAT_TEAM_MEMBERS,
  type RunChangeProposal,
  type RunStartProposal,
  type RunTeamCardMember,
  type RunTeamChange,
  type RunTeamChangeRequest,
  type RunTeamEdit,
  type RunTeamMemberRequest,
  type RunTeamProposal,
  type Team,
  type TeamMember,
} from '../teams.types';
import { memberApprovalOf } from '../utils/approval-order';
import { withCliSettings } from '../utils/run-member-settings';
import { checkTeam } from '../utils/team-check';
import { diffTeams } from '../utils/team-diff';
import { triggerMemberId, triggerMemberOf } from '../utils/team-roster';
import { runTeamHashOf } from '../utils/team-snapshot';
import { agentsThatRunAuto } from '../utils/unattended';
import { CliProfilesService } from './cli-profiles.service';
import { RunTeamService } from './run-team.service';
import { TeamExecutorService } from './team-executor.service';
import { TeamHealthService } from './team-health.service';
import type { PreparedProposal } from './team-proposal.service';

/** What a chat's lead is called on the team and on the card. */
const CHAT_LEAD_NAME = 'This chat';
const CHAT_LEAD_ROLE =
  'Leads the team: the chat the user talks to. It plans the work, hands each agent its task and brings the results together.';

/**
 * `run_team`'s change form: the lead of any running team changes it for that
 * run only. The card is `TeamProposalService`'s (one standing per run,
 * rehydrated at boot); this service decides what it shows and carries out its
 * verdict. What starts agents is `AgentStartsService`'s.
 */
@Injectable()
export class ChatTeamService {
  private readonly logger = new Logger(ChatTeamService.name);

  /**
   * A start pressed with a note grants the lead's first team turn ONE change
   * without a card (user decision): the first `add` or `update` it sends
   * while that turn runs, whatever else it called first. Keyed by run, holding
   * the seq of the row that opened that turn; in memory, so a restart only
   * means the change gets a card.
   */
  private readonly remarkGrants = new Map<string, number>();

  private startAnswered: (answer: StartCardAnswer) => Promise<void> = () =>
    Promise.reject(new Error('nothing starts agents yet'));

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly executor: TeamExecutorService,
    private readonly runTeams: RunTeamService,
    private readonly health: TeamHealthService,
    private readonly profiles: CliProfilesService,
  ) {}

  /** Who carries out a start card's press, installed by `AgentStartsService`, which this service may not depend on. */
  useStartAnswers(answered: (answer: StartCardAnswer) => Promise<void>): void {
    this.startAnswered = answered;
  }

  /** The lead's turn that opened at `openedAt` carries the note typed on Start: it may make one change without a card. */
  grantRemark(runId: string, openedAt: number): void {
    this.remarkGrants.set(runId, openedAt);
  }

  /** Check a change form against the run's team as it stands and build its card. */
  async prepareChange(
    runId: string,
    request: RunTeamChangeRequest,
  ): Promise<PreparedProposal> {
    const planned = await this.planChange(runId, request);
    if (!planned.ok) {
      return planned;
    }
    return { ok: true, proposal: planned.proposal };
  }

  private async planChange(
    runId: string,
    request: RunTeamChangeRequest,
  ): Promise<
    | { ok: true; proposal: RunChangeProposal; removed: string[] }
    | { ok: false; code: string; message: string }
  > {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.teamId === null) {
      return refused('NOT_A_TEAM_RUN', 'only a running team can be changed');
    }
    const current = await this.runTeams.teamOf(
      run as Run & { teamId: string },
      em,
    );
    const departed = new Set(
      readTeamDepartures(run.teamDeparted).map((left) => left.memberId),
    );
    const lead = triggerMemberId(current);
    const leader = triggerMemberOf(current);
    const runner =
      leader &&
      (isChatRun(run)
        ? await this.executor.ownRunner(runId, leader)
        : { ...leader, configDir: undefined });
    const members = current.members.map((member) => ({ ...member }));
    const changes: RunTeamChange[] = [];
    const removed: string[] = [];
    const known = (id: string): TeamMember | undefined =>
      members.find((member) => member.id === id);
    for (const asked of request.edits) {
      const edit =
        asked.op !== 'add' &&
        lead !== null &&
        asked.memberId === RUN_TEAM_SELF_ID &&
        known(RUN_TEAM_SELF_ID) === undefined
          ? { ...asked, memberId: lead }
          : asked;
      if (edit.op === 'add') {
        if ('id' in edit.member && known(edit.member.id) !== undefined) {
          return refused(
            'MEMBER_EXISTS',
            `the team already has (or had) an agent with id '${edit.member.id}'`,
          );
        }
        if ('uses' in edit.member) {
          return refused(
            'SAVED_AGENT',
            'a saved agent joins this team when you call it: use call_agent',
          );
        }
        const member = await this.describedMember(edit.member, runner);
        if ('code' in member) {
          return member;
        }
        members.push(member);
        changes.push({
          op: 'add',
          member: this.cardMemberOf(member),
          task: edit.member.task,
        });
        continue;
      }
      let target = known(edit.memberId);
      if (
        target === undefined ||
        departed.has(edit.memberId) ||
        removed.includes(edit.memberId)
      ) {
        return refused(
          'UNKNOWN_MEMBER',
          `the team has no agent with id '${edit.memberId}'`,
        );
      }
      if (edit.op === 'remove') {
        if (edit.memberId === lead) {
          return refused(
            'LEAD_STAYS',
            'the agent leading the team cannot be removed from it',
          );
        }
        removed.push(edit.memberId);
        changes.push({ op: 'remove', memberId: target.id, name: target.name });
        continue;
      }
      const fields: Extract<RunTeamChange, { op: 'update' }>['fields'] = [];
      if (edit.agent !== undefined && edit.agent !== target.agent) {
        const moved = withCliSettings(target, {
          agent: edit.agent,
          model: null,
          effort: null,
          configDir: null,
        });
        fields.push({
          field: 'agent',
          before: target.agent,
          after: edit.agent,
        });
        members[members.indexOf(target)] = moved;
        target = moved;
      }
      for (const field of [
        'role',
        'instructions',
        'model',
        'effort',
      ] as const) {
        const after = edit[field];
        if (after === undefined || after === (target[field] ?? null)) {
          continue;
        }
        fields.push({ field, before: target[field] ?? null, after });
        target[field] = after;
      }
      if (edit.configDir !== undefined) {
        const found = await this.profiles.find(target.agent, edit.configDir);
        if (!found.ok) {
          return found;
        }
        if (found.profile.configDir !== target.configDir) {
          fields.push({
            field: 'profile',
            before: this.profileNameOf(target),
            after: this.profiles.cardNameOf(found.profile.configDir),
          });
          target.configDir = found.profile.configDir;
        }
      }
      if (fields.length === 0 && edit.task === undefined) {
        return refused(
          'NOTHING_TO_CHANGE',
          `the change to '${target.id}' changes nothing`,
        );
      }
      changes.push({
        op: 'update',
        memberId: target.id,
        name: target.name,
        fields,
        profile: this.profileNameOf(target),
        task: edit.task ?? null,
      });
    }
    if (changes.length === 0) {
      return refused('NOTHING_TO_CHANGE', 'the change names no edit');
    }
    const next: Team = { ...current, members };
    const nowDeparted = new Set([...departed, ...removed]);
    const addedHere = members.filter(
      (member) => member.id !== lead && !nowDeparted.has(member.id),
    ).length;
    if (isChatTeamRun(run) && addedHere > MAX_CHAT_TEAM_MEMBERS) {
      return refused(
        'TOO_MANY_MEMBERS',
        `a team takes at most ${MAX_CHAT_TEAM_MEMBERS} agents beside its lead; this change makes ${addedHere}`,
      );
    }
    const unfit = await this.teamRefusal(next);
    if (unfit !== null) {
      return unfit;
    }
    return {
      ok: true,
      removed,
      proposal: {
        mode: 'run-change',
        team: next,
        slug: run.teamId,
        summary: request.summary,
        reason: request.reason,
        autoAgents: agentsThatRunAuto(next),
        baseHash: runTeamHashOf(run.teamSnapshot),
        changes,
        diff: diffTeams(current, next),
      },
    };
  }

  /** Why a team cannot run as built, or null: its shape, its models, its CLIs. */
  async teamRefusal(
    team: Team,
  ): Promise<{ ok: false; code: string; message: string } | null> {
    const checked = checkTeam(team);
    if (!checked.ok) {
      return refused(checked.code, checked.message);
    }
    const missing = await this.health.missingClis(team);
    if (missing.length > 0) {
      return refused(
        'CLI_NOT_INSTALLED',
        `not installed on this ${HOST_NOUN}: ${missing.join(', ')} — pick an installed CLI`,
      );
    }
    try {
      await this.executor.assertRunnable(team);
    } catch (error) {
      return refused(
        'NOT_RUNNABLE',
        error instanceof Error ? error.message : 'the team cannot run',
      );
    }
    return null;
  }

  /**
   * The remark change (user decision): while the lead's first team turn after a
   * start pressed with a note still runs, its first `add` or `update` is
   * applied at once, with no card — exactly one. Answers that edit's receipt
   * and the call's other edits, which go on a card; null when no grant covers
   * this call. A refused edit keeps the grant, so a corrected call can use it.
   */
  async applyRemarkChange(
    runId: string,
    request: RunTeamChangeRequest,
  ): Promise<RemarkOutcome | null> {
    const openedAt = this.remarkGrants.get(runId);
    if (openedAt === undefined) {
      return null;
    }
    if (!(await this.leadTurnStillRuns(runId, openedAt))) {
      this.remarkGrants.delete(runId);
      return null;
    }
    const at = request.edits.findIndex(
      (edit) => edit.op !== 'remove' && !namesProfile(edit),
    );
    const edit = request.edits[at];
    if (edit === undefined) {
      return null;
    }
    const rest = request.edits.filter((_, index) => index !== at);
    const planned = await this.planChange(runId, { ...request, edits: [edit] });
    if (!planned.ok) {
      return {
        text: `Not applied — ${planned.code}: ${planned.message}. No card was shown.`,
        refused: true,
        rest: [],
      };
    }
    const applied = await this.executor.changeRunTeam(
      runId,
      planned.proposal.team,
      planned.proposal.baseHash,
      planned.removed,
    );
    if (applied.status === 'refused') {
      return {
        text: `Not applied — ${applied.reason}. No card was shown.`,
        refused: true,
        rest: [],
      };
    }
    this.remarkGrants.delete(runId);
    await this.executor.writeRunNote(runId, {
      severity: 'info',
      message: `Changed per the user's note: ${changeLines(planned.proposal.changes).join('; ')}`,
      chatTeam: {
        phase: 'changed',
        remark: true,
        changes: planned.proposal.changes,
      },
    });
    return {
      text: `Applied per the user's note, with no card: ${changeLines(planned.proposal.changes).join('; ')}. ${rosterText(applied.team, applied.departed, planned.removed)}`,
      refused: false,
      rest,
    };
  }

  /** Whether the lead's own turn that opened at `openedAt` has not ended yet. */
  private async leadTurnStillRuns(
    runId: string,
    openedAt: number,
  ): Promise<boolean> {
    const rows = await this.itemDao.rowsOfKindsBetween(
      runId,
      ['turn_complete', 'turn_cancelled', 'error'],
      openedAt,
      Number.MAX_SAFE_INTEGER,
      this.em.fork(),
    );
    return !rows.some(
      (row) => row.memberId !== null && (row.inCall ?? '') === '',
    );
  }

  /**
   * The user pressed a `run_team` card. A start is `AgentStartsService`'s; a
   * change is written to the run's team at once, its verdict row carries what
   * happened, and the agent hears it as its next message.
   */
  async carryOutVerdict(
    runId: string,
    requestId: string,
    proposal: RunTeamProposal,
    allow: boolean,
    answer: string | undefined,
    cards: OwnedCardHost,
  ): Promise<void> {
    const note = (answer ?? '').trim().slice(0, MAX_ANSWER_LENGTH);
    const noted = note === '' ? '' : ` The user's note: ${note}`;
    if (proposal.mode === 'calls-pause') {
      const from = await this.itemDao.maxSeq(runId, this.em.fork());
      await this.runDao.updateWithoutActivity(
        runId,
        {
          callsPause: JSON.stringify({
            from,
            ...(allow ? {} : { stopped: true }),
          }),
        },
        this.em.fork(),
      );
      await cards.deliverOwnedCardVerdict(
        runId,
        requestId,
        allow,
        allow
          ? `(The user pressed Go on: you may make ${CALLS_PER_MESSAGE} more calls. Make again the one that was held.${noted})`
          : `(The user chose to finish without more calls: finish with what you have, and call no agent until they next write.${noted})`,
        answer,
      );
      return;
    }
    if (proposal.mode === 'run-start') {
      await this.startAnswered({
        runId,
        requestId,
        proposal,
        allow,
        note,
        answer,
        cards,
      });
      return;
    }
    if (!allow) {
      await cards.deliverOwnedCardVerdict(
        runId,
        requestId,
        false,
        `(Declined — the team stays as it is.${noted})`,
        answer,
      );
      return;
    }
    const removed = proposal.changes.flatMap((change) =>
      change.op === 'remove' ? [change.memberId] : [],
    );
    const applied = await this.executor.changeRunTeam(
      runId,
      proposal.team,
      proposal.baseHash,
      removed,
    );
    if (applied.status === 'refused') {
      await cards.deliverOwnedCardVerdict(
        runId,
        requestId,
        true,
        `(Not applied — ${applied.reason}. Propose the change again with run_team.${noted})`,
        answer,
        { kind: 'not-changed', reason: applied.reason },
      );
      return;
    }
    const tasks = proposal.changes.flatMap((change) =>
      change.op !== 'remove' && change.task !== null
        ? [
            `${change.op === 'add' ? change.member.name : change.name}: ${change.task}`,
          ]
        : [],
    );
    await cards.deliverOwnedCardVerdict(
      runId,
      requestId,
      true,
      `(Applied — ${rosterText(applied.team, applied.departed, removed)}${
        applied.reaches === 'next-pass'
          ? ' The agents added can be called from your next turn.'
          : ''
      }${
        tasks.length === 0 ? '' : ` Hand each its task: ${tasks.join('; ')}.`
      }${noted})`,
      answer,
      { kind: 'changed' },
    );
  }

  private profileNameOf(member: Pick<TeamMember, 'configDir'>): string | null {
    return member.configDir === undefined
      ? null
      : this.profiles.cardNameOf(member.configDir);
  }

  /** A member as it would run, or why the profile it names cannot be used. */
  async describedMember(
    request: RunTeamMemberRequest,
    lead: TeamMember | null,
  ): Promise<TeamMember | Refusal> {
    let configDir = request.agent === lead?.agent ? lead.configDir : undefined;
    if (request.configDir !== undefined) {
      const found = await this.profiles.find(request.agent, request.configDir);
      if (!found.ok) {
        return refused(found.code, `${request.name}: ${found.message}`);
      }
      configDir = found.profile.configDir;
    }
    return {
      id: request.id,
      name: request.name,
      ...(request.role === undefined ? {} : { role: request.role }),
      ...(request.instructions === undefined
        ? {}
        : { instructions: request.instructions }),
      agent: request.agent,
      ...(request.model === undefined ? {} : { model: request.model }),
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      ...(configDir === undefined ? {} : { configDir }),
      approval: lead?.approval ?? memberApprovalOf(null),
    };
  }

  cardMemberOf(member: TeamMember): RunTeamCardMember {
    return {
      memberId: member.id,
      name: member.name,
      role: member.role ?? '',
      agent: member.agent,
      model: member.model ?? null,
      profile: this.profileNameOf(member),
      approval: member.approval,
    };
  }
}

/** Why this run's agent may not start other agents from it, or null in an ordinary chat. */
export function startableChatReason(run: Run): string | null {
  if (!isChatRun(run)) {
    return "a saved team's run starts no agents of its own";
  }
  if (isAnalysisRun(run)) {
    return 'an analysis starts no agents';
  }
  if (run.editsTeamSlug !== null) {
    return "a team's builder chat starts no agents";
  }
  if (isProjectChat(run)) {
    return "a project's own chat starts no agents";
  }
  if (isCommandCenterChat(run)) {
    return 'the command center starts no agents this way';
  }
  return null;
}

/** The chat's own agent as the team's lead: its id is the chat's own conversation's. */
export function chatLeadOf(run: Run): TeamMember {
  const parameters = readModelParameters(run.modelParameters);
  return {
    id: SINGLE_AGENT_NODE,
    name: CHAT_LEAD_NAME,
    role: CHAT_LEAD_ROLE,
    agent: run.agentKind ?? 'claude',
    ...(run.model === null ? {} : { model: run.model }),
    ...(run.effort === null ? {} : { effort: run.effort }),
    ...(run.contextWindow === null ? {} : { contextWindow: run.contextWindow }),
    ...(Object.keys(parameters).length === 0
      ? {}
      : { modelParameters: parameters }),
    ...(run.autoCompactPercent === null
      ? {}
      : { autoCompactPercent: run.autoCompactPercent }),
    ...(run.configDir === null ? {} : { configDir: run.configDir }),
    approval: memberApprovalOf(run.approval),
  };
}

/** What a person reads for the lead of a chat: its CLI's name, as before other agents joined it. */
export function shownNameOf(
  { id, name, agent }: Pick<TeamMember, 'id' | 'name' | 'agent'>,
  adapters: Pick<AgentAdapterRegistry, 'for'>,
): string {
  return id === SINGLE_AGENT_NODE && name === CHAT_LEAD_NAME
    ? adapters.for(agent).getConfig().identity.shortName
    : name;
}

/** Whether an edit picks the CLI or account an agent runs on, which only a card may decide. */
function namesProfile(edit: RunTeamEdit): boolean {
  return (
    (edit.op === 'add' &&
      'configDir' in edit.member &&
      edit.member.configDir !== undefined) ||
    (edit.op === 'update' &&
      (edit.configDir !== undefined || edit.agent !== undefined))
  );
}

/** The id a lead names itself by in a change: it is told no id of its own. */
const RUN_TEAM_SELF_ID = 'self';

export interface StartCardAnswer {
  runId: string;
  requestId: string;
  proposal: RunStartProposal;
  allow: boolean;
  note: string;
  answer: string | undefined;
  cards: OwnedCardHost;
}

type Refusal = { ok: false; code: string; message: string };

function refused(code: string, message: string): Refusal {
  return { ok: false, code, message };
}

function changeLines(changes: readonly RunTeamChange[]): string[] {
  return changes.map((change) => {
    switch (change.op) {
      case 'add':
        return `+ ${change.member.name} joins`;
      case 'remove':
        return `− ${change.name} finishes its current call, then leaves`;
      case 'update':
        return `~ ${change.name}: ${change.fields.map((field) => field.field).join(', ') || 'new task'}`;
    }
  });
}

/** The team as it stands after a change, for the lead: who left before is left out. */
function rosterText(
  team: Team,
  departed: readonly string[],
  leaving: readonly string[],
): string {
  const left = new Set(leaving);
  const gone = new Set(departed.filter((id) => !left.has(id)));
  const lines = team.members
    .filter((member) => !gone.has(member.id))
    .map(
      (member) =>
        `${member.name} (id ${member.id})${left.has(member.id) ? ' — finishes its current call, then leaves' : ''}`,
    );
  return `The team now: ${lines.join('; ')}.`;
}

/** A remark change: its receipt, whether it was refused, and the edits of the same call that still need a card. */
export interface RemarkOutcome {
  text: string;
  refused: boolean;
  rest: RunTeamEdit[];
}
