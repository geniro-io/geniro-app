import {
  HOST_ADD_TODO_TOOL,
  HOST_CLOSE_TODO_TOOL,
} from '../../../agents/chat.types';

/** What the manager reads about `add_todo`. */
export function addTodoInstructions(): string {
  return (
    "Put one item on the user's own to-do list, which they tick off themselves. " +
    'Use it when the user asks to be reminded of something, or when something needs an action of theirs that no thread asks them for. ' +
    "Do NOT use it for a thread's own question, approval or decision: the user already sees those. " +
    `The same words about the same thread are not added twice, and what the user ticked off within a day is not added again. Close an item you added with ${HOST_CLOSE_TODO_TOOL}; a second ${HOST_ADD_TODO_TOOL} never changes one.`
  );
}
