import type { CatalogEntry } from '../settings-catalog';
import { AGENTS_SETTINGS } from './agents';
import { INSTRUCTIONS_SETTINGS } from './instructions';
import { FAST_ACTIONS_SETTINGS } from './fast-actions';
import { PLUGINS_SETTINGS } from './plugins';
import { MEMORY_SETTINGS } from './memory';
import { KNOWLEDGE_SETTINGS } from './knowledge';
import { SEARCH_SETTINGS } from './search';
import { REMOTE_ACCESS_SETTINGS } from './remote-access';
import { SHARING_SETTINGS } from './sharing';
import { GENERAL_SETTINGS } from './general';
import { SYSTEM_ANALYSIS_SETTINGS } from './system-analysis';
import { STORAGE_SETTINGS } from './storage';
import { CHANGELOG_SETTINGS } from './changelog';

const BY_SECTION: readonly Readonly<Record<string, CatalogEntry>>[] = [
  AGENTS_SETTINGS,
  INSTRUCTIONS_SETTINGS,
  FAST_ACTIONS_SETTINGS,
  PLUGINS_SETTINGS,
  MEMORY_SETTINGS,
  KNOWLEDGE_SETTINGS,
  SEARCH_SETTINGS,
  REMOTE_ACCESS_SETTINGS,
  SHARING_SETTINGS,
  GENERAL_SETTINGS,
  SYSTEM_ANALYSIS_SETTINGS,
  STORAGE_SETTINGS,
  CHANGELOG_SETTINGS,
];

/** Every searchable setting, in the order the sections are listed. */
export const SETTINGS_CATALOG: readonly CatalogEntry[] = BY_SECTION.flatMap(
  (section) => Object.values(section),
);
