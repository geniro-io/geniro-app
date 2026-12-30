import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { HOST_NOUN } from '../../../utils/host-noun';
import {
  type SavedAgentWire,
  SavedAgentWireSchema,
} from '../../agent-library/agent-library.types';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { lookUp, namesOf } from '../../agent-library/utils/library-scope';
import {
  type HostRowWire,
  type RowOrigin,
  SINGLE_AGENT_NODE,
} from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatService } from '../../agents/services/chat.service';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { TeamProposalBroker } from '../../agents/services/team-proposal.broker';
import {
  type PendingAgentCall,
  readCallsPause,
  readJoinedAgents,
  readPendingCalls,
  readTeamDepartures,
  type RunJoinedAgent,
} from '../../agents/utils/chat-team';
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
import { chatLeadOf } from './chat-team.service';
import { RunTeamService } from './run-team.service';
import { TeamExecutorService } from './team-executor.service';
import { TeamHealthService } from './team-health.service';
import { TeamProposalService } from './team-proposal.service';
import { TeamStoreService } from './team-store.service';

/** How long a called agent's role reads in `list_agents`. */
const ROLE_MAX_CHARS = 400;

/** How soon an accepted call that something held back is looked at again, when no turn's end does it first. */
const HELD_CALL_RETRY_MS = 15_000;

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
  lives: 'every project' | 'this project';
  can_call: boolean;
  here: boolean;
}

