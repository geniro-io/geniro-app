import { McpServerFileSchema } from '../mcp-registry.types';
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

function textOf(name: string, file: Record<string, unknown>): string {
  return mcpServerFileText(McpServerFileSchema.parse({ name, ...file }));
}
