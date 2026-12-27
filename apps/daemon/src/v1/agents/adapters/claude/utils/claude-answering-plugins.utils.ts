import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { asRecord } from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';
import {
  CLAUDE_ANSWERING_PLUGINS,
  CLAUDE_ENABLED_PLUGINS_KEY,
  CLAUDE_INSTALLED_PLUGINS_FILE,
  CLAUDE_INSTALLED_PLUGINS_KEY,
  CLAUDE_KNOWN_MARKETPLACES_FILE,
  CLAUDE_LOCAL_SETTINGS_FILE,
  CLAUDE_MANAGED_SETTINGS_FILE,
  CLAUDE_PROFILE_SETTINGS_FILE,
  CLAUDE_PROJECT_SETTINGS_FILES,
} from '../claude.const';

/** The settings files that switch plugins on and off for a claude process in `cwd`, in the CLI's own order, the last one winning. */
export function pluginSettingsFiles(cwd: string, profileDir: string): string[] {
  return [
    join(profileDir, CLAUDE_PROFILE_SETTINGS_FILE),
    ...CLAUDE_PROJECT_SETTINGS_FILES.map((file) => join(cwd, file)),
    join(mainCheckoutOf(cwd), CLAUDE_LOCAL_SETTINGS_FILE),
    CLAUDE_MANAGED_SETTINGS_FILE,
  ];
}

/** The `CLAUDE_ANSWERING_PLUGINS` that are on for a claude process in `cwd`, read in the CLI's own order, the last file winning. */
export function answeringPluginsOn(cwd: string, profileDir: string): string[] {
  const switches = pluginSettingsFiles(cwd, profileDir).map(
    (file) => asRecord(readJson(file)[CLAUDE_ENABLED_PLUGINS_KEY]) ?? {},
  );
  return Object.keys(CLAUDE_ANSWERING_PLUGINS).filter(
    (key) => switches.findLast((file) => key in file)?.[key] === true,
  );
}

export function answeringPluginOffId(key: string): string {
  return `answering-plugin-off:${key}`;
}

/** What the thread is told of each plugin of `keys` once the CLI names what it loaded; nothing of one that would not have run anyway. */
export function answeringPluginNotices(
  keys: readonly string[],
  profileDir: string,
  message: unknown,
): AgentEvent[] {
  const line = asRecord(message);
  const loaded: unknown = line?.plugins;
  if (
    line?.type !== 'system' ||
    line.subtype !== 'init' ||
    !Array.isArray(loaded)
  ) {
    return [];
  }
  return keys.flatMap((key): AgentEvent[] => {
    const app = CLAUDE_ANSWERING_PLUGINS[key]!;
    const kept = loaded.some((plugin) => asRecord(plugin)?.source === key);
    if (!kept && !profileHolds(key, profileDir)) {
      return [];
    }
    const answers = `${app}'s Claude plugin answers permission requests instead of you`;
    const notice: AgentEvent = {
      type: 'notice',
      severity: kept ? 'warning' : 'info',
      caption: `${app} ${kept ? 'still answers' : 'plugin off'}`,
      message: kept
        ? `${answers}, and Claude kept it on although Geniro asked to switch it off. It may refuse a request before you answer it here.`
        : `${answers}, so Geniro switches it off for its own agents in every thread. ${app} will not show these agents. Your Claude settings are unchanged.`,
      ...(kept
        ? { oncePerRun: `answering-plugin-on:${key}` }
        : { oncePerInstall: answeringPluginOffId(key) }),
    };
    return [notice];
  });
}

/**
 * Whether claude would run the plugin once it is switched on. MEASURED on
 * 2.1.354: a marketplace that is a folder is read in place, with or without an
 * install; any other needs the install, and none runs from an unknown one.
 */
function profileHolds(key: string, profileDir: string): boolean {
  const known = readJson(join(profileDir, CLAUDE_KNOWN_MARKETPLACES_FILE));
  const source = asRecord(asRecord(known[key.split('@')[1]!])?.source);
  const installed = readJson(join(profileDir, CLAUDE_INSTALLED_PLUGINS_FILE));
  return (
    source?.source === 'directory' ||
    (source !== null &&
      key in (asRecord(installed[CLAUDE_INSTALLED_PLUGINS_KEY]) ?? {}))
  );
}

function readJson(path: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(readFileSync(path, 'utf8'))) ?? {};
  } catch {
    return {};
  }
}

/**
 * The main checkout's `settings.local.json`, which claude reads beside
 * `cwd`'s own from a worktree and from a subfolder. Null when it is `cwd`'s
 * own, and for a repository that is the home folder, where claude reads none
 * (measured on 2.1.354).
 */
export function mainLocalSettingsPath(
  cwd: string,
  home: string,
): string | null {
  const root = mainCheckoutOf(cwd);
  return root === realFolder(cwd) || root === realFolder(home)
    ? null
    : join(root, CLAUDE_LOCAL_SETTINGS_FILE);
}

/** The root of the repository `cwd` is in: of its main checkout for a worktree, whose local settings the CLI reads there. */
function mainCheckoutOf(cwd: string): string {
  const start = realFolder(cwd);
  let root = start;
  while (!existsSync(join(root, '.git'))) {
    if (dirname(root) === root) {
      return start;
    }
    root = dirname(root);
  }
  const dotGit = join(root, '.git');
  try {
    if (!statSync(dotGit).isFile()) {
      return root;
    }
    const pointer = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1];
    const entry = resolve(root, pointer ?? '');
    const main = /^(.+)\/\.git\/worktrees\/[^/]+$/.exec(entry)?.[1];
    // A folder moved or copied by hand is no worktree of that checkout to claude.
    const back = readFileSync(join(entry, 'gitdir'), 'utf8').trim();
    return main !== undefined &&
      realpathSync(resolve(entry, back)) === realpathSync(dotGit)
      ? realFolder(main)
      : root;
  } catch {
    return root;
  }
}

function realFolder(folder: string): string {
  try {
    return realpathSync(folder);
  } catch {
    return resolve(folder);
  }
}
