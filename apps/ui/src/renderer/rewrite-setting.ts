import type { RememberedPickKey, Settings } from '../shared/contracts';

/** The setting lists several screens and devices add to. */
export type SettingsListKey = 'configProfiles' | 'fastActions' | 'runConfigs';

/** How many times a value that moved between its read and its write is read again. */
const ATTEMPTS = 5;

let writes: Promise<unknown> = Promise.resolve();

/**
 * Edits one setting of settings.json as the file holds it now, never as a
 * screen last read it: main writes it only while the value is still the one
 * `edit` was given, and otherwise `edit` runs again on what stands there.
 * Answers the value written; an `edit` that returns what it was given writes
 * nothing. One write at a time across this window.
 */
export function rewriteSetting<K extends SettingsListKey | RememberedPickKey>(
  key: K,
  edit: (current: Settings[K]) => Settings[K],
): Promise<Settings[K]> {
  const write = writes.then(async (): Promise<Settings[K]> => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const current = (await window.geniro.getSettings())[key];
      const next = edit(current);
      if (next === current) {
        return next;
      }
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
