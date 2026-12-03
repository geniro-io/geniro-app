import type { SettingsSection } from './settings-sections';

/**
 * One searchable setting: the label, description and hint its row draws. A row
 * spreads {@link settingRow} into `SettingsPanelRow`, so the search index, the
 * screen and onboarding read one text.
 */
export interface SettingDescriptor {
  readonly label: string;
  /** One line under the label: what the setting does. */
  readonly description?: string;
  /** Paragraphs are separated by a blank line. */
  readonly hint: string;
  /** Left out of a paired device's screen, so left out of its search too. */
  readonly desktopOnly?: boolean;
}

export interface CatalogEntry extends SettingDescriptor {
  readonly id: string;
  readonly section: SettingsSection;
}

export function defineSettings<K extends string>(
  section: SettingsSection,
  rows: Record<K, SettingDescriptor>,
): Record<K, CatalogEntry> {
  const entries = {} as Record<K, CatalogEntry>;
  for (const key of Object.keys(rows) as K[]) {
    entries[key] = { ...rows[key], id: `${section}.${key}`, section };
  }
  return entries;
}

/** The row's catalog line, then the line its current state adds. */
export function rowDescription(
  entry: CatalogEntry,
  stateLine?: string | null,
): string {
  return [entry.description, stateLine].filter(Boolean).join(' ');
}

export function settingRow(entry: CatalogEntry): {
  label: string;
  hint: string;
  settingId: string;
} {
  return { label: entry.label, hint: entry.hint, settingId: entry.id };
}

/** Label matches first, then hint matches; each in catalog order. */
export function searchSettings(
  entries: readonly CatalogEntry[],
  query: string,
  remote: boolean,
): CatalogEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === '') {
    return [];
  }
  const shown = entries.filter((entry) => !(remote && entry.desktopOnly));
  const inLabel = shown.filter((entry) =>
    entry.label.toLocaleLowerCase().includes(needle),
  );
  const inHint = shown.filter(
    (entry) =>
      !inLabel.includes(entry) &&
      entry.hint.toLocaleLowerCase().includes(needle),
  );
  return [...inLabel, ...inHint];
}
