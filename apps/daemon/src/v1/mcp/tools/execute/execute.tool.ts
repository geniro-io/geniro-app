import { HOST_EXECUTE_TOOL } from '../../../agents/chat.types';
import type { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ALWAYS_LOADED_TOOL_META } from '../../../teams/teams.types';
import { apiIndex, offeredFunctions } from '../../code-mode/api-catalog';
import type { CodeModeService } from '../../code-mode/code-mode.service';
import {
  capabilityIndexLine,
  functionsOf,
} from '../../code-mode/script-capability';
import type {
  McpCallContext,
  McpListContext,
  McpTool,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import {
  answerLaneOfListing,
  executeInstructions,
} from './execute.instructions';
import { readExecute } from './execute.reader';
import { executeSchema } from './execute.schema';

/**
 * `execute` — code mode's one tool: runs an agent-written script whose
 * `geniro` object calls every tool this agent is offered, beside the
 * namespaces the daemon serves itself (`fs`). Offered in code mode only, in
 * place of the tools it reaches (`gatedForToolsMode`).
 */
export class ExecuteTool extends BaseMcpTool {
  readonly name = HOST_EXECUTE_TOOL;
  protected readonly meta: Record<string, unknown> | null =
    ALWAYS_LOADED_TOOL_META;

  constructor(
    private readonly codeMode: CodeModeService,
    private readonly mode: Pick<GeniroToolsModeService, 'modeOf'>,
    /** Every other tool, as the classic listing would offer it. */
    private readonly api: () => readonly McpTool[],
  ) {
    super();
  }

  protected isOffered(context: McpListContext): boolean {
    return (
      this.mode.modeOf(context.runId) === 'code' &&
      (offeredFunctions(this.api(), context).size > 0 ||
        this.codeMode.offeredCapabilities(context).length > 0)
    );
  }

  protected instructions(context: McpListContext): string {
    const capabilities = this.codeMode.offeredCapabilities(context);
    const functions = offeredFunctions(this.api(), context);
    const index = [
      apiIndex(functions),
      ...capabilities.flatMap((capability) =>
        [...functionsOf(capability, context).values()].map(capabilityIndexLine),
      ),
    ]
      .filter((lines) => lines !== '')
      .join('\n');
    return executeInstructions(
      index,
      capabilities,
      context,
      answerLaneOfListing(functions, context.conversationId !== null),
    );
  }

  protected inputSchema(): Record<string, unknown> {
    return executeSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readExecute(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    return this.codeMode.execute(
      read.query.code,
      context,
      this.api(),
      read.query.description ?? null,
    );
  }
}
