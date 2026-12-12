import { HOST_DETACH_TASK_TOOL } from '../../../agents/chat.types';
import type { TaskLinkBroker } from '../../../agents/services/task-link.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { detachTaskInstructions } from './detach-task.instructions';
import { detachTaskResultText, readDetachTaskArgs } from './detach-task.reader';
import { detachTaskSchema } from './detach-task.schema';

/** `detach_task` — unlink a card `attach_task` linked to a thread. */
export class DetachTaskTool extends BaseMcpTool {
  readonly name = HOST_DETACH_TASK_TOOL;

  constructor(private readonly links: TaskLinkBroker) {
    super();
  }

  protected isOffered(_context: McpListContext): boolean {
    return this.links.installed();
  }

  protected instructions(): string {
    return detachTaskInstructions();
  }

  protected inputSchema({
    runId,
    memberId,
  }: McpListContext): Record<string, unknown> {
    return detachTaskSchema(this.links.mayNameThread(runId, memberId));
  }

  protected async run(
    args: Record<string, unknown>,
    { runId, memberId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readDetachTaskArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const { task, thread } = read.query;
    const outcome = await this.links.detach(
      thread === undefined ? { runId, memberId } : { runId, memberId, thread },
      task,
    );
    if ('refused' in outcome) {
      return this.text(`Not unlinked: ${outcome.refused}`, true);
    }
    if ('error' in outcome) {
      return this.answerTo(outcome, outcome.error, true);
    }
    return this.text(detachTaskResultText(outcome));
  }
}
