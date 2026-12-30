import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';

import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatGrants } from '../../agents/services/chat-grants';
import { CodeAccountService } from '../../agents/services/code-account.service';
import {
  CodeModeBroker,
  type CodeModeCallerPolicy,
} from '../../agents/services/code-mode.broker';
import {
  type CheckStartRules,
  GoalCheckService,
  type GoalCommandVerdict,
  type StartBasis,
} from '../../agents/services/goal-check.service';
import type { CheckTicket } from '../../agents/services/goals.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { NamedByRun } from '../../agents/utils/read-roots';
import type { Run } from '../../runs/entity/run.entity';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import type { McpCallContext } from '../mcp.types';
import { cliRulesOf, judgeAction } from './action-judge';

interface StandingPolicy {
  policy: CodeModeCallerPolicy;
  /** A turn of the agent lends its own rules, so they may let a command run too. */
  live: boolean;
}

/**
 * May a goal's check command run? Asked of the caller's own turn when an agent
 * sets the command, and again right before every start, by the same rules as
 * `sh.run`: `auto`, a grant and an allow rule of the CLI let it run, a deny
 * rule or hook of the CLI refuses it. What the approval mode alone would
 * refuse — planning, a read-only run, Codex outside `auto` — and rules nobody
 * can read go to the user instead: a check runs in Geniro on the user's word,
 * not in the agent's shell.
 */
@Injectable()
export class GoalCommandPolicy implements CheckStartRules {
  constructor(
    private readonly codeMode: CodeModeBroker,
    private readonly processes: ProcessRegistry,
    private readonly checks: GoalCheckService,
    private readonly runDao: RunDao,
    private readonly em: EntityManager,
    private readonly adapters: AgentAdapterRegistry,
    @Optional() private readonly grants?: ChatGrants,
    @Optional() private readonly codeAccounts?: CodeAccountService,
  ) {
    checks.useRules(this);
  }

  async judgeSet(
    context: Pick<
      McpCallContext,
      'runId' | 'memberId' | 'caller' | 'requestId' | 'gone'
    >,
    command: string,
    folder: string,
  ): Promise<GoalCommandVerdict> {
    const { runId } = context;
    const basis = await this.basisOf(
      () => {
        const policy = this.codeMode
          .sinkFor(runId, context.memberId)
          ?.policy(context.caller);
        return policy === undefined ? null : { policy, live: true };
      },
      { runId, command },
      null,
    );
    return this.verdictOf(basis, command, folder, {
      runId,
      callId: String(context.requestId),
      caller: context.caller,
      signal: context.gone ?? new AbortController().signal,
    });
  }

