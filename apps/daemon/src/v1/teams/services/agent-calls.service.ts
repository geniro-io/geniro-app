import { randomUUID } from 'node:crypto';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { HOST_NOUN } from '../../../utils/host-noun';
import {
  type SavedAgentWire,
  SavedAgentWireSchema,
} from '../../agent-library/agent-library.types';
import { namesOf } from '../../agent-library/utils/library-scope';
import {
  type AgentStartHold,
  CARD_VERDICT_ROW,
  type HostRowWire,
  type RowOrigin,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatService } from '../../agents/services/chat.service';
import { ChatGrants } from '../../agents/services/chat-grants';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { TeamProposalBroker } from '../../agents/services/team-proposal.broker';
import { UsersWordsService } from '../../agents/services/users-words.service';
import {
  agentNamesHere,
  type PendingAgentCall,
  readCallsPause,
  readJoinedAgents,
  readPendingCalls,
  readTeamDepartures,
  type RunJoinedAgent,
} from '../../agents/utils/chat-team';
import {
  isCommandCenterChat,
  speaksForUser,
} from '../../agents/utils/host-command-center';
import {
  asRecord,
  parseJsonColumn,
  payloadString,
} from '../../agents/utils/json-util';
import { isChatRun, type TeamRun } from '../../agents/utils/run-kind';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { withoutOwnAccount } from '../../machines/utils/travelling-agent';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Run } from '../../runs/entity/run.entity';
import {
  type CallEnvelope,
  type CallMode,
  CALLS_PER_MESSAGE,
  type CallsPauseProposal,
  type Team,
  type TeamMember,
  TeamMemberSchema,
} from '../teams.types';
import { heldTo } from '../utils/approval-order';
import { callerConversationOf, callerNodeOf } from '../utils/caller-key';
import { triggerMemberId, triggerMemberOf } from '../utils/team-roster';
import { runTeamHashOf } from '../utils/team-snapshot';
import {
  agentsThatRunAuto,
  everyMemberInAuto,
  isUnattendedApproval,
} from '../utils/unattended';
import { CallBroker } from './call-broker.service';
import { CallableAgents } from './callable-agents.service';
import { chatLeadOf, ChatTeamService, shownNameOf } from './chat-team.service';
import { RunAgentRowsService } from './run-agent-rows.service';
import { RunTeamService } from './run-team.service';
import { TeamExecutorService } from './team-executor.service';
import { TeamHealthService } from './team-health.service';
import { TeamProposalService } from './team-proposal.service';
import { TeamStoreService } from './team-store.service';

/** How long a called agent's role reads in `list_agents`. */
const ROLE_MAX_CHARS = 400;

export const CHAT_STOPPED = 'the user stopped this chat';

/** How soon an accepted call that something held back is looked at again, when no turn's end does it first. */
const HELD_CALL_RETRY_MS = 15_000;

/** The same for a call that met a pass opening or closing, which is over in a moment. */
const BUSY_PASS_RETRY_MS = 1_000;

/** Refusals of the call runtime that pass by themselves. */
const PASSING = /^(?:RUN_BUSY|RUN_NOT_ACTIVE|RUN_CANCELLED)\b/;

export interface AgentCallRequest {
  agent: string;
  message: string;
  title: string;
  mode?: CallMode;
  thread?: string;
  resumeCold?: boolean;
  folder?: string;
  member?: number;
  origin?: RowOrigin;
}

export interface ListedAgent {
  handle: string;
  name: string;
  role: string;
  runs_on: string;
  /** 'every project', 'this project', or, to the manager, the project's name. */
  lives: string;
  can_call: boolean;
  here: boolean;
}

type Refusal = { status: 'error'; error: string };
type Joining = { member: TeamMember; joined: RunJoinedAgent };

/** An agent to start with its task: a saved one, or one described in the chat. */
export interface StartOrder {
  agentId: string | null;
  described?: TeamMember;
  name: string;
  title: string;
  task: string;
}

/** What an accepted group of starts writes and tells beside the calls themselves. */
export interface StartGroup {
  /** Told to the lead once the group starts. */
  leadNote?: string;
  /** What the user wrote beside Start: the lead is told it too, and may make one change without a card. */
  userNote?: string;
  /** The user's own words that started it without a card. */
  words?: string;
  /** Written in the same statement as the calls. */
  patch?: Pick<Partial<Run>, 'pendingTeamProposal' | 'agentStarts'>;
}

interface FailedStart {
  call: PendingAgentCall;
  reason: string;
}

interface StartLibrary {
  saved: readonly SavedAgentWire[];
  /** The waiting calls it was asked for, by `launchId`. */
  askedFor: ReadonlySet<string>;
}

interface StartRoster {
  team: Team;
  joining: RunJoinedAgent[];
  ready: { call: PendingAgentCall; member: TeamMember }[];
  failed: FailedStart[];
}

/**
 * A chat calling saved agents. A chat that is a run of agents already takes a
 * new one into its run and calls it inside the same turn; a plain chat has its
 * call accepted, kept on its run, and becomes the lead of that agent's run once
 * its turn ends.
 */
