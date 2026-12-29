import { SECTION_LABEL, type SettingsSection } from './settings-sections';

/**
 * One searchable setting. A row spreads {@link settingRow} into
 * `SettingsPanelRow`, so the search index, the screen and onboarding read one
 * text.
 */
export interface SettingDescriptor {
  readonly label: string;
  /** The group or inner page that holds it: a search result says it where the label alone could be any setting's. */
  readonly within?: string;
  /** One short line under the label, only where the label alone is not enough. */
  readonly description?: string;
  /** Behind a "?" after the label, only for what one line cannot say; paragraphs are separated by a blank line. */
  readonly help?: string;
  /** Onboarding's "Why?", for a setting it offers. */
  readonly why?: string;
  /** Other words the setting is looked for by, its former names first. */
  readonly words?: string;
  /** Left out of a paired device's screen, so left out of its search too. */
  readonly desktopOnly?: boolean;
  /** The address of the page that holds it, for one that lives outside Settings. */
  readonly address?: string;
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

export function settingRow(entry: CatalogEntry): {
  label: string;
  description: string | undefined;
  hint: string | undefined;
  settingId: string;
} {
  return {
    label: entry.label,
    description: entry.description,
    hint: entry.help,
    settingId: entry.id,
  };
}

/** The `data-setting-id` of an element several settings are found at. */
export function settingIds(...entries: readonly CatalogEntry[]): string {
  return entries.map((entry) => entry.id).join(' ');
}

const RANKED_TEXTS: readonly ((entry: CatalogEntry) => string | undefined)[] = [
  (entry) => entry.label,
  (entry) => entry.words,
  (entry) => [entry.description, entry.help, entry.why].join(' '),
];

/** Label matches first, then other names, then explanations, then every setting of a page called so; each in catalog order. */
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
  const found = new Set<CatalogEntry>();
  for (const textOf of RANKED_TEXTS) {
    for (const entry of shown) {
      if (textOf(entry)?.toLocaleLowerCase().includes(needle)) {
        found.add(entry);
      }
    }
  }
  for (const entry of shown) {
    if (SECTION_LABEL[entry.section].toLocaleLowerCase().startsWith(needle)) {
      found.add(entry);
    }
  }
  return [...found];
}
