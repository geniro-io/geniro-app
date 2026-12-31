import { HOST_PROPOSE_SCHEDULE_TOOL } from '../../../agents/chat.types';
import type { TeamProposalBroker } from '../../../agents/services/team-proposal.broker';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { ScheduleProposalsService } from '../../../schedules/services/schedule-proposals.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { proposeScheduleInstructions } from './propose-schedule.instructions';
import {
  proposeScheduleResultText,
  readProposeScheduleArgs,
} from './propose-schedule.reader';
import { proposeScheduleSchema } from './propose-schedule.schema';

/**
 * `propose_schedule` — a schedule created, changed, paused, resumed, deleted
 * or run now on a card the user approves. It does NOT wait for the answer: the
 * card outlives the turn and the verdict arrives as the next message
 * (`ScheduleProposalsService`). Offered where `TeamProposalBroker` offers the
 * team tools: a chat, and a team run's lead in its own conversation.
 */
export class ProposeScheduleTool extends BaseMcpTool {
  readonly name = HOST_PROPOSE_SCHEDULE_TOOL;

  constructor(
    private readonly gate: TeamProposalBroker,
    private readonly proposals: ScheduleProposalsService,
  ) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.gate.canPropose(runId, memberId, conversationId);
  }

  protected instructions(): string {
    return proposeScheduleInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return proposeScheduleSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    if (!this.isOffered(context)) {
      return this.text(
        "Not proposed: schedules are proposed from a chat, or by a team run's lead during its own turn.",
        true,
      );
    }
    const read = readProposeScheduleArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const outcome = await this.proposals.propose(
      context.runId,
      read.query,
      rowOriginOf(context),
      context.memberId,
    );
    return this.answerTo(
      outcome,
      proposeScheduleResultText(outcome),
      outcome.status === 'refused',
    );
  }
}
