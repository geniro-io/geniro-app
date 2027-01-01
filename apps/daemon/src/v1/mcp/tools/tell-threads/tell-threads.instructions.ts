import {
  HOST_NOTE_THREAD_TOOL,
  HOST_TELL_THREADS_TOOL,
  TELL_THREADS_MAX_TARGETS,
} from '../../../agents/chat.types';

/** What the manager, or a project's own chat, which watches nothing, reads about `tell_threads`. */
export function tellThreadsInstructions(watches: boolean): string {
  return (
    `Send one plain-text message to 1–${TELL_THREADS_MAX_TARGETS} threads on your roster in a single call — an instruction from the user, a coordination step such as "rebase on main after billing merges", a question. A new task gets a thread of its own, never a thread that is on something else. ` +
    'Name each thread by its roster handle (t3), its id, or its exact title; a word that fits two titles is ambiguous. When any name is ambiguous or matches no roster thread, NOTHING is sent: the answer lists each unresolved name with its candidates — ask the user which they meant instead of guessing. ' +
    'For each thread the answer says what happened: `joined` its running turn, `woken` as a turn of its own, `waiting` with a reason, `refused` with a code, or `unknown` when its computer went silent and it may have the message. ' +
    'A thread whose last turn failed (a lost network, a CLI error) is woken too, as when the user writes to it: its next turn goes on in the same session. A message that reaches a thread lowers the flag it raised for the user. ' +
    "Leave `expect_reply` on when you need an answer: each thread's first reply then reaches you even past your wake budget, within 2 hours. " +
    (watches
      ? 'A thread that finishes gets a Done card in your chat by itself, with no turn of yours. Set `watch: true` only when the user asks you to watch a thread or tell them when it finishes — then its next finish wakes you once, and that wake ends the watch; set it again with a new task when the user wants to hear about that one too. `watch: false` stops a watch early. '
      : "The user hears of a finished thread from the command center's manager, not from you. ") +
    `The threads read your text as a message from another agent, not their user's words. ${watches ? `Record why you wrote to a thread with ${HOST_NOTE_THREAD_TOOL}. ` : ''}Use ${HOST_TELL_THREADS_TOOL} for every message to a thread; it is your only way to reach them.`
  );
}
