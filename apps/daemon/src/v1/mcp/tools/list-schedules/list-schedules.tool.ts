import { HOST_LIST_SCHEDULES_TOOL } from '../../../agents/chat.types';
import type { TeamProposalBroker } from '../../../agents/services/team-proposal.broker';
import type { ScheduleProposalsService } from '../../../schedules/services/schedule-proposals.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { readToolArgs } from '../tool-args';
import { listSchedulesInstructions } from './list-schedules.instructions';
import { listSchedulesText } from './list-schedules.reader';
import {
  ListSchedulesArgsSchema,
  listSchedulesSchema,
} from './list-schedules.schema';

/**
 * `list_schedules` — the user's scheduled tasks, read by any chat. Offered to
 * the chats `TeamProposalBroker` offers the team tools to.
 */
export class ListSchedulesTool extends BaseMcpTool {
  readonly name = HOST_LIST_SCHEDULES_TOOL;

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
    return listSchedulesInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return listSchedulesSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    if (!this.isOffered(context)) {
      return this.text('Not listed: schedules are read from a chat.', true);
    }
    const read = readToolArgs(ListSchedulesArgsSchema, args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const outcome = await this.proposals.list(
      context.runId,
      read.query.projectId,
    );
    return this.text(listSchedulesText(outcome), outcome.status === 'refused');
  }
}