@Injectable()
export class AgentCallsService implements OnModuleInit {
  private readonly logger = new Logger(AgentCallsService.name);
  /** Changes of one run's roster made one after another, so two joining at once both land. */
  private readonly joining = new Map<string, Promise<unknown>>();
  /** The calls a chat made since `from`, those whose row is not written yet included. */
  private readonly taken = new Map<string, { from: number; calls: number }>();
  /** Chats whose waiting calls are being started; true once more came meanwhile. */
  private readonly starting = new Map<string, boolean>();
  private readonly retries = new Map<string, NodeJS.Timeout>();
  /** The starts given to a pass and still waiting on the run, by `launchId`; true once the pass took them. */
  private readonly handed = new Map<string, boolean>();
  /** By chat, how many times it was stopped. */
  private readonly stops = new Map<string, number>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly callable: CallableAgents,
    private readonly gate: TeamProposalBroker,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly runTeams: RunTeamService,
    private readonly health: TeamHealthService,
    private readonly broker: CallBroker,
    private readonly proposals: TeamProposalService,
    private readonly teams: TeamStoreService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly profiles: ProfileIdentityService,
    private readonly acts: MachineActs,
    private readonly chatTeams: ChatTeamService,
    private readonly rows: RunAgentRowsService,
    private readonly words: UsersWordsService,
    private readonly grants: ChatGrants,
    private readonly projects: ProjectDao,
  ) {}

  onModuleInit(): void {
    this.acts.answers('addAgent', async (runId, { agent }) => {
      await this.addGiven(runId, SavedAgentWireSchema.parse(agent));
      return { added: true };
    });
    const dropped = (runId: string): void => {
      this.stops.set(runId, (this.stops.get(runId) ?? 0) + 1);
      void this.dropWaiting(runId).catch((error: unknown) => {
        this.logger.error(
          `run ${runId} was stopped, but its waiting agents were not taken off: ${messageOf(error)}`,
        );
      });
    };
    this.chats.onStopped(dropped);
    this.executor.onStopped(dropped);
  }

  /** Tells whether the user stopped the chat since this was asked. */
  watchStop(runId: string): () => boolean {
    const before = this.stops.get(runId);
    return () => this.stops.get(runId) !== before;
  }

  /** Whether this turn holds the call tools though its run has nobody to call yet. */
  offers(
    runId: string,
    memberId: string,
    conversationId: string | null,
  ): boolean {
    return (
      this.broker.hasRun(runId) ||
      this.gate.runTeamFormOf(runId, memberId, conversationId) === 'start'
    );
  }

  async list(
    runId: string,
    caller: string,
    query: string | undefined,
  ): Promise<{ agents: ListedAgent[] } | Refusal> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return refuse('RUN_NOT_ACTIVE', 'the chat is gone');
    }
    const agents = await this.callable
      .visibleTo(run)
      .catch((error: unknown) => {
        if (error instanceof BaseException) {
          return refuse(error.errorCode, error.message);
        }
        throw error;
      });
    if ('status' in agents) {
      return agents;
    }
    const starts = speaksForUser(run);
    const placeOf = await this.placesFor(run);
    const here = await this.membersHere(run);
    const callsAnyone = this.leads(run, here.team, caller);
    const wanted = query?.trim().toLowerCase();
    return {
      agents: agents
        .filter(
          ({ id, agent }) =>
            !wanted ||
            [id, agent.name, agent.role ?? ''].some((text) =>
              text.toLowerCase().includes(wanted),
            ),
        )
        .map((entry) => ({
          handle: entry.id,
          name: entry.agent.name,
          role: clip(entry.agent.role ?? '', ROLE_MAX_CHARS),
          runs_on: [entry.agent.agent, entry.agent.model]
            .filter(Boolean)
            .join(' · '),
          lives: placeOf(entry.projectId),
          can_call:
            starts || here.gone.has(entry.id) || run.approval === 'plan'
              ? false
              : callsAnyone || (isChatRun(run) && entry.callable),
          here: here.members.has(entry.id),
        })),
    };
  }

  /** Where an agent lives, as the asking chat reads it: the manager works for every project, so it is told which. */
  private async placesFor(
    run: Run,
  ): Promise<(projectId: string | null) => string> {
    const names = isCommandCenterChat(run)
      ? new Map(
          (await this.projects.listAll(this.em.fork())).map(
            ({ id, name }) => [id, name] as const,
          ),
        )
      : null;
    return (projectId) =>
      projectId === null
        ? 'every project'
        : names === null
          ? 'this project'
          : (names.get(projectId) ?? projectId);
  }

  /** `call_agent`: a member of the run through the broker, a saved agent into the run first. */
  async call(
    runId: string,
    caller: string,
    request: AgentCallRequest,
    signal?: AbortSignal,
  ): Promise<CallEnvelope> {
    const isStopped = this.watchStop(runId);
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return refuse('RUN_NOT_ACTIVE', 'the chat is gone');
    }
    if (isCommandCenterChat(run)) {
      return refuse(
        'MANAGER_STARTS_CHATS',
        `the command center manager calls no agents itself — start a thread worked by this one: start_thread with saved_agent "${request.agent}"`,
      );
    }
    if (run.approval === 'plan') {
      return refuse(
        'PLAN_MODE',
        'a chat in plan mode calls no agents: one it calls has no such mode and could change files. Say in the plan which agent you would call',
      );
    }
    if (await this.declinesNew(run, request)) {
      return refuse(
        'DECLINED_HERE',
        'the user answered "Not now" to splitting this work, so no agent new to this chat is called until they next write — do the work yourself',
      );
    }
    if (await this.mustAskThroughScript(run, request)) {
      return refuse(
        'ASK_FIRST',
        'this chat asks the user before it calls an agent, and your CLI asks nothing for a tool called by itself. Make the same call as geniro.call_agent({...}) inside the execute tool, which shows them a card',
      );
    }
    if (run.teamId === null) {
      return this.accept(run, caller, request, isStopped);
    }
    const taken = isChatRun(run)
      ? await this.takeCall(runId, caller)
      : { giveBack: () => undefined };
    if ('status' in taken) {
      return taken;
    }
    let made = false;
    try {
      let named = request.agent;
      if (
        request.thread === undefined &&
        !this.reaches(runId, caller, request)
      ) {
        const joined = await this.bringIn(
          run as TeamRun,
          caller,
          request.agent,
          isStopped,
        );
        if ('status' in joined) {
          return joined;
        }
        named = joined.memberId;
      }
      const answer = await this.broker.callAgent(
        runId,
        caller,
        { ...request, agent: named },
        signal,
      );
      made = answer.status !== 'error' || answer.call_id !== undefined;
      return answer;
    } finally {
      if (!made) {
        taken.giveBack();
      }
    }
  }

  /** What a tool about an existing call answers in a plain chat, whose calls have not started; null when the broker holds the run. */
  async aboutPending(
    runId: string,
    tool: 'await' | 'cancel' | 'message' | 'answer' | 'threads',
    callId: string | undefined,
    text?: string,
  ): Promise<(CallEnvelope & Record<string, unknown>) | null> {
    if (this.broker.hasRun(runId)) {
      return null;
    }
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.teamId !== null) {
      return null;
    }
    const pending = readPendingCalls(run.pendingAgentCalls);
    if (tool === 'threads') {
      return { status: 'ok', result: 'no conversations yet' };
    }
    const named =
      callId === undefined && tool === 'await'
        ? pending[0]
        : pending.find((call) => call.callId === callId);
    if (named === undefined) {
      return refuse(
        tool === 'await' && callId === undefined
          ? 'NO_OPEN_CALLS'
          : 'UNKNOWN_CALL',
        'you have no such call — start one with call_agent',
      );
    }
    if (tool === 'cancel') {
      await this.keepPending(
        runId,
        pending.filter((call) => call !== named),
      );
      return { status: 'ok', result: `${named.callId} will not start` };
    }
    if (tool === 'message' && text !== undefined) {
      await this.keepPending(
        runId,
        pending.map((call) =>
          call === named
            ? { ...call, message: `${call.message}\n\n${text}` }
            : call,
        ),
      );
      return {
        status: 'ok',
        result: `added to what ${named.name} is told when it starts`,
      };
    }
    return startsLater(named);
  }

  /** A saved agent as this chat would start it, or why it cannot. */
  async savedFor(
    run: Run,
    lead: TeamMember,
    named: string,
  ): Promise<{ agentId: string; member: TeamMember; here: boolean } | Refusal> {
    const found = await this.resolve(run, named);
    if ('status' in found) {
      return found;
    }
    const { team, members, gone } = await this.membersHere(run);
    if (gone.has(found.id)) {
      return refuse(
        'DECLINED',
        `the user took ${found.agent.name} out of this chat — only they can bring it back`,
      );
    }
    const here = team?.members.find(({ id }) => id === members.get(found.id));
    return {
      agentId: found.id,
      member: here ?? this.memberOf(run, lead, found, found.id),
      here: here !== undefined,
    };
  }

  /** The user puts a saved agent into a running conversation. */
  async addByUser(runId: string, agentId: string): Promise<void> {
    const run = await this.runTaking(runId);
    const found = await this.resolve(run, agentId);
    if ('status' in found) {
      throw new BadRequestException('AGENT_NOT_HERE', reasonOf(found));
    }
    await this.acts.ask(runId, {
      kind: 'addAgent',
      agent: this.acts.isElsewhere(runId)
        ? { ...found, agent: withoutOwnAccount(found.agent) }
        : found,
    });
  }

  /** Done where the chat runs, with the agent as it stands where the user picked it. */
  private async addGiven(runId: string, agent: SavedAgentWire): Promise<void> {
    const run = await this.runTaking(runId);
    if (run.teamId === null) {
      throw new BadRequestException(
        'NOT_A_TEAM_RUN',
        'ask this chat for the agent by name: it joins when the chat calls it',
      );
    }
    const joined = await this.join(run.id, agent, 'user');
    if ('status' in joined) {
      throw new ConflictException('AGENT_NOT_ADDED', reasonOf(joined));
    }
  }

  /** The user takes an agent out: it finishes the call it answers, and is called no more. */
  async removeByUser(runId: string, memberId: string): Promise<void> {
    await this.inTurn(runId, async () => {
      const run = await this.runTaking(runId);
      if (run.teamId === null) {
        throw new BadRequestException('NOT_A_TEAM_RUN', 'nobody joined it');
      }
      const joined = readJoinedAgents(run.teamJoined).some(
        (agent) => agent.memberId === memberId,
      );
      if (!joined) {
        throw new BadRequestException(
          'AGENT_NOT_JOINED',
          'only an agent that joined this chat can be taken out of it',
        );
      }
      const team = await this.runTeams.teamOf(run as TeamRun, this.em.fork());
      const changed = await this.executor.changeRunTeam(
        runId,
        team,
        runTeamHashOf(run.teamSnapshot),
        [memberId],
      );
      if (changed.status === 'refused') {
        throw new ConflictException('AGENT_NOT_REMOVED', changed.reason);
      }
      const name = team.members.find(({ id }) => id === memberId)?.name;
      await this.executor.writeRunNote(runId, {
        severity: 'info',
        message: `${name ?? memberId} was taken out of this chat`,
        agentJoined: { memberId, phase: 'left', by: 'user' },
      });
    });
  }

  /** After listen: calls a stop left between being accepted and starting. */
  async startOwed(): Promise<void> {
    const profileId = await this.profiles.ownId();
    for (const run of await this.runDao.listRunsWithPendingAgentCalls(
      this.em.fork(),
    )) {
      if (run.profileId === profileId && run.archivedAt === null) {
        void this.start(run.id);
      }
    }
  }

  /** Whether the user's "Not now" still keeps out the agent this call names, one the chat does not have yet. */
  private async declinesNew(
    run: Run,
    request: AgentCallRequest,
  ): Promise<boolean> {
    if (!isChatRun(run)) {
      return false;
    }
    if (this.grants.takeUnasked(run.id, request.agent)) {
      return true;
    }
    return (
      run.agentSuggestionsDeclinedAt !== null &&
      !agentNamesHere(run).has(request.agent.trim().toLowerCase()) &&
      (await this.declineStands(run))
    );
  }

  /** Whether the user typed nothing here since they answered "Not now". */
  async declineStands(
    run: Pick<Run, 'id' | 'agentSuggestionsDeclinedAt'>,
  ): Promise<boolean> {
    const declinedAt = run.agentSuggestionsDeclinedAt;
    if (declinedAt === null) {
      return false;
    }
    const typed = await this.words.lastTyped(run.id);
    return typed === null || typed.typedAt <= declinedAt.getTime();
  }

  /** Who is in the chat changed: a call of someone new is judged against who is there now. */
  private async noteWhoIsHere(runId: string): Promise<void> {
    if (!this.grants.declinesNewAgents(runId)) {
      return;
    }
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run !== null) {
      this.grants.declineNewAgents(runId, agentNamesHere(run));
    }
  }

  /** A CLI that puts no card before a tool of geniro's would call an agent unasked in a chat that asks. */
  private async mustAskThroughScript(
    run: Run,
    request: AgentCallRequest,
  ): Promise<boolean> {
    if (
      !isChatRun(run) ||
      request.origin?.scriptCallId !== undefined ||
      this.grants.allowsAgent(run.id, request.agent)
    ) {
      return false;
    }
    const named =
      run.teamId === null
        ? null
        : triggerMemberOf(
            await this.runTeams.teamOf(run as TeamRun, this.em.fork()),
          );
    const lead =
      run.teamId === null
        ? chatLeadOf(run)
        : named && (await this.executor.ownRunner(run.id, named));
    return (
      lead !== null &&
      !isUnattendedApproval(lead.approval) &&
      this.adapters.for(lead.agent).getConfig().hostToolCallUngatedReason !==
        null
    );
  }

  private reaches(
    runId: string,
    caller: string,
    { agent }: Pick<AgentCallRequest, 'agent'>,
  ): boolean {
    const wanted = agent.trim().toLowerCase();
    return this.broker
      .listCallees(runId, callerNodeOf(caller))
      .some(
        (callee) =>
          callee.id.toLowerCase() === wanted ||
          callee.name.toLowerCase() === wanted,
      );
  }

  private leads(run: Run, team: Team | null, caller: string): boolean {
    return (
      callerConversationOf(caller) === null &&
      (team === null || callerNodeOf(caller) === triggerMemberId(team))
    );
  }

  /** The saved agents in the run, by agent id, and those taken out of it. */
  private async membersHere(run: Run): Promise<{
    team: Team | null;
    members: Map<string, string>;
    gone: Set<string>;
  }> {
    if (run.teamId === null) {
      return { team: null, members: new Map(), gone: new Set() };
    }
    const team = await this.runTeams.teamOf(run as TeamRun, this.em.fork());
    const left = new Set(
      readTeamDepartures(run.teamDeparted).map((entry) => entry.memberId),
    );
    const agentOf = new Map(
      readJoinedAgents(run.teamJoined).map((agent) => [
        agent.memberId,
        agent.agentId,
      ]),
    );
    const lead = triggerMemberId(team);
    const uses = isChatRun(run)
      ? {}
      : await this.teams
          .get(run.teamChild ?? run.teamId)
          .then((wire) => wire.uses)
          .catch((): Record<string, string> => ({}));
    const members = new Map<string, string>();
    const gone = new Set<string>();
    for (const member of team.members) {
      // One described in the chat is nobody's saved agent, whatever its id reads like.
      const agentId = agentOf.has(member.id)
        ? (agentOf.get(member.id) ?? null)
        : (uses[member.id] ?? (member.id === lead ? run.agentId : member.id));
      if (agentId === null) {
        continue;
      }
      if (left.has(member.id)) {
        gone.add(agentId);
      } else {
        members.set(agentId, member.id);
      }
    }
    return { team, members, gone };
  }

  private async resolve(
    run: Run,
    named: string,
  ): Promise<SavedAgentWire | Refusal> {
    try {
      const found = await this.callable.find(run, named);
      return 'agent' in found
        ? found.agent
        : refuse(found.refused, found.reason);
    } catch (error) {
      if (error instanceof BaseException) {
        return refuse(error.errorCode, error.message);
      }
      throw error;
    }
  }

  /** The member a call reaches, brought into the run when it is not there yet; or why not. */
  private async bringIn(
    run: TeamRun,
    caller: string,
    named: string,
    isStopped: () => boolean,
  ): Promise<{ memberId: string } | Refusal> {
    const found = await this.resolve(run, named);
    if ('status' in found) {
      return found;
    }
    if (isStopped()) {
      return refuse('STOPPED', CHAT_STOPPED);
    }
    const { team, members, gone } = await this.membersHere(run);
    const lead = this.leads(run, team, caller);
    if (gone.has(found.id)) {
      return refuse(
        'DECLINED',
        `the user took ${found.agent.name} out of this chat — only they can bring it back`,
      );
    }
    if (!lead) {
      if (!isChatRun(run)) {
        return refuse(
          'ASK_THE_LEAD',
          `${found.agent.name} is not in this team — ask the lead to call it; from then on you can too`,
        );
      }
      if (!found.callable) {
        return refuse(
          'NOT_CALLABLE',
          `${found.agent.name} may be called by a chat, not by another agent (its “Other agents can call it” is off)`,
        );
      }
    }
    const here = members.get(found.id);
    if (here !== undefined) {
      return { memberId: here };
    }
    const joined = await this.join(run.id, found, 'agent');
    return 'status' in joined ? joined : { memberId: joined.joined.memberId };
  }

  private memberOf(
    run: Run,
    lead: TeamMember,
    entry: SavedAgentWire,
    memberId: string,
  ): TeamMember {
    const { agent } = entry;
    const member: TeamMember = {
      id: memberId,
      ...agent,
      ...(agent.configDir === undefined &&
      agent.agent === lead.agent &&
      lead.configDir !== undefined
        ? { configDir: lead.configDir }
        : {}),
    };
    if (run.taskId !== null && isUnattendedApproval(lead.approval)) {
      return everyMemberInAuto({ members: [member] } as Team).members[0]!;
    }
    return heldTo(member, lead.approval);
  }

  /** Why nobody would answer what `member` asks, or null. */
  private needsPerson(run: Run, member: TeamMember): Refusal | null {
    return withoutPerson(run) &&
      [member, ...(member.pool ?? [])].some(
        (entry) => !isUnattendedApproval(entry.approval ?? member.approval),
      )
      ? refuse(
          'NEEDS_PERSON',
          `${member.name} asks before it acts, and nobody is here to answer — do this part yourself, or say what was left`,
        )
      : null;
  }

  private join(
    runId: string,
    entry: SavedAgentWire,
    by: RunJoinedAgent['by'],
  ): Promise<Joining | Refusal> {
    return this.inTurn(runId, async () => {
      const run = await this.runTaking(runId);
      const { team, members, gone } = await this.membersHere(run);
      if (team === null) {
        return refuse('RUN_NOT_ACTIVE', 'this chat has no agents yet');
      }
      const lead = await this.executor.ownRunner(
        runId,
        team.members.find(({ id }) => id === triggerMemberId(team))!,
      );
      const known = readJoinedAgents(run.teamJoined).find(
        (agent) => agent.agentId === entry.id,
      );
      const here = members.get(entry.id);
      if (here !== undefined) {
        return {
          member: team.members.find(({ id }) => id === here)!,
          joined: known ?? joinedOf(entry, here, by),
        };
      }
      const memberId =
        known?.memberId ??
        freeMemberId(
          entry.id,
          team.members.map(({ id }) => id),
        );
      const member = this.memberOf(run, lead, entry, memberId);
      const asks = by === 'user' ? null : this.needsPerson(run, member);
      if (asks !== null) {
        return asks;
      }
      const next: Team = {
        ...team,
        members: [...team.members.filter(({ id }) => id !== memberId), member],
      };
      const missing = await this.health.missingClis({
        ...next,
        members: [member],
      });
      if (missing.length > 0) {
        return refuse(
          'AGENT_CANNOT_RUN',
          `${member.name} runs on ${missing.join(', ')}, which is not installed on this ${HOST_NOUN}`,
        );
      }
      const joined = joinedOf(entry, memberId, by);
      const changed = await this.executor.changeRunTeam(
        runId,
        next,
        runTeamHashOf(run.teamSnapshot),
        [],
        [joined],
      );
      if (changed.status === 'refused') {
        return refuse('AGENT_CANNOT_RUN', changed.reason);
      }
      await this.noteWhoIsHere(runId);
      await this.executor.writeRunNote(runId, {
        severity: 'info',
        message:
          by === 'user'
            ? `${member.name} joined this chat, added by you`
            : `${member.name} joined this chat, added by ${shownNameOf(lead, this.adapters)}`,
        agentJoined: {
          memberId,
          agentId: entry.id,
          phase: gone.has(entry.id) ? 'back' : 'joined',
          by,
        },
      });
      return { member, joined };
    });
  }

  private inTurn<T>(runId: string, work: () => Promise<T>): Promise<T> {
    const before = this.joining.get(runId) ?? Promise.resolve();
    const next = before.catch(() => undefined).then(work);
    this.joining.set(runId, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.joining.get(runId) === next) {
          this.joining.delete(runId);
        }
      });
    return next;
  }

  private async runTaking(runId: string): Promise<Run> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (run.archivedAt !== null) {
      throw new ConflictException('RUN_ARCHIVED', 'this chat is archived');
    }
    return run;
  }

  /** A plain chat's call: kept on its run, started once its turn ends. */
  private async accept(
    run: Run,
    caller: string,
    request: AgentCallRequest,
    isStopped: () => boolean,
  ): Promise<CallEnvelope> {
    if (request.thread !== undefined) {
      return refuse(
        'UNKNOWN_THREAD',
        'you have no earlier call to continue — leave thread out',
      );
    }
    const found = await this.resolve(run, request.agent);
    if ('status' in found) {
      return found;
    }
    if (isStopped()) {
      return refuse('STOPPED', CHAT_STOPPED);
    }
    const asks = this.needsPerson(
      run,
      this.memberOf(run, chatLeadOf(run), found, found.id),
    );
    if (asks !== null) {
      return asks;
    }
    return this.inTurn(run.id, async () => {
      const now = await this.runTaking(run.id);
      const paused = await this.pauseOf(now, caller);
      if (paused !== null) {
        return paused;
      }
      const pending = readPendingCalls(now.pendingAgentCalls);
      const call: PendingAgentCall = {
        callId: nextCallId(pending),
        launchId: randomUUID(),
        agentId: found.id,
        name: found.agent.name,
        title: request.title,
        message: request.message,
        mode: request.mode === 'fire_and_forget' ? 'fire_and_forget' : 'async',
        ...(request.folder === undefined ? {} : { folder: request.folder }),
        ...(request.member === undefined ? {} : { member: request.member }),
      };
      await this.keepPending(run.id, [...pending, call]);
      if (pending.length === 0) {
        this.chats.atNextTurnEnd(run.id, () => this.start(run.id));
      }
      return startsLater(call);
    });
  }

  private async keepPending(
    runId: string,
    calls: readonly PendingAgentCall[],
    patch: StartGroup['patch'] = {},
  ): Promise<void> {
    await this.runDao.updateWithoutActivity(
      runId,
      {
        pendingAgentCalls: calls.length === 0 ? null : JSON.stringify(calls),
        ...patch,
      },
      this.em.fork(),
    );
    await this.rows.refresh(runId);
    await this.chats.announceRun(runId);
  }

  /** Calls the user asked for or pressed Start on, kept in one write before any of them begins. */
  async acceptStarts(
    runId: string,
    orders: readonly StartOrder[],
    { patch, words, ...told }: StartGroup,
  ): Promise<PendingAgentCall[]> {
    const accepted = await this.inTurn(runId, async () => {
      const run = await this.runTaking(runId);
      const pending = readPendingCalls(run.pendingAgentCalls);
      const calls: PendingAgentCall[] = [];
      for (const { task, described, ...order } of orders) {
        calls.push({
          ...order,
          ...(described === undefined ? {} : { described }),
          callId: nextCallId([...pending, ...calls]),
          launchId: randomUUID(),
          message: task,
          mode: 'async',
          ...(words === undefined ? {} : { words }),
          ...(calls.length === 0 ? told : {}),
        });
      }
      await this.keepPending(runId, [...pending, ...calls], patch);
      this.grants.grantAgents(
        runId,
        calls.flatMap(({ agentId, described, name }) => [
          name,
          agentId ?? String(described?.id ?? name),
        ]),
      );
      return calls;
    });
    void this.start(runId);
    return accepted;
  }

  /** The user takes back one accepted start before it begins. */
  async dontStart(runId: string, launchId: string): Promise<void> {
    await this.inTurn(runId, async () => {
      const run = await this.runTaking(runId);
      const pending = readPendingCalls(run.pendingAgentCalls);
      const dropped = pending.find((call) => call.launchId === launchId);
      if (dropped === undefined || this.beingMade(runId, dropped)) {
        throw new ConflictException(
          'AGENT_ALREADY_STARTED',
          'this agent has already begun, or was taken back before',
        );
      }
      const left = pending.filter((call) => call !== dropped);
      await this.rows.ended(runId, dropped, 'cancelled', null);
      await this.leave(
        run,
        left,
        [dropped],
        [`The user chose not to start ${dropped.name}.`],
      );
    });
  }

  /** Keep only these calls waiting, and have the lead told why: now when nothing else will, else as they start. */
  private async leave(
    run: Run,
    left: readonly PendingAgentCall[],
    gone: readonly PendingAgentCall[],
    told: readonly string[],
  ): Promise<void> {
    const [first, ...rest] = left;
    const carriers = first === undefined ? gone : [first, ...gone];
    const leadNote = [
      ...carriers.flatMap((call) => call.leadNote ?? []),
      ...told,
    ].join(' ');
    const userNote = carriers.flatMap((call) => call.userNote ?? []).join(' ');
    if (first !== undefined) {
      await this.keepPending(run.id, [
        { ...first, leadNote, ...(userNote === '' ? {} : { userNote }) },
        ...rest,
      ]);
      return;
    }
    await this.keepPending(run.id, []);
    await this.tellChat(run, leadNote, userNote);
  }

  /** The user stopped the chat: what has not begun does not begin. */
  private dropWaiting(runId: string): Promise<void> {
    return this.inTurn(runId, async () => {
      const run = await this.runDao.getById(runId, this.em.fork());
      const pending = readPendingCalls(run?.pendingAgentCalls ?? null);
      clearTimeout(this.retries.get(runId));
      this.retries.delete(runId);
      for (const call of pending) {
        await this.rows.ended(runId, call, 'cancelled', null);
      }
      if (pending.length > 0) {
        await this.keepPending(runId, []);
      }
    });
  }

  /** Begin what waits, unless something is in its way. */
  private async start(runId: string): Promise<void> {
    if (this.starting.has(runId)) {
      this.starting.set(runId, true);
      return;
    }
    this.starting.set(runId, false);
    clearTimeout(this.retries.get(runId));
    this.retries.delete(runId);
    const isStopped = this.watchStop(runId);
    try {
      const library = await this.libraryFor(runId);
      await this.inTurn(runId, () => this.startNow(runId, library, isStopped));
    } catch (error) {
      this.logger.error(
        `run ${runId} could not start the agents it called: ${messageOf(error)}`,
      );
      await this.inTurn(runId, () =>
        this.holdBack(runId, messageOf(error), null),
      ).catch(() => undefined);
    } finally {
      const more = this.starting.get(runId) === true;
      this.starting.delete(runId);
      if (more) {
        void this.start(runId);
      }
    }
  }

  /** The saved agents behind what waits. Asked outside the chat's turn: they may be on another machine, and a Stop waits for no answer of it. */
  private async libraryFor(runId: string): Promise<StartLibrary> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const waiting = readPendingCalls(run?.pendingAgentCalls ?? null).filter(
      ({ agentId }) => agentId !== null,
    );
    return {
      saved:
        run === null || waiting.length === 0
          ? []
          : await this.callable.left(run),
      askedFor: new Set(waiting.map(({ launchId }) => launchId)),
    };
  }

  private async startNow(
    runId: string,
    { saved, askedFor }: StartLibrary,
    isStopped: () => boolean,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null || run.archivedAt !== null) {
      return;
    }
    const kept = readPendingCalls(run.pendingAgentCalls);
    const unmade = await this.notMade(run, kept);
    if (unmade.length < kept.length) {
      await this.keepPending(runId, unmade);
    }
    const waiting = unmade.filter((call) => !this.beingMade(runId, call));
    if (waiting.length < unmade.length) {
      this.lookAgain(runId, HELD_CALL_RETRY_MS);
    }
    if (waiting.length === 0) {
      return;
    }
    if (
      waiting.some(
        ({ agentId, launchId }) => agentId !== null && !askedFor.has(launchId),
      )
    ) {
      // Accepted while the library was asked, which may not have its agent yet.
      this.starting.set(runId, true);
      return;
    }
    const roster =
      run.teamId === null
        ? await this.becomeLead(run, waiting, saved)
        : await this.takeIn(run as TeamRun, waiting, saved);
    if (roster === null) {
      return;
    }
    const { ready, failed } = roster;
    if (failed.length > 0) {
      await this.failStarts(runId, failed);
    }
    if (ready.length === 0) {
      return;
    }
    await this.noteWhoIsHere(runId);
    if (isStopped()) {
      return;
    }
    const notice = {
      severity: 'info',
      message: startedWords(ready.map(({ call }) => call.name)),
      agentCalls: {
        phase: 'started',
        calls: ready.map(({ call, member }) => ({
          callId: call.callId,
          launchId: call.launchId,
          memberId: member.id,
          agent: member.agent,
          name: call.name,
          title: call.title,
          ...(call.words === undefined ? {} : { words: call.words }),
        })),
      },
    };
    const lead = triggerMemberId(roster.team) ?? SINGLE_AGENT_NODE;
    // Told and begun at once, so a Stop comes before both or after both.
    const begin = async (): ReturnType<AgentCallsService['launch']> => {
      const [, made] = await Promise.all([
        this.executor.writeRunNote(runId, notice).catch((error: unknown) => {
          this.logger.warn(
            `run ${runId} does not say which agents it started: ${messageOf(error)}`,
          );
        }),
        this.launch(runId, lead, ready),
      ]);
      return made;
    };
    if (this.executor.isInPass(runId)) {
      await this.settle(runId, lead, await begin());
      return;
    }
    const hand = (taken: boolean): void =>
      ready.forEach(({ call }) => this.handed.set(call.launchId, taken));
    const letGo = (): void =>
      ready.forEach(({ call }) => this.handed.delete(call.launchId));
    hand(false);
    try {
      await this.executor.openCallPass(runId, () => {
        if (isStopped()) {
          letGo();
          return;
        }
        hand(true);
        void begin()
          .then((made) =>
            this.inTurn(runId, () => this.settle(runId, lead, made)),
          )
          .catch((error: unknown) => {
            this.logger.error(
              `run ${runId} could not settle the agents it started: ${messageOf(error)}`,
            );
          })
          .finally(letGo);
      });
    } catch (error) {
      letGo();
      throw error;
    }
    // A pass that dies before it takes the calls leaves them waiting.
    this.lookAgain(runId, HELD_CALL_RETRY_MS);
  }

  /** Whether a pass is making this call now, though it still waits on the run; one whose pass died without it is free again. */
  private beingMade(
    runId: string,
    { launchId }: Pick<PendingAgentCall, 'launchId'>,
  ): boolean {
    const taken = this.handed.get(launchId);
    return (
      taken === true || (taken === false && this.executor.isOpeningPass(runId))
    );
  }

  /** Make a plain chat the lead of the agents it starts; null when something holds them back. */
  private async becomeLead(
    run: Run,
    waiting: readonly PendingAgentCall[],
    saved: readonly SavedAgentWire[],
  ): Promise<StartRoster | null> {
    // Held from the check to the flip, so no message starts a chat turn between them.
    if (!(await this.chats.claimTurn(run.id))) {
      await this.holdBack(run.id, 'a turn of this chat is still running', {
        kind: 'turn',
        count: null,
      });
      return null;
    }
    try {
      const blockers = await this.chats.promotionBlockers(run.id);
      if (blockers.length > 0) {
        await this.holdBack(
          run.id,
          blockers.map(({ words }) => words).join('; '),
          blockers.find(({ hold }) => hold !== null)?.hold ?? null,
        );
        return null;
      }
      const lead = chatLeadOf(run);
      const roster = await this.rosterOf(
        run,
        {
          name: lead.name,
          members: [lead],
          triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
          instructionBlocks: [],
        },
        lead,
        waiting,
        saved,
      );
      if (roster.ready.length === 0) {
        return roster;
      }
      const team = {
        ...roster.team,
        name: namesOf(roster.team.members.slice(1)),
      };
      if (!(await this.executor.promoteChat(run.id, team, roster.joining))) {
        await this.holdBack(
          run.id,
          'the chat could not take the agents in',
          null,
        );
        return null;
      }
      this.chats.releaseForTeam(run.id);
      return { ...roster, team };
    } finally {
      this.chats.releaseTurn(run.id);
    }
  }

  /** Bring the agents into a chat that leads others already; null when its team moved meanwhile. */
  private async takeIn(
    run: TeamRun,
    waiting: readonly PendingAgentCall[],
    saved: readonly SavedAgentWire[],
  ): Promise<StartRoster | null> {
    const team = await this.runTeams.teamOf(run, this.em.fork());
    const leader = triggerMemberOf(team);
    if (leader === null) {
      return null;
    }
    const roster = await this.rosterOf(
      run,
      team,
      await this.executor.ownRunner(run.id, leader),
      waiting,
      saved,
    );
    if (roster.joining.length === 0) {
      return roster;
    }
    const changed = await this.executor.changeRunTeam(
      run.id,
      roster.team,
      runTeamHashOf(run.teamSnapshot),
      [],
      roster.joining,
    );
    if (changed.status === 'refused') {
      await this.holdBack(run.id, changed.reason, null, BUSY_PASS_RETRY_MS);
      return null;
    }
    return roster;
  }

  /** Who each waiting call starts, held to what the lead runs as now; one that can never run is told apart. */
  private async rosterOf(
    run: Run,
    from: Team,
    lead: TeamMember,
    waiting: readonly PendingAgentCall[],
    saved: readonly SavedAgentWire[],
  ): Promise<StartRoster> {
    const { members: here } = await this.membersHere(run);
    const known = new Map(here);
    const roster: StartRoster = {
      team: from,
      joining: [],
      ready: [],
      failed: [],
    };
    for (const call of waiting) {
      const present =
        call.agentId === null
          ? undefined
          : roster.team.members.find(
              ({ id }) => id === known.get(call.agentId!),
            );
      if (present !== undefined) {
        roster.ready.push({ call, member: present });
        continue;
      }
      const built = await this.memberFor(run, roster.team, lead, call, saved);
      if ('reason' in built) {
        roster.failed.push({ call, reason: built.reason });
        continue;
      }
      const { member, joined } = built;
      roster.team = {
        ...roster.team,
        members: [
          ...roster.team.members.filter(({ id }) => id !== member.id),
          member,
        ],
      };
      roster.joining.push(joined);
      roster.ready.push({ call, member });
      if (call.agentId !== null) {
        known.set(call.agentId, member.id);
      }
    }
    return roster;
  }

  private async memberFor(
    run: Run,
    team: Team,
    lead: TeamMember,
    call: PendingAgentCall,
    saved: readonly SavedAgentWire[],
  ): Promise<Joining | { reason: string }> {
    const taken = team.members.map(({ id }) => id);
    let joining: Joining;
    if (call.agentId === null) {
      const described = TeamMemberSchema.safeParse(call.described);
      if (!described.success) {
        return { reason: 'what it was described as cannot be read' };
      }
      const member = heldTo(
        { ...described.data, id: freeMemberId(described.data.id, taken) },
        lead.approval,
      );
      joining = {
        member,
        joined: {
          memberId: member.id,
          agentId: null,
          callable: false,
          joinedAt: new Date().toISOString(),
          by: 'agent',
        },
      };
    } else {
      const entry = saved.find(({ id }) => id === call.agentId);
      if (entry === undefined) {
        return { reason: 'it was deleted before it could start' };
      }
      const before = readJoinedAgents(run.teamJoined).find(
        ({ agentId }) => agentId === entry.id,
      )?.memberId;
      const memberId = before ?? freeMemberId(entry.id, taken);
      joining = {
        member: this.memberOf(run, lead, entry, memberId),
        joined: joinedOf(entry, memberId, 'agent'),
      };
    }
    const alone = { ...team, members: [joining.member] };
    const missing = await this.health.missingClis(alone);
    if (missing.length > 0) {
      return {
        reason: `${missing.join(', ')} is not installed on this ${HOST_NOUN}`,
      };
    }
    try {
      await this.executor.assertRunnable({
        ...team,
        members: [
          ...team.members.filter(({ id }) => id !== joining.member.id),
          joining.member,
        ],
      });
    } catch (error) {
      return { reason: messageOf(error) };
    }
    return joining;
  }

  /** Hand the calls to the pass; made at once, so a pass with nothing else to do does not end first. */
  private launch(
    runId: string,
    lead: string,
    ready: StartRoster['ready'],
  ): Promise<{ call: PendingAgentCall; error: string | null }[]> {
    return Promise.all(
      ready.map(({ call, member }) =>
        this.broker
          .callAgent(runId, lead, {
            agent: member.id,
            message: call.message,
            title: call.title,
            mode: call.mode,
            launchId: call.launchId,
            ...(call.folder === undefined ? {} : { folder: call.folder }),
            ...(call.member === undefined ? {} : { member: call.member }),
          })
          .then((answer) => ({
            call,
            error:
              answer.status === 'error'
                ? (answer.error ?? 'no reason given')
                : null,
          }))
          .catch((error: unknown) => ({ call, error: messageOf(error) })),
      ),
    );
  }

  /** What the pass took waits no longer; what met a pass on its way in or out is tried again; the rest cannot start. */
  private async settle(
    runId: string,
    lead: string,
    made: readonly { call: PendingAgentCall; error: string | null }[],
  ): Promise<void> {
    clearTimeout(this.retries.get(runId));
    this.retries.delete(runId);
    const over = new Set(
      made
        .filter(({ error }) => error === null || !PASSING.test(error))
        .map(({ call }) => call.launchId),
    );
    const run = await this.runDao.getById(runId, this.em.fork());
    const kept = readPendingCalls(run?.pendingAgentCalls ?? null);
    // A note may have been put on a call since it was taken up.
    const settled = made.map(({ call, error }) => ({
      call: kept.find(({ launchId }) => launchId === call.launchId) ?? call,
      error,
    }));
    const left = kept.filter(({ launchId }) => !over.has(launchId));
    await this.keepPending(runId, left);
    const refused = settled.flatMap(({ call, error }) =>
      error === null || PASSING.test(error)
        ? []
        : [{ call, reason: error.replace(/^[A-Z_]+: /, '') }],
    );
    if (refused.length > 0) {
      await this.failStarts(runId, refused);
    }
    for (const { call, error } of settled) {
      if (error === null) {
        this.tellLeadNote(runId, lead, call);
      }
    }
    if (left.length > 0) {
      this.lookAgain(runId, BUSY_PASS_RETRY_MS);
    }
  }

  private tellLeadNote(
    runId: string,
    lead: string,
    { leadNote, userNote }: Pick<PendingAgentCall, 'leadNote' | 'userNote'>,
  ): void {
    if (leadNote === undefined && userNote === undefined) {
      return;
    }
    const remark = userNote !== undefined;
    this.executor.wakeConversation(
      runId,
      lead,
      `(${[remark ? `${pressedStart(userNote)} If it asks to add an agent or change one, call run_team with that ONE change first: it applies without a card.` : null, leadNote].filter(Boolean).join(' ')})`,
      leadNote === undefined
        ? CARD_VERDICT_ROW
        : { severity: 'info', message: leadNote, woke: true },
      () => undefined,
      'host',
      () => {
        if (remark) {
          void this.itemDao
            .maxSeq(runId, this.em.fork())
            .then((seq) => this.chatTeams.grantRemark(runId, seq));
        }
      },
    );
  }

  /** These will never start: each says so in the chat and its list, and the lead is told once. */
  private async failStarts(
    runId: string,
    failed: readonly FailedStart[],
  ): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    const gone = new Set(failed.map(({ call }) => call.launchId));
    for (const { call, reason } of failed) {
      await this.rows.ended(runId, call, 'failed', reason);
    }
    await this.leave(
      run,
      readPendingCalls(run.pendingAgentCalls).filter(
        ({ launchId }) => !gone.has(launchId),
      ),
      failed.map(({ call }) => call),
      failed.map(
        ({ call, reason }) =>
          `${call.name} could not start: ${reason.replace(/\.$/, '')}.`,
      ),
    );
  }

  /** The waiting calls no pass made yet: one a stop caught between its row and the write that lets it go is not made twice. */
  private async notMade(
    run: Run,
    waiting: readonly PendingAgentCall[],
  ): Promise<PendingAgentCall[]> {
    if (run.teamId === null || waiting.length === 0) {
      return [...waiting];
    }
    const rows = await this.itemDao.rowsOfKindsBetween(
      run.id,
      ['call_started'],
      0,
      Number.MAX_SAFE_INTEGER,
      this.em.fork(),
    );
    const made = new Set(
      rows.map(
        ({ payload }) =>
          (JSON.parse(payload) as { launchId?: unknown }).launchId,
      ),
    );
    return waiting.filter(({ launchId }) => !made.has(launchId));
  }

  /** Something is in the way: say what, once, and look again when the next turn ends or in a while. */
  private async holdBack(
    runId: string,
    cause: string,
    hold: AgentStartHold | null,
    after = HELD_CALL_RETRY_MS,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const pending = readPendingCalls(run?.pendingAgentCalls ?? null);
    if (run === null || pending.length === 0) {
      return;
    }
    if (pending.some((call) => call.waitsFor !== cause)) {
      await this.keepPending(
        runId,
        pending.map(({ hold: _was, ...call }) => ({
          ...call,
          waitsFor: cause,
          ...(hold === null ? {} : { hold }),
        })),
      );
    }
    if (run.teamId === null) {
      this.chats.atNextTurnEnd(runId, () => this.start(runId));
    }
    this.lookAgain(runId, after);
  }

  private lookAgain(runId: string, after: number): void {
    clearTimeout(this.retries.get(runId));
    this.retries.set(
      runId,
      setTimeout(() => void this.start(runId), after).unref(),
    );
  }

  /** Tell the chat's agent, starting its turn when none runs. */
  private async tellChat(run: Run, text: string, userNote = ''): Promise<void> {
    const said = `(${userNote === '' ? '' : `${pressedStart(userNote)} `}${text} Go on without it, or tell the user.)`;
    if (run.teamId !== null) {
      const team = await this.runTeams.teamOf(run as TeamRun, this.em.fork());
      const row: HostRowWire = {
        severity: 'info',
        message: text,
        woke: true,
      };
      const woke = this.executor.wakeConversation(
        run.id,
        triggerMemberId(team) ?? SINGLE_AGENT_NODE,
        said,
        row,
        () => undefined,
        'host',
      );
      if (woke !== 'woken') {
        await this.executor.writeRunNote(run.id, {
          severity: 'error',
          message: text,
        });
      }
      return;
    }
    const row: HostRowWire = { severity: 'info', message: text, woke: true };
    this.chats.whenTurnEnds(run.id, async () => {
      try {
        await this.chats.sendMessage(run.id, said, [], { hostRow: row });
      } catch (error) {
        this.logger.warn(
          `run ${run.id} was not woken about an agent that did not start: ${messageOf(error)}`,
        );
        await this.executor.writeRunNote(run.id, {
          severity: 'error',
          message: text,
        });
      }
    });
  }

  /**
   * One of the calls a message of the user's allows, held from the check until
   * its row stands, so calls made at once cannot each take the last one.
   */
  private takeCall(
    runId: string,
    caller: string,
  ): Promise<Refusal | { giveBack: () => void }> {
    return this.inTurn(runId, async () => {
      const run = await this.runTaking(runId);
      const paused = await this.pauseOf(run, caller);
      if (paused !== null) {
        return paused;
      }
      const taken = this.taken.get(runId);
      if (taken === undefined) {
        return { giveBack: () => undefined };
      }
      taken.calls += 1;
      return {
        giveBack: () => {
          taken.calls -= 1;
        },
      };
    });
  }

  /** How many calls the chat made since the user last wrote or let it go on, those accepted and not begun included. */
  async callsMade(run: Run): Promise<{ calls: number; stopped: boolean }> {
    const em = this.em.fork();
    const spoke = await this.itemDao.latestUserMessage(run.id, em);
    const held = readCallsPause(run.callsPause);
    const spokeAt = spoke?.seq ?? 0;
    const pause = held !== null && held.from > spokeAt ? held : null;
    const from = pause?.from ?? spokeAt;
    const rows = await this.itemDao.rowsOfKindsBetween(
      run.id,
      ['call_started'],
      from,
      Number.MAX_SAFE_INTEGER,
      em,
    );
    // Go on allowed the ones already waiting.
    const waiting =
      pause === null ? readPendingCalls(run.pendingAgentCalls).length : 0;
    const before = this.taken.get(run.id);
    const taken = {
      from,
      calls: Math.max(
        rows.length + waiting,
        before?.from === from && run.teamId !== null ? before.calls : 0,
      ),
    };
    this.taken.set(run.id, taken);
    return { calls: taken.calls, stopped: pause?.stopped === true };
  }

  /** The refusal of a call past what one message of the user's allows, raising the card that asks; null under it. */
  private async pauseOf(run: Run, caller: string): Promise<Refusal | null> {
    if (!isChatRun(run)) {
      return null;
    }
    const { calls, stopped } = await this.callsMade(run);
    if (stopped) {
      return refuse(
        'CALLS_SPENT',
        'the user chose to finish without more calls — finish with what you have',
      );
    }
    if (calls < CALLS_PER_MESSAGE) {
      return null;
    }
    if (withoutPerson(run)) {
      return refuse(
        'CALLS_SPENT',
        `${CALLS_PER_MESSAGE} calls were made and nobody is here to allow more — finish with what you have`,
      );
    }
    const refusal = await this.raisePause(run, calls);
    return refuse(
      'CALLS_PAUSED',
      refusal ??
        (callerConversationOf(caller) === null
          ? `${CALLS_PER_MESSAGE} calls were made since the user last wrote, so a card asks them whether to go on. End your turn: you are started again with their answer`
          : `${CALLS_PER_MESSAGE} calls were made since the user last wrote, so a card asks them whether to go on. Answer your caller with what you have`),
    );
  }

  /** Ask the user whether the chat may go on calling; why the card could not be shown, or null. Never in place of a start they have yet to answer. */
  async raisePause(run: Run, calls: number): Promise<string | null> {
    if (standingCardMode(run) === 'run-start') {
      return `${CALLS_PER_MESSAGE} calls were made since the user last wrote, and another card waits for them. End your turn: you are started again with their answer`;
    }
    const outcome = await this.proposals.proposeRunTeam(run.id, async () => ({
      ok: true,
      proposal: await this.pauseCard(run, calls),
    }));
    return outcome.status === 'refused' ? outcome.message : null;
  }

  private async pauseCard(
    run: Run,
    calls: number,
  ): Promise<CallsPauseProposal> {
    const team =
      run.teamId === null
        ? null
        : await this.runTeams.teamOf(run as TeamRun, this.em.fork());
    const shown: Team = team ?? {
      name: run.title ?? 'This chat',
      members: [chatLeadOf(run)],
      triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
      instructionBlocks: [],
    };
    return {
      mode: 'calls-pause',
      team: shown,
      slug: run.teamId ?? '',
      autoAgents: agentsThatRunAuto(shown),
      calls,
    };
  }
}

