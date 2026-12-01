import { HOST_SAVE_SETTINGS_TOOL } from '../../../agents/chat.types';
import type { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import type { ResourceCardService } from '../../../agents/services/resource-card.service';
import type { SettingsPatchInput } from '../../../app-settings/app-settings.types';
import type { McpListContext, ToolArgs } from '../../mcp.types';
import { ResourceCardTool } from '../resource-card-tool';
import { readSaveSettingsArgs } from './save-settings.reader';
import { saveSettingsInstructions } from './save-settings.instructions';
import { saveSettingsSchema } from './save-settings.schema';

/**
 * `save_settings` — a change to the app's settings, through one card the user
 * presses. The card is the gate in every approval mode; the app writes it.
 */
export class SaveSettingsTool extends ResourceCardTool<SettingsPatchInput> {
  readonly name = HOST_SAVE_SETTINGS_TOOL;

  constructor(cards: ResourceCardBroker, resources: ResourceCardService) {
    super(cards, resources);
  }

  protected readArgs(
    args: Record<string, unknown>,
  ): ToolArgs<SettingsPatchInput> {
    return readSaveSettingsArgs(args);
  }

  protected instructions(context: McpListContext): string {
    return saveSettingsInstructions(this.answersAtOnce(context));
  }

  protected inputSchema(): Record<string, unknown> {
    return saveSettingsSchema();
  }
}
