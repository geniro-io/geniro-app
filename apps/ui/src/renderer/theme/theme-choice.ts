import type { Settings } from '../../shared/contracts';
import {
  THEME_PREFERENCES,
  type ThemePreference,
  themePreferenceLabel,
} from '../../shared/themes';
import { setThemePreference } from './apply-theme';

/** The theme picker's segments: the stored preference, under the words the mock uses. */
export const THEME_OPTIONS: readonly { id: ThemePreference; label: string }[] =
  THEME_PREFERENCES.map((id) => ({ id, label: themePreferenceLabel(id) }));

/**
 * Paint `next` at once and persist it; on a refused write paint `previous`
 * again and rethrow.
 *
 * Painted here as well as persisted: main re-applies the OS appearance when the
 * write lands, which repaints this page only for a theme the media query can
 * name. Rolled back on refusal because the page and the OS chrome would
 * otherwise disagree.
 */
export async function saveThemePreference(
  next: ThemePreference,
  previous: ThemePreference,
): Promise<Settings> {
  setThemePreference(next);
  try {
    return await window.geniro.updateSettings({ theme: next });
  } catch (err) {
    setThemePreference(previous);
    throw err;
  }
}
