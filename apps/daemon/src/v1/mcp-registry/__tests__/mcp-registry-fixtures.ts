import { join } from 'node:path';

import { tempDir } from '../../agents/__tests__/temp-dir';
import type {
  AgentMcpServerHealth,
  AgentMcpServerHealthInput,
} from '../../agents/adapters/adapter.types';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ProcessRegistry } from '../../agents/services/process-registry';
import type { CliAuthService } from '../../auth/services/cli-auth.service';
import { McpServerFileSchema } from '../mcp-registry.types';
import { McpCliHeldService } from '../services/mcp-cli-held.service';
import type { McpRegistryEventBus } from '../services/mcp-registry-events.bus';
import {
  MCP_SERVER_LISTS_FILE_NAME,
  McpServerListsStore,
} from '../services/mcp-server-lists.store';
import type { McpServerStoreService } from '../services/mcp-server-store.service';
import { mcpServerFileText } from '../utils/mcp-server-file';

/** Writes a server file into a list (`null` for the global one), approved or not. */
export async function putServer(
  store: McpServerStoreService,
  projectId: string | null,
  name: string,
  file: Record<string, unknown>,
  approve = true,
): Promise<void> {
  await store
    .files(projectId)
    .write(name, textOf(name, file), { baseHash: null, approve });
}

/** Rewrites a server file that exists, on the hash the caller read. */
export async function rewriteServer(
  store: McpServerStoreService,
  projectId: string | null,
  name: string,
  file: Record<string, unknown>,
  approve = true,
): Promise<void> {
  const current = await store.files(projectId).getOrThrow(name);
  await store
    .files(projectId)
    .write(name, textOf(name, file), { baseHash: current.hash, approve });
}

/** A lists store in a temp folder (or `dir`), never the real data folder. */
export function tempListsStore(
  dir: string = tempDir('mcp-lists-'),
): McpServerListsStore {
  return new McpServerListsStore(join(dir, MCP_SERVER_LISTS_FILE_NAME));
}

function textOf(name: string, file: Record<string, unknown>): string {
  return mcpServerFileText(McpServerFileSchema.parse({ name, ...file }));
}

/** What a held server's CLI answers in a spec: its health per copy, and its login. */
export interface CliHeldFakes {
  health?: (input: AgentMcpServerHealthInput) => AgentMcpServerHealth | null;
  cliAuth?: Partial<
    Pick<CliAuthService, 'startMcpLogin' | 'status' | 'cancelLogin'>
  >;
}

/** The held-server service over a fake CLI: nothing is spawned and no CLI config is read. */
export function cliHeldService(
  store: McpServerStoreService,
  events: McpRegistryEventBus,
  fakes: CliHeldFakes = {},
): McpCliHeldService {
  const adapter = {
    getConfig: () => ({
      identity: { displayName: 'Claude' },
      mcp: { catalogClient: true },
    }),
    readMcpServerHealth: (input: AgentMcpServerHealthInput) =>
      Promise.resolve(fakes.health?.(input) ?? null),
  };
  return new McpCliHeldService(
    store,
    { for: () => adapter } as unknown as AgentAdapterRegistry,
    { register: () => undefined } as unknown as ProcessRegistry,
    (fakes.cliAuth ?? {}) as CliAuthService,
    events,
  );
}
