/** The description `check_mcp_server` is listed with. */
export function checkMcpServerInstructions(): string {
  return `Connects to one of Geniro's MCP servers now and answers its state: working with its tool count, or why it failed, needs a sign-in or still needs keys. Use it after the user added a key or signed in, or when a server's tools fail. Only a server the user approved is checked; for a command server it starts the command on the user's Mac, as any use of the server does. Do NOT use it to list servers (read_mcp_servers) or to fix one (save_mcp_server).`;
}
