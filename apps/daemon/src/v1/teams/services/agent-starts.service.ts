import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import {
  CHAT_DEFAULT_APPROVAL,
  type ChatApprovalMode,
  HOST_RUN_TEAM_TOOL,
  type RowOrigin,
  type RunItemEvent,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatGrants } from '../../agents/services/chat-grants';
import {
  type QuotedWords,
  UsersWordsService,
} from '../../agents/services/users-words.service';
import { callTitleFromMessage } from '../../agents/utils/call-title';
import {
  agentNamesHere,
  readAgentStarts,
  readTeamDepartures,
} from '../../agents/utils/chat-team';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import type { TeamRun } from '../../agents/utils/run-kind';
import { typedAt } from '../../agents/utils/typed-words';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import {
  type AgentStartOutcome,
  CALLS_PER_MESSAGE,
  MAX_CHAT_TEAM_MEMBERS,
  type RunStartProposal,
  type RunTeamAgentRequest,
  type RunTeamStartRequest,
  type Team,
  type TeamMember,
} from '../teams.types';
import {
  type AgentStartDecision,
  agentStartDecision,
} from '../utils/agent-start-decision';
import { accountOf, sameAccount } from '../utils/member-account';
import { triggerMemberId, triggerMemberOf } from '../utils/team-roster';
import { agentsThatRunAuto } from '../utils/unattended';
import {
  AgentCallsService,
  CHAT_STOPPED,
  freeMemberId,
  standingCardMode,
  type StartOrder,
  withoutPerson,
} from './agent-calls.service';
import {
  chatLeadOf,
  ChatTeamService,
  startableChatReason,
  type StartCardAnswer,
} from './chat-team.service';
import { RunAgentRowsService } from './run-agent-rows.service';
import { RunTeamService } from './run-team.service';
import { TeamExecutorService } from './team-executor.service';
import { TeamProposalService } from './team-proposal.service';

type Refused = Extract<AgentStartOutcome, { status: 'refused' }>;
type StartMember = RunStartProposal['members'][number] & { full: TeamMember };

const REFUSALS: Partial<Record<AgentStartDecision, string>> = {
  NOBODY_HERE:
    'nobody is here to answer a card, so no agent is started from this chat: do the work yourself',
  DECLINED_HERE:
    'the user already said "Not now" to splitting work in this chat: do it yourself, and start agents only when they ask for it in their own words',
  SUGGESTED_ALREADY:
    'you already suggested this on the same message: do the work yourself',
  CALLS_PAUSED:
    'a card already asks the user whether you may go on calling agents. End your turn: you are started again with their answer',
};

/**
 * What becomes of an ordinary chat's wish to start other agents: at once, on
 * one card for them all, or not at all (`agentStartDecision`). The daemon
 * checks that the user asked in words of their own; it never takes the agent's
 * word for it.
 */