  async read(
    runId: string,
    ticket: CheckTicket,
    namedByRun: NamedByRun,
  ): Promise<StartBasis> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return this.basisOf(
      () => (run === null ? null : this.standingOf(run, ticket)),
      { runId, command: ticket.command },
      this.checks.folderRefusal(runId, ticket, namedByRun),
    );
  }

  judge(
    basis: StartBasis,
    runId: string,
    ticket: CheckTicket,
    signal: AbortSignal,
  ): Promise<GoalCommandVerdict> {
    return this.verdictOf(basis, ticket.command, ticket.folder, {
      runId,
      callId: ticket.attempt,
      caller: ticket.asker?.caller ?? null,
      signal,
    });
  }

  /** The files are read side by side and the mode after them, so no answer waits on another. */
  private async basisOf(
    standing: () => StandingPolicy | null,
    { runId, command }: { runId: string; command: string },
    folderRefusal: Promise<string | null> | null,
  ): Promise<StartBasis> {
    const policy = standing()?.policy ?? null;
    const [folder, [rules, hooks]] = await Promise.all([
      folderRefusal,
      Promise.allSettled([
        policy === null ? null : cliRulesOf(policy),
        policy === null || policy.place === null
          ? []
          : policy.adapter.readScriptHooks(policy.place, 'command'),
      ]),
    ]);
    const now = standing();
    return {
      folder,
      rules,
      hooks,
      mode: now?.policy.mode ?? null,
      refusedByMode: now !== null && refusedByMode(now.policy),
      live: now?.live ?? false,
      granted: this.grants?.allowsCommand(runId, command) ?? false,
    };
  }

  /**
   * With no turn to ask, only a refusal can be told: the rules and hooks are
   * then read as the agent's next process would load them.
   */
  private standingOf(run: Run, ticket: CheckTicket): StandingPolicy | null {
    const memberId = memberOf(run, ticket);
    const turn = this.codeMode
      .sinkFor(run.id, memberId)
      ?.policy(ticket.asker?.caller ?? memberId);
    const policy = turn ?? this.standingPolicy(run, memberId);
    if (policy === null) {
      return null;
    }
    const { place, adapter } = policy;
    const starting =
      place !== null && (place.loadedHooks ?? null) === null
        ? adapter.startingHooks(place)
        : null;
    return {
      live: turn !== undefined && starting === null,
      policy:
        starting === null || place === null
          ? policy
          : { ...policy, place: { ...place, loadedHooks: starting } },
    };
  }

  /** The agent a run's checks answer to while no turn of it lends its own rules. */
  private standingPolicy(
    run: Run,
    memberId: string,
  ): CodeModeCallerPolicy | null {
    const member =
      run.teamId === null
        ? { agent: run.agentKind, configDir: run.configDir }
        : readTeamSnapshot(run.teamSnapshot)?.members.find(
            ({ id }) => id === memberId,
          );
    const agent = member?.agent ?? null;
    const adapter = agent === null ? undefined : this.adapters.all().get(agent);
    if (member === undefined || adapter === undefined) {
      return null;
    }
    return {
      mode: 'ask',
      readOnly: false,
      adapter,
      place:
        run.cwd === null
          ? null
          : { cwd: run.cwd, configDir: member.configDir ?? null },
    };
  }

  private async verdictOf(
    basis: StartBasis,
    command: string,
    folder: string,
    {
      caller,
      ...run
    }: {
      runId: string;
      callId: string;
      caller: string | null;
      signal: AbortSignal;
    },
  ): Promise<GoalCommandVerdict> {
    if (basis.mode === null) {
      return { kind: 'card' };
    }
    const verdict = await judgeAction({
      action: { class: 'command', command, cwd: folder },
      toolInput: { command },
      // Asked as if the mode only asked: the CLI's own rules and hooks are still heard.
      policy: {
        mode: basis.refusedByMode ? 'ask' : basis.mode,
        readOnly: false,
        shellRefusal: null,
      },
      rules: async () => valueOf(basis.rules),
      hooks: async () => valueOf(basis.hooks),
      granted: basis.granted,
      hostDecision: null,
      run: {
        ...run,
        callId: `goal-check:${run.callId}`,
        env: async () =>
          (await this.codeAccounts?.envOfTurn(run.runId, caller)) ?? {},
        processes: this.processes,
      },
    });
    if (verdict.kind === 'deny') {
      return verdict;
    }
    return verdict.kind === 'allow' && !basis.refusedByMode && basis.live
      ? { kind: 'allow' }
      : { kind: 'card' };
  }
}

function valueOf<T>(read: PromiseSettledResult<T>): T {
  if (read.status === 'rejected') {
    throw read.reason;
  }
  return read.value;
}

function memberOf(run: Run, ticket: CheckTicket): string {
  if (run.teamId === null) {
    return SINGLE_AGENT_NODE;
  }
  if (ticket.memberId !== null) {
    return ticket.memberId;
  }
  const team = readTeamSnapshot(run.teamSnapshot);
  return (team === null ? null : triggerMemberId(team)) ?? '';
}

function refusedByMode(policy: CodeModeCallerPolicy): boolean {
  return (
    policy.readOnly ||
    policy.mode === 'plan' ||
    policy.adapter.scriptShellRefusal(policy.mode) !== null
  );
}
