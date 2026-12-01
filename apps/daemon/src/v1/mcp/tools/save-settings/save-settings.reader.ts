import {
  type SettingsPatchInput,
  SettingsPatchInputSchema,
} from '../../../app-settings/app-settings.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

export function readSaveSettingsArgs(
  args: Record<string, unknown>,
): ToolArgs<SettingsPatchInput> {
  const read = readToolArgs(SettingsPatchInputSchema, args);
  if (!read.ok) {
    return read;
  }
  if (Object.keys(read.query).length === 0) {
    return { ok: false, error: 'name at least one setting to change' };
  }
  return read;
}
