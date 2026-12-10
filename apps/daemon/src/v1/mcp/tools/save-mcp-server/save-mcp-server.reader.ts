import type { McpAgentSaveArgs } from '../../../mcp-registry/mcp-registry.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { saveMcpServerArgsSchema } from './save-mcp-server.schema';

export function readSaveMcpServerArgs(
  args: Record<string, unknown>,
): ToolArgs<McpAgentSaveArgs> {
  const read = readToolArgs(saveMcpServerArgsSchema, args);
  if (!read.ok) {
    return read;
  }
  const {
    secret_env: secretEnv,
    secret_headers: secretHeaders,
    ...rest
  } = read.query;
  return {
    ok: true,
    query: {
      ...rest,
      ...(secretEnv === undefined ? {} : { secretEnv }),
      ...(secretHeaders === undefined ? {} : { secretHeaders }),
    },
  };
}
