import {
  HOST_ATTACH_TASK_TOOL,
  HOST_DETACH_TASK_TOOL,
} from '../../../agents/chat.types';

/** What an agent reads about `detach_task`. */
export function detachTaskInstructions(): string {
  return (
    `Undo ${HOST_ATTACH_TASK_TOOL}: unlink the board card from the thread it was attached to. The card stays in its column with its report, and loses its link to the thread, the branch and the folder the attach recorded; the thread keeps working and no longer works that card. ` +
    'Call it ONLY when the user asks in their own words to detach or unlink a card. ' +
    `It removes only a link ${HOST_ATTACH_TASK_TOOL} made: a card started from the board is refused. Use ${HOST_DETACH_TASK_TOOL} only to unlink; to move or close the card, use the board tools.`
  );
}
