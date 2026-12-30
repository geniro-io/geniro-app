import { HOST_POST_REPLY_TOOL } from '../chat.types';
import { isHostToolCall } from './host-tool';

/**
 * Whether a permission request names geniro's OWN tool for answering where the
 * user asked. Approved in every mode: the last message of the turn goes to the
 * same thread with no card either.
 */
export function isHostPostReplyCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return isHostToolCall(serverName, toolName, HOST_POST_REPLY_TOOL);
}
