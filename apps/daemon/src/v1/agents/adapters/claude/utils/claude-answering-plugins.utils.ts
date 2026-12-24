import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { asRecord } from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';
import {
  CLAUDE_ANSWERING_PLUGINS,
  CLAUDE_ENABLED_PLUGINS_KEY,
  CLAUDE_MANAGED_SETTINGS_FILE,
  CLAUDE_PROFILE_SETTINGS_FILE,
  CLAUDE_PROJECT_SETTINGS_FILES,
} from '../claude.const';

/** The `CLAUDE_ANSWERING_PLUGINS` that are on for a claude process in `cwd`, read in the CLI's own order, the last file winning. */
export function answeringPluginsOn(cwd: string, profileDir: string): string[] {
  const [, local] = CLAUDE_PROJECT_SETTINGS_FILES;
  const files = [
    join(profileDir, CLAUDE_PROFILE_SETTINGS_FILE),
    ...CLAUDE_PROJECT_SETTINGS_FILES.map((file) => join(cwd, file)),
    join(mainCheckoutOf(cwd), local),
    CLAUDE_MANAGED_SETTINGS_FILE,
  ];
  const switches = files.map(enabledPluginsIn);
  return Object.keys(CLAUDE_ANSWERING_PLUGINS).filter(
    (key) => switches.findLast((file) => key in file)?.[key] === true,
  );
}

/** What the thread is told of each plugin of `keys` once the CLI names what it loaded. */
export function answeringPluginNotices(
  keys: readonly string[],
  message: unknown,
): AgentEvent[] {
  const line = asRecord(message);
  if (line?.type !== 'system' || line.subtype !== 'init') {
    return [];
  }
  const loaded: unknown[] = Array.isArray(line.plugins) ? line.plugins : [];
  return keys.map((key): AgentEvent => {
    const app = CLAUDE_ANSWERING_PLUGINS[key]!;
    const kept = loaded.some((plugin) => asRecord(plugin)?.source === key);
    const answers = `${app}'s Claude plugin answers permission requests instead of you`;
    return {
      type: 'notice',
      severity: kept ? 'warning' : 'info',
      caption: `${app} ${kept ? 'still answers' : 'plugin off'}`,
      message: kept
        ? `${answers}, and Claude kept it on although Geniro asked to switch it off. It may refuse a request before you answer it here.`
        : `${answers}, so Geniro switched it off for its own agents in this thread. ${app} will not show these agents. Your Claude settings are unchanged.`,
      oncePerRun: `answering-plugin-${kept ? 'on' : 'off'}:${key}`,
    };
  });
}

function enabledPluginsIn(path: string): Record<string, unknown> {
  try {
    const settings = asRecord(JSON.parse(readFileSync(path, 'utf8')));
    return asRecord(settings?.[CLAUDE_ENABLED_PLUGINS_KEY]) ?? {};
  } catch {
    return {};
  }
}

/** The root of the repository `cwd` is in: of its main checkout for a worktree, whose local settings the CLI reads there. */
function mainCheckoutOf(cwd: string): string {
  const dotGit = join(cwd, '.git');
  if (!existsSync(dotGit)) {
    return dirname(cwd) === cwd ? cwd : mainCheckoutOf(dirname(cwd));
  }
  const pointer = statSync(dotGit).isFile() ? readFileSync(dotGit, 'utf8') : '';
  const main = /^gitdir: (.+)\/\.git\/worktrees\//.exec(pointer)?.[1];
  return main === undefined ? cwd : resolve(cwd, main);
}
