import { HOST_ATTACH_TASK_TOOL, HOST_DETACH_TASK_TOOL } from '../chat.types';
import { isHostToolCall } from './host-tool';

/**
 * Whether a permission request names geniro's OWN `attach_task` or
 * `detach_task`.
 *
 * Approved for the user in every mode (user decision): the tools are called
 * only when the user asked in their own words, and the link service refuses
 * what an unattended chat may not do on an armed board itself, so a card would
 * only ask the same question twice.
 */
export function isHostTaskLinkCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_ATTACH_TASK_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_DETACH_TASK_TOOL)
  );
}
