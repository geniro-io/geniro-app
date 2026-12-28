import { MCP_KEYS_NEVER_PASS } from '../mcp-server-args';

/** The description `read_mcp_servers` is listed with. */
export function readMcpServersInstructions(): string {
  return `Lists Geniro's own MCP servers — the global ones and those of this chat's project, or of the project you name — with each one's state: approved or not, on or off (and off in that project), working or why not, the keys it still needs (names only), its sign-in, its copies in the user's CLIs and its tool count. With include_cli it also lists the servers the user's CLIs define that are not in Geniro yet, each with the key move_mcp_servers takes. Use it when the user asks what servers they have, and before you change one with save_mcp_server, delete_mcp_server, switch_mcp_server, check_mcp_server or move_mcp_servers. An agent step of a plugin (save_plugin) names one of these servers as geniro:<name>. It writes nothing. Do NOT use it for a CLI's own MCP settings outside Geniro. ${MCP_KEYS_NEVER_PASS}`;
}
