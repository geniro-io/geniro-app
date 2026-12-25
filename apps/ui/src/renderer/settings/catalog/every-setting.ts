import { MCP_REGISTRY_VISIBLE } from '../mcp-registry-visible';
import type { CatalogEntry } from '../settings-catalog';
import { AGENTS_SETTINGS } from './agents';
import { CHANGELOG_SETTINGS } from './changelog';
import { FAST_ACTIONS_SETTINGS } from './fast-actions';
import { GENERAL_SETTINGS } from './general';
import { GIT_COMMITS_SETTINGS } from './git-commits';
import { INSTRUCTIONS_SETTINGS } from './instructions';
import { KNOWLEDGE_SETTINGS } from './knowledge';
import { MCP_SETTINGS } from './mcp';
import { MEMORY_SETTINGS } from './memory';
import { PLUGINS_SETTINGS } from './plugins';
import { REMOTE_ACCESS_SETTINGS } from './remote-access';
import { SEARCH_SETTINGS } from './search';
import { SHARING_SETTINGS } from './sharing';
import { STORAGE_SETTINGS } from './storage';
import { SYSTEM_ANALYSIS_SETTINGS } from './system-analysis';
import { VOICE_SETTINGS } from './voice';

const BY_SECTION: readonly Readonly<Record<string, CatalogEntry>>[] = [
  AGENTS_SETTINGS,
  INSTRUCTIONS_SETTINGS,
  FAST_ACTIONS_SETTINGS,
  PLUGINS_SETTINGS,
  ...(MCP_REGISTRY_VISIBLE ? [MCP_SETTINGS] : []),
  GIT_COMMITS_SETTINGS,
  MEMORY_SETTINGS,
  KNOWLEDGE_SETTINGS,
  SEARCH_SETTINGS,
  REMOTE_ACCESS_SETTINGS,
  SHARING_SETTINGS,
  GENERAL_SETTINGS,
  VOICE_SETTINGS,
  SYSTEM_ANALYSIS_SETTINGS,
  STORAGE_SETTINGS,
  CHANGELOG_SETTINGS,
];

/** Every searchable setting, in the order the sections are listed. */
export const SETTINGS_CATALOG: readonly CatalogEntry[] = BY_SECTION.flatMap(
  (section) => Object.values(section),
);
