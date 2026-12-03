import { HOST_EXECUTE_TOOL } from '../chat.types';
import { isHostToolCall } from './host-tool';

/**
 * Whether a CLI is asking to call code mode's `execute`. Never put to the
 * user: running a script decides nothing by itself — each Geniro call the
 * script makes is held to the run's own rule for that tool, card included.
 */
export function isHostExecuteCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return isHostToolCall(serverName, toolName, HOST_EXECUTE_TOOL);
}