function joinedOf(
  entry: SavedAgentWire,
  memberId: string,
  by: RunJoinedAgent['by'],
): RunJoinedAgent {
  return {
    memberId,
    agentId: entry.id,
    callable: entry.callable,
    joinedAt: new Date().toISOString(),
    by,
  };
}

export function freeMemberId(id: string, taken: readonly string[]): string {
  let free = id;
  for (let at = 2; taken.includes(free); at += 1) {
    free = `${id}-${at}`;
  }
  return free;
}

/** Whether nobody is there to answer a card or allow more calls: the autopilot or a schedule had the last word, not a person. */
export function withoutPerson(run: Run): boolean {
  return !(
    run.attended ??
    (run.startedUnattended !== true && run.scheduleId === null)
  );
}

/** One past the highest still waiting: a cancelled call's number is not given twice beside it. */
function nextCallId(pending: readonly PendingAgentCall[]): string {
  const highest = Math.max(
    0,
    ...pending.map(({ callId }) => Number(callId.slice('call-'.length)) || 0),
  );
  return `call-${highest + 1}`;
}

function pressedStart(note: string): string {
  return `The user pressed Start and wrote: ${note}`;
}

function startedWords(names: readonly string[]): string {
  return names.length > 3
    ? `Started ${names.length} agents.`
    : `Started ${new Intl.ListFormat('en', { type: 'conjunction' }).format(names)}.`;
}

/** Which `run_team` card stands in this chat, or null. */
export function standingCardMode(
  run: Pick<Run, 'pendingTeamProposal'>,
): string | null {
  return payloadString(
    asRecord(parseJsonColumn(run.pendingTeamProposal ?? 'null'))?.proposal,
    'mode',
  );
}

function startsLater(
  call: PendingAgentCall,
): CallEnvelope & Record<string, unknown> {
  return {
    status: 'pending',
    call_id: call.callId,
    note: `${call.name} starts when this turn ends${call.waitsFor === undefined ? '' : ` (last time it waited for: ${call.waitsFor})`}. Make any other calls you need, then end your turn: you are started again with the result. Do not wait for it inside this turn.`,
  } as CallEnvelope & Record<string, unknown>;
}

function refuse(code: string, message: string): Refusal {
  return { status: 'error', error: `${code}: ${message}` };
}

function reasonOf(refusal: Refusal): string {
  return refusal.error.replace(/^[A-Z_]+: /, '');
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
