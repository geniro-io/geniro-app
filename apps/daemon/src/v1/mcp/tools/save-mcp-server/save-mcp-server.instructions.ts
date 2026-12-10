import { MCP_KEYS_NEVER_PASS } from '../mcp-server-args';
import { resourceCardWait } from '../resource-card-tool';

/** The description `save_mcp_server` is listed with. */
export function saveMcpServerInstructions(answersAtOnce: boolean): string {
  return `Adds an MCP server to Geniro's own list, or changes one, on a card the user approves. A command server starts a program on the user's Mac with their files and logins; a remote server is an address requests go to. Say where it goes: scope global (every chat and team) or project (this chat's project, or the one you name by id). For a change, give only what changes; the rest is kept. Name each key in secret_env (or headers for a remote server): the user types its value in Settings → MCP servers once it is saved, and a value that looks like a key is refused. A sign-in (auth: oauth) is the user's Sign in press in Settings. The user's press approves exactly what the card shows, and only from the Mac. Use it when the user asks to add a server or to change one; read_mcp_servers first shows what exists. Do NOT use it to turn a server on or off (switch_mcp_server), to bring in a server the user's CLIs define (move_mcp_servers), or to write a server file yourself. ${MCP_KEYS_NEVER_PASS} ${resourceCardWait(answersAtOnce, 'Add and approve')}`;
}
