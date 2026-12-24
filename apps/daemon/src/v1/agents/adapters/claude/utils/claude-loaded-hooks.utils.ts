import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { asRecord, asString } from '../../../utils/json-util';
import type {
  HookSettingsFile,
  LoadedHooks,
  LoadedPlugin,
} from '../../adapter.types';
import {
  CLAUDE_ALLOW_MANAGED_HOOKS_ONLY_SETTING_KEY,
  CLAUDE_BUILTIN_PLUGIN_SUFFIX,
  CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY,
  CLAUDE_ENABLED_PLUGINS_KEY,
  CLAUDE_HOOKS_SETTING_KEY,
  CLAUDE_INSTALLED_PLUGINS_FILE,
  CLAUDE_INSTALLED_PLUGINS_KEY,
  CLAUDE_PLUGIN_HOOKS_FILE,
} from '../claude.const';
import { pluginSettingsFiles } from './claude-answering-plugins.utils';

type PluginPlace = Pick<LoadedPlugin, 'key' | 'installPath'>;

const HOOK_SETTING_KEYS = [
  CLAUDE_HOOKS_SETTING_KEY,
  CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY,
  CLAUDE_ALLOW_MANAGED_HOOKS_ONLY_SETTING_KEY,
];

/**
 * What one claude process was started with to run hooks from: its settings
 * files and its plugins, each with its hooks as they stood then. MEASURED on
 * 2.1.354 (2026-12-24): claude keeps running a plugin's hooks after a file
 * switches the plugin off or empties its hooks, and for some seconds those of
 * a settings file that dropped them or set `disableAllHooks`.
 *
 * The plugins `init` names win; until it names a list Geniro can read, every
 * plugin a settings file switched on before the process started counts.
 */
export class ClaudeLoadedHooks {
  private readonly settings: readonly HookSettingsFile[] | null;
  private plugins: readonly LoadedPlugin[] | null = null;

  constructor(
    files: readonly Omit<HookSettingsFile, 'settings'>[],
    cwd: string,
    profileDir: string,
  ) {
    this.settings = readHookSettings(files);
    this.plugins = this.withHooks(switchedOnPlugins(cwd, profileDir));
  }

  /** The hooks as of an `init` line, null when the settings could not be read. */
  asOf(init: unknown): LoadedHooks | null {
    const named = readLoadedPlugins(asRecord(init) ?? {});
    if (named !== null) {
      this.plugins = this.withHooks(named);
    }
    return this.settings && { settings: this.settings, plugins: this.plugins };
  }

  private withHooks(places: PluginPlace[] | null): LoadedPlugin[] | null {
    try {
      return (
        places?.map(
          (place) =>
            this.plugins?.find(
              (plugin) => plugin.installPath === place.installPath,
            ) ?? {
              ...place,
              hooks: readRecord(
                join(place.installPath, CLAUDE_PLUGIN_HOOKS_FILE),
              ),
            },
        ) ?? null
      );
    } catch {
      return null;
    }
  }
}

/** Each settings file's own words about hooks, and nothing else it holds; null when one cannot be read. */
function readHookSettings(
  files: readonly Omit<HookSettingsFile, 'settings'>[],
): HookSettingsFile[] | null {
  try {
    return files.flatMap(({ path, managed }) => {
      const settings = readRecord(path);
      return settings === null
        ? []
        : [
            {
              path,
              managed,
              settings: Object.fromEntries(
                HOOK_SETTING_KEYS.map((key) => [key, settings[key]]),
              ),
            },
          ];
    });
  } catch {
    return null;
  }
}

/**
 * The plugins `init` says its process loaded, the CLI's own built-in ones left
 * out; null when it names no list, or an entry Geniro cannot place, so that no
 * plugin's hooks are taken for switched off on half a reading.
 */
export function readLoadedPlugins(
  init: Record<string, unknown>,
): PluginPlace[] | null {
  const entries: unknown = init.plugins;
  if (!Array.isArray(entries)) {
    return null;
  }
  const plugins: PluginPlace[] = [];
  for (const entry of entries) {
    const plugin = asRecord(entry);
    const key = asString(plugin?.source);
    if (key?.endsWith(CLAUDE_BUILTIN_PLUGIN_SUFFIX)) {
      continue;
    }
    const installPath = asString(plugin?.path);
    if (key === null || installPath === null || !isAbsolute(installPath)) {
      return null;
    }
    plugins.push({ key, installPath });
  }
  return plugins;
}

/**
 * Every install of every plugin a settings file switches on, whatever another
 * file says; null when a file cannot be read or a plugin has no install record.
 */
function switchedOnPlugins(
  cwd: string,
  profileDir: string,
): PluginPlace[] | null {
  try {
    const keys = new Set(
      pluginSettingsFiles(cwd, profileDir).flatMap((file) =>
        Object.entries(
          asRecord(readRecord(file)?.[CLAUDE_ENABLED_PLUGINS_KEY]) ?? {},
        ).flatMap(([key, on]) => (on === false ? [] : [key])),
      ),
    );
    if (keys.size === 0) {
      return [];
    }
    const installed = asRecord(
      readRecord(join(profileDir, CLAUDE_INSTALLED_PLUGINS_FILE))?.[
        CLAUDE_INSTALLED_PLUGINS_KEY
      ],
    );
    const places: PluginPlace[] = [];
    for (const key of keys) {
      const installs: unknown = installed?.[key];
      const paths = (Array.isArray(installs) ? installs : []).map(
        (install: unknown) => asString(asRecord(install)?.installPath),
      );
      if (paths.length === 0) {
        return null;
      }
      for (const installPath of paths) {
        if (installPath === null) {
          return null;
        }
        places.push({ key, installPath });
      }
    }
    return places;
  } catch {
    return null;
  }
}

/** A JSON object from disk, null when the file is not there; throws when it cannot be read. */
function readRecord(path: string): Record<string, unknown> | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : null;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
  const record = asRecord(JSON.parse(text));
  if (record === null) {
    throw new Error(`${path} does not hold a JSON object`);
  }
  return record;
}
