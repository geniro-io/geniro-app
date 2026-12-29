import type {
  AgentMcpGatewayServer,
  ApprovalOption,
} from '../adapters/adapter.types';
import type {
  McpGatewaySameServer,
  McpGatewayTurnNote,
} from '../services/mcp-gateway-directory';

/**
 * Geniro's gateway to its own MCP registry: each registry server reaches an
 * agent as one more MCP server of its turn, under the reserved name
 * `geniro_<name>` — never a server's bare name, which a CLI's per-turn
 * switch-off of its own copy would also hit (`deniedMcpServers` is by name).
 */
export const MCP_GATEWAY_SERVER_PREFIX = 'geniro_';

export function gatewayServerName(name: string): string {
  return `${MCP_GATEWAY_SERVER_PREFIX}${name}`;
}

/**
 * The registry server and tool of a gateway tool call, `mcp__geniro_<name>__<tool>`;
 * null for any other name. Registry names hold no `__`, so the first one
 * after the server ends it.
 */
export function parseGatewayToolName(
  toolName: string,
): { server: string; tool: string } | null {
  const match = /^mcp__geniro_([a-z0-9]+(?:[-_][a-z0-9]+)*?)__(.+)$/.exec(
    toolName,
  );
  return match === null ? null : { server: match[1]!, tool: match[2]! };
}

/** The route one gateway server is served on for a member: `<host endpoint>/servers/<name>`. */
export function gatewayEndpointPath(
  hostEndpoint: string,
  serverName: string,
): string {
  return `${hostEndpoint}/servers/${encodeURIComponent(serverName)}`;
}

/**
 * A plugin's agent step reaches the gateway as a run of its own that no table
 * knows: its key opens the registry servers it was offered, and nothing of
 * Geniro's own endpoint.
 */
const MCP_STEP_RUN_PREFIX = 'plugin-step-';
export const MCP_STEP_MEMBER = 'step';

export const mcpStepRunId = (id: string): string =>
  `${MCP_STEP_RUN_PREFIX}${id}`;
export const isMcpStepRun = (runId: string): boolean =>
  runId.startsWith(MCP_STEP_RUN_PREFIX);

/** The query a code-mode turn's gateway URL carries: its tools are reached through `execute` only. */
export const MCP_GATEWAY_TOOLS_HIDDEN_QUERY = 'tools=hidden';

/** A turn's gateway servers, each beside the member's own endpoint and opened by its token. */
export function gatewayTurnServers(options: {
  port: number;
  /** The member's own endpoint path (`hostEndpointPath`, no conversation). */
  hostEndpoint: string;
  token: string;
  names: readonly string[];
  /** Code mode: the tools are reached through `execute`, so the CLI lists none. */
  toolsHidden: boolean;
  sameServers?: readonly McpGatewaySameServer[];
}): AgentMcpGatewayServer[] {
  return options.names.map((name) => {
    const serverName = gatewayServerName(name);
    const copies =
      options.sameServers?.find((same) => same.server === name)?.copies ?? [];
    const query = options.toolsHidden
      ? `?${MCP_GATEWAY_TOOLS_HIDDEN_QUERY}`
      : '';
    return {
      serverName,
      url: `http://127.0.0.1:${options.port}${gatewayEndpointPath(options.hostEndpoint, serverName)}${query}`,
      token: options.token,
      ...(copies.length === 0 ? {} : { copies }),
    };
  });
}

/**
 * What a turn is told when it loads a CLI copy beside a working Geniro server
 * at the same address: which of the two to use. Without it a model picks one
 * by chance, and a CLI copy that needs a sign-in stops the turn (cursor-agent
 * reads no MCP server instructions, so this rides the prompt).
 */
export function gatewaySameServerPrompt(
  same: readonly McpGatewaySameServer[],
  toolsHidden: boolean,
): string | null {
  if (same.length === 0) {
    return null;
  }
  const sentences = same.map(({ server, copies }) => {
    const own = copies.map((copy) => `\`${copy}\``).join(' and ');
    const geniro = toolsHidden
      ? `Geniro's \`${server}\` (through \`execute\`: \`mcp.describe('${server}')\`, \`mcp.call('${server}', tool, input)\`)`
      : `Geniro's \`${gatewayServerName(server)}\``;
    const use = toolsHidden
      ? `\`mcp\`'s ${server}`
      : `\`${gatewayServerName(server)}\``;
    return `Your own MCP server ${own} and ${geniro} are the same server. Use ${use}: Geniro keeps it working. If your own copy asks for a sign-in or fails, use ${use} instead of asking the user to sign in.`;
  });
  return sentences.join('\n');
}

/**
 * The transcript row a turn writes when a Geniro server does not work through
 * no choice of the user's: left out of the turn, given to it while its last
 * connection failed, or kept beside the CLI's own copy. One line names each
 * server with its reason, once; `mcpNotes` keeps every note for the renderer.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/system-payload.ts` (`readMcpNotes`,
 * beside `isMcpNotesRow`) reads the `mcpNotes` key this writes, each note's
 * `server`, `reason`, `copy` and `project`.
 */
export function gatewayNotesRow(
  notes: readonly McpGatewayTurnNote[],
): Record<string, unknown> | null {
  if (notes.length === 0) {
    return null;
  }
  const kept = uniqueNamed(notes.filter((note) => note.copy !== null));
  const keptSentence =
    kept.length === 0
      ? ''
      : ` The agent app’s own copy stays on for ${kept.join(', ')}.`;
  return {
    message: `Not working this turn: ${namedServers(notes)}.${keptSentence}`,
    severity: 'warning',
    mcpNotes: notes,
  };
}

/** A server as a note names it: its name, and its project's name when the project's own server is meant. */
function namedOf(note: McpGatewayTurnNote): string {
  return note.project === undefined
    ? note.server
    : `${note.server} in ${note.project.name}`;
}

function uniqueNamed(notes: readonly McpGatewayTurnNote[]): string[] {
  return [...new Set(notes.map(namedOf))];
}

/** Each server once, with the reason of its first note: `linear (not signed in), codegraph in ManifestOS`. */
function namedServers(notes: readonly McpGatewayTurnNote[]): string {
  const reasons = new Map<string, string>();
  for (const note of notes) {
    const named = namedOf(note);
    if (!reasons.has(named)) {
      reasons.set(named, note.reason);
    }
  }
  return [...reasons]
    .map(([named, reason]) => (reason === '' ? named : `${named} (${reason})`))
    .join(', ');
}

/** The first clause of a server's status detail, lower-cased to read inside a note's sentence. */
export function noteReason(detail: string): string {
  const [clause = ''] = detail.split(' — ');
  return clause
    .trim()
    .replace(/\.$/, '')
    .replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
}

export const MCP_GRANT_TOOL_OPTION = 'geniro:mcp-tool';
export const MCP_GRANT_SERVER_OPTION = 'geniro:mcp-server';

/** The card's two extra answers for a gateway call; none for any other tool. */
export function mcpGrantOptions(toolName: string): ApprovalOption[] {
  const call = parseGatewayToolName(toolName);
  if (call === null) {
    return [];
  }
  return [
    {
      id: MCP_GRANT_TOOL_OPTION,
      label: 'Allow this tool in this chat',
      allow: true,
      scope: 'session',
    },
    {
      id: MCP_GRANT_SERVER_OPTION,
      label: `Allow ${call.server} in this chat`,
      allow: true,
      scope: 'session',
    },
  ];
}
