import {
  HOST_LIST_SCHEDULES_TOOL,
  HOST_PROPOSE_SCHEDULE_TOOL,
} from '../chat.types';
import { isHostToolCall } from './host-tool';

/**
 * Whether a permission request names geniro's own `list_schedules` or
 * `propose_schedule`, in every approval mode.
 *
 * A proposal only raises its card: the schedule is created, changed or
 * switched off behind that card's Approve, never by the call, so a permission
 * card in front of it would ask the user to approve being asked.
 */
export function isHostScheduleCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_LIST_SCHEDULES_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_PROPOSE_SCHEDULE_TOOL)
  );
}
