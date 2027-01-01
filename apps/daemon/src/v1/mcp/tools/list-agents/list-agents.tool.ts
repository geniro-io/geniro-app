import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { AgentCallsService } from '../../../teams/services/agent-calls.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { listAgentsInstructions } from './list-agents.instructions';
import { LIST_AGENTS_PREFACE, readListAgentsArgs } from './list-agents.reader';
import { listAgentsSchema } from './list-agents.schema';

/** `list_agents` — the user's saved agents this conversation can see. */
export class ListAgentsTool extends BaseMcpTool {
  readonly name = 'list_agents';

  constructor(
    private readonly agents: AgentCallsService,
    private readonly managers: CommandCenterBroker,
  ) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return (
      this.managers.canReachThreads(runId, memberId) ||
      this.agents.offers(runId, memberId, conversationId)
    );
  }

  protected instructions({ runId, memberId }: McpListContext): string {
    return listAgentsInstructions(
      this.managers.canReachThreads(runId, memberId),
    );
  }

  protected inputSchema(): Record<string, unknown> {
    return listAgentsSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId, caller }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readListAgentsArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const listed = await this.agents.list(runId, caller, read.query.query);
    return 'agents' in listed
      ? this.noteThenJson(`${LIST_AGENTS_PREFACE}\n${JSON.stringify(listed)}`)
      : this.text(listed.error, true);
  }
}
