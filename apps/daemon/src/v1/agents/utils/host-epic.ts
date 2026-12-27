import {
  HOST_PLAN_EPIC_TOOL,
  HOST_REPORT_EPIC_CHECK_TOOL,
} from '../chat.types';
import { isHostToolCall } from './host-tool';

/** The epic tools: a proposal creates nothing until the user approves it, and only a check's own run reports one. */
export function isHostEpicCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_PLAN_EPIC_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_REPORT_EPIC_CHECK_TOOL)
  );
}
