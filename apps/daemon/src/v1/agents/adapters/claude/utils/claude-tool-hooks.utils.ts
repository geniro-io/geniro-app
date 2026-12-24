import { isAbsolute } from 'node:path';

import { asRecord, asString } from '../../../utils/json-util';
import type { LoadedPlugin, ScriptHook } from '../../adapter.types';
import {
  CLAUDE_ALLOW_MANAGED_HOOKS_ONLY_SETTING_KEY,
  CLAUDE_BUILTIN_PLUGIN_SUFFIX,
  CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY,
  CLAUDE_HOOK_DEFAULT_TIMEOUT_SECONDS,
  CLAUDE_HOOKS_SETTING_KEY,
  CLAUDE_INSTALLED_PLUGINS_KEY,
  CLAUDE_PLUGIN_ROOT_ENV,
  CLAUDE_PRE_TOOL_USE_EVENT,
} from '../claude.const';
import type { ClaudeSettingsFile } from './claude-permission-rules.utils';
import { enabledPluginKeys } from './claude-plugin-mcp.utils';

/** A plugin whose hooks run, with the parsed `hooks/hooks.json` of its install folder. */
export interface ClaudePluginHooks extends LoadedPlugin {
  file: Record<string, unknown> | null;
}

export type ClaudeHookingPolicy = 'none' | 'managed' | 'all';

const ANY_MATCHER = '*';

export function hookingPolicyOf(
  files: ClaudeSettingsFile[],
): ClaudeHookingPolicy {
  if (
    files.some(
      (file) => file.settings[CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY] === true,
    )
  ) {
    return 'none';
  }
  if (
    files.some(
      (file) =>
        file.managed &&
        file.settings[CLAUDE_ALLOW_MANAGED_HOOKS_ONLY_SETTING_KEY] === true,
    )
  ) {
    return 'managed';
  }
  return 'all';
}

export function enabledPluginKeysOf(files: ClaudeSettingsFile[]): string[] {
  return [
    ...new Set(files.flatMap((file) => enabledPluginKeys(file.settings))),
  ];
}

export function pluginInstallsOf(
  keys: string[],
  installed: Record<string, unknown>,
): LoadedPlugin[] {
  const plugins = asRecord(installed[CLAUDE_INSTALLED_PLUGINS_KEY]) ?? {};
  return keys.flatMap((key) => {
    const installs: unknown = plugins[key];
    if (!Array.isArray(installs)) {
      return [];
    }
    const installPath = asRecord(installs[0])?.installPath;
    return typeof installPath === 'string' ? [{ key, installPath }] : [];
  });
}

/**
 * The plugins `init` says its process loaded, the CLI's own built-in ones left
 * out; null when it names no list, or an entry Geniro cannot place, so that no
 * plugin's hooks are taken for switched off on half a reading.
 */
export function readLoadedPlugins(
  init: Record<string, unknown>,
): LoadedPlugin[] | null {
  const entries: unknown = init.plugins;
  if (!Array.isArray(entries)) {
    return null;
  }
  const plugins: LoadedPlugin[] = [];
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

/** The PreToolUse hooks Claude Code runs before its tool `toolName`, in the order it runs them. */
export function toolHooksOf(
  files: ClaudeSettingsFile[],
  plugins: ClaudePluginHooks[],
  toolName: string,
): ScriptHook[] {
  const policy = hookingPolicyOf(files);
  if (policy === 'none') {
    return [];
  }
  const sources =
    policy === 'managed' ? files.filter((file) => file.managed) : files;
  const settingsHooks = sources.flatMap((file) =>
    toolHooksIn(
      file.settings[CLAUDE_HOOKS_SETTING_KEY],
      file.path,
      {},
      toolName,
    ),
  );
  if (policy === 'managed') {
    return settingsHooks;
  }
  const pluginHooks = plugins.flatMap((plugin) =>
    toolHooksIn(
      plugin.file?.[CLAUDE_HOOKS_SETTING_KEY],
      `plugin ${plugin.key}`,
      { [CLAUDE_PLUGIN_ROOT_ENV]: plugin.installPath },
      toolName,
    ),
  );
  return [...settingsHooks, ...pluginHooks];
}

function toolHooksIn(
  hooks: unknown,
  source: string,
  env: Record<string, string>,
  toolName: string,
): ScriptHook[] {
  const events: unknown = asRecord(hooks)?.[CLAUDE_PRE_TOOL_USE_EVENT];
  if (!Array.isArray(events)) {
    return [];
  }
  return events.flatMap((entry: unknown): ScriptHook[] => {
    const group = asRecord(entry);
    if (group === null || !matcherMatches(group.matcher, toolName)) {
      return [];
    }
    const commands: unknown = group.hooks;
    if (!Array.isArray(commands)) {
      return [];
    }
    return commands.flatMap((hook: unknown): ScriptHook[] => {
      const record = asRecord(hook);
      if (record === null) {
        return [];
      }
      if (record.type !== 'command') {
        throw new Error(
          `${source} runs a ${String(record.type)} hook before ${toolName} calls, which Geniro cannot run`,
        );
      }
      if (typeof record.command !== 'string' || record.command === '') {
        return [];
      }
      return [
        {
          command: record.command,
          timeoutMs: timeoutMsOf(record.timeout),
          env,
          source,
          toolName,
        },
      ];
    });
  });
}

function matcherMatches(matcher: unknown, toolName: string): boolean {
  if (matcher === undefined || matcher === '' || matcher === ANY_MATCHER) {
    return true;
  }
  if (typeof matcher !== 'string') {
    return false;
  }
  try {
    return new RegExp(`^(?:${matcher})$`).test(toolName);
  } catch {
    return false;
  }
}

function timeoutMsOf(timeout: unknown): number {
  const seconds =
    typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
      ? timeout
      : CLAUDE_HOOK_DEFAULT_TIMEOUT_SECONDS;
  return seconds * 1000;
}
