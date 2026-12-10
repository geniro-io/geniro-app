import { resourceCardWait } from '../resource-card-tool';

/** The description `delete_mcp_server` is listed with. */
export function deleteMcpServerInstructions(answersAtOnce: boolean): string {
  return `Deletes one of Geniro's MCP servers: its file, its approved copy and their backups, and its keys and sign-in in the macOS Keychain; the copies in the user's CLIs it switched off load again. Use it when the user asks to remove a server. Do NOT use it to turn a server off for a while (switch_mcp_server). ${resourceCardWait(answersAtOnce, 'Delete server')}`;
}
