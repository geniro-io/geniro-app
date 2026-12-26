import { Logger } from '@nestjs/common';

import {
  GOAL_CHECK_TIMEOUT_DEFAULT_MINUTES,
  type GoalActor,
  type GoalCheckDraft,
  type GoalDraft,
  type GoalsWriteOutcome,
  HOST_GOALS_TOOL,
} from '../../../agents/chat.types';
import type { GoalCheckService } from '../../../agents/services/goal-check.service';
import type { GoalEvidenceService } from '../../../agents/services/goal-evidence.service';
import type { GoalWritersBroker } from '../../../agents/services/goal-writers.broker';
import type { GoalsService } from '../../../agents/services/goals.service';
import { ALWAYS_LOADED_TOOL_META } from '../../../teams/teams.types';
import type { GoalCommandPolicy } from '../../code-mode/goal-command-policy';
import type {
  McpCallContext,
  McpListContext,
  McpToolIndexHint,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { goalsInstructions } from './goals.instructions';
import {
  checkedResultText,
  type GoalArg,
  type GoalCheckArg,
  type GoalsCall,
  goalsLeadOnlyText,
  goalsListText,
  goalsResultText,
  readGoals,
  shownResultText,
} from './goals.reader';
import { goalsIndexHint, goalsSchema } from './goals.schema';

/** How long `complete` waits for a check before it answers that it is still running. */
export const GOAL_CHECK_WAIT_MS = 20_000;

/** What a script needs left to answer after its last call. */
const HAND_BACK_MARGIN_MS = 3_000;

/** A check the CLI's own rules refuse, or one with no folder to run in. */
class CheckRefused extends Error {}

/**
 * `goals` — record a task's goals and close each with evidence, or let the
 * command on it prove it. Offered in every run; in a team run only the lead
 * writes them (`GoalWritersBroker`). A command is judged here by the caller's
 * own turn (`GoalCommandPolicy`), and again before every start.
 */
export class GoalsTool extends BaseMcpTool {
  readonly name = HOST_GOALS_TOOL;
  protected readonly meta: Record<string, unknown> | null =
    ALWAYS_LOADED_TOOL_META;
  private readonly logger = new Logger(GoalsTool.name);

  constructor(
    private readonly goals: GoalsService,
    private readonly writers: GoalWritersBroker,
    /** Absent in the specs of goals with no check. */
    private readonly checks?: GoalCheckService,
    private readonly commands?: GoalCommandPolicy,
    private readonly evidence?: GoalEvidenceService,
  ) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions({ runId, memberId }: McpListContext): string {
    return goalsInstructions(this.writers.isTeamMember(runId, memberId));
  }

  protected inputSchema(): Record<string, unknown> {
    return goalsSchema();
  }

  protected catalogHint(): McpToolIndexHint {
    return goalsIndexHint();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId } = context;
    const call = readGoals(args);
    if ('error' in call) {
      return this.invalidArgs(call.error);
    }
    const actor: AgentActor = {
      kind: 'agent',
      memberId,
      asker: {
        memberId,
        conversationId: context.conversationId,
        caller: context.caller,
      },
    };
    try {
      if (call.action === 'list') {
        const goals = await this.goals.list(runId);
        if (goals === null) {
          return this.text('This run no longer exists.', true);
        }
        return this.text(
          goalsListText(
            goals,
            goals.length > 0 || (await this.mayWrite(context)),
          ),
        );
      }
      if (!(await this.mayWrite(context))) {
        return this.text(goalsLeadOnlyText(), true);
      }
      if (call.action === 'complete' && call.status === 'achieved') {
        const shown = await this.evidence?.show(
          runId,
          call.id,
          call.evidence,
          call.attachments ?? {},
        );
        if (shown?.status === 'waiting_for_user') {
          return this.noteThenJson(shownResultText(shown.goal));
        }
        if (shown?.status === 'refused') {
          return this.text(`Not changed: ${shown.reason}.`, true);
        }
        if (shown?.status === 'closed') {
          const { text, isError } = goalsResultText('complete', shown.outcome);
          return this.answerTo(shown.outcome, text, isError);
        }
      }
      if (
        call.action === 'complete' &&
        call.status === 'achieved' &&
        this.checks !== undefined
      ) {
        const completed = await this.checks.complete(
          runId,
          actor,
          call.id,
          call.evidence,
          waitMsOf(context),
          context.gone,
        );
        if (completed.status !== 'closed') {
          return this.noteThenJson(checkedResultText(completed));
        }
        const closed = goalsResultText('complete', completed.outcome);
        return this.answerTo(completed.outcome, closed.text, closed.isError);
      }
      const outcome = await this.write(context, actor, call);
      const reply = goalsResultText(
        call.action,
        outcome,
        'unsourced' in call ? call.unsourced : [],
      );
      return this.answerTo(outcome, reply.text, reply.isError);
    } catch (error) {
      if (error instanceof CheckRefused) {
        return this.text(`Not changed: ${error.message}.`, true);
      }
      this.logger.error(
        `run ${runId} could not ${call.action} its goals: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro(
        'Not changed: the goals could not be written.',
      );
    }
  }

  private async mayWrite({
    runId,
    memberId,
    conversationId,
  }: McpCallContext): Promise<boolean> {
    return (
      this.writers.canWrite(runId, memberId, conversationId) ||
      !(await this.goals.isTeamRun(runId))
    );
  }

  private async write(
    context: McpCallContext,
    actor: AgentActor,
    call: Exclude<GoalsCall, { action: 'list' }>,
  ): Promise<GoalsWriteOutcome> {
    const { runId } = context;
    switch (call.action) {
      case 'set':
      case 'add':
        return this.goals[call.action](
          runId,
          actor,
          await this.draftsOf(context, call.goals),
        );
      case 'update':
        return this.goals.update(runId, actor, call.id, {
          ...(call.text === undefined ? {} : { text: call.text }),
          ...(call.check === undefined
            ? {}
            : {
                check:
                  call.check === null
                    ? null
                    : await this.checkOf(context, call.check),
              }),
          ...(call.reason === undefined ? {} : { reason: call.reason }),
        });
      case 'remove':
        return this.goals.remove(runId, actor, call.id, call.reason);
      case 'complete':
        return this.goals.close(
          runId,
          actor,
          call.id,
          call.status,
          call.evidence,
        );
      case 'reopen':
        return this.goals.reopen(runId, actor, call.id);
    }
  }

  private async draftsOf(
    context: McpCallContext,
    args: readonly GoalArg[],
  ): Promise<GoalDraft[]> {
    const drafts: GoalDraft[] = [];
    for (const { text, source, check } of args) {
      if (check === undefined || check === null) {
        drafts.push({ text, source });
        continue;
      }
      drafts.push({
        text,
        source,
        check: await this.checkOf(context, check),
      });
    }
    return drafts;
  }

  /**
   * The agent's command as the goals keep it: in a real folder of the chat, and
   * allowed only when the turn's own rules let it run. What the user allowed
   * before is known to `GoalsService`, not here.
   */
  private async checkOf(
    context: McpCallContext,
    asked: GoalCheckArg,
  ): Promise<GoalCheckDraft> {
    if (this.checks === undefined || this.commands === undefined) {
      throw new CheckRefused('goals take no check here');
    }
    const { kind = 'command', command = '' } = asked;
    if (kind !== 'command') {
      const drafted = await this.checks.userCheck(
        context.runId,
        kind,
        asked.folder,
      );
      if ('reason' in drafted) {
        throw new CheckRefused(drafted.reason);
      }
      return drafted;
    }
    const resolved = await this.checks.resolveFolder(
      context.runId,
      asked.folder,
    );
    if ('reason' in resolved) {
      throw new CheckRefused(resolved.reason);
    }
    const { folder } = resolved;
    const draft = {
      command,
      folder,
      timeoutMinutes:
        asked.timeout_minutes ?? GOAL_CHECK_TIMEOUT_DEFAULT_MINUTES,
    };
    const verdict = await this.commands.judgeSet(context, command, folder);
    if (verdict.kind === 'deny') {
      throw new CheckRefused(
        `the check command was refused: ${verdict.reason}`,
      );
    }
    return { ...draft, approved: verdict.kind === 'allow' };
  }
}

type AgentActor = Extract<GoalActor, { kind: 'agent' }>;

function waitMsOf({ answerBy }: McpCallContext): number {
  return answerBy === undefined
    ? GOAL_CHECK_WAIT_MS
    : Math.max(
        0,
        Math.min(
          GOAL_CHECK_WAIT_MS,
          answerBy - Date.now() - HAND_BACK_MARGIN_MS,
        ),
      );
}
