import type { ToolCallMetric } from '../adapter.types';

/**
 * A tool call as the tool ledger counts it: `<prefix><server>__<tool>` is an
 * MCP tool of `<server>` (read as far as its first `__`), and every other name
 * is one of the CLI's own tools.
 */
export function mcpToolCallMetric(
  name: string,
  prefix: string,
): ToolCallMetric {
  if (!name.startsWith(prefix)) {
    return { tool: name, server: null };
  }
  const rest = name.slice(prefix.length);
  const split = rest.indexOf('__');
  return split <= 0 || split + 2 >= rest.length
    ? { tool: name, server: null }
    : { tool: rest.slice(split + 2), server: rest.slice(0, split) };
}
