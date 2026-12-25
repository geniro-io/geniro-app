import type { McpServerCommand } from '../services/mcp-server-processes.service';
import { resolvedByNpm } from './package-runners';

/**
 * The same server started from the package npm already downloaded, or null for
 * a command npm does not resolve. `npx <package>@latest` asks the registry on
 * every start and, with no answer, waits minutes before it uses its own copy.
 */
export function npxFromCache(
  command: McpServerCommand,
): McpServerCommand | null {
  return resolvedByNpm([command.command, ...command.args])
    ? { ...command, env: { npm_config_prefer_offline: 'true', ...command.env } }
    : null;
}
