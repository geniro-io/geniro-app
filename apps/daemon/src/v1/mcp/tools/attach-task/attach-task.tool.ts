import { HOST_ATTACH_TASK_TOOL } from '../../../agents/chat.types';
import type { TaskLinkBroker } from '../../../agents/services/task-link.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { attachTaskInstructions } from './attach-task.instructions';
import { attachTaskResultText, readAttachTaskArgs } from './attach-task.reader';
import { attachTaskSchema } from './attach-task.schema';

/** `attach_task` — link a board card to a thread that is already running. */
export class AttachTaskTool extends BaseMcpTool {
  readonly name = HOST_ATTACH_TASK_TOOL;

  constructor(private readonly links: TaskLinkBroker) {
    super();
  }

  protected isOffered(_context: McpListContext): boolean {
    return this.links.installed();
  }

  protected instructions(): string {
    return attachTaskInstructions();
  }

  protected inputSchema({
    runId,
    memberId,
  }: McpListContext): Record<string, unknown> {
    return attachTaskSchema(this.links.mayNameThread(runId, memberId));
  }

  protected async run(
    args: Record<string, unknown>,
    { runId, memberId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readAttachTaskArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const { task, thread } = read.query;
    const outcome = await this.links.attach(
      thread === undefined ? { runId, memberId } : { runId, memberId, thread },
      task,
    );
    if ('refused' in outcome) {
      return this.text(`Not linked: ${outcome.refused}`, true);
    }
    if ('error' in outcome) {
      return this.answerTo(outcome, outcome.error, true);
    }
    return this.text(attachTaskResultText(outcome));
  }
}