@Injectable()
export class AgentStartsService implements OnModuleInit {
  private readonly logger = new Logger(AgentStartsService.name);
  /** One chat's starts are decided one after another, so the same words never start two groups. */
  private readonly turns = new KeyedChain();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly words: UsersWordsService,
    private readonly grants: ChatGrants,
    private readonly bus: AgentEventBus,
    private readonly executor: TeamExecutorService,
    private readonly runTeams: RunTeamService,
    private readonly chatTeams: ChatTeamService,
    private readonly calls: AgentCallsService,
    private readonly proposals: TeamProposalService,
    private readonly rows: RunAgentRowsService,
  ) {}

  onModuleInit(): void {
    this.chatTeams.useStartAnswers((answer) => this.answered(answer));
    this.bus.allStatuses().subscribe(({ runId, status }) => {
      if (status !== null && isTerminalRunStatus(status)) {
        this.grants.forgetUnasked(runId);
      }
    });
    this.bus.all().subscribe((event) => {
      const at = typedHere(event);
      if (at !== null) {
        void this.userWrote(event.runId, at).catch((error: unknown) => {
          this.logger.error(
            `run ${event.runId}: what the user's message changes about starting agents was not written: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
    });
  }

  /** After listen: the agents under each chat, and the chats where "Not now" still keeps new ones out. */
  async restore(): Promise<void> {
    await this.rows.restore();
    for (const run of await this.runDao.listRunsDecliningAgents(
      this.em.fork(),
    )) {
      if (await this.calls.declineStands(run)) {
        this.grants.declineNewAgents(run.id, agentNamesHere(run));
      }
    }
  }

  /** Whether this run's lead starts agents through `run_team`'s start form, whoever is in the chat already. */
  async takesStarts(runId: string): Promise<boolean> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return run !== null && startableChatReason(run) === null;
  }

  start(
    runId: string,
    request: RunTeamStartRequest,
    origin?: RowOrigin,
  ): Promise<AgentStartOutcome> {
    const isStopped = this.calls.watchStop(runId);
    return this.turns.run(runId, () =>
      this.startNow(runId, request, origin, isStopped),
    );
  }

  private async startNow(
    runId: string,
    request: RunTeamStartRequest,
    origin: RowOrigin | undefined,
    isStopped: () => boolean,
  ): Promise<AgentStartOutcome> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      return refused('RUN_GONE', 'the chat is gone');
    }
    const notHere = startableChatReason(run);
    if (notHere !== null) {
      return refused('NOT_STARTABLE_HERE', notHere);
    }
    const { team, lead } = await this.leadOf(run);
    const starts = readAgentStarts(run.agentStarts);
    const words =
      request.userWords === null
        ? null
        : await this.words.asked(
            runId,
            triggerMemberId(team),
            request.userWords,
            starts.spent,
          );
    const spoke = await this.itemDao.latestUserMessage(runId, em);
    const { calls: made, stopped } = await this.calls.callsMade(run);
    const facts = {
      attended: !withoutPerson(run),
      asked: words !== null,
      declined: run.agentSuggestionsDeclinedAt !== null,
      suggestedAlready: starts.offeredOn === (spoke?.seq ?? 0),
      pauseStands: standingCardMode(run) === 'calls-pause',
      made,
      adding: request.members.length,
      otherAccount: false,
      approval: approvalOf(run, lead),
    };
    const early = REFUSALS[agentStartDecision(facts)];
    if (early !== undefined) {
      return refused(agentStartDecision(facts), early);
    }
    if (stopped) {
      return refused(
        'CALLS_SPENT',
        'the user chose to finish without more calls — finish with what you have',
      );
    }
    const members = await this.membersOf(run, team, lead, request.members);
    if ('status' in members) {
      return members;
    }
    if (isStopped()) {
      return refused('STOPPED', CHAT_STOPPED);
    }
    const decision = agentStartDecision({
      ...facts,
      otherAccount: members.some(({ otherAccount }) => otherAccount),
    });
    if (decision === 'pause') {
      const failure = await this.calls.raisePause(run, made);
      return refused(
        'CALLS_PAUSED',
        failure ??
          `with these, more than ${CALLS_PER_MESSAGE} calls were made since the user last wrote, so a card asks them whether to go on and none was started. End your turn: you are started again with their answer`,
      );
    }
    if (decision === 'start' && words !== null) {
      const accepted = await this.calls.acceptStarts(
        runId,
        members.map(orderOf),
        {
          words: request.userWords ?? '',
          patch: { agentStarts: spending(run, words) },
        },
      );
      await this.proposals.closeReplacedStart(runId);
      return {
        status: 'starting',
        agents: accepted.map(({ launchId, name }) => ({
          launch: launchId,
          name,
        })),
      };
    }
    const next: Team = {
      ...team,
      members: [
        ...team.members,
        ...members
          .map(({ full }) => full)
          .filter(({ id }) => !team.members.some((one) => one.id === id)),
      ],
    };
    const proposal: RunStartProposal = {
      mode: 'run-start',
      team: next,
      slug: run.teamId ?? '',
      summary: request.summary,
      reason: request.reason,
      autoAgents: agentsThatRunAuto({
        ...next,
        members: members.map(({ full }) => full),
      }),
      asked: words !== null,
      words,
      leavesPlan: facts.approval === 'plan',
      plan: request.plan,
      lead: this.chatTeams.cardMemberOf(lead),
      members: members.map(({ full: _full, ...member }) => member),
    };
    const shown = await this.proposals.proposeRunTeam(
      runId,
      async () => ({ ok: true, proposal }),
      origin,
    );
    if (shown.status === 'refused') {
      return shown;
    }
    if (words === null) {
      await this.runDao.updateWithoutActivity(
        runId,
        {
          agentStarts: JSON.stringify({
            ...starts,
            offeredOn: spoke?.seq ?? 0,
          }),
        },
        this.em.fork(),
      );
    }
    return { status: 'asked', suggested: words === null };
  }

  /** The chat's lead as it runs now, with the team it leads or would. */
  private async leadOf(run: Run): Promise<{ team: Team; lead: TeamMember }> {
    if (run.teamId === null) {
      const lead = chatLeadOf(run);
      return {
        lead,
        team: {
          name: lead.name,
          members: [lead],
          triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
          instructionBlocks: [],
        },
      };
    }
    const team = await this.runTeams.teamOf(run as TeamRun, this.em.fork());
    const leader = triggerMemberOf(team) ?? chatLeadOf(run);
    return { team, lead: await this.executor.ownRunner(run.id, leader) };
  }

  /** The agents asked for as they would run, or why they cannot. */
  private async membersOf(
    run: Run,
    team: Team,
    lead: TeamMember,
    asked: readonly RunTeamAgentRequest[],
  ): Promise<StartMember[] | Refused> {
    const gone = readTeamDepartures(run.teamDeparted).length;
    const members: StartMember[] = [];
    const taken = team.members.map(({ id }) => id);
    // The card, its portrait and Start find an agent by its id, so none shares one with an agent the chat has or had.
    const underFreeId = (member: TeamMember): TeamMember => {
      const id = freeMemberId(member.id, taken);
      taken.push(id);
      return { ...member, id };
    };
    let joining = 0;
    for (const request of asked) {
      if ('uses' in request) {
        const saved = await this.calls.savedFor(run, lead, request.uses);
        if ('status' in saved) {
          return refused(...codeAndWords(saved.error));
        }
        const full = saved.here ? saved.member : underFreeId(saved.member);
        members.push({
          member: this.chatTeams.cardMemberOf(full),
          full,
          task: request.task,
          title: request.title,
          agentId: saved.agentId,
          otherAccount: false,
        });
        joining += saved.here ? 0 : 1;
        continue;
      }
      const described = await this.chatTeams.describedMember(request, lead);
      if ('code' in described) {
        return refused(described.code, described.message);
      }
      const member = underFreeId(described);
      members.push({
        member: this.chatTeams.cardMemberOf(member),
        full: member,
        task: request.task,
        title: request.title,
        agentId: null,
        otherAccount:
          request.configDir !== undefined &&
          !sameAccount(accountOf(member), {
            agent: member.agent,
            configDir:
              member.agent === lead.agent ? (lead.configDir ?? null) : null,
          }),
      });
      joining += 1;
    }
    const beside = team.members.length - 1 - gone + joining;
    if (beside > MAX_CHAT_TEAM_MEMBERS) {
      return refused(
        'TOO_MANY_MEMBERS',
        `a chat takes at most ${MAX_CHAT_TEAM_MEMBERS} agents beside its own; this makes ${beside}`,
      );
    }
    const unfit = await this.chatTeams.teamRefusal({
      ...team,
      members: [
        lead,
        ...members.map(({ full }, at) => ({ ...full, id: `${full.id}-${at}` })),
      ],
      triggers: [{ kind: 'first-message', member: lead.id }],
      instructionBlocks: [],
      stages: undefined,
    });
    return unfit === null ? members : refused(unfit.code, unfit.message);
  }

  /** The user pressed the card: Start puts every call in the queue in the write that takes the card down. */
  private async answered({
    runId,
    requestId,
    proposal,
    allow,
    note,
    answer,
    cards,
  }: StartCardAnswer): Promise<void> {
    const noted = note === '' ? '' : ` The user's note: ${note}`;
    if (!allow) {
      if (!proposal.asked) {
        await this.declineSuggestions(runId);
      }
      await cards.deliverOwnedCardVerdict(
        runId,
        requestId,
        false,
        proposal.asked
          ? `(Declined — no agent was started.${noted})`
          : `(The user said "Not now": do this work yourself. Do not suggest splitting it again in this chat, and call no saved agent that is not in it yet until the user writes next.${noted})`,
        answer,
      );
      return;
    }
    try {
      const run = await this.runDao.getById(runId, this.em.fork());
      await this.calls.acceptStarts(
        runId,
        proposal.members.map((member) =>
          orderOf({
            ...member,
            full: proposal.team.members.find(
              ({ id }) => id === member.member.memberId,
            )!,
          }),
        ),
        {
          ...(note === '' ? {} : { userNote: note }),
          patch: {
            pendingTeamProposal: null,
            ...(proposal.words === null || run === null
              ? {}
              : { agentStarts: spending(run, proposal.words) }),
          },
        },
      );
    } catch (error) {
      this.logger.error(
        `run ${runId} could not keep the agents the user started: ${error instanceof Error ? error.message : String(error)}`,
      );
      await this.runDao.setPendingTeamProposal(runId, null, this.em.fork());
      const cause = 'the press could not be saved';
      await cards.deliverOwnedCardVerdict(
        runId,
        requestId,
        true,
        `(Not started — ${cause}. Propose the agents again with ${HOST_RUN_TEAM_TOOL}.${noted})`,
        answer,
        { kind: 'not-started', causes: [cause] },
      );
      return;
    }
    await cards.recordOwnedCardVerdict(runId, requestId, true, {
      ...(answer === undefined ? {} : { answer }),
      outcome: { kind: 'started' },
    });
  }

  private async declineSuggestions(runId: string): Promise<void> {
    const em = this.em.fork();
    await this.runDao.updateWithoutActivity(
      runId,
      { agentSuggestionsDeclinedAt: new Date() },
      em,
    );
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run !== null) {
      this.grants.declineNewAgents(runId, agentNamesHere(run));
    }
  }

  /** A message the user typed lets new agents in again, and closes a suggestion it was written past. */
  private async userWrote(runId: string, at: number): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    if (
      run.agentSuggestionsDeclinedAt !== null &&
      run.agentSuggestionsDeclinedAt.getTime() < at
    ) {
      this.grants.liftDecline(runId);
    }
    await this.proposals.closePassedSuggestion(runId, at);
  }
}

function typedHere({ item }: RunItemEvent): number | null {
  return item.kind === 'message' &&
    item.role === 'user' &&
    (item.inCall ?? null) === null
    ? typedAt(item.payload)
    : null;
}

function approvalOf(run: Run, lead: TeamMember): ChatApprovalMode {
  return run.teamId === null
    ? (run.approval ?? CHAT_DEFAULT_APPROVAL)
    : lead.approval;
}

function spending(run: Run, { rowId, from, to }: QuotedWords): string {
  const starts = readAgentStarts(run.agentStarts);
  return JSON.stringify({
    ...starts,
    spent: [...starts.spent.slice(-20), { rowId, from, to }],
  });
}

function orderOf({
  agentId,
  full,
  member,
  task,
  title,
}: StartMember): StartOrder {
  return {
    agentId,
    ...(agentId === null ? { described: full } : {}),
    name: member.name,
    title: title ?? callTitleFromMessage(task),
    task,
  };
}

function refused(code: string, message: string): Refused {
  return { status: 'refused', code, message };
}

function codeAndWords(error: string): [string, string] {
  const at = error.indexOf(': ');
  return [error.slice(0, at), error.slice(at + 2)];
}
