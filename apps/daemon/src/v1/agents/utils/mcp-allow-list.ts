import type { AgentKind } from '../../runs/runs.types';
import type {
  AdapterConfig,
  AgentMcpAllowedServer,
} from '../adapters/adapter.types';
import type {
  AgentMcpListedTarget,
  AgentMcpService,
} from '../services/agent-mcp.service';

export interface McpAllowList {
  servers: AgentMcpAllowedServer[];
  /** Account connectors on the list no listing of the CLI's gave an address for. */
  unreachable: string[];
}

/**
 * An agent's allow list as its turn carries it, or undefined when it has none
 * or its CLI cannot apply one. An account connector is allowed by its address,
 * so each one gets the target a listing of the CLI's gives it; `unreachable`
 * names those no listing gave one. Beside a connector every other server on the
 * list gets its target too, since a CLI that matches remote servers by address
 * there matches them by nothing else. A server `isOff` names is off for every
 * agent, which is stronger than any list, so it is left out of this one.
 */
export async function mcpAllowListOf(
  {
    names: picked,
    agent,
    configDir,
    cwd,
    mcp,
    isOff,
  }: {
    names: readonly string[] | undefined;
    agent: AgentKind;
    configDir: string | null;
    cwd: string;
    mcp: Pick<
      AdapterConfig['mcp'],
      'allowListUnavailableReason' | 'accountConnectorPrefix'
    >;
    isOff: (name: string) => boolean;
  },
  agentMcp: Pick<AgentMcpService, 'listedTargetsOf'> | undefined,
  warn: (message: string) => void,
): Promise<McpAllowList | undefined> {
  const { allowListUnavailableReason, accountConnectorPrefix: prefix } = mcp;
  if (picked === undefined || allowListUnavailableReason !== null) {
    return undefined;
  }
  const names = picked.filter((name) => !isOff(name));
  const connectors =
    prefix === null ? [] : names.filter((name) => name.startsWith(prefix));
  const targets: ReadonlyMap<string, AgentMcpListedTarget> =
    connectors.length === 0 || agentMcp === undefined
      ? new Map()
      : await agentMcp
          .listedTargetsOf(agent, cwd, configDir, {
            accountConnectors: connectors,
            inFolder: names.filter((name) => !connectors.includes(name)),
          })
          .catch((err: unknown) => {
            warn(
              `MCP targets for ${agent} in ${cwd} not read: ${err instanceof Error ? err.message : String(err)}`,
            );
            return new Map();
          });
  const unreachable = connectors.filter((name) => !targets.has(name));
  if (unreachable.length > 0) {
    warn(
      `allowed account connectors stay off for ${agent} in ${cwd}, no listing of the CLI's gave a URL for them: ${unreachable.join(', ')}`,
    );
  }
  return {
    servers: names.map((name) => ({
      name,
      target: targets.get(name)?.target ?? null,
      transport: targets.get(name)?.transport ?? null,
    })),
    unreachable,
  };
}

/** The transcript sentence for allowed account connectors a turn goes without. */
export function unreachableConnectorsNotice(names: readonly string[]): string {
  const one = names.length === 1;
  return `${names.join(', ')} ${one ? 'stays' : 'stay'} off in this agent’s turns although ${one ? 'it is' : 'they are'} on its list of connections: an account connector is allowed by its address, and no listing of the agent app gave one for ${one ? 'it' : 'them'}. Check that ${one ? 'it is' : 'they are'} still connected in the agent app’s /mcp.`;
}
