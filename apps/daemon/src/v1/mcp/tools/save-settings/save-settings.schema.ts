import { SettingsPatchInputSchema } from '../../../app-settings/app-settings.types';
import { toolInputSchema } from '../tool-args';

export function saveSettingsSchema(): Record<string, unknown> {
  return toolInputSchema(SettingsPatchInputSchema);
}
