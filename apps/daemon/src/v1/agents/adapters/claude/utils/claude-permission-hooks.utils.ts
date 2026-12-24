import {
  constants,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { asRecord } from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';
import {
  CLAUDE_ANSWERING_HOOK_KEPT_CAPTION,
  CLAUDE_ANSWERING_HOOK_KEPT_MESSAGE,
  CLAUDE_ANSWERING_HOOK_OFF_CAPTION,
  CLAUDE_ANSWERING_HOOK_OFF_MESSAGE,
  CLAUDE_ANSWERING_HOOK_SECONDS,
  CLAUDE_ENABLED_PLUGINS_KEY,
  CLAUDE_HOOKS_SETTING_KEY,
  CLAUDE_INLINE_PLUGIN_SUFFIX,
  CLAUDE_INSTALLED_PLUGINS_FILE,
  CLAUDE_INSTALLED_PLUGINS_KEY,
  CLAUDE_KNOWN_MARKETPLACES_FILE,
  CLAUDE_MANAGED_SETTINGS_FILE,
  CLAUDE_MARKETPLACE_MANIFEST_FILE,
  CLAUDE_PERMISSION_REQUEST_EVENT,
  CLAUDE_PLUGIN_COPY_MAX_ENTRIES,
  CLAUDE_PLUGIN_COPY_PREFIX,
  CLAUDE_PLUGIN_COPY_SKIPPED_NAMES,
  CLAUDE_PLUGIN_DATA_ENV,
  CLAUDE_PLUGIN_HOOKS_FILE,
  CLAUDE_PLUGIN_MANIFEST_FILE,
  CLAUDE_PROFILE_SETTINGS_FILE,
  CLAUDE_PROJECT_MCP_FILE,
  CLAUDE_PROJECT_SETTINGS_FILES,
} from '../claude.const';
import type { ClaudeSettingsFile } from './claude-permission-rules.utils';
import { hookingPolicyOf } from './claude-tool-hooks.utils';

/** An enabled plugin with a `PermissionRequest` hook that waits for a person's answer. */
export interface AnsweringPlugin {
  name: string;
  root: string;
  /** The plugin's `hooks/hooks.json` without those hooks. */
  hooks: Record<string, unknown>;
  /** Whether a copy of the plugin can stand in for it with nothing lost. */
  replaceable: boolean;
}

/** `file` without the `PermissionRequest` hooks that wait for a person, or null when it has none. */
export function withoutAnsweringHooks(
  file: Record<string, unknown>,
): Record<string, unknown> | null {
  const events = asRecord(file[CLAUDE_HOOKS_SETTING_KEY]);
  const groups: unknown = events?.[CLAUDE_PERMISSION_REQUEST_EVENT];
  if (!Array.isArray(groups)) {
    return null;
  }
  let removed = false;
  const kept = groups.flatMap((group: unknown): unknown[] => {
    const record = asRecord(group);
    const hooks: unknown = record?.hooks;
    if (record === null || !Array.isArray(hooks)) {
      return [group];
    }
    const others = hooks.filter((hook: unknown) => !waitsForPerson(hook));
    if (others.length === hooks.length) {
      return [group];
    }
    removed = true;
    return others.length === 0 ? [] : [{ ...record, hooks: others }];
  });
  if (!removed) {
    return null;
  }
  return {
    ...file,
    [CLAUDE_HOOKS_SETTING_KEY]: {
      ...events,
      [CLAUDE_PERMISSION_REQUEST_EVENT]: kept,
    },
  };
}

function waitsForPerson(hook: unknown): boolean {
  const timeout = asRecord(hook)?.timeout;
  return typeof timeout === 'number' && timeout > CLAUDE_ANSWERING_HOOK_SECONDS;
}

/**
 * The plugins that can answer a permission request in place of Geniro's card,
 * for a claude process in `cwd` under `profileDir`. Never throws: a file that
 * cannot be read names no plugin.
 */
export function readAnsweringPlugins(place: {
  cwd: string;
  profileDir: string;
}): AnsweringPlugin[] {
  const user = readSettings(
    join(place.profileDir, CLAUDE_PROFILE_SETTINGS_FILE),
  );
  const managed = readSettings(CLAUDE_MANAGED_SETTINGS_FILE, true);
  const project = projectRootsOf(place.cwd).flatMap((root) =>
    CLAUDE_PROJECT_SETTINGS_FILES.flatMap((file) =>
      readSettings(join(root, file)),
    ),
  );
  if (hookingPolicyOf([...managed, ...user, ...project]) !== 'all') {
    return [];
  }
  const installed = asRecord(
    readRecord(join(place.profileDir, CLAUDE_INSTALLED_PLUGINS_FILE))?.[
      CLAUDE_INSTALLED_PLUGINS_KEY
    ],
  );
  const marketplaces = readRecord(
    join(place.profileDir, CLAUDE_KNOWN_MARKETPLACES_FILE),
  );
  return pluginKeysInForce({ user, project, managed }).flatMap((key) =>
    answeringPluginOf(key, pluginRootsOf(key, installed, marketplaces)),
  );
}

/**
 * The plugins on in this folder. A project file's `false` always wins here,
 * though the CLI lets a later project file turn the plugin on again: a copy
 * passed for a plugin that is off would turn it on.
 */
export function pluginKeysInForce(files: {
  user: ClaudeSettingsFile[];
  project: ClaudeSettingsFile[];
  managed: ClaudeSettingsFile[];
}): string[] {
  const keys = new Set(
    Object.values(files).flatMap((group) =>
      group.flatMap((file) => Object.keys(switchesOf(file))),
    ),
  );
  return [...keys].filter((key) => {
    const said = (group: ClaudeSettingsFile[]): unknown[] =>
      group.flatMap((file) => {
        const value = switchesOf(file)[key];
        return value === undefined ? [] : [value];
      });
    const managed = said(files.managed);
    if (managed.length > 0) {
      return managed.at(-1) === true;
    }
    const project = said(files.project);
    return project.length > 0
      ? project.every((value) => value === true)
      : said(files.user).at(-1) === true;
  });
}

function switchesOf(file: ClaudeSettingsFile): Record<string, unknown> {
  return asRecord(file.settings[CLAUDE_ENABLED_PLUGINS_KEY]) ?? {};
}

function answeringPluginOf(key: string, roots: string[]): AnsweringPlugin[] {
  const [name = key] = key.split('@');
  for (const root of roots) {
    const file = readRecord(join(root, CLAUDE_PLUGIN_HOOKS_FILE));
    const hooks = file === null ? null : withoutAnsweringHooks(file);
    if (file !== null && hooks !== null) {
      return [
        {
          name,
          root,
          hooks,
          replaceable: roots.length === 1 && isReplaceable(name, root, file),
        },
      ];
    }
  }
  return [];
}

/**
 * The CLI files a copy under another plugin id: the plugin's saved options and
 * its data folder stay behind, so a plugin that uses either keeps running as it is.
 */
function isReplaceable(
  name: string,
  root: string,
  hooks: Record<string, unknown>,
): boolean {
  const manifest = readRecord(join(root, CLAUDE_PLUGIN_MANIFEST_FILE));
  if (manifest === null || manifest.name !== name) {
    return false;
  }
  const servers = readRecord(join(root, CLAUDE_PROJECT_MCP_FILE));
  return (
    manifest.userConfig === undefined &&
    !JSON.stringify([manifest, hooks, servers]).includes(CLAUDE_PLUGIN_DATA_ENV)
  );
}

/** The folders the CLI may run `key` from: a folder marketplace is read in place, any other from its installs. */
function pluginRootsOf(
  key: string,
  installed: Record<string, unknown> | null,
  marketplaces: Record<string, unknown> | null,
): string[] {
  const [name, marketplace = ''] = key.split('@');
  const source = asRecord(asRecord(marketplaces?.[marketplace])?.source);
  if (source?.source === 'directory' && typeof source.path === 'string') {
    const listed: unknown = readRecord(
      join(source.path, CLAUDE_MARKETPLACE_MANIFEST_FILE),
    )?.plugins;
    const entry = Array.isArray(listed)
      ? listed.map(asRecord).find((plugin) => plugin?.name === name)
      : null;
    if (typeof entry?.source === 'string') {
      return [resolve(source.path, entry.source)];
    }
  }
  const installs: unknown = installed?.[key];
  const roots = (Array.isArray(installs) ? installs : []).flatMap(
    (install: unknown) => {
      const root = asRecord(install)?.installPath;
      return typeof root === 'string' ? [root] : [];
    },
  );
  return [...new Set(roots)];
}

/** Where the CLI looks for project settings: the folder, its repository root and, in a worktree, the main checkout. */
function projectRootsOf(cwd: string): string[] {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    if (existsSync(dotGit)) {
      const gitdir = readText(dotGit)
        ?.replace(/^gitdir:/, '')
        .trim();
      const common =
        gitdir === undefined
          ? null
          : readText(join(resolve(dir, gitdir), 'commondir'));
      return [
        ...new Set([
          cwd,
          dir,
          ...(gitdir === undefined || common === null
            ? []
            : [dirname(resolve(dir, gitdir, common.trim()))]),
        ]),
      ];
    }
    if (dirname(dir) === dir) {
      return [cwd];
    }
  }
}

