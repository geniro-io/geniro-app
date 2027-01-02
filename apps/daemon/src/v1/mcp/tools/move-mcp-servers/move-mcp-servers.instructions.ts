import { SECRETS_NOUN } from '../../../../utils/host-noun';
import { MCP_KEYS_NEVER_PASS } from '../mcp-server-args';
import { resourceCardWait } from '../resource-card-tool';

/** The description `move_mcp_servers` is listed with. */
export function moveMcpServersInstructions(answersAtOnce: boolean): string {
  return `Moves MCP servers the user's CLIs define into Geniro's own list, by the key read_mcp_servers (include_cli: true) gives each, so every agent gets them through Geniro and their CLI copies are switched off on Geniro's turns. Each goes where it was found (a folder's server into that folder's project) unless you name to: global, or to: project with project. If the user ticks it on the card, Geniro copies their keys from the CLI config straight to ${SECRETS_NOUN}. The user's press approves exactly the commands and addresses the card shows, and only from the Mac. Use it when the user asks to move or bring servers from their CLIs into Geniro. Do NOT use it for a server the CLIs do not define (save_mcp_server). ${MCP_KEYS_NEVER_PASS} ${resourceCardWait(answersAtOnce, 'Move and approve')}`;
}
