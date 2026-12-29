import {
  CALL_RESULT_ACTIONS,
  CALL_RESULT_PAGES,
} from '../../../teams/utils/callee-text';

/** What a model reads about `await_agent`. */
export function awaitAgentInstructions(): string {
  return (
    'Collect, inside your running turn, the result envelope of one of YOUR earlier async call_agent calls (or of a sync call that paused on a question). ' +
    'A call that finishes after your turn has ended needs none of this: the message that starts you again carries its result, and only one it says is too long is read here. ' +
    'Blocks until that callee finishes or the wait\'s window (timeout_ms) ends — or returns early with a {"status":"question"} envelope when that callee, or ANY other callee of yours, pauses to ask; ' +
    'check the envelope\'s call_id: when it names a different call, "still_running" names the call you were waiting on. ' +
    'Every call stays collectable after you answer via answer_agent. ' +
    'Each result is handed over once: asking again for a call you already collected answers {"status":"already_collected","call_id":…,"can_receive_new":true} — not a failure, and not the old report again. Nothing newer is waiting, so skip that call; if its callee goes back to work by itself, its report comes back as a new result of the same call_id. ' +
    '"can_receive_new":true only says that a result with this id is not necessarily its last — never poll the call on it, and never await it again to see whether more came. ' +
    'Pass timeout_ms to check in WITHOUT committing to the whole wait: a callee still working answers ' +
    '{"status":"pending"}, which is not a failure — the call is untouched, so go do something else and await it again. ' +
    'Its "callee" says what that agent is doing: "state" is working, waiting (its turn is over and "waits_for" names the monitor, call or answer it goes on from — it is not stuck, so never cancel it for that) or queued, with "since" and "last_output_at". ' +
    '{"status":"stalled"} means the callee\'s turn is still open but it has produced nothing for a long time, often inside one hung command: its note says for how long and how to go on with the work. The call stays open until you cancel it or it finishes. ' +
    'A wait (this one, or a sync call_agent) also ends early with {"status":"pending","interrupted":"user_message"} when a message reaches you, from the user or from another thread: ' +
    'answer it first — the message follows the result and says who wrote it — then collect your calls again. ' +
    'In a script, return as soon as you see it instead of waiting again: the message reaches you only once the script ends. ' +
    'OMIT call_id after fanning out several calls: it waits on ALL of them and returns the FIRST thing any produces — a question or a finished result — ' +
    'with its call_id, leaving the rest collectable; call it again to get the next one. Prefer this over waiting on one call while others run. ' +
    `${CALL_RESULT_PAGES} ` +
    `${CALL_RESULT_ACTIONS} ` +
    'Do not sit in await_agent while you have other work to do: an open call starts a new turn of yours, with its result or its question, when it finishes or asks, so it is fine to end your turn.'
  );
}
