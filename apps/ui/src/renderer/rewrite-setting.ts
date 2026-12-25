import type { Settings } from '../shared/contracts';
import { reportRendererIssue } from './debug/report-ui-errors';

/** The setting lists several screens and devices add to. */
export type SettingsListKey = 'configProfiles' | 'fastActions' | 'runConfigs';

/** How many times a list that moved between its read and its write is read again. */
const ATTEMPTS = 5;

export type RememberedKey =
  | 'configDirs'
  | 'lastContextWindows'
  | 'lastEfforts'
  | 'lastModelParameters'
  | 'lastModels'
  | 'recentConfigDirs';

let writes: Promise<unknown> = Promise.resolve();

export function withEntry<K extends string, V>(
  record: Partial<Record<K, V>>,
  key: K,
  value: V | null,
): Partial<Record<K, V>> {
  const next = { ...record };
  if (value === null) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}

export function rememberSetting<K extends RememberedKey>(
  key: K,
  edit: (current: NonNullable<Settings[K]>) => NonNullable<Settings[K]>,
): void {
  writes = writes
    .then(async () => {
      const current = ((await window.geniro.getSettings())[key] ??
        {}) as NonNullable<Settings[K]>;
      await window.geniro.updateSettings({ [key]: edit(current) });
    })
    .catch((err: unknown) => {
      reportRendererIssue(`could not remember ${key}`, { error: String(err) });
    });
}

/**
 * Edits one list of settings.json as the file holds it now, never as a screen
 * last read it: main writes it only while the list is still the one `edit` was
 * given, and otherwise `edit` runs again on what stands there. Answers the list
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
    throw new Error('This list keeps changing elsewhere. Try again.');
  });
  writes = write.catch(() => undefined);
  return write;
}
