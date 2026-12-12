import { positiveCount } from '../../../../utils/tool-arg-synonyms';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { CallEnvelope, CallMode } from '../../../teams/teams.types';
import {
  CALLEE_DESCRIPTION_MAX,
  calleeSummary,
} from '../../../teams/utils/callee-text';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import { CallMcpTool } from '../call-mcp-tool';
import { callAgentInstructions } from './call-agent.instructions';
import { validateCallAgentArgs } from './call-agent.reader';
import { callAgentSchema } from './call-agent.schema';

/** `call_agent` — invoke another member of this team. */
export class CallAgentTool extends CallMcpTool {
  readonly name = 'call_agent';

  protected instructions({
    runId,
    memberId,
    conversationId,
  }: McpListContext): string {
    // Each callee's own description is the routing signal — pick the agent
    // whose blurb matches the task, no hand-written roster in your role.
    const callable =
      this.calls
        .listCallees(runId, memberId)
        .map((callee) => calleeSummary(callee, CALLEE_DESCRIPTION_MAX))
        .join('; ') || 'none';
    return callAgentInstructions(callable, conversationId !== null);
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
      this.calls.callAgent(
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