type Refusal = { status: 'error'; error: string };
type Joining = { member: TeamMember; joined: RunJoinedAgent };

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
  private readonly starting = new Set<string>();
  private readonly retries = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly projects: ProjectDao,
    private readonly library: AgentLibraryStore,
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
  ) {}

  onModuleInit(): void {
    this.acts.answers('addAgent', async (runId, { agent }) => {
      await this.addGiven(runId, SavedAgentWireSchema.parse(agent));
      return { added: true };
    });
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
    const agents = await this.library.visibleIn(run.projectId);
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
          lives: entry.projectId === null ? 'every project' : 'this project',
          can_call:
            here.gone.has(entry.id) || run.approval === 'plan'
              ? false
              : callsAnyone || (isChatRun(run) && entry.callable),
          here: here.members.has(entry.id),
        })),
    };
  }

  /** `call_agent`: a member of the run through the broker, a saved agent into the run first. */
  async call(
    runId: string,
    caller: string,
    request: AgentCallRequest,
    signal?: AbortSignal,
  ): Promise<CallEnvelope> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return refuse('RUN_NOT_ACTIVE', 'the chat is gone');
    }
    if (run.approval === 'plan') {
      return refuse(
        'PLAN_MODE',
        'a chat in plan mode calls no agents: one it calls has no such mode and could change files. Say in the plan which agent you would call',
      );
    }
    if (await this.mustAskThroughScript(run, request)) {
      return refuse(
        'ASK_FIRST',
        'this chat asks the user before it calls an agent, and your CLI asks nothing for a tool called by itself. Make the same call as geniro.call_agent({...}) inside the execute tool, which shows them a card',
      );
    }
    if (run.teamId === null) {
      return this.accept(run, caller, request);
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

  /** A CLI that puts no card before a tool of geniro's would call an agent unasked in a chat that asks. */
  private async mustAskThroughScript(
    run: Run,
    request: AgentCallRequest,
  ): Promise<boolean> {
    if (!isChatRun(run) || request.origin?.scriptCallId !== undefined) {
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
      const agentId =
        agentOf.get(member.id) ??
        uses[member.id] ??
        (member.id === lead ? run.agentId : member.id);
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
    const files = await this.library.files();
    const entries = this.library.entriesOf(files);
    const wanted = named.trim().toLowerCase();
    const here = entries.filter(
      ({ projectId }) => projectId === null || projectId === run.projectId,
    );
    const byId = here.filter(({ id }) => id.toLowerCase() === wanted);
    const matches =
      byId.length > 0
        ? byId
        : here.filter(({ name }) => name.toLowerCase() === wanted);
    const project =
      run.projectId === null
        ? null
        : await this.projects.getById(run.projectId, this.em.fork());
    // A name leads where a start by it would: to the project's own agent in its place.
    const reached = matches.map(({ id }) =>
      lookUp(entries, id, run.projectId, project?.agentId ?? null),
    );
    const several = reached.find((found) => found.kind === 'several');
    const ids = new Set(
      reached.flatMap((found) => (found.kind === 'found' ? [found.id] : [])),
    );
    if (several !== undefined || ids.size > 1) {
      return refuse(
        'UNKNOWN_AGENT',
        `'${named}' could be any of ${several === undefined ? [...ids].join(', ') : namesOf(several.entries)} here — name one by its handle`,
      );
    }
    const [id] = ids;
    if (id === undefined) {
      return refuse(
        'UNKNOWN_AGENT',
        `there is no agent '${named}' here — list_agents names those there are`,
      );
    }
    try {
      return this.library.wireOf(files, id);
    } catch (error) {
      return refuse('AGENT_CANNOT_RUN', `${messageOf(error)} — tell the user`);
    }
  }

  /** The member a call reaches, brought into the run when it is not there yet; or why not. */
  private async bringIn(
    run: TeamRun,
    caller: string,
    named: string,
  ): Promise<{ memberId: string } | Refusal> {
    const found = await this.resolve(run, named);
    if ('status' in found) {
      return found;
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
      await this.executor.writeRunNote(runId, {
        severity: 'info',
        message:
          by === 'user'
            ? `${member.name} joined this chat, added by you`
            : `${member.name} joined this chat, added by ${lead.name}`,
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
  ): Promise<void> {
    await this.runDao.updateWithoutActivity(
      runId,
      { pendingAgentCalls: calls.length === 0 ? null : JSON.stringify(calls) },
      this.em.fork(),
    );
    await this.chats.announceRun(runId);
  }

  /** Make the chat the lead of the agents it called, and place its calls. */
  private async start(runId: string): Promise<void> {
    if (this.starting.has(runId)) {
      return;
    }
    this.starting.add(runId);
    clearTimeout(this.retries.get(runId));
    this.retries.delete(runId);
    try {
      await this.inTurn(runId, () => this.startNow(runId));
    } catch (error) {
      this.logger.error(
        `run ${runId} could not start the agents it called: ${messageOf(error)}`,
      );
      await this.holdBack(runId, messageOf(error));
    } finally {
      this.starting.delete(runId);
    }
  }

  private async startNow(runId: string): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const waiting = readPendingCalls(run?.pendingAgentCalls ?? null);
    if (run === null || run.archivedAt !== null || waiting.length === 0) {
      return;
    }
    const pending = await this.stillThere(run, waiting);
    if (pending.length === 0) {
      return;
    }
    if (run.teamId === null) {
      if (run.status === 'cancelled') {
        await this.keepPending(runId, []);
        return;
      }
      // Held from the check to the flip, so no message starts a chat turn between them.
      if (!this.chats.claimTurn(runId)) {
        await this.holdBack(runId, 'a turn of this chat is still running');
        return;
      }
      try {
        const causes = await this.chats.promotionBlockers(runId, null, false);
        if (causes.length > 0) {
          await this.holdBack(runId, causes.join('; '));
          return;
        }
        if (!(await this.promote(run, pending))) {
          await this.holdBack(runId, 'the chat could not take the agents in');
          return;
        }
      } finally {
        this.chats.releaseTurn(runId);
      }
    }
    const fresh = await this.runDao.getById(runId, this.em.fork());
    const memberIds = new Map(
      readJoinedAgents(fresh?.teamJoined ?? null).map((agent) => [
        agent.agentId,
        agent.memberId,
      ]),
    );
    await this.executor.openCallPass(
      runId,
      {
        severity: 'info',
        message:
          pending.length === 1
            ? `${pending[0]!.name} starts`
            : `${pending.map((call) => call.name).join(', ')} start`,
        agentCalls: { phase: 'started', calls: pending.map(shownCall) },
      },
      () => void this.place(runId, pending, memberIds),
    );
    // A pass that dies before it takes the calls leaves them waiting.
    clearTimeout(this.retries.get(runId));
    this.retries.set(
      runId,
      setTimeout(() => void this.start(runId), HELD_CALL_RETRY_MS).unref(),
    );
  }

  /** Hand the calls to the pass; they stop waiting on the run only once it has them. */
  private async place(
    runId: string,
    pending: readonly PendingAgentCall[],
    memberIds: ReadonlyMap<string, string>,
  ): Promise<void> {
    await Promise.all(
      pending.map(async (call) => {
        try {
          const answer = await this.broker.callAgent(runId, SINGLE_AGENT_NODE, {
            agent: memberIds.get(call.agentId) ?? call.agentId,
            message: call.message,
            title: call.title,
            mode: call.mode,
            ...(call.folder === undefined ? {} : { folder: call.folder }),
            ...(call.member === undefined ? {} : { member: call.member }),
          });
          if (answer.status === 'error') {
            await this.tellLead(
              runId,
              `${call.name} could not be called: ${answer.error ?? 'no reason given'}`,
            );
          }
        } catch (error) {
          this.logger.error(
            `run ${runId} could not call ${call.name}: ${messageOf(error)}`,
          );
        }
      }),
    );
    clearTimeout(this.retries.get(runId));
    this.retries.delete(runId);
    await this.keepPending(runId, []);
  }

  /**
   * The waiting calls that can still be made: not one whose agent was deleted
   * meanwhile, which the chat is told, nor one a pass took right before a stop.
   */
  private async stillThere(
    run: Run,
    waiting: readonly PendingAgentCall[],
  ): Promise<PendingAgentCall[]> {
    const { agents } = await this.library.list();
    const known = new Set(agents.map(({ id }) => id));
    const gone = waiting.filter(({ agentId }) => !known.has(agentId));
    const taken = await this.takenCalls(run);
    const left = waiting.filter((call) => {
      const at = taken.findIndex(
        (made) => made.agentId === call.agentId && made.title === call.title,
      );
      if (at !== -1) {
        taken.splice(at, 1);
        return false;
      }
      return known.has(call.agentId);
    });
    if (left.length < waiting.length) {
      await this.keepPending(run.id, left);
    }
    if (gone.length > 0) {
      await this.tellChat(
        run,
        `${gone.map(({ name }) => name).join(', ')} ${gone.length === 1 ? 'was' : 'were'} deleted before the call could start.`,
        left.length === 0,
      );
    }
    return left;
  }

  /** What the passes of a chat its agent leads were already given: each stands for one waiting call. */
  private async takenCalls(
    run: Run,
  ): Promise<{ agentId: string; title: string }[]> {
    if (run.teamId === null) {
      return [];
    }
    const agentIds = new Map(
      readJoinedAgents(run.teamJoined).map(({ memberId, agentId }) => [
        memberId,
        agentId,
      ]),
    );
    const rows = await this.itemDao.rowsOfKindsBetween(
      run.id,
      ['call_started'],
      0,
      Number.MAX_SAFE_INTEGER,
      this.em.fork(),
    );
    return rows.map(({ payload }) => {
      const { calleeNodeId, title } = JSON.parse(payload) as {
        calleeNodeId?: unknown;
        title?: unknown;
      };
      return {
        agentId: agentIds.get(String(calleeNodeId)) ?? String(calleeNodeId),
        title: String(title),
      };
    });
  }

  private async tellChat(
    run: Run,
    text: string,
    wakes: boolean,
  ): Promise<void> {
    if (run.teamId !== null) {
      await this.tellLead(run.id, text);
      return;
    }
    const row: HostRowWire = { severity: 'info', message: text, woke: true };
    const woke =
      wakes &&
      (await this.chats
        .sendMessage(
          run.id,
          `(${text} Go on without it, or tell the user.)`,
          [],
          { hostRow: row },
        )
        .then(() => true)
        .catch((error: unknown) => {
          this.logger.warn(
            `run ${run.id} was not woken about a deleted agent: ${messageOf(error)}`,
          );
          return false;
        }));
    if (!woke) {
      await this.executor.writeRunNote(run.id, {
        severity: 'error',
        message: text,
      });
    }
  }

  private async promote(
    run: Run,
    pending: readonly PendingAgentCall[],
  ): Promise<boolean> {
    const lead = chatLeadOf(run);
    const members: TeamMember[] = [lead];
    const joined: RunJoinedAgent[] = [];
    for (const agentId of new Set(pending.map((call) => call.agentId))) {
      const entry = await this.library.get(agentId);
      const memberId = freeMemberId(
        agentId,
        members.map(({ id }) => id),
      );
      members.push(this.memberOf(run, lead, entry, memberId));
      joined.push(joinedOf(entry, memberId, 'agent'));
    }
    const team: Team = {
      name: namesOf(members.slice(1)),
      members,
      triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
      instructionBlocks: [],
    };
    await this.executor.assertRunnable(team);
    if (!(await this.executor.promoteChat(run.id, team, joined))) {
      return false;
    }
    this.chats.releaseForTeam(run.id);
    return true;
  }

  /** Something is in the way: say what, once, and look again when the next turn ends or in a while. */
  private async holdBack(runId: string, cause: string): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const pending = readPendingCalls(run?.pendingAgentCalls ?? null);
    if (run === null || pending.length === 0) {
      return;
    }
    if (pending.some((call) => call.waitsFor !== cause)) {
      await this.keepPending(
        runId,
        pending.map((call) => ({ ...call, waitsFor: cause })),
      );
    }
    this.chats.atNextTurnEnd(runId, () => this.start(runId));
    clearTimeout(this.retries.get(runId));
    this.retries.set(
      runId,
      setTimeout(() => void this.start(runId), HELD_CALL_RETRY_MS).unref(),
    );
  }

  private async tellLead(runId: string, text: string): Promise<void> {
    const row = { severity: 'error', message: text };
    const woke = this.executor.wakeConversation(
      runId,
      SINGLE_AGENT_NODE,
      `(${text} Go on without it, or tell the user.)`,
      row as Parameters<TeamExecutorService['wakeConversation']>[3],
    );
    if (woke === 'refused') {
      await this.executor.writeRunNote(runId, row);
    }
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

  /** The refusal of a call past what one message of the user's allows, raising the card that asks; null under it. */
  private async pauseOf(run: Run, caller: string): Promise<Refusal | null> {
    if (!isChatRun(run)) {
      return null;
    }
    const em = this.em.fork();
    const spoke = await this.itemDao.latestUserMessage(run.id, em);
    const held = readCallsPause(run.callsPause);
    const spokeAt = spoke?.seq ?? 0;
    const pause = held !== null && held.from > spokeAt ? held : null;
    if (pause?.stopped === true) {
      return refuse(
        'CALLS_SPENT',
        'the user chose to finish without more calls — finish with what you have',
      );
    }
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
    if (taken.calls < CALLS_PER_MESSAGE) {
      return null;
    }
    if (withoutPerson(run)) {
      return refuse(
        'CALLS_SPENT',
        `${CALLS_PER_MESSAGE} calls were made and nobody is here to allow more — finish with what you have`,
      );
    }
    const outcome = await this.proposals.proposeRunTeam(run.id, async () => ({
      ok: true,
      proposal: await this.pauseCard(run, taken.calls),
    }));
    if (outcome.status === 'refused') {
      return refuse('CALLS_PAUSED', outcome.message);
    }
    return refuse(
      'CALLS_PAUSED',
      callerConversationOf(caller) === null
        ? `${CALLS_PER_MESSAGE} calls were made since the user last wrote, so a card asks them whether to go on. End your turn: you are started again with their answer`
        : `${CALLS_PER_MESSAGE} calls were made since the user last wrote, so a card asks them whether to go on. Answer your caller with what you have`,
    );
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

function freeMemberId(id: string, taken: readonly string[]): string {
  let free = id;
  for (let at = 2; taken.includes(free); at += 1) {
    free = `${id}-${at}`;
  }
  return free;
}

/** Whether nobody is there to answer a card or allow more calls: the autopilot or a schedule had the last word, not a person. */
function withoutPerson(run: Run): boolean {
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

function shownCall(call: PendingAgentCall): {
  callId: string;
  name: string;
  title: string;
} {
  return { callId: call.callId, name: call.name, title: call.title };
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
