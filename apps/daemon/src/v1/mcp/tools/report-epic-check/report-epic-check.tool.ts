import { HOST_REPORT_EPIC_CHECK_TOOL } from '../../../agents/chat.types';
import type { EpicToolsBroker } from '../../../agents/services/epic-tools.broker';
import type { McpCallContext, McpToolResult } from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { epicAnswerText } from '../epic-answer';
import { reportEpicCheckInstructions } from './report-epic-check.instructions';
import { readReportEpicCheckArgs } from './report-epic-check.reader';
import { reportEpicCheckSchema } from './report-epic-check.schema';

export class ReportEpicCheckTool extends BaseMcpTool {
  readonly name = HOST_REPORT_EPIC_CHECK_TOOL;

  constructor(private readonly epics: EpicToolsBroker) {
    super();
  }

  protected isOffered(): boolean {
    return this.epics.installed();
  }

  protected instructions(): string {
    return reportEpicCheckInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return reportEpicCheckSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readReportEpicCheckArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.epics.reportCheck(runId, read.query);
    return answer.status === 'failed'
      ? this.failedInGeniro(epicAnswerText(answer))
      : this.text(epicAnswerText(answer), answer.status === 'refused');
  }
}
