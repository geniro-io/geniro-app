import { resourceCardWait } from '../resource-card-tool';

/** The description `switch_mcp_server` is listed with. */
export function switchMcpServerInstructions(answersAtOnce: boolean): string {
  return `Turns one of Geniro's MCP servers on or off. where: everywhere is the server's own switch (for a project's own server, in that project); where: project turns a global server off or back on in one project only — this chat's, or the one you name by id. Its approval and keys stay. Use it when the user asks to turn a server on or off. Do NOT use it to delete a server (delete_mcp_server) or to change what it runs (save_mcp_server). ${resourceCardWait(answersAtOnce, 'Turn on or Turn off')}`;
}
