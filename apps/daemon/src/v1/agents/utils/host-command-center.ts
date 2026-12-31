import type { Run } from '../../runs/entity/run.entity';
import {
  HOST_ADD_TODO_TOOL,
  HOST_ANSWER_QUESTION_TOOL,
  HOST_CLOSE_TODO_TOOL,
  HOST_NOTE_THREAD_TOOL,
  HOST_PLUGIN_ITEM_TOOL,
  HOST_READ_COMMAND_CENTER_TOOL,
  HOST_START_THREAD_TOOL,
  HOST_TELL_THREADS_TOOL,
} from '../chat.types';
import { isHostToolCall } from './host-tool';
import { asArray, asRecord, parseJsonColumn } from './json-util';
import { isProjectChat } from './project-chat';

/**
 * Whether what a chat sends to another thread counts as the user's words: the
 * manager's, and a project's own chat's, both of which only pass them on.
 */
export function speaksForUser(
  run: Pick<Run, 'commandCenter' | 'editsProjectId' | 'editsTeamSlug'>,
): boolean {
  return isCommandCenterChat(run) || isProjectChat(run);
}

/** The groups of started threads the turn this row opened reports on ({@link HostRowWire.startGroups}). */
export function startGroupsOf(row: { payload: string } | null): string[] {
  return asArray(
    asRecord(parseJsonColumn(row?.payload ?? ''))?.startGroups,
  ).filter((id): id is string => typeof id === 'string');
}

/** Whether a run is the command center's manager chat. */
export function isCommandCenterChat(run: Pick<Run, 'commandCenter'>): boolean {
  return run.commandCenter === true;
}

/**
 * Whether a permission request names one of the manager's own tools,
 * `tell_threads`, `note_thread`, `start_thread`, `read_command_center`,
 * `add_todo`, `close_todo` or `answer_question`.
 * Auto-approved in the manager's chat and a project's own (user decision),
 * which the command center refuses all but reading, messaging, starting and
 * answering its own project's threads: there the user
 * delegated messaging the threads it manages, every send is a row with the
 * manager as sender on both transcripts, a `start_thread` call only raises its
 * Start card, which is what decides whether the thread starts,
 * `read_command_center` only reads the board the user already sees, the
 * to-do tools only write the list the user reads and ticks off themselves, and
 * `answer_question` passes on only words the daemon found in the user's own
 * messages, and `plugin_item` acts only in a turn the user opened, on a button
 * of a plugin they approved, or raises its Start card.
 */
export function isHostCommandCenterCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    isHostToolCall(serverName, toolName, HOST_TELL_THREADS_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_NOTE_THREAD_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_START_THREAD_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_READ_COMMAND_CENTER_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_ADD_TODO_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_CLOSE_TODO_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_ANSWER_QUESTION_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_PLUGIN_ITEM_TOOL)
  );
}
