import { HOST_PLUGIN_ITEM_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { PluginItemsService } from '../../../plugins/services/plugin-items.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { pluginItemInstructions } from './plugin-item.instructions';
import { pluginItemResultText, readPluginItemArgs } from './plugin-item.reader';
import { pluginItemSchema } from './plugin-item.schema';

/**
 * `plugin_item` — offered only to the command center's manager. `tools/call`
 * skips `isOffered`, so any other run is refused from its row.
 */
export class PluginItemTool extends BaseMcpTool {
  readonly name = HOST_PLUGIN_ITEM_TOOL;

  constructor(
    private readonly managers: CommandCenterBroker,
    private readonly items: Pick<PluginItemsService, 'forManager'>,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canManage(runId, memberId);
  }

  protected instructions(): string {
    return pluginItemInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return pluginItemSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readPluginItemArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    return this.text(
      pluginItemResultText(await this.items.forManager(runId, read.query)),
    );
  }
}
