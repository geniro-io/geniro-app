import {
  CLAUDE_ALLOWED_MCP_SERVER_NAME_FIELD,
  CLAUDE_ALLOWED_MCP_SERVER_URL_FIELD,
  CLAUDE_ALLOWED_MCP_SERVERS_KEY,
  CLAUDE_BLOCK_EVERY_TOOL_HOOKS,
  CLAUDE_CROSS_SESSION_INBOUND_KEY,
  CLAUDE_CROSS_SESSION_INBOUND_REFUSE,
  CLAUDE_DENIED_MCP_SERVER_NAME_FIELD,
  CLAUDE_DENIED_MCP_SERVERS_KEY,
  CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY,
  CLAUDE_DISABLE_CONNECTORS_KEY,
  CLAUDE_ENABLED_PLUGINS_KEY,
  CLAUDE_FAST_MODE_PARAMETER_ID,
  CLAUDE_HOOKS_SETTING_KEY,
  CLAUDE_LANGUAGE_SETTING_KEY,
  CLAUDE_SETTINGS_FLAG,
} from '../claude.const';
import { codeModeEnv } from './claude-code-mode.utils';
import { chosenFastMode } from './claude-fast-mode.utils';

/** What one turn hands the CLI's settings layer. */
export interface ClaudeTurnSettings {
  modelParameters?: Record<string, string> | null;
  replyLanguage?: string | null;
  /**
   * The env an Ollama model routes through (`modelConfiguration(...).env`),
   * empty for every other model. Folded in because this object replaces the
   * `--settings {"env"}` the base puts ahead of it.
   */
  env?: Readonly<Record<string, string>>;
  /** Code Mode, which the CLI reads only from this object's `env` block. */
  codeMode?: boolean;
  /**
   * The config names of the servers this turn switches off
   * (`claudeSwitchedOffServers`), which the CLI is told never to start
   * (`CLAUDE_DENIED_MCP_SERVERS_KEY`). Empty or absent, the key is left out.
   */
  deniedMcpServers?: readonly string[];
  /**
   * The only servers the turn may load (`CLAUDE_ALLOWED_MCP_SERVERS_KEY`),
   * each by config name or by URL. Absent, the key is left out; empty is
   * written, and allows nothing.
   */
  allowedMcpServers?: readonly ClaudeAllowedMcpServer[];
  /** No claude.ai connector at all (`CLAUDE_DISABLE_CONNECTORS_KEY`). */
  accountConnectorsOff?: boolean;
  blockEveryTool?: boolean;
  /** The plugins this process runs without (`answeringPluginsOn`). */
  pluginsOff?: readonly string[];
  hooksOff?: boolean;
}

export type ClaudeAllowedMcpServer =
  { serverName: string } | { serverUrl: string };

/**
 * The turn's own `--settings` flag, on every turn: other claude sessions are
 * refused whatever else the turn sets.
 *
 * It lands after the base's env-only `--settings` for an Ollama model
 * (`AgentAdapter.startSession` puts `modelConfiguration(...).args` ahead of
 * `buildArgs`), and a later `--settings` replaces an earlier one wholesale
 * (see `CLAUDE_SETTINGS_FLAG`) — so this object repeats that env, or the
 * model's routing would be dropped.
 */
export function claudeSettingsArgs(settings: ClaudeTurnSettings): string[] {
  const value: Record<string, unknown> = {
    [CLAUDE_CROSS_SESSION_INBOUND_KEY]: CLAUDE_CROSS_SESSION_INBOUND_REFUSE,
  };
  const fastMode = chosenFastMode(settings.modelParameters);
  if (fastMode !== null) {
    value[CLAUDE_FAST_MODE_PARAMETER_ID] = fastMode;
  }
  const language = settings.replyLanguage?.trim();
  if (language) {
    value[CLAUDE_LANGUAGE_SETTING_KEY] = language;
  }
  const env = {
    ...settings.env,
    ...(settings.codeMode === true ? codeModeEnv() : {}),
  };
  if (Object.keys(env).length > 0) {
    value.env = env;
  }
  if (settings.deniedMcpServers && settings.deniedMcpServers.length > 0) {
    value[CLAUDE_DENIED_MCP_SERVERS_KEY] = settings.deniedMcpServers.map(
      (name) => ({ [CLAUDE_DENIED_MCP_SERVER_NAME_FIELD]: name }),
    );
  }
  if (settings.allowedMcpServers) {
    value[CLAUDE_ALLOWED_MCP_SERVERS_KEY] = settings.allowedMcpServers.map(
      (entry) =>
        'serverName' in entry
          ? { [CLAUDE_ALLOWED_MCP_SERVER_NAME_FIELD]: entry.serverName }
          : { [CLAUDE_ALLOWED_MCP_SERVER_URL_FIELD]: entry.serverUrl },
    );
  }
  if (settings.accountConnectorsOff === true) {
    value[CLAUDE_DISABLE_CONNECTORS_KEY] = true;
  }
  if (settings.pluginsOff && settings.pluginsOff.length > 0) {
    value[CLAUDE_ENABLED_PLUGINS_KEY] = Object.fromEntries(
      settings.pluginsOff.map((key) => [key, false]),
    );
  }
  if (settings.hooksOff === true) {
    value[CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY] = true;
  }
  if (settings.blockEveryTool === true) {
    value[CLAUDE_DISABLE_ALL_HOOKS_SETTING_KEY] = false;
    value[CLAUDE_HOOKS_SETTING_KEY] = CLAUDE_BLOCK_EVERY_TOOL_HOOKS;
  }
  return [CLAUDE_SETTINGS_FLAG, JSON.stringify(value)];
}
