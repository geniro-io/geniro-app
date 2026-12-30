import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_COMMIT_ADDRESS_TEMPLATE } from '../shared/commit-identity';
import { LEGACY_COMMIT_ADDRESS_TEMPLATE } from '../shared/commit-trailers';

/**
 * One versioned rewrite of the raw `settings.json` object, applied before
 * `readSettings` validates and salvages it — the only point where a key the
 * schema no longer knows can still be read and carried over.
 *
 * The input may be a file a failed launch left behind, where the user has since
 * written some keys in the new shape: leave a key already in the new shape
 * alone, and never overwrite a target key that is already present.
 */
export interface SettingsMigration {
  /** Strictly increasing from 1; the file's `settingsVersion` after this step. */
  version: number;
  /** `settings-NNNN-kebab-name`; names its backup folder. */
  id: string;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

const LEGACY_TEAM_TARGET = 'wf:';
const TEAM_TARGET = 'team:';

function teamTarget(value: unknown): unknown {
  return typeof value === 'string' && value.startsWith(LEGACY_TEAM_TARGET)
    ? `${TEAM_TARGET}${value.slice(LEGACY_TEAM_TARGET.length)}`
    : value;
}

/** A composer target names a library team `team:<slug>`, no longer `wf:<slug>`. */
const teamTargets: SettingsMigration = {
  version: 1,
  id: 'settings-0001-team-targets',
  migrate(raw) {
    const next = { ...raw };
    if ('lastChatTarget' in raw) {
      next.lastChatTarget = teamTarget(raw.lastChatTarget);
    }
    if (Array.isArray(raw.runConfigs)) {
      next.runConfigs = raw.runConfigs.map((config: unknown) =>
        typeof config === 'object' && config !== null && !Array.isArray(config)
          ? {
              ...config,
              target: teamTarget((config as { target?: unknown }).target),
            }
          : config,
      );
    }
    return next;
  },
};

const NUMBERED_ONBOARDING_STEPS: Readonly<Record<number, string>> = {
  0: 'intro',
  1: 'agents',
  2: 'profiles',
  3: 'start',
};

/**
 * A saved onboarding step is named, no longer numbered; and a file without
 * `remoteAccessEnabled` keeps the old default, on, now that a new install
 * starts with it off.
 */
const onboardingStepIds: SettingsMigration = {
  version: 2,
  id: 'settings-0002-onboarding-step-ids',
  migrate(raw) {
    const next = { ...raw };
    const progress = raw.onboardingProgress;
    if (
      typeof progress === 'object' &&
      progress !== null &&
      !Array.isArray(progress)
    ) {
      const { step } = progress as { step?: unknown };
      if (typeof step === 'number' && step in NUMBERED_ONBOARDING_STEPS) {
        next.onboardingProgress = {
          ...progress,
          step: NUMBERED_ONBOARDING_STEPS[step],
        };
      }
    }
    if (!('remoteAccessEnabled' in raw)) {
      next.remoteAccessEnabled = true;
    }
    return next;
  },
};

/**
 * The code-mode bridges are on, whatever the file held: before this step no
 * control could set them, so a stored `false` is the old default written back,
 * not a choice.
 */
const codeModeBridgesOn: SettingsMigration = {
  version: 3,
  id: 'settings-0003-code-mode-bridges-on',
  migrate(raw) {
    const held = raw.codeModeBridges;
    const kept =
      typeof held === 'object' && held !== null && !Array.isArray(held)
        ? held
        : {};
    return { ...raw, codeModeBridges: { ...kept, files: true, shell: true } };
  },
};

/**
 * The edits bridge is on, whatever the file held: it shipped off, and a stored
 * `false` is that default, not a choice.
 */
const codeModeEditsOn: SettingsMigration = {
  version: 4,
  id: 'settings-0004-code-mode-edits-on',
  migrate(raw) {
    const held = raw.codeModeBridges;
    const kept =
      typeof held === 'object' && held !== null && !Array.isArray(held)
        ? held
        : {};
    return { ...raw, codeModeBridges: { ...kept, edits: true } };
  },
};

const REMOVED_ONBOARDING_STEPS: ReadonlySet<unknown> = new Set([
  'intro',
  'tour',
  'profiles',
]);

/** Setup has three steps: one saved on a step that is gone opens on the first, with what was chosen. */
const threeOnboardingSteps: SettingsMigration = {
  version: 5,
  id: 'settings-0005-three-onboarding-steps',
  migrate(raw) {
    const progress = raw.onboardingProgress;
    return typeof progress === 'object' &&
      progress !== null &&
      !Array.isArray(progress) &&
      REMOVED_ONBOARDING_STEPS.has((progress as { step?: unknown }).step)
      ? { ...raw, onboardingProgress: { ...progress, step: 'agents' } }
      : raw;
  },
};

/**
 * A stored address template that is exactly the earlier default follows the
 * default to its new domain: every write of the settings stores the whole
 * object, so it is there without the user having chosen it.
 */
const commitAddressDomain: SettingsMigration = {
  version: 6,
  id: 'settings-0006-commit-address-domain',
  migrate(raw) {
    const held = raw.commitAttribution;
    return typeof held === 'object' &&
      held !== null &&
      !Array.isArray(held) &&
      (held as { addressTemplate?: unknown }).addressTemplate ===
        LEGACY_COMMIT_ADDRESS_TEMPLATE
      ? {
          ...raw,
          commitAttribution: {
            ...held,
            addressTemplate: DEFAULT_COMMIT_ADDRESS_TEMPLATE,
          },
        }
      : raw;
  },
};

/** Every settings migration, in order. Append only. */
export const SETTINGS_MIGRATIONS: readonly SettingsMigration[] = [
  teamTargets,
  onboardingStepIds,
  codeModeBridgesOn,
  codeModeEditsOn,
  threeOnboardingSteps,
  commitAddressDomain,
];

/** The `settingsVersion` this build writes. */
export const SETTINGS_VERSION = latestVersion(SETTINGS_MIGRATIONS);

/**
 * `<userData>/` folder for copies of files a migration rewrote.
 *
 * TWIN: the daemon's `MIGRATION_BACKUPS_DIR` in
 * `apps/daemon/src/v1/migrations/migrations.types.ts`, which files the folder
 * under Settings → Storage.
 */
export const SETTINGS_BACKUPS_DIR = 'backups';

export interface SettingsMigrationResult {
  from: number;
  to: number;
  /** The copy of the file as it stood before the first step. */
  backup: string;
}

function latestVersion(migrations: readonly SettingsMigration[]): number {
  let version = 0;
  for (const migration of migrations) {
    if (!Number.isInteger(migration.version) || migration.version <= version) {
      throw new Error(
        `settings migration ${migration.id} has version ${migration.version}, not above ${version}`,
      );
    }
    version = migration.version;
  }
  return version;
}

/** A stored `settingsVersion`, or 0 for a file that predates versioning. */
export function storedSettingsVersion(raw: Record<string, unknown>): number {
  const { settingsVersion } = raw;
  return typeof settingsVersion === 'number' &&
    Number.isInteger(settingsVersion) &&
    settingsVersion >= 0
    ? settingsVersion
    : 0;
}

/**
 * `raw` with every step above its stored version applied in memory: what
 * `readSettings` reads while the file still waits for a launch to migrate it,
 * so a later write carries every value over in its new shape. A step that
 * throws leaves the object as the steps before it left it.
 */
export function withPendingMigrations(
  raw: Record<string, unknown>,
  migrations: readonly SettingsMigration[] = SETTINGS_MIGRATIONS,
): Record<string, unknown> {
  const from = storedSettingsVersion(raw);
  let next = raw;
  for (const migration of migrations) {
    if (migration.version <= from) {
      continue;
    }
    try {
      next = migration.migrate(next);
    } catch {
      return next;
    }
  }
  return next;
}

/**
 * Bring `<userData>/settings.json` up to {@link SETTINGS_VERSION}, backing the
 * file up first. Null when there was nothing to do: no file, a file that is not
 * a JSON object (left for `readSettings`, which preserves it), or one already
 * current or newer.
 */
export function migrateSettingsFile(
  userDataDir: string,
  migrations: readonly SettingsMigration[] = SETTINGS_MIGRATIONS,
  now: Date = new Date(),
): SettingsMigrationResult | null {
  const target = latestVersion(migrations);
  const path = join(userDataDir, 'settings.json');
  if (!existsSync(path)) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const from = storedSettingsVersion(raw as Record<string, unknown>);
  const pending = migrations.filter((migration) => migration.version > from);
  const first = pending[0];
  if (first === undefined) {
    return null;
  }

  const folder = join(
    userDataDir,
    SETTINGS_BACKUPS_DIR,
    `${first.id}-${now.toISOString().replaceAll(':', '-')}`,
  );
  mkdirSync(folder, { recursive: true });
  const backup = join(folder, 'settings.json');
  copyFileSync(path, backup);

  let next = { ...(raw as Record<string, unknown>) };
  for (const migration of pending) {
    next = migration.migrate(next);
  }
  next.settingsVersion = target;
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  renameSync(tmp, path);
  return { from, to: target, backup };
}
