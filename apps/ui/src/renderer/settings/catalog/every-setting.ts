import { type CatalogEntry, defineSettings } from '../settings-catalog';
import { ACCESS_KEYS_SETTINGS } from './access-keys';
import { AGENTS_SETTINGS } from './agents';
import { CHANGELOG_SETTINGS } from './changelog';
import { CODE_ACCOUNTS_SETTINGS } from './code-accounts';
import { FAST_ACTIONS_SETTINGS } from './fast-actions';
import { GENERAL_SETTINGS } from './general';
import { GIT_COMMITS_SETTINGS } from './git-commits';
import { INSTRUCTIONS_SETTINGS } from './instructions';
import { KNOWLEDGE_SETTINGS } from './knowledge';
import { MACHINES_SETTINGS } from './machines';
import { MEMORY_SETTINGS } from './memory';
import { NOTIFICATIONS_SETTINGS } from './notifications';
import { PLUGINS_SETTINGS } from './plugins';
import { REMOTE_ACCESS_SETTINGS } from './remote-access';
import { SEARCH_SETTINGS } from './search';
import { SHARING_SETTINGS } from './sharing';
import { STORAGE_SETTINGS } from './storage';
import { SYSTEM_ANALYSIS_SETTINGS } from './system-analysis';
import { USAGE_SETTINGS } from './usage';
import { VOICE_SETTINGS } from './voice';

/** What was once a section of Settings and is a page of its own now. */
const ELSEWHERE = defineSettings('agents', {
  connections: {
    label: 'Connections',
    words: 'mcp servers tools services keys sign in',
    address: '#/mcp',
  },
});

const BY_SECTION: readonly Readonly<Record<string, CatalogEntry>>[] = [
  GENERAL_SETTINGS,
  NOTIFICATIONS_SETTINGS,
  VOICE_SETTINGS,
  USAGE_SETTINGS,
  STORAGE_SETTINGS,
  SYSTEM_ANALYSIS_SETTINGS,
  CHANGELOG_SETTINGS,
  AGENTS_SETTINGS,
  CODE_ACCOUNTS_SETTINGS,
  INSTRUCTIONS_SETTINGS,
  FAST_ACTIONS_SETTINGS,
  PLUGINS_SETTINGS,
  GIT_COMMITS_SETTINGS,
  MEMORY_SETTINGS,
  KNOWLEDGE_SETTINGS,
  SEARCH_SETTINGS,
  REMOTE_ACCESS_SETTINGS,
  MACHINES_SETTINGS,
  ACCESS_KEYS_SETTINGS,
  SHARING_SETTINGS,
  ELSEWHERE,
];

/** Every searchable setting, in the order the sections are listed. */
export const SETTINGS_CATALOG: readonly CatalogEntry[] = BY_SECTION.flatMap(
  (section) => Object.values(section),
);
