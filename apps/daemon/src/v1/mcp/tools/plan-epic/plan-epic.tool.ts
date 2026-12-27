import { HOST_PLAN_EPIC_TOOL } from '../../../agents/chat.types';
import type { EpicToolsBroker } from '../../../agents/services/epic-tools.broker';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { epicAnswerText } from '../epic-answer';
import { planEpicInstructions } from './plan-epic.instructions';
import { readPlanEpicArgs } from './plan-epic.reader';
import { planEpicSchema } from './plan-epic.schema';

export class PlanEpicTool extends BaseMcpTool {
  readonly name = HOST_PLAN_EPIC_TOOL;

  constructor(private readonly epics: EpicToolsBroker) {
    super();
  }

  protected isOffered(): boolean {
    return this.epics.installed();
  }

  protected instructions(): string {
    return planEpicInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return planEpicSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readPlanEpicArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.epics.propose(runId, read.query);
    return answer.status === 'failed'
      ? this.failedInGeniro(epicAnswerText(answer))
      : this.text(epicAnswerText(answer), answer.status === 'refused');
  }
}
