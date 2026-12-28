/** What a plugin's row in the manager's chat stands for: a message, or the question of a Start the manager asked for. */
export interface PluginMessageRowView {
  messageId: string;
  /** The item a thread would start from; null for the message itself. */
  start: number | null;
}

/**
 * The plugin's message a manager-chat row stands for, or null when it is none.
 *
 * TWIN PARSER: the `pluginMessage` and `pluginStart` fields of `HostRowWire` in
 * `apps/daemon/src/v1/agents/chat.types.ts`.
 */
export function readPluginMessageRow(
  payload: unknown,
): PluginMessageRowView | null {
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const { pluginMessage, pluginStart } = payload as Record<string, unknown>;
  const row = pluginStart ?? pluginMessage;
  if (row === null || typeof row !== 'object') {
    return null;
  }
  const { messageId, number } = row as Record<string, unknown>;
  if (typeof messageId !== 'string') {
    return null;
  }
  if (row !== pluginStart) {
    return { messageId, start: null };
  }
  return typeof number === 'number' ? { messageId, start: number } : null;
}
