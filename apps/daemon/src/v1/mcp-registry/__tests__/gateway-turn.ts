import { type McpGatewayTurnQuery } from '../../agents/services/mcp-gateway-directory';

export function gatewayTurn(
  options: Partial<McpGatewayTurnQuery> = {},
): McpGatewayTurnQuery {
  return {
    runId: 'run-1',
    memberId: 'member-1',
    projectId: null,
    agent: 'claude',
    configDir: null,
    cwd: '/work/app',
    memberDisabled: [],
    readOnly: false,
    ...options,
  };
}
