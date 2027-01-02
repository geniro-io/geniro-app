import type { SavedAgent } from '../../agent-library/agent-library.types';

/** The agent without what only this Mac has: account folders and the switches of its own MCP servers. */
export function withoutOwnAccount<Agent extends SavedAgent>({
  configDir: _configDir,
  mcpDisabled: _mcpDisabled,
  mcpAllowed: _mcpAllowed,
  pool,
  ...agent
}: Agent): Omit<Agent, 'configDir' | 'mcpDisabled' | 'mcpAllowed'> {
  return {
    ...agent,
    ...(pool === undefined
      ? {}
      : { pool: pool.map(({ configDir: _dir, ...slot }) => slot) }),
  } as Omit<Agent, 'configDir' | 'mcpDisabled' | 'mcpAllowed'>;
}
