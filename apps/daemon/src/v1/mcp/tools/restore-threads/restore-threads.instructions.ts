import {
  HOST_ARCHIVE_THREADS_TOOL,
  HOST_RESTORE_THREADS_TOOL,
  HOST_SEARCH_CHATS_TOOL,
  TELL_THREADS_MAX_TARGETS,
} from '../../../agents/chat.types';

/** What the manager reads about `restore_threads`. */
export function restoreThreadsInstructions(): string {
  return (
    `Restore 1–${TELL_THREADS_MAX_TARGETS} archived threads in a single call, exactly as the user unarchives one from the sidebar — the way back from ${HOST_ARCHIVE_THREADS_TOOL}: each comes back to the active list and onto your roster with its whole history, project, pull request and board card. Restoring starts no work in a thread and sends it nothing. ` +
    `Call ${HOST_RESTORE_THREADS_TOOL} ONLY when the user asked, in their own words, to restore or unarchive the threads in question — never on your own judgement that a thread is needed again. ` +
    `Name each thread by its old roster handle (t3), its id, or its exact title; an archived thread that was never on your roster has no handle, so find its id with ${HOST_SEARCH_CHATS_TOOL}, which finds archived threads too. When any name is ambiguous or matches no archived thread, NOTHING is restored: the answer lists each unresolved name with its candidates and their ids — ask the user which they meant instead of guessing. ` +
    'For each thread the answer says `restored`, `not_archived` (it was not archived; nothing changed), or `refused` with a code, and what archiving ended that restoring does not bring back. Tell the user which threads came back and what did not.'
  );
}
