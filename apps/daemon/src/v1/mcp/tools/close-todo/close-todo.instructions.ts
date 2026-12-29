import {
  HOST_ADD_TODO_TOOL,
  HOST_READ_COMMAND_CENTER_TOOL,
} from '../../../agents/chat.types';

/** What the manager reads about `close_todo`. */
export function closeTodoInstructions(): string {
  return (
    `Tick off an item you put on the user's list with ${HOST_ADD_TODO_TOOL}, named by its id from that call or from ${HOST_READ_COMMAND_CENTER_TOOL}. ` +
    'Use it when the thing no longer needs the user. ' +
    'Do NOT use it for an item the user added themselves: only they tick those off.'
  );
}
