import type {
  AppSettingsField,
  AppSettingsSnapshot,
} from '../../../app-settings/app-settings.types';
import { agentSettingsView } from '../../../app-settings/utils/app-settings-tokens';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { readSettingsArgs } from './read-settings.schema';

export function readReadSettingsArgs(
  args: Record<string, unknown>,
): ToolArgs<{ fields?: AppSettingsField[] }> {
  return readToolArgs(readSettingsArgs, args);
}

/**
 * The text `read_settings` answers with: the requested settings as the app holds
 * them, profile folders as tokens. With no copy yet, it says so and reads nothing.
 */
export function readSettingsAnswer(
  snapshot: AppSettingsSnapshot | null,
  fields: readonly AppSettingsField[] | undefined,
): { text: string; isError: boolean } {
  if (snapshot === null) {
    return {
      text: 'Unavailable: the app has not sent its settings to the daemon yet. Tell the user to open Settings, then ask again.',
      isError: true,
    };
  }
  const wanted =
    fields ?? ([...Object.keys(snapshot.settings)] as AppSettingsField[]);
  const view = agentSettingsView(snapshot.settings, wanted);
  return {
    text: `Settings as the app holds them (revision ${snapshot.revision}). Profile folders are tokens, not paths.\n${JSON.stringify(view, null, 2)}`,
    isError: false,
  };
}
