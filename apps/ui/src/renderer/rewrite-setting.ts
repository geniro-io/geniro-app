import type { Settings } from '../shared/contracts';

/** The settings several screens and devices edit a part of. */
export type SettingsListKey =
  'agentOptions' | 'configProfiles' | 'fastActions' | 'runConfigs';

/** How many times a list that moved between its read and its write is read again. */
const ATTEMPTS = 5;

let writes: Promise<unknown> = Promise.resolve();

/**
 * Edits one setting of settings.json as the file holds it now, never as a screen
 * last read it: main writes it only while it is still the one `edit` was
 * given, and otherwise `edit` runs again on what stands there. Answers the value
 * written. One write at a time across this window.
 */
export function rewriteSetting<K extends SettingsListKey>(
  key: K,
  edit: (current: Settings[K]) => Settings[K],
): Promise<Settings[K]> {
  const write = writes.then(async (): Promise<Settings[K]> => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const current = (await window.geniro.getSettings())[key];
      const next = edit(current);
      const result = await window.geniro.applySettingsChange({
        patch: { [key]: next },
        expected: { [key]: current },
      });
      if (result.ok) {
        return next;
      }
      if (result.reason !== 'changed') {
        throw new Error(result.message);
      }
    }
    throw new Error('This setting keeps changing elsewhere. Try again.');
  });
  writes = write.catch(() => undefined);
  return write;
}
