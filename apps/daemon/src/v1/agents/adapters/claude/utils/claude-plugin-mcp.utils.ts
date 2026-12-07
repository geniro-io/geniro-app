import { asRecord } from '../../../utils/json-util';
import { mcpServerEntries } from '../../utils/mcp-config.utils';
import {
  CLAUDE_MCP_SERVERS_KEY,
  CLAUDE_PLUGIN_ROOT_VARIABLE,
} from '../claude.const';

/** The plugins a profile's settings switch on: each `enabledPlugins` entry that is `true`. */
export function enabledPluginKeys(settings: Record<string, unknown>): string[] {
  const table = asRecord(settings.enabledPlugins) ?? {};
  return Object.entries(table).flatMap(([key, on]) =>
    on === true ? [key] : [],
  );
}

/** Claude's name for a plugin's server: `plugin:<plugin>:<server>`, the plugin being `<plugin>@<marketplace>` without its marketplace. */
export function pluginServerName(pluginKey: string, server: string): string {
  const [plugin = pluginKey] = pluginKey.split('@');
  return `plugin:${plugin}:${server}`;
}

/** A plugin's `.mcp.json`: its servers under `mcpServers`, or, unwrapped, at its top. */
export function pluginServerEntries(
  file: Record<string, unknown>,
): [string, Record<string, unknown>][] {
  return mcpServerEntries(asRecord(file[CLAUDE_MCP_SERVERS_KEY]) ?? file);
}

/** `definition` with every ${CLAUDE_PLUGIN_ROOT} in it replaced by the plugin's install folder. */
export function withPluginRoot(
  definition: Record<string, unknown>,
  root: string,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(definition).map(([key, value]): [string, unknown] => [
      key,
      replacePluginRoot(value, root),
    ]),
  );
}

function replacePluginRoot(value: unknown, root: string): unknown {
  if (typeof value === 'string') {
    return value.replaceAll(CLAUDE_PLUGIN_ROOT_VARIABLE, root);
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => replacePluginRoot(item, root));
  }
  const record = asRecord(value);
  return record === null ? value : withPluginRoot(record, root);
}
