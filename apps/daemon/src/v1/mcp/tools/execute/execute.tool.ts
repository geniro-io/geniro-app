import { HOST_EXECUTE_TOOL } from '../../../agents/chat.types';
import type { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { ALWAYS_LOADED_TOOL_META } from '../../../teams/teams.types';
import { apiIndex, offeredFunctions } from '../../code-mode/api-catalog';
import type { CodeModeService } from '../../code-mode/code-mode.service';
import { capabilityIndexLine } from '../../code-mode/script-capability';
import type {
  McpCallContext,
  McpListContext,
  McpTool,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import {
  EXECUTE_INDEX_BUDGET_CHARS,
  executeInstructions,
  indexEnd,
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
    private readonly mode: Pick<GeniroToolsModeService, 'mode'>,
    /** Every other tool, as the classic listing would offer it. */
    private readonly api: () => readonly McpTool[],
  ) {
    super();
  }

  protected isOffered(context: McpListContext): boolean {
    return (
      this.mode.mode === 'code' &&
      (offeredFunctions(this.api(), context).size > 0 ||
        this.codeMode.offeredCapabilities(context).length > 0)
    );
  }

  protected instructions(context: McpListContext): string {
    const capabilities = this.codeMode.offeredCapabilities(context);
    const functions = offeredFunctions(this.api(), context);
    const describe = (room: number): string =>
      executeInstructions(
        [
          apiIndex(functions, room),
          ...capabilities.flatMap((capability) =>
            [...capability.functions.values()].map(capabilityIndexLine),
          ),
        ]
          .filter((lines) => lines !== '')
          .join('\n'),
        capabilities,
        context,
        context.conversationId !== null,
      );
    const plain = describe(0);
    return describe(EXECUTE_INDEX_BUDGET_CHARS - indexEnd(plain));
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