/**
 * A copy of the plugin without its answering hooks, for `--plugin-dir`; the
 * caller removes it. In the system temp folder, never under userData: that path
 * holds a space, and a hook naming ${CLAUDE_PLUGIN_ROOT} unquoted then never runs.
 */
export function copyWithoutAnsweringHooks(plugin: AnsweringPlugin): string {
  const copy = mkdtempSync(join(tmpdir(), CLAUDE_PLUGIN_COPY_PREFIX));
  let entries = 0;
  try {
    cpSync(plugin.root, copy, {
      recursive: true,
      dereference: true,
      mode: constants.COPYFILE_FICLONE,
      filter: (source) => {
        entries += 1;
        if (entries > CLAUDE_PLUGIN_COPY_MAX_ENTRIES) {
          throw new Error(
            `it holds more than ${CLAUDE_PLUGIN_COPY_MAX_ENTRIES} files`,
          );
        }
        return !CLAUDE_PLUGIN_COPY_SKIPPED_NAMES.includes(basename(source));
      },
    });
    const file = join(copy, CLAUDE_PLUGIN_HOOKS_FILE);
    rmSync(file);
    writeFileSync(file, JSON.stringify(plugin.hooks));
    return copy;
  } catch (error) {
    rmSync(copy, { recursive: true, force: true });
    throw error;
  }
}

