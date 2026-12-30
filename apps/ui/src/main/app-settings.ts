import { createHash } from 'node:crypto';

import type { Settings } from '../shared/contracts';

/**
 * The settings an agent may read and change through a card (`read_settings`,
 * `save_settings`), and the copy of them the daemon holds. Adding a field here
 * adds it to the daemon's copy and to what a card may patch.
 */
export const APP_SETTINGS_MASK = {
  runConfigs: true,
  fastActions: true,
  configProfiles: true,
  customInstructions: true,
  replyLanguage: true,
  theme: true,
  commandCenterInstructions: true,
  memory: true,
  knowledge: true,
  lessons: true,
  keptSessionIdleMinutes: true,
  keptSessionLimit: true,
  agentsAtOnce: true,
  semanticSearch: true,
  commitAttribution: true,
} as const satisfies Partial<Record<keyof Settings, true>>;

export type AppSettingsField = keyof typeof APP_SETTINGS_MASK;

export const APP_SETTINGS_FIELDS = Object.keys(
  APP_SETTINGS_MASK,
) as AppSettingsField[];

export type AppSettingsValues = Pick<Settings, AppSettingsField>;

/**
 * Settings the phone may not set (the remote `updateSettings` policy, `ipc.ts`).
 * A card's Apply refuses them remotely by the same list.
 */
export const REMOTE_REFUSED_SETTINGS_KEYS = [
  'cliPaths',
  'daemonInspect',
  'lessons',
  'machineFiles',
  'machines',
  'mcpMigrationDismissed',
  'mcpMigrationOffered',
  'memoryAutoForgetAfterDays',
  'memoryRemoveNotUseful',
  'practice',
  'resourceAlerts',
  'semanticSearch',
  'sharing',
  'suggestedReplies',
  'toolCallLogRetentionDays',
  'unendedSignIns',
  'updateChannel',
  'voiceInput',
] as const;

export interface AppSettingsSnapshot {
  revision: string;
  settings: AppSettingsValues;
}

export function appSettingsOf(settings: Settings): AppSettingsValues {
  return Object.fromEntries(
    APP_SETTINGS_FIELDS.map((field) => [field, settings[field]]),
  ) as AppSettingsValues;
}

export function appSettingsSnapshotOf(settings: Settings): AppSettingsSnapshot {
  const values = appSettingsOf(settings);
  return {
    revision: createHash('sha256')
      .update(canonicalJson(values))
      .digest('hex')
      .slice(0, 16),
    settings: values,
  };
}

/** The remote-refused keys a patch names, in the order of `REMOTE_REFUSED_SETTINGS_KEYS`. */
export function refusedRemoteSettingsKeys(
  patch: Record<string, unknown>,
): string[] {
  return REMOTE_REFUSED_SETTINGS_KEYS.filter((key) => patch[key] !== undefined);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
