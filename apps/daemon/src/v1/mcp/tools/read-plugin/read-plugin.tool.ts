import { Logger } from '@nestjs/common';

import { HOST_READ_PLUGIN_TOOL } from '../../../agents/chat.types';
import type { PluginProposalBroker } from '../../../agents/services/plugin-proposal.broker';
import type { PluginProposalService } from '../../../plugins/services/plugin-proposal.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { readPluginInstructions } from './read-plugin.instructions';
import {
  pluginCopyText,
  pluginListText,
  readReadPluginArgs,
} from './read-plugin.reader';
import { readPluginSchema } from './read-plugin.schema';

/**
 * `read_plugin` — a copy of a plugin's files for an agent to change, offered
 * where `save_plugin` is. The plugin itself is never touched, and only one this
 * chat shows is named or copied.
 */
export class ReadPluginTool extends BaseMcpTool {
  readonly name = HOST_READ_PLUGIN_TOOL;
  private readonly logger = new Logger(ReadPluginTool.name);

  constructor(
    private readonly cards: PluginProposalBroker,
    private readonly proposals: PluginProposalService,
  ) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.cards.canPropose(runId, memberId, conversationId);
  }

  protected instructions(): string {
    return readPluginInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return readPluginSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId } = context;
    const read = readReadPluginArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    if (!this.isOffered(context)) {
      return this.text(
        'Not read: plugins are read from a chat, or by the lead of a team run in its own conversation.',
        true,
      );
    }
    try {
      const { slug } = read.query;
      if (slug === undefined) {
        return this.text(
          pluginListText(await this.proposals.listFor(runId, memberId)),
        );
      }
      const copy = await this.proposals.copyFor(runId, slug, memberId);
      return copy === null
        ? this.text(
            `Not read: this chat shows no plugin ${slug}. Call read_plugin without a slug to list the ones it shows.`,
            true,
          )
        : this.text(pluginCopyText(copy));
    } catch (error) {
      this.logger.error(
        `run ${runId} could not read a plugin: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro(`${this.name} failed internally.`);
    }
  }
}
