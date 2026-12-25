import { isDeepStrictEqual } from 'node:util';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';

import { SINGLE_AGENT_NODE } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatGrants } from '../../agents/services/chat-grants';
import {
  CodeModeBroker,
  type CodeModeCallerPolicy,
} from '../../agents/services/code-mode.broker';
import {
  type CheckStartRules,
  type CheckVerdict,
  GoalCheckService,
} from '../../agents/services/goal-check.service';
import type { CheckTicket } from '../../agents/services/goals.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { Run } from '../../runs/entity/run.entity';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import type { McpCallContext } from '../mcp.types';
import { cliRulesOf, judgeAction } from './action-judge';

/** Whether a check's command may run at once, needs the user's word, or is refused. */
export type GoalCommandVerdict =
  { kind: 'allow' } | { kind: 'card' } | { kind: 'deny'; reason: string };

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
    checks: GoalCheckService,
    private readonly runDao: RunDao,
    private readonly em: EntityManager,
    private readonly adapters: AgentAdapterRegistry,
    @Optional() private readonly grants?: ChatGrants,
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
    const policy = this.codeMode
      .sinkFor(context.runId, context.memberId)
      ?.policy(context.caller);
    return policy === undefined
      ? { kind: 'card' }
      : this.verdictOf(policy, command, folder, {
          runId: context.runId,
          callId: String(context.requestId),
          signal: context.gone ?? new AbortController().signal,
        });
  }

  /**
   * With no turn to ask, only a refusal can be told: the rules and hooks are
   * then read as the agent's next process would load them. Hooks take their
   * time, so `holds` reads all of it again for the moment of the start.
   */
  async judge(
    runId: string,
    ticket: CheckTicket,
    signal: AbortSignal,
  ): Promise<CheckVerdict> {
    const { standing, basis } = await this.readingOf(runId, ticket);
    const holds = async (): Promise<boolean> =>
      isDeepStrictEqual((await this.readingOf(runId, ticket)).basis, basis);
    if (standing === null) {
      return { kind: 'card', holds };
    }
    const verdict = await this.verdictOf(
      standing.policy,
      ticket.command,
      ticket.folder,
      { runId, callId: ticket.attempt, signal },
    );
    return verdict.kind === 'allow' && !standing.live
      ? { kind: 'card', holds }
      : { ...verdict, holds };
  }

  /** What the CLI and the mode go by now; the mode last, with nothing awaited after it. */
  private async readingOf(
    runId: string,
    ticket: CheckTicket,
  ): Promise<{ standing: StandingPolicy | null; basis: unknown }> {
    const run = await this.runDao.getById(runId, this.em.fork());
    const policy = this.standingOf(run, ticket)?.policy ?? null;
    const rules = policy === null ? null : await orError(cliRulesOf(policy));
    const hooks =
      policy === null || policy.place === null
        ? null
        : await orError(
            policy.adapter.readScriptHooks(policy.place, 'command'),
          );
    const standing = this.standingOf(run, ticket);
    return {
      standing,
      basis: {
        rules,
        hooks,
        live: standing?.live,
        mode: standing?.policy.mode,
        readOnly: standing?.policy.readOnly,
        granted: this.grants?.allowsCommand(runId, ticket.command),
      },
    };
  }

  private standingOf(
    run: Run | null,
    ticket: CheckTicket,
  ): StandingPolicy | null {
    if (run === null) {
      return null;
    }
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
    policy: CodeModeCallerPolicy,
    command: string,
    folder: string,
    run: { runId: string; callId: string; signal: AbortSignal },
  ): Promise<GoalCommandVerdict> {
    const byMode = refusedByMode(policy);
    const verdict = await judgeAction({
      action: { class: 'command', command, cwd: folder },
      toolInput: { command },
      // Asked as if the mode only asked: the CLI's own rules and hooks are still heard.
      policy: {
        mode: byMode ? 'ask' : policy.mode,
        readOnly: false,
        shellRefusal: null,
      },
      rules: () => cliRulesOf(policy),
      hooks: (action) =>
        policy.place === null
          ? Promise.resolve([])
          : policy.adapter.readScriptHooks(policy.place, action),
      granted: this.grants?.allowsCommand(run.runId, command) ?? false,
      hostDecision: null,
      run: {
        ...run,
        callId: `goal-check:${run.callId}`,
        processes: this.processes,
      },
    });
    if (verdict.kind === 'deny') {
      return verdict;
    }
    return verdict.kind === 'allow' && !byMode
      ? { kind: 'allow' }
      : { kind: 'card' };
  }
}

/** What a read came to; one that fails counts as its reason. */
function orError<T>(read: Promise<T>): Promise<T | string> {
  return read.catch((err: unknown) => String(err));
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
