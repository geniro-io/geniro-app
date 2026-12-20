import {
  HOST_GOALS_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
  HOST_TEAM_NOTE_TOOL,
  HOST_TEAM_NOTES_TOOL,
} from '../chat.types';
import { isHostToolCall } from './host-tool';

const RUN_RECORD_TOOLS = [
  HOST_RECORD_OUTCOME_TOOL,
  HOST_GOALS_TOOL,
  HOST_TEAM_NOTE_TOOL,
  HOST_TEAM_NOTES_TOOL,
] as const;

/**
 * Whether a permission request names one of geniro's OWN record tools: how
 * the thread ended, its goals, and the run's team notes.
 *
 * Approved for the user in every mode: each writes or reads only this run's
 * own records and decides nothing, and the preamble asks for `record_outcome`
 * on every turn that answers, so a card here would stand before every answer.
 */
export function isHostRunRecordCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return RUN_RECORD_TOOLS.some((tool) =>
    isHostToolCall(serverName, toolName, tool),
  );
}
