import { basename } from 'node:path';

import type { McpServerCommand } from '../services/mcp-server-processes.service';

/** Whether npm finds the program: `npx`, or `npm exec` after flags that take no value of their own. */
export function resolvedByNpm(command: McpServerCommand): boolean {
  const name = basename(command.command);
  const verb = command.args.find((arg) => !arg.startsWith('-')) ?? '';
  return name === 'npx' || (name === 'npm' && ['exec', 'x'].includes(verb));
}

/**
 * The same server started from the package npm already downloaded, or null for
 * a command npm does not resolve. `npx <package>@latest` asks the registry on
 * every start and, with no answer, waits minutes before it uses its own copy.
 */
export function npxFromCache(
  command: McpServerCommand,
): McpServerCommand | null {
  return resolvedByNpm(command)
    ? { ...command, env: { npm_config_prefer_offline: 'true', ...command.env } }
    : null;
}