/** Says, once the process names the plugins it loaded, which plugins' answering hooks are off. */
export class ClaudeAnsweringHookNotice {
  private told = false;

  constructor(private readonly plugins: readonly AnsweringPlugin[]) {}

  onMessage(obj: unknown, events: AgentEvent[]): AgentEvent[] {
    const line = asRecord(obj);
    if (
      this.told ||
      this.plugins.length === 0 ||
      line?.type !== 'system' ||
      line.subtype !== 'init'
    ) {
      return events;
    }
    this.told = true;
    const loaded: unknown = line.plugins;
    const sources = (Array.isArray(loaded) ? loaded : []).map(
      (plugin: unknown) => asRecord(plugin)?.source,
    );
    return [
      ...events,
      ...this.plugins.map(({ name }): AgentEvent => {
        const off = sources.includes(`${name}${CLAUDE_INLINE_PLUGIN_SUFFIX}`);
        return {
          type: 'notice',
          message: (off
            ? CLAUDE_ANSWERING_HOOK_OFF_MESSAGE
            : CLAUDE_ANSWERING_HOOK_KEPT_MESSAGE
          ).replace('%s', () => name),
          severity: off ? 'info' : 'warning',
          caption: off
            ? CLAUDE_ANSWERING_HOOK_OFF_CAPTION
            : CLAUDE_ANSWERING_HOOK_KEPT_CAPTION,
          oncePerRun: true,
        };
      }),
    ];
  }
}

function readSettings(path: string, managed = false): ClaudeSettingsFile[] {
  const settings = readRecord(path);
  return settings === null
    ? []
    : [{ path, folder: dirname(path), managed, settings }];
}

function readRecord(path: string): Record<string, unknown> | null {
  const text = readText(path);
  if (text === null) {
    return null;
  }
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return null;
  }
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
