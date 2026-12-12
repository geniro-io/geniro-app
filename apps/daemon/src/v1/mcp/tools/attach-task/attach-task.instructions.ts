import {
  HOST_ATTACH_TASK_TOOL,
  HOST_DETACH_TASK_TOOL,
} from '../../../agents/chat.types';

/** What an agent reads about `attach_task`. */
export function attachTaskInstructions(): string {
  return (
    "Link a board card to a thread that is already running, so the card follows that thread's work as if the thread had been started from it: the card's run becomes this thread, it moves to In progress (a card already In progress or In review keeps its column), and the branch the thread's folder has checked out is recorded on the card unless it is the default branch. Nothing is moved, prepared or committed: the thread keeps working where it is. " +
    'Call it ONLY when the user asks in their own words to attach, link or tie a card to a thread — never on your own initiative. ' +
    "It is refused for a card another live thread already holds, a thread that already holds a card, a card of another project than the thread's, and a card on a board whose autopilot is armed while the thread asks for approvals. A card held by an archived thread is taken over. " +
    "Linking your own thread hands you the card's brief in the answer; work it here. Naming another thread (`thread`, the command center only) adds the brief to that thread's running turn, and an idle thread is not woken: it learns of the card on its next turn. " +
    `To unlink, use ${HOST_DETACH_TASK_TOOL}. Use ${HOST_ATTACH_TASK_TOOL} only to link an existing card; to create one, use the board tools.`
  );
}
