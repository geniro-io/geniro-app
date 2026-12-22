import { basename } from 'node:path';

import type { McpServerCommand } from '../services/mcp-server-processes.service';

/**
 * The same server started from the package npm already downloaded, or null for
 * a command npm does not resolve. `npx <package>@latest` asks the registry on
 * every start and, with no answer, waits minutes before it uses its own copy.
 */
export function npxFromCache(
  command: McpServerCommand,
): McpServerCommand | null {
  const name = basename(command.command);
  const resolvedByNpm =
    name === 'npx' ||
    (name === 'npm' && ['exec', 'x'].includes(command.args[0] ?? ''));
  return resolvedByNpm
    ? { ...command, env: { npm_config_prefer_offline: 'true', ...command.env } }
    : null;
}
