import { positiveCount } from '../../../../utils/tool-arg-synonyms';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { CallEnvelope, CallMode } from '../../../teams/teams.types';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { CallMcpTool } from '../call-mcp-tool';
import { callAgentInstructions } from './call-agent.instructions';
import { validateCallAgentArgs } from './call-agent.reader';
import { callAgentSchema } from './call-agent.schema';

/** `call_agent` — hand work to another agent: a teammate, or one of the user's saved agents. */
export class CallAgentTool extends CallMcpTool {
  readonly name = 'call_agent';

  protected instructions({ conversationId }: McpListContext): string {
    return callAgentInstructions(conversationId !== null);
  }

  protected inputSchema(): Record<string, unknown> {
    return callAgentSchema();
  }

  protected async envelope(
    rawArgs: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<CallEnvelope> {
    const checked = validateCallAgentArgs(rawArgs);
    if ('status' in checked) {
      return checked;
    }
    const { args } = checked;
    return this.waiting(context, (signal) =>
      this.agents.call(
        context.runId,
        context.caller,
        {
          agent: args.agent as string,
          message: args.message as string,
          title: checked.title,
          mode: args.mode as CallMode | undefined,
          thread: args.thread as string | undefined,
          ...(args.resume_cold === true ? { resumeCold: true } : {}),
          ...(typeof args.folder === 'string'
            ? { folder: args.folder.trim() }
            : {}),
          ...(args.member !== undefined
            ? { member: positiveCount(args.member)! }
            : {}),
          origin: rowOriginOf(context),
        },
        signal,
      ),
    );
  }
}
