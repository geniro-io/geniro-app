import {
  HOST_CHECK_MCP_SERVER_TOOL,
  HOST_READ_MCP_SERVERS_TOOL,
} from '../chat.types';
import { isHostToolCall } from './host-tool';

/**
 * Whether a permission request names `read_mcp_servers` or
 * `check_mcp_server`. Auto-approved: the first only reads Geniro's list, and
 * the second connects only to a server the user already approved, as any
 * agent's call to it does. The changing tools are resource cards
 * (`isHostResourceCall`).
 */
export function isHostMcpServersCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_READ_MCP_SERVERS_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_CHECK_MCP_SERVER_TOOL)
  );
}
