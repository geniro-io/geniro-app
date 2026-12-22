import { HOST_READ_SETTINGS_TOOL } from '../../../agents/chat.types';
import type { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import type { AppSettingsSnapshotService } from '../../../app-settings/services/app-settings-snapshot.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { readSettingsInstructions } from './read-settings.instructions';
import {
  readReadSettingsArgs,
  readSettingsAnswer,
} from './read-settings.reader';
import { readSettingsSchema } from './read-settings.schema';

/**
 * `read_settings` — the app's settings as the daemon holds its copy, offered
 * wherever a settings card can be raised (a chat, a team's lead). It writes
 * nothing; `save_settings` is the way to change one.
 */
export class ReadSettingsTool extends BaseMcpTool {
  readonly name = HOST_READ_SETTINGS_TOOL;

  constructor(
    private readonly cards: ResourceCardBroker,
    private readonly snapshots: AppSettingsSnapshotService,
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
    return readSettingsInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return readSettingsSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    if (!this.isOffered(context)) {
      return this.text(
        'Nothing read: this tool is offered in a chat, or to the lead of a team run in its own conversation, and no such turn is running here.',
        true,
      );
    }
    const read = readReadSettingsArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = readSettingsAnswer(this.snapshots.read(), read.query.fields);
    return answer.isError
      ? this.text(answer.text, true)
      : this.noteThenJson(answer.text);
  }
}
